#!/usr/bin/env python3
"""A 号电影院 · 详情桶每日增量更新（xiaoyao-detail 项目）

详情页按 `fnv1a(id) % 512` 落到 data/<src>/dNNN.json：
    {"i": [[id, 片名, 海报, 年份, 类型, 备注, 播放来源, 播放地址], ...]}

把今天采集到的新片（auto_update 的 fresh_by_source）补进对应桶：
  - 桶里没有 → 追加；桶里已有 → 字段有变才替换
  - 只上传改过的桶（check-missing → upload → upsert-hashes），用整站 manifest 建 deployment
  - meta.json 的 sources[src].items / bytes、total、updated 同步改
  - 数据只在 runner 内存里过一遍，仓库里只有 manifests/ 文本
"""
import json
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
from cf_pages_api import CF, deploy_incremental, log  # noqa: E402

ORIGIN = "https://xiaoyao-detail.pages.dev"
PROJECT = "xiaoyao-detail"
MANIFEST = os.path.join(ROOT, "manifests", PROJECT + ".tsv.gz")
BUCKETS = 512
CST = timezone(timedelta(hours=8))
UA = "asite-detail-updater"
SESS = requests.Session()
SESS.headers.update({"User-Agent": UA})


def bucket_of(vid):
    h = 2166136261
    for ch in str(vid):
        h ^= ord(ch)
        h = (h * 16777619) & 0xFFFFFFFF
    return h % BUCKETS


def fetch(rel, timeout=90):
    url = f"{ORIGIN}/{rel}?u={int(time.time())}"
    last = None
    for attempt in range(4):
        try:
            r = SESS.get(url, timeout=timeout)
            if r.status_code == 404:
                return None
            if r.status_code != 200:
                raise RuntimeError(f"HTTP {r.status_code}")
            return r.content
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(1 + attempt * 2)
    raise RuntimeError(f"fetch {rel}: {last}")


def row_of(it):
    return [
        str(it.get("vod_id") or ""),
        str(it.get("vod_name") or ""),
        str(it.get("vod_pic") or ""),
        str(it.get("vod_year") or ""),
        str(it.get("type_name") or ""),
        str(it.get("vod_remarks") or ""),
        str(it.get("vod_play_from") or ""),
        str(it.get("vod_play_url") or ""),
    ]


def update(fresh_by_source, dry=False):
    """把 fresh_by_source 里的片子补进详情桶，返回 (deployed, url, stats)。"""
    stats = {"new": 0, "upd": 0, "files": 0, "buckets": 0}
    meta_raw = fetch("meta.json")
    meta = json.loads(meta_raw) if meta_raw else {"v": 1, "buckets": BUCKETS, "sources": {}, "total": 0}

    tasks = []
    for src, fresh in (fresh_by_source or {}).items():
        byb = {}
        for it in fresh or []:
            vid = str(it.get("vod_id") or "")
            if not vid or not it.get("vod_name"):
                continue
            byb.setdefault(bucket_of(vid), []).append(it)
        for no, items in byb.items():
            tasks.append((src, no, items))
    stats["buckets"] = len(tasks)
    if not tasks:
        log("detail: nothing to update")
        return False, None, stats
    log(f"detail: inspecting {len(tasks)} buckets")

    raws = {}
    with ThreadPoolExecutor(max_workers=8) as ex:
        for (src, no, _items), raw in zip(tasks, ex.map(lambda t: fetch(f"data/{t[0]}/d{t[1]:03d}.json"), tasks)):
            raws[(src, no)] = raw

    changed = {}
    for src, no, items in tasks:
        raw = raws.get((src, no))
        data = json.loads(raw) if raw else {"i": []}
        rows = data.get("i") or []
        pos = {str(r[0]): i for i, r in enumerate(rows) if isinstance(r, list) and r}
        added = updated = 0
        for it in items:
            vid = str(it.get("vod_id"))
            row = row_of(it)
            old_i = pos.get(vid)
            if old_i is None:
                pos[vid] = len(rows)
                rows.append(row)
                added += 1
            elif rows[old_i] != row:
                rows[old_i] = row
                updated += 1
        if not (added or updated):
            continue
        data["i"] = rows
        new = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        rel = f"data/{src}/d{no:03d}.json"
        changed[rel] = new
        stats["new"] += added
        stats["upd"] += updated
        stats["files"] += 1
        ms = meta.setdefault("sources", {}).setdefault(src, {"items": 0, "bytes": 0})
        ms["items"] = int(ms.get("items") or 0) + added
        ms["bytes"] = int(ms.get("bytes") or 0) + len(new) - len(raw or b"")
        meta["total"] = int(meta.get("total") or 0) + added

    if not changed:
        log("detail: no changes")
        return False, None, stats

    meta["updated"] = datetime.now(CST).isoformat(timespec="seconds")
    changed["meta.json"] = json.dumps(meta, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    log(f"detail: +{stats['new']} new, ~{stats['upd']} updated, {len(changed)} files")
    if dry:
        return False, None, stats

    cf = CF()
    msg = time.strftime("A号 detail 自动更新 %Y-%m-%d %H:%M UTC", time.gmtime())
    deployed, manifest, url = deploy_incremental(cf, PROJECT, MANIFEST, changed, message=msg, upload_workers=12)
    return deployed, url, stats
