#!/usr/bin/env python3
"""把新片补进「匹配其它线路」索引 data/match/mNNN.json（A 号 site 项目）。

match 索引格式（scripts/build_match_index.py 生成）：
    {"s": [...19 源顺序], "m": {"<titleKey>": [[srcIdx, id, year], ...]}}
槽位 = fnv(titleKey) % 128。

只补 detail 桶里新增/更新的片子；桶里已有同一 (源, id) 就跳过。
"""
import json
import os
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import requests

ORIGIN = "https://xiaoyao-9dw.pages.dev"
BUCKETS = 128
CST = timezone(timedelta(hours=8))
SESS = requests.Session()
SESS.headers.update({"User-Agent": "asite-match-updater"})


def title_key(name):
    s = re.sub(r"\s+", "", name or "")
    s = re.sub(r"[《》【】\[\]（）()·•.,，。:：!！?？'\"“”‘’\-_/\\|]", "", s)
    return s.lower()


def fnv(s):
    h = 2166136261
    for ch in s:
        h ^= ord(ch)
        h = (h * 16777619) & 0xFFFFFFFF
    return h


def year4(y):
    m = re.match(r"(\d{4})", str(y or ""))
    return m.group(1) if m else ""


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


def merge(fresh_by_source, changed, dry=False):
    """把 fresh_by_source 的片子并进 match 索引；changed 里补上改动的 match 文件。返回 stats。"""
    stats = {"rows": 0, "titles": 0, "files": 0}
    cand = {}   # titleKey -> list of (src, vid, year)
    for src, fresh in (fresh_by_source or {}).items():
        for it in fresh or []:
            nm = str(it.get("vod_name") or "")
            k = title_key(nm)
            if not k:
                continue
            vid = str(it.get("vod_id") or "")
            if not vid:
                continue
            cand.setdefault(k, []).append((src, vid, year4(it.get("vod_year"))))
    if not cand:
        return stats
    byb = {}
    for k in cand:
        byb.setdefault(fnv(k) % BUCKETS, []).append(k)

    raws = {}
    with ThreadPoolExecutor(max_workers=8) as ex:
        for no, raw in zip(byb, ex.map(lambda n: fetch(f"data/match/m{n:03d}.json"), list(byb))):
            raws[no] = raw

    for no, keys in byb.items():
        raw = raws.get(no)
        if raw is None:
            continue
        doc = json.loads(raw)
        srcs = doc.get("s") or []
        m = doc.setdefault("m", {})
        touched = False
        for k in keys:
            rows = m.get(k)
            is_new_title = rows is None
            if rows is None:
                rows = []
            for src, vid, yr in cand[k]:
                if src not in srcs:
                    continue
                si = srcs.index(src)
                v = int(vid) if vid.isdigit() else vid
                if any(r[0] == si and str(r[1]) == vid for r in rows):
                    continue
                rows.append([si, v, yr])
                stats["rows"] += 1
                if is_new_title:
                    stats["titles"] += 1
                    is_new_title = False
                touched = True
            if rows:
                m[k] = rows
        if touched:
            rel = f"data/match/m{no:03d}.json"
            out = json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
            changed[rel] = out
            stats["files"] += 1

    if not stats["rows"]:
        return stats
    if dry:
        return stats
    mraw = fetch("data/match/meta.json")
    if mraw:
        meta = json.loads(mraw)
        meta["total"] = int(meta.get("total") or 0) + stats["rows"]
        meta["titles"] = int(meta.get("titles") or 0) + stats["titles"]
        meta["updated"] = datetime.now(CST).isoformat(timespec="seconds")
        changed["data/match/meta.json"] = json.dumps(meta, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    return stats
