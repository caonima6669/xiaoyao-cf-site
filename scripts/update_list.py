#!/usr/bin/env python3
"""A 号电影院 · 片库分页每日增量更新（xiaoyao-list2 项目）

片库分页是「按 vod_time 倒序 + id 升序」排好的静态页（500 条/页）。之前片库停在 12-19 的
老快照：新片只在首页/搜索看得到，翻片库翻不到。这里把今天 auto_update 采到的 fresh_by_source 写进分页：

  - 三个口径都写：主分类 list/<src>/<cat>/、子分类 list/<src>/<cat>-<sub>/、all
  - 新片（分页里没有的 id）按 vod_time 倒序插到最前面，后面的顺延 → 该分类整列分页重排
  - 分页里已有的 id（新集数/新备注）原位改字段，不挪位置
  - 只上传内容有变化的页 + meta.json（total / pages / updated 重算）
  - 走 check-missing → upload → upsert-hashes → deployment；仓库里仍只有 manifests 文本
"""
import json
import os
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import type_rules  # noqa: E402
from cf_pages_api import CF, deploy_incremental, log  # noqa: E402

ORIGIN = os.environ.get("LIST_ORIGIN") or "https://xiaoyao-list2.pages.dev"
PROJECT = "xiaoyao-list2"
MANIFEST = os.path.join(ROOT, "manifests", PROJECT + ".tsv.gz")
CST = timezone(timedelta(hours=8))
UA = "asite-list-updater"
SESS = requests.Session()
SESS.headers.update({"User-Agent": UA})

# 与片库构建脚本（build_list_index.norm_area）同一套地区归一
AREA_KEEP = {"美国", "日本", "韩国", "泰国", "印度", "英国", "法国"}
AREA_MAP = {
    "中国大陆": "大陆", "内地": "大陆", "内地剧": "大陆",
    "中国香港": "香港", "香港": "香港",
    "中国台湾": "台湾", "台湾": "台湾",
}


def norm_area(raw):
    a = str(raw or "").strip()
    if not a:
        return "其它"
    parts = [p.strip() for p in re.split(r"[/／]", a) if p.strip()]
    for p in parts:
        if p in AREA_MAP:
            return AREA_MAP[p]
        if p in AREA_KEEP:
            return p
    return "其它"


def clean(v, limit=120):
    return str(v or "").strip()[:limit]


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


def records_for(src, fresh):
    """fresh 条目 → {catkey: [(vod_time, id, 行), ...]}；catkey = 主分类 / 子分类 cat-sub / all。"""
    groups = {}
    for it in fresh or []:
        vid = str(it.get("vod_id") or "")
        name = clean(it.get("vod_name"), 120)
        if not vid or not name or not it.get("vod_play_url"):
            continue
        try:
            tid = int(it.get("type_id") or 0)
        except (TypeError, ValueError):
            tid = 0
        tname = clean(it.get("type_name"), 60)
        cat, sub, _mapped = type_rules.classify(src, tid, tname, name)
        if not cat:
            continue
        pic = str(it.get("vod_pic") or "").strip()
        if pic.startswith("//"):
            pic = "https:" + pic
        score = clean(it.get("vod_score"), 12)
        if score in ("", "0", "0.0", "0.00"):
            score = ""
        rec = [vid, name, pic, clean(it.get("vod_year"), 12), norm_area(it.get("vod_area")),
               clean(it.get("vod_remarks"), 120), tname, score]
        tup = (str(it.get("vod_time") or ""), vid, rec)
        groups.setdefault(cat, []).append(tup)
        if sub:
            groups.setdefault(f"{cat}-{sub}", []).append(tup)
        groups.setdefault("all", []).append(tup)
    return groups


def update(fresh_by_source, dry=False):
    """把今日新片写进片库分页。返回 (deployed, url, stats)。"""
    stats = {"added": 0, "upd": 0, "files": 0, "cats": 0}
    meta_raw = fetch("list/meta.json")
    if not meta_raw:
        log("list: meta.json missing, skip")
        return False, None, stats
    meta = json.loads(meta_raw)
    ps = int(meta.get("pageSize") or 500)
    now = datetime.now(CST).isoformat(timespec="seconds")
    subs_meta = meta.setdefault("subs", {})

    # 1) 整理每个 (src, catkey) 要写的行 + 要拉的旧页数
    tasks = []
    for src, fresh in (fresh_by_source or {}).items():
        if src not in meta.get("sources", {}):
            continue
        for catkey, rows in records_for(src, fresh).items():
            is_sub = "-" in catkey
            ent = (subs_meta.get(src) or {}).get(catkey) if is_sub else meta["sources"][src].get(catkey)
            tasks.append({"src": src, "catkey": catkey, "rows": rows, "is_sub": is_sub,
                          "old_pages": int((ent or {}).get("pages") or 0)})
    if not tasks:
        log("list: nothing to update")
        return False, None, stats
    stats["cats"] = len(tasks)
    log(f"list: {len(tasks)} categories, old pages={sum(t['old_pages'] for t in tasks)}")

    # 2) 并发拉旧分页
    jobs = [(ti, p) for ti, t in enumerate(tasks) for p in range(1, t["old_pages"] + 1)]
    raws = {}
    if jobs:
        def _get(job):
            ti, p = job
            t = tasks[ti]
            return job, fetch(f"list/{t['src']}/{t['catkey']}/p{p:03d}.json")

        with ThreadPoolExecutor(max_workers=16) as ex:
            for job, raw in ex.map(_get, jobs):
                raws[job] = raw

    # 3) 合并 → 重排 → 只收变了的页
    changed = {}
    for ti, t in enumerate(tasks):
        src, catkey = t["src"], t["catkey"]
        old, old_docs = [], []
        for p in range(1, t["old_pages"] + 1):
            raw = raws.get((ti, p))
            doc = json.loads(raw) if raw else {"items": []}
            old_docs.append(doc)
            old.extend(doc.get("items") or [])
        idx = {str(r[0]): i for i, r in enumerate(old) if isinstance(r, list) and r}
        new_rows, upd = [], 0
        for tup in t["rows"]:
            j = idx.get(tup[1])
            if j is not None:
                if old[j] != tup[2]:
                    old[j] = tup[2]
                    upd += 1
            else:
                new_rows.append(tup)
        if not new_rows and not upd:
            continue
        stats["upd"] += upd
        new_rows.sort(key=lambda x: x[1])
        new_rows.sort(key=lambda x: x[0], reverse=True)
        final = [r for _, _, r in new_rows] + old
        stats["added"] += len(new_rows)
        pages_new = (len(final) + ps - 1) // ps
        for i in range(pages_new):
            chunk = final[i * ps:(i + 1) * ps]
            od = old_docs[i] if i < len(old_docs) else None
            if od is not None and od.get("items") == chunk and od.get("pages") == pages_new and od.get("total") == len(final):
                continue
            doc = {"cat": catkey, "source": src, "page": i + 1, "pages": pages_new,
                   "total": len(final), "updated": now, "items": chunk}
            rel = f"list/{src}/{catkey}/p{i + 1:03d}.json"
            changed[rel] = json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        m = subs_meta.setdefault(src, {}).setdefault(catkey, {}) if t["is_sub"] else meta["sources"][src].setdefault(catkey, {})
        m["total"] = len(final)
        m["pages"] = pages_new

    if not changed:
        log("list: no changes")
        return False, None, stats

    # meta 计数重算（口径同现网：主分类各页 total + all + 子分类 求和）
    total = pages_sum = 0
    for cats in meta["sources"].values():
        for c in cats.values():
            total += int(c.get("total") or 0)
            pages_sum += int(c.get("pages") or 0)
    for subs in subs_meta.values():
        for c in subs.values():
            total += int(c.get("total") or 0)
            pages_sum += int(c.get("pages") or 0)
    meta["total"] = total
    meta["pages"] = pages_sum
    meta["updated"] = now
    changed["list/meta.json"] = json.dumps(meta, ensure_ascii=False, separators=(",", ":")).encode("utf-8")

    stats["files"] = len(changed)
    log(f"list: +{stats['added']} rows, ~{stats['upd']} updated, {stats['files']} files, "
        f"{sum(len(b) for b in changed.values()) / 2**20:.1f}MB")
    if dry:
        return False, None, stats

    cf = CF()
    msg = time.strftime("A号 list 自动更新 %Y-%m-%d %H:%M UTC", time.gmtime())
    deployed, manifest, url = deploy_incremental(cf, PROJECT, MANIFEST, changed, message=msg, upload_workers=12)
    return deployed, url, stats
