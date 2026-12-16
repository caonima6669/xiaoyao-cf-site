#!/usr/bin/env python3
"""Build the local database catalog (a lightweight table-of-contents index).

Instead of making the browser load hundreds of MB of full catalog shards, this
builds one compact directory per content category (电影/剧集/动漫/综艺/短剧/体育…).
The directory page loads ONE category index at a time and searches that small
index locally, then links straight to the regular detail route.

Usage:
  python3 scripts/build_catalog_index.py
  python3 scripts/build_catalog_index.py --cache /tmp/nav_index_cache
"""
import argparse
import html as htmllib
import json
import os
import re
import sys
import time
from datetime import datetime, timedelta, timezone

import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
OUT = os.path.join(DATA, "catalog")
PAGES_INDEX = os.path.join(DATA, "pages", "index.json")
TYPE_MAP_PATH = os.path.join(ROOT, "scripts", "catalog_type_map.json")
RAW_REPOS = {
    "lz": "mujian-shard-01",
    "ff": "mujian-shard-02",
    "hh": "mujian-shard-03",
    "jy": "mujian-shard-04",
}
PRIORITY = ["lz", "ff", "hy", "ry", "bd", "hh", "jy", "yy"]
BLOCK_IDS = {
    "ff": {35},
    "yy": {19, 61, 118},
    "hy": {49},
    "ry": {35},
    "jy": {31, 47},
    "sub": {44},
}
BLOCK_WORDS = re.compile(r"福利|擦边|擦邊|里番|写真|約炮|约炮|色情|电影解说|解说|预告", re.I)
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
HEADERS = {"User-Agent": UA, "Accept": "application/json,*/*"}


def item_episodes(x):
    """Prefer the largest play group's segment count; fall back to remarks."""
    best = 0
    raw = x.get("vod_play_url") or ""
    if isinstance(raw, str) and raw:
        for group in raw.split("$$$"):
            cnt = 0
            for seg in group.split("#"):
                seg = seg.strip()
                if not seg:
                    continue
                # A segment can be "第1集$https://..." or just a URL / "正片$..."
                cnt += 1
            if cnt > best:
                best = cnt
    if best <= 0:
        rem = str(x.get("vod_remarks") or "")
        m = re.search(r"(?:更新至|更新到|全|共)\s*第?\s*(\d+)\s*集?", rem)
        if not m:
            m = re.search(r"第\s*(\d+)\s*集", rem)
        if m:
            best = int(m.group(1))
    return best if best > 0 else 0


def title_key(name):
    s = re.sub(r"\s+", "", name or "")
    s = re.sub(r"[《》【】\[\]（）()·•.,，。:：!！?？'\"“”‘’\-_/\\|]", "", s)
    return s.lower()


def classify_type(tname):
    s = tname or ""
    if re.search(r"足球|篮球|网球|斯诺克|台球|体育", s):
        return "sports"
    if re.search(r"短剧", s):
        return "short"
    if re.search(r"动漫|动画|漫剧", s):
        return "anime"
    if re.search(r"综艺", s):
        return "variety"
    if re.search(r"纪录|记录", s):
        return "doc"
    if re.search(r"伦理|倫理|福利|擦边|擦邊", s):
        return "blocked"
    if re.search(r"剧|连续", s):
        return "tv"
    if re.search(r"电影|片", s):
        return "movie"
    return "other"


def shard_urls(src, file):
    yield f"https://xiaoyao-{src}.pages.dev/data/{file}"
    repo = RAW_REPOS.get(src)
    if repo:
        yield f"https://raw.githubusercontent.com/caonima6669/{repo}/main/data/{file}"


def fetch_shard(src, file, cache_dir, timeout=90):
    cache_path = os.path.join(cache_dir, f"{src}_" + file.replace("/", "_"))
    if os.path.exists(cache_path) and os.path.getsize(cache_path) > 1000:
        with open(cache_path, encoding="utf-8") as f:
            return json.load(f)
    last = None
    for url in shard_urls(src, file):
        for attempt in range(3):
            try:
                r = requests.get(url, headers=HEADERS, timeout=timeout)
                if r.status_code != 200:
                    raise RuntimeError(f"HTTP {r.status_code}")
                r.encoding = "utf-8"
                doc = r.json()
                with open(cache_path, "w", encoding="utf-8") as f:
                    json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
                return doc
            except Exception as e:  # noqa: BLE001
                last = e
                if attempt < 2:
                    time.sleep(1.5 + attempt * 2)
    raise RuntimeError(f"{src}/{file}: {last}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", default="/tmp/nav_index_cache")
    args = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(args.cache, exist_ok=True)

    meta = json.load(open(PAGES_INDEX, encoding="utf-8"))
    tmap_doc = json.load(open(TYPE_MAP_PATH, encoding="utf-8"))
    tmap = tmap_doc["map"]
    cat_order = list(tmap_doc["order"])
    cat_meta = {c["key"]: c for c in tmap_doc["categories"]}
    cat_meta["other"] = {"key": "other", "name": "其他", "en": "OTHER", "subs": []}
    cat_order.append("other")
    sources_meta = meta.get("sources", {})

    # key -> [vid, name, year, cat, subKey, src, srcRank, episodes, srcMask]
    seen = {}
    raw_total = 0
    skipped = 0
    for src in PRIORITY:
        if src not in sources_meta:
            continue
        smap = tmap.get(src, {})
        blocked_ids = BLOCK_IDS.get(src, set())
        print(f"reading {src} ...", flush=True)
        for p in sources_meta[src].get("pages", []):
            try:
                doc = fetch_shard(src, p["file"], args.cache)
            except Exception as e:  # noqa: BLE001
                print(f"  FAIL {src}/{p['file']}: {e}", flush=True)
                continue
            arr = doc.get("items") if isinstance(doc, dict) else doc
            if not isinstance(arr, list):
                continue
            for x in arr:
                if not isinstance(x, dict):
                    continue
                raw_total += 1
                try:
                    vid = int(x.get("vod_id"))
                except (TypeError, ValueError):
                    continue
                name = str(x.get("vod_name") or "").replace("\x00", "")
                for _ in range(3):
                    un = htmllib.unescape(name)
                    if un == name:
                        break
                    name = un
                name = name.strip()
                if not name:
                    continue
                try:
                    tid = int(x.get("type_id") or 0)
                except (TypeError, ValueError):
                    tid = 0
                if tid in blocked_ids:
                    skipped += 1
                    continue
                tname = str(x.get("type_name") or "").strip()
                if BLOCK_WORDS.search(tname + " " + name):
                    skipped += 1
                    continue
                year = str(x.get("vod_year") or "").strip()[:10]
                m = smap.get(str(tid))
                if m:
                    cat = m.get("cat") or ""
                    sub = m.get("sub") or ""
                else:
                    cat = classify_type(tname)
                    sub = ""
                if cat == "blocked" or not cat:
                    skipped += 1
                    continue
                if cat not in cat_meta:
                    cat = "other"
                key = title_key(name) + "|" + year
                bit = 1 << PRIORITY.index(src)
                if key in seen:
                    seen[key][8] |= bit
                    continue
                seen[key] = [vid, name, year, cat, sub, src, PRIORITY.index(src), item_episodes(x), bit]

    print(f"raw={raw_total} kept={len(seen)} skipped={skipped}", flush=True)

    grouped = {k: [] for k in cat_order}
    for it in seen.values():
        grouped[it[3]].append(it)

    out_meta = {
        "v": 1,
        "updated": datetime.now(timezone(timedelta(hours=8))).strftime("%Y-%m-%dT%H:%M:%S+08:00"),
        "rawTotal": raw_total,
        "total": len(seen),
        "categories": [],
    }
    for key in cat_order:
        arr = grouped.get(key) or []
        if not arr:
            continue
        cm = cat_meta[key]
        # sub counts before sorting
        sub_counts = {}
        for it in arr:
            sub_counts[it[4]] = sub_counts.get(it[4], 0) + 1
        subs = []
        for s in cm.get("subs", []):
            cnt = sub_counts.get(s["key"], 0)
            if cnt:
                subs.append({"key": s["key"], "name": s["name"], "count": cnt})
        sub_idx = {s["key"]: i for i, s in enumerate(subs)}

        # global source index list (priority order) present in this category
        present_srcs = [s for s in PRIORITY if any(it[8] & (1 << PRIORITY.index(s)) for it in arr)]
        src_idx = {s: i for i, s in enumerate(present_srcs)}

        def year_num(y):
            m = re.match(r"(\d{4})", y or "")
            return int(m.group(1)) if m else 0

        arr.sort(key=lambda it: (-year_num(it[2]), it[1]))
        items = []
        for vid, name, year, cat, sub, src, rank, episodes, src_mask in arr:
            si = sub_idx.get(sub, -1)
            # [vod_id, name, year, subIdx, srcIdx, episodes, sourceBitmask]
            items.append([vid, name, year, si, src_idx[src], episodes, src_mask])
        doc = {
            "key": key,
            "name": cm.get("name") or key,
            "en": cm.get("en") or "",
            "sources": present_srcs,
            "subs": subs,
            "count": len(items),
            "items": items,
        }
        path = os.path.join(OUT, f"{key}.json")
        with open(path, "w", encoding="utf-8") as f:
            json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
        size = os.path.getsize(path)
        out_meta["categories"].append({
            "key": key,
            "name": cm.get("name") or key,
            "en": cm.get("en") or "",
            "count": len(items),
            "file": f"{key}.json",
            "bytes": size,
            "subs": [[s["key"], s["name"], s["count"]] for s in subs],
        })
        print(f"  {key}: {len(items)} titles, {len(subs)} subs, {size/1048576:.2f} MB", flush=True)

    out_meta["categories"].sort(key=lambda c: (cat_order.index(c["key"]) if c["key"] in cat_order else 99))
    # keep main category order: movie tv anime variety short sports doc other
    order_index = {"movie": 0, "tv": 1, "anime": 2, "variety": 3, "short": 4, "sports": 5, "doc": 6, "other": 7}
    out_meta["categories"].sort(key=lambda c: order_index.get(c["key"], 99))
    meta_path = os.path.join(OUT, "index.json")
    with open(meta_path, "w", encoding="utf-8") as f:
        json.dump(out_meta, f, ensure_ascii=False, separators=(",", ":"))
    print(f"written {meta_path}: {out_meta['total']} titles / {out_meta['rawTotal']} raw", flush=True)
    try:
        from build_catalog_search import build_search_index
        build_search_index(OUT)
    except Exception as e:  # noqa: BLE001
        print(f"[search-index] build skipped: {e}", file=sys.stderr, flush=True)


if __name__ == "__main__":
    main()
