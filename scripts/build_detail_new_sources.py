#!/usr/bin/env python3
"""Build detail buckets for newly added sources directly from their shards.

Unlike build_detail_buckets.py (which only builds ids that appear as the
primary source in the search index), the detail page must be able to open ANY
item of bf/kc (they are picked from their own list index), so this script
buckets every item that has a play url.

Output (xiaoyao-detail repo):
  data/<src>/d000.json ... d511.json   {"i":[[id,name,pic,year,typeName,remarks,play_from,play_url], ...]}
  meta.json                            sources[<src>] / total updated

Usage: python3 scripts/build_detail_new_sources.py [--srcs bf,kc] [--out /home/user/xiaoyao-detail]
"""
import argparse
import json
import os
import sys
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import type_rules  # noqa: E402
DATA = os.path.join(ROOT, "data")
BUCKETS = 512
CST = timezone(timedelta(hours=8))


def bucket_of(vid):
    h = 2166136261
    for ch in str(vid):
        h ^= ord(ch)
        h = (h * 16777619) & 0xFFFFFFFF
    return h % BUCKETS


def write_json(path, obj):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


def build_src(src, out_dir):
    shard_dir = os.path.join(DATA, "pages", src)
    files = sorted(f for f in os.listdir(shard_dir) if f.endswith(".json"))
    buckets = [dict() for _ in range(BUCKETS)]
    n = 0
    for fn in files:
        with open(os.path.join(shard_dir, fn), encoding="utf-8") as f:
            items = (json.load(f) or {}).get("items") or []
        for x in items:
            if not isinstance(x, dict):
                continue
            if type_rules.is_commentary(src, x.get("type_id"), x.get("type_name"), x.get("vod_name")):
                continue
            vid = str(x.get("vod_id") or "")
            url = x.get("vod_play_url") or ""
            if not vid or not url:
                continue
            buckets[bucket_of(vid)][vid] = [
                x.get("vod_name") or "",
                x.get("vod_pic") or "",
                str(x.get("vod_year") or ""),
                x.get("type_name") or "",
                x.get("vod_remarks") or "",
                x.get("vod_play_from") or "",
                url,
            ]
            n += 1
    src_dir = os.path.join(out_dir, "data", src)
    os.makedirs(src_dir, exist_ok=True)
    total_bytes = 0
    for i, b in enumerate(buckets):
        doc = {"i": [[k] + v for k, v in b.items()]}
        p = os.path.join(src_dir, f"d{i:03d}.json")
        write_json(p, doc)
        total_bytes += os.path.getsize(p)
    print(f"[{src}] {n} titles, {total_bytes/1e6:.1f} MB in {len(files)} shards", flush=True)
    return n, total_bytes


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--srcs", default="bf,kc,mg,zy,jl,mj,yh,wj,uk,gs")
    ap.add_argument("--out", default="/home/user/xiaoyao-detail")
    a = ap.parse_args()
    meta_path = os.path.join(a.out, "meta.json")
    meta = json.load(open(meta_path, encoding="utf-8")) if os.path.exists(meta_path) else {"v": 1, "buckets": BUCKETS, "sources": {}}
    for src in [x.strip() for x in a.srcs.split(",") if x.strip()]:
        if not os.path.isdir(os.path.join(DATA, "pages", src)):
            print(f"skip {src}: no shards")
            continue
        n, b = build_src(src, a.out)
        meta.setdefault("sources", {})[src] = {"items": n, "bytes": b}
    meta["total"] = sum(int(v.get("items") or 0) for v in (meta.get("sources") or {}).values())
    meta["updated"] = datetime.now(CST).isoformat(timespec="seconds")
    meta["buckets"] = BUCKETS
    write_json(meta_path, meta)
    print("meta updated: total", meta["total"], "sources", {k: v.get("items") for k, v in meta["sources"].items()})


if __name__ == "__main__":
    main()