#!/usr/bin/env python3
"""Build the jl (juliang) detail buckets.

jl has no shard pack in the repo: its full library only exists behind the
upstream API. We therefore crawl it once at build time (ac=detail&ids=...),
which keeps the browser completely offline from that API.

Output matches build_detail_buckets.py: data/jl/dNNN.json  {"i":[[id,...]]}
"""
import json
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor

import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SEARCH_DIR = os.path.join(ROOT, "data", "catalog", "search")
API = "https://api.juliang.live/api/provide/vod/"
BUCKETS = 512
HEADERS = {"user-agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36"}
BATCH = 40


def bucket_of(vid):
    h = 2166136261
    for ch in str(vid):
        h ^= ord(ch)
        h = (h * 16777619) & 0xFFFFFFFF
    return h % BUCKETS


def jl_ids():
    out = []
    for name in sorted(os.listdir(SEARCH_DIR)):
        if not (name.startswith("c") and name.endswith(".json")):
            continue
        doc = json.load(open(os.path.join(SEARCH_DIR, name), encoding="utf-8"))
        for rec in doc.get("items") or []:
            if isinstance(rec, list) and len(rec) >= 5 and rec[4] == "jl":
                out.append(str(rec[0]))
    return out


def fetch(ids, cache_dir):
    os.makedirs(cache_dir, exist_ok=True)
    key = os.path.join(cache_dir, f"jl_{ids[0]}_{ids[-1]}.json")
    if os.path.exists(key):
        try:
            return json.load(open(key, encoding="utf-8"))
        except Exception:  # noqa: BLE001
            pass
    url = API + "?ac=detail&ids=" + ",".join(ids)
    for attempt in range(4):
        try:
            r = requests.get(url, headers=HEADERS, timeout=45)
            if r.status_code != 200:
                raise RuntimeError(f"HTTP {r.status_code}")
            doc = r.json()
            items = doc.get("list") or []
            with open(key, "w", encoding="utf-8") as f:
                json.dump(items, f, ensure_ascii=False, separators=(",", ":"))
            return items
        except Exception as e:  # noqa: BLE001
            if attempt == 3:
                print(f"FAIL {ids[0]}..{ids[-1]}: {e}", flush=True)
                return []
            time.sleep(2 + attempt * 3)


def main():
    out_dir = sys.argv[1] if len(sys.argv) > 1 else "/home/user/xiaoyao-detail"
    cache_dir = "/tmp/detail_jl_cache"
    os.makedirs(cache_dir, exist_ok=True)
    ids = jl_ids()
    print("jl ids", len(ids), flush=True)
    batches = [ids[i:i + BATCH] for i in range(0, len(ids), BATCH)]
    buckets = [dict() for _ in range(BUCKETS)]
    done = 0
    with ThreadPoolExecutor(max_workers=6) as ex:
        for items in ex.map(lambda b: fetch(b, cache_dir), batches):
            for x in items:
                if not isinstance(x, dict):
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
            done += 1
            if done % 50 == 0:
                print(f"batch {done}/{len(batches)}", flush=True)
    src_dir = os.path.join(out_dir, "data", "jl")
    os.makedirs(src_dir, exist_ok=True)
    total_bytes = 0
    for i, b in enumerate(buckets):
        path = os.path.join(src_dir, f"d{i:03d}.json")
        with open(path, "w", encoding="utf-8") as f:
            json.dump({"i": [[k] + v for k, v in b.items()]}, f, ensure_ascii=False, separators=(",", ":"))
        total_bytes += os.path.getsize(path)
    n = sum(len(b) for b in buckets)
    print(f"jl: {n} titles, {total_bytes/1e6:.1f} MB", flush=True)

    meta_path = os.path.join(out_dir, "meta.json")
    meta = {}
    if os.path.exists(meta_path):
        meta = json.load(open(meta_path, encoding="utf-8"))
    meta.setdefault("sources", {})["jl"] = {"items": n, "bytes": total_bytes}
    meta["total"] = sum(v.get("items", 0) for v in meta["sources"].values())
    json.dump(meta, open(meta_path, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))


if __name__ == "__main__":
    main()