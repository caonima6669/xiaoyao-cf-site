#!/usr/bin/env python3
"""Build the static "play-url" buckets used by the detail page.

Search already runs on a local gram index (scripts/build_catalog_search.py).
This script solves the other half: the detail page needs the real play url,
which is far too large to ship as one file (~380k titles).

Idea is the same as the gram index: one bucket per hash of the id, so the
browser pulls a single ~150 KB file per title instead of the whole library.

Output (xiaoyao-detail repo):
  data/<src>/d00.json ... d<BUCKETS-1>.json   {"i":[[id, pic, from, url], ...]}
  meta.json                                   bucket count / counts / updated
"""
import json
import os
import sys
import time
import argparse
from datetime import datetime, timedelta, timezone

import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGES_INDEX = os.path.join(ROOT, "data", "pages", "index.json")
SEARCH_DIR = os.path.join(ROOT, "data", "catalog", "search")
RAW_REPOS = {
    "jy": "mujian-shard-04",
}
HEADERS = {"user-agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36"}
BUCKETS = 512


def bucket_of(vid):
    h = 2166136261
    for ch in str(vid):
        h ^= ord(ch)
        h = (h * 16777619) & 0xFFFFFFFF
    return h % BUCKETS


def wanted_by_source():
    """(src, id) that the search index can actually return."""
    out = {}
    for name in sorted(os.listdir(SEARCH_DIR)):
        if not (name.startswith("c") and name.endswith(".json")):
            continue
        doc = json.load(open(os.path.join(SEARCH_DIR, name), encoding="utf-8"))
        for rec in doc.get("items") or []:
            if not isinstance(rec, list) or len(rec) < 5:
                continue
            out.setdefault(str(rec[4]), set()).add(str(rec[0]))
    return out


def shard_urls(src, file):
    yield f"https://xiaoyao-{src}.pages.dev/data/{file}"
    repo = RAW_REPOS.get(src)
    if repo:
        yield f"https://raw.githubusercontent.com/caonima6669/{repo}/main/data/{file}"


def fetch_shard(src, file, cache_dir, timeout=180):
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


def build(out_dir, cache_dir, only=None, fresh=False):
    want = wanted_by_source()
    pages_index = json.load(open(PAGES_INDEX, encoding="utf-8"))["sources"]
    os.makedirs(cache_dir, exist_ok=True)
    if fresh and os.path.isdir(out_dir):
        for root, _dirs, files in os.walk(out_dir):
            for f in files:
                if f.endswith(".json") and f not in ("meta.json",):
                    os.remove(os.path.join(root, f))

    meta = {"v": 1, "buckets": BUCKETS, "updated": None, "total": 0, "sources": {}}
    for src in want:
        if only and src not in only:
            continue
        if src not in pages_index:
            print(f"skip {src}: no shard pages")
            continue
        buckets = [dict() for _ in range(BUCKETS)]
        seen = 0
        for p in pages_index[src]["pages"]:
            doc = fetch_shard(src, p["file"], cache_dir)
            arr = doc.get("items") if isinstance(doc, dict) else doc
            for x in arr or []:
                if not isinstance(x, dict):
                    continue
                vid = str(x.get("vod_id") or "")
                if vid not in want[src]:
                    continue
                url = x.get("vod_play_url") or ""
                if not url:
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
                seen += 1
            print(f"  {src} {p['file']} ok", flush=True)

        src_dir = os.path.join(out_dir, "data", src)
        os.makedirs(src_dir, exist_ok=True)
        total_bytes = 0
        for i, b in enumerate(buckets):
            doc = {"i": [[k] + v for k, v in b.items()]}
            path = os.path.join(src_dir, f"d{i:03d}.json")
            with open(path, "w", encoding="utf-8") as f:
                json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
            total_bytes += os.path.getsize(path)
        meta["sources"][src] = {"items": seen, "bytes": total_bytes}
        meta["total"] += seen
        print(f"{src}: {seen} titles, {total_bytes/1e6:.1f} MB", flush=True)

    meta["updated"] = datetime.now(timezone(timedelta(hours=8))).isoformat(timespec="seconds")
    with open(os.path.join(out_dir, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, separators=(",", ":"))
    print(f"TOTAL {meta['total']} titles, {sum(v['bytes'] for v in meta['sources'].values())/1e6:.1f} MB")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="/home/user/xiaoyao-detail")
    ap.add_argument("--cache", default="/tmp/detail_shard_cache")
    ap.add_argument("--only", default="")
    ap.add_argument("--fresh", action="store_true")
    a = ap.parse_args()
    build(a.out, a.cache, only=set(filter(None, a.only.split(","))) or None, fresh=a.fresh)