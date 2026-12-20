#!/usr/bin/env python3
"""Build data/catalog/*.json from local full-crawl shards (data/pages/<src>/).

No remote shard fetch, no content blocking.  Type -> (category, subcategory)
comes from scripts/catalog_type_map.json with scripts/type_rules.py fallback.

Usage:
  python3 scripts/build_catalog_index.py [--srcs lz,ff,...] [--out data/catalog]
"""
import argparse
import html as htmllib
import json
import os
import re
import sys
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import type_rules  # noqa: E402

DATA = os.path.join(ROOT, "data")
OUT = os.path.join(DATA, "catalog")
PAGES_INDEX = os.path.join(DATA, "pages", "index.json")
TYPE_MAP_PATH = os.path.join(ROOT, "scripts", "catalog_type_map.json")
PRIORITY = ["lz", "ff", "hy", "ry", "bd", "hh", "jy", "yy", "sub", "bf", "kc", "mg", "zy", "jl", "mj", "yh", "wj", "uk", "gs"]
CST = timezone(timedelta(hours=8))


def item_episodes(x):
    best = 0
    raw = x.get("vod_play_url") or ""
    if isinstance(raw, str) and raw:
        for group in raw.split("$$$"):
            cnt = sum(1 for seg in group.split("#") if seg.strip())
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


def clean_name(name):
    name = str(name or "").replace("\x00", "")
    for _ in range(3):
        un = htmllib.unescape(name)
        if un == name:
            break
        name = un
    return name.strip()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--srcs", default="")
    ap.add_argument("--out", default=OUT)
    a = ap.parse_args()
    out_dir = a.out
    os.makedirs(out_dir, exist_ok=True)

    meta = json.load(open(PAGES_INDEX, encoding="utf-8"))
    tmap_doc = json.load(open(TYPE_MAP_PATH, encoding="utf-8"))
    cat_order = list(tmap_doc["order"])
    cat_meta = {c["key"]: c for c in tmap_doc["categories"]}
    cat_meta["other"] = {"key": "other", "name": "其他", "en": "OTHER", "subs": []}
    cat_order.append("other")
    sources_meta = meta.get("sources", {})
    srcs = [s.strip() for s in a.srcs.split(",") if s.strip()] if a.srcs else list(PRIORITY)

    # key -> [vid, name, year, cat, subKey, src, srcRank, episodes, srcMask]
    seen = {}
    raw_total = 0
    skipped = 0
    unknown_types = {}
    for src in srcs:
        if src not in sources_meta:
            print(f"skip {src}: not in pages index", flush=True)
            continue
        print(f"reading {src} ...", flush=True)
        for p in sources_meta[src].get("pages", []):
            local = os.path.join(DATA, "pages", p["file"])
            if not os.path.exists(local):
                print(f"  MISSING {p['file']}", flush=True)
                continue
            with open(local, encoding="utf-8") as f:
                doc = json.load(f)
            arr = doc.get("items") if isinstance(doc, dict) else doc
            if not isinstance(arr, list):
                continue
            for x in arr:
                if not isinstance(x, dict):
                    continue
                raw_total += 1
                name = clean_name(x.get("vod_name"))
                if not name:
                    skipped += 1
                    continue
                vid_raw = x.get("vod_id")
                if vid_raw is None or str(vid_raw).strip() == "":
                    skipped += 1
                    continue
                try:
                    vid = int(vid_raw)
                except (TypeError, ValueError):
                    vid = str(vid_raw)
                try:
                    tid = int(x.get("type_id") or 0)
                except (TypeError, ValueError):
                    tid = 0
                tname = str(x.get("type_name") or "").strip()
                cat, sub, mapped = type_rules.classify(src, tid, tname, x.get("vod_name"))
                if not cat:
                    skipped += 1
                    continue
                if not mapped:
                    unknown_types[(src, tid, tname)] = unknown_types.get((src, tid, tname), 0) + 1
                if cat not in cat_meta:
                    cat = "other"
                    sub = ""
                known_subs = {s["key"] for s in (cat_meta.get(cat, {}).get("subs") or [])}
                if sub and sub not in known_subs:
                    sub = ""
                year = str(x.get("vod_year") or "").strip()[:10]
                key = title_key(name) + "|" + year
                bit = 1 << PRIORITY.index(src) if src in PRIORITY else 0
                if key in seen:
                    seen[key][8] |= bit
                    continue
                rank = PRIORITY.index(src) if src in PRIORITY else 99
                seen[key] = [vid, name, year, cat, sub, src, rank, item_episodes(x), bit]

    print(f"raw={raw_total} kept={len(seen)} skipped={skipped}", flush=True)
    if unknown_types:
        print("unmapped types (classified via fallback):", flush=True)
        for (s, t, n), c in sorted(unknown_types.items(), key=lambda kv: -kv[1])[:60]:
            print(f"  {s} {t} {n or '-'} x{c}", flush=True)

    grouped = {k: [] for k in cat_order}
    for it in seen.values():
        grouped[it[3]].append(it)

    out_meta = {
        "v": 1,
        "updated": datetime.now(CST).strftime("%Y-%m-%dT%H:%M:%S+08:00"),
        "rawTotal": raw_total,
        "total": len(seen),
        "categories": [],
    }
    for key in cat_order:
        arr = grouped.get(key) or []
        if not arr:
            continue
        cm = cat_meta[key]
        sub_counts = {}
        for it in arr:
            sub_counts[it[4]] = sub_counts.get(it[4], 0) + 1
        subs = []
        for s in cm.get("subs", []):
            cnt = sub_counts.get(s["key"], 0)
            if cnt:
                subs.append({"key": s["key"], "name": s["name"], "count": cnt})
        sub_idx = {s["key"]: i for i, s in enumerate(subs)}
        present_srcs = [s for s in PRIORITY if any(it[8] & (1 << PRIORITY.index(s)) for it in arr)]
        src_idx = {s: i for i, s in enumerate(present_srcs)}

        def year_num(y):
            m = re.match(r"(\d{4})", y or "")
            return int(m.group(1)) if m else 0

        arr.sort(key=lambda it: (-year_num(it[2]), it[1]))
        items = []
        for vid, name, year, cat, sub, src, rank, episodes, src_mask in arr:
            items.append([vid, name, year, sub_idx.get(sub, -1), src_idx.get(src, 0), episodes, src_mask])
        doc = {
            "key": key, "name": cm.get("name") or key, "en": cm.get("en") or "",
            "sources": present_srcs, "subs": subs, "count": len(items), "items": items,
        }
        path = os.path.join(out_dir, f"{key}.json")
        with open(path, "w", encoding="utf-8") as f:
            json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
        size = os.path.getsize(path)
        out_meta["categories"].append({
            "key": key, "name": cm.get("name") or key, "en": cm.get("en") or "",
            "count": len(items), "file": f"{key}.json", "bytes": size,
            "subs": [[s["key"], s["name"], s["count"]] for s in subs],
        })
        print(f"  {key}: {len(items)} titles, {len(subs)} subs, {size/1048576:.2f} MB", flush=True)

    order_index = {"movie": 0, "tv": 1, "anime": 2, "variety": 3, "short": 4, "sports": 5, "doc": 6, "other": 7}
    out_meta["categories"].sort(key=lambda c: order_index.get(c["key"], 99))
    meta_path = os.path.join(out_dir, "index.json")
    with open(meta_path, "w", encoding="utf-8") as f:
        json.dump(out_meta, f, ensure_ascii=False, separators=(",", ":"))
    print(f"written {meta_path}: {out_meta['total']} titles / {out_meta['rawTotal']} raw", flush=True)


if __name__ == "__main__":
    main()
