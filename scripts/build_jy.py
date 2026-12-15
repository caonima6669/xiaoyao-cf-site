#!/usr/bin/env python3
"""Crawl and build the full catalog for the JINYING line (jy), resumable.

Layout (keeps the main repo small):
  - Full shards go to the dedicated shard repo `mujian-shard-04`, under
    `data/jy/`, and are deployed as the `xiaoyao-jy` Pages project.
  - The main repo only keeps the index entry (data/pages/index.json, base /shard/)
    plus the small first-screen files (top / latest / latest18 / home).

Phase 1  <shard-repo>/data/pages/jy-raw/pgNNNN.json  one file per source page (resumable)
Phase 2  <shard-repo>/data/jy/*.json                 full catalog shards, streamed
         <main>/data/pages/index.json                index entry (base /shard/)
         <main>/data/top-jy.json                     newest 120 per type + totals
         <main>/data/latest-jy.json                  newest 120 overall
         <main>/data/latest18-jy.json                newest 18 overall
         <main>/data/home-jy.json                    newest 18 per home module

Usage:
  python3 scripts/build_jy.py            # crawl missing pages, then build
  python3 scripts/build_jy.py --build   # build from cached pages only

Environment:
  SHARD_DIR=<path>   shard repo root (default: ../mujian-shard-04 relative to repo)
  JY_API=<url>       upstream XML API (overrides the default)
  JY_WORKERS=<n>     crawl concurrency (default 5)
"""
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
PAGES = os.path.join(DATA, "pages")
# Shard repo: large bodies live here, not in the main repo.
SHARD = os.environ.get("SHARD_DIR") or os.path.join(ROOT, "..", "mujian-shard-04")
SHARD_DATA = os.path.join(SHARD, "data")
RAW = os.path.join(SHARD_DATA, "pages", "jy-raw")
OUT = os.path.join(SHARD_DATA, "jy")
PROXY = os.environ.get(
    "JY_API",
    "https://jyzyapi.com/provide/vod/from/jinyingm3u8/at/xml/",
)
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
CAP = 24 * 1024 * 1024
CST = timezone(timedelta(hours=8))
STAMP = datetime.now(CST).strftime("%Y-%m-%dT%H:%M:%S+08:00")
PER_TYPE = 120

# upstream tid -> site category.
#   movie  8 伦理片 9 动作 10 爱情 11 喜剧 12 科幻 13 恐怖 14 剧情 15 战争
#   tv     3 欧美剧 4 香港剧 5 韩剧 6 日剧 7 马泰剧 20 内地剧 28 台湾剧
#   variety 36 大陆综艺 37 日韩综艺 38 港台综艺 39 欧美综艺
#   anime  23 动画片 24 中国动漫 25 日本动漫 26 欧美动漫 48 AI漫剧
#   short  40 古装仙侠 41 现代都市 42 穿越年代 43 言情总裁 44 重生民国
#          45 反转爽剧 46 脑洞悬疑
#   sports 29 体育赛事 32 足球 33 篮球 35 其他赛事
#   doc    16 记录片
TYPE_CAT = {
    2: "movie", 8: "movie",
    9: "movie", 10: "movie", 11: "movie", 12: "movie", 13: "movie",
    14: "movie", 15: "movie",
    3: "tv", 4: "tv", 5: "tv", 6: "tv", 7: "tv", 20: "tv", 28: "tv",
    36: "variety", 37: "variety", 38: "variety", 39: "variety",
    23: "anime", 24: "anime", 25: "anime", 26: "anime", 48: "anime",
    40: "short", 41: "short", 42: "short", 43: "short", 44: "short",
    45: "short", 46: "short",
    29: "sports", 32: "sports", 33: "sports", 34: "sports", 35: "sports",
    16: "doc",
}
PARENT = {"movie": 0, "tv": 0, "variety": 0, "anime": 0, "short": 0,
          "doc": 0, "sports": 0}
# Blocked tids: 31 预告片, 47 擦边短剧 (伦理片 tid 8 保留，不屏蔽).
BLOCK_IDS = {31, 47}
BLOCK_WORDS = re.compile(
    r"福利|擦边|擦邊|情色|成人|里番|写真|裸|約炮|约炮|色情|"
    r"三级|三級|电影解说|解说", re.I)


def get(url, timeout=90, retries=4):
    last = None
    for attempt in range(retries + 1):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            last = e
            if attempt < retries:
                time.sleep(1.5 + attempt * 2.5)
    raise last


def text(node, tag):
    el = node.find(tag)
    return (el.text or "").strip() if el is not None and el.text else ""


def convert(node):
    tid = text(node, "tid")
    try:
        vid = int(text(node, "id"))
        rtid = int(tid)
    except (TypeError, ValueError):
        return None
    name = text(node, "name")
    if not vid or not name or rtid in BLOCK_IDS or BLOCK_WORDS.search(text(node, "type")):
        return None
    dds = node.findall("./dl/dd")
    return {
        "vod_id": vid,
        "vod_name": name,
        "vod_sub": "",
        "vod_pic": text(node, "pic"),
        "type_id": rtid,
        "type_id_1": 0,
        "type_name": text(node, "type"),
        "vod_year": text(node, "year"),
        "vod_area": text(node, "area"),
        "vod_lang": text(node, "lang"),
        "vod_remarks": text(node, "note"),
        "vod_actor": text(node, "actor"),
        "vod_director": text(node, "director"),
        "vod_douban_score": text(node, "score"),
        "vod_hits": text(node, "hits"),
        "vod_time": text(node, "last"),
        "vod_play_from": "$$$".join((dd.get("flag") or "line").strip() for dd in dds),
        "vod_play_url": "$$$".join((dd.text or "").strip() for dd in dds),
    }


def fetch_page(pg):
    path = os.path.join(RAW, f"{pg:04d}.json")
    if os.path.exists(path) and os.path.getsize(path) > 100:
        return pg, "cached"
    url = PROXY + "?" + urllib.parse.urlencode({"ac": "videolist", "pg": pg, "pagesize": 100})
    root = ET.fromstring(get(url))
    batch = [x for n in root.findall(".//video") if (x := convert(n))]
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(batch, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)
    return pg, len(batch)


def crawl():
    os.makedirs(RAW, exist_ok=True)
    first = ET.fromstring(get(PROXY + "?ac=videolist&pg=1&pagesize=100"))
    lst = first.find("./list")
    pagecount = int((lst.get("pagecount") if lst is not None else 1) or 1)
    print(f"pages={pagecount}", flush=True)
    todo = [pg for pg in range(1, pagecount + 1)
            if not (os.path.exists(os.path.join(RAW, f"{pg:04d}.json"))
                    and os.path.getsize(os.path.join(RAW, f"{pg:04d}.json")) > 100)]
    print(f"missing={len(todo)}", flush=True)
    workers = int(os.environ.get("JY_WORKERS", "5"))
    done = pagecount - len(todo)
    fails = []
    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures = {pool.submit(fetch_page, pg): pg for pg in todo}
        for fut in as_completed(futures):
            pg = futures[fut]
            try:
                fut.result()
            except Exception as e:  # noqa: BLE001
                fails.append(pg)
                print(f"pg{pg} failed: {e}", flush=True)
            done += 1
            if done % 50 == 0 or done == pagecount:
                print(f"{done}/{pagecount} pages (fails={len(fails)})", flush=True)
    print(f"crawl done, fails={len(fails)}: {sorted(fails)[:20]}", flush=True)


def dump(path, obj):
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(path + ".tmp", path)


def build():
    raw_files = sorted(f for f in os.listdir(RAW) if f.endswith(".json"))
    print(f"raw pages: {len(raw_files)}", flush=True)
    os.makedirs(OUT, exist_ok=True)
    for old in os.listdir(OUT):
        if old.endswith(".json"):
            os.remove(os.path.join(OUT, old))

    seen = set()
    counts, groups = {}, {str(t): [] for t in TYPE_CAT}
    latest = []
    total = 0
    chunk_index, chunk_count, chunk_bytes = 1, 0, 0
    fh = open(os.path.join(OUT, f"{chunk_index:03d}.json.tmp"), "w", encoding="utf-8")
    fh.write('{"items":[')
    pages_meta = []

    def close_chunk():
        nonlocal fh, chunk_index, chunk_count, chunk_bytes
        fh.write("]}")
        fh.close()
        tmp = os.path.join(OUT, f"{chunk_index:03d}.json.tmp")
        final = os.path.join(OUT, f"{chunk_index:03d}.json")
        os.replace(tmp, final)
        pages_meta.append({"file": f"jy/{chunk_index:03d}.json", "page": chunk_index,
                           "count": chunk_count, "bytes": os.path.getsize(final),
                           "base": "/shard/"})
        print(f"jy/{chunk_index:03d}.json: {chunk_count} items, "
              f"{os.path.getsize(final)/1048576:.1f} MB", flush=True)
        chunk_index += 1
        chunk_count = 0
        chunk_bytes = 0

    for name in raw_files:
        with open(os.path.join(RAW, name), encoding="utf-8") as f:
            batch = json.load(f)
        for it in batch:
            it["type_id_1"] = 0
            vid = it["vod_id"]
            if vid in seen:
                continue
            seen.add(vid)
            total += 1
            body = json.dumps(it, ensure_ascii=False, separators=(",", ":"))
            size = len(body.encode()) + 1
            if chunk_bytes and chunk_bytes + size > CAP:
                close_chunk()
                fh = open(os.path.join(OUT, f"{chunk_index:03d}.json.tmp"), "w", encoding="utf-8")
                fh.write('{"items":[')
            if chunk_count:
                fh.write(",")
            fh.write(body)
            chunk_count += 1
            chunk_bytes += size

            tid = str(it["type_id"])
            counts[tid] = counts.get(tid, 0) + 1
            if len(groups.setdefault(tid, [])) < PER_TYPE:
                groups[tid].append(it)
            if len(latest) < 120:
                latest.append(it)
        del batch
    if chunk_count:
        close_chunk()
    else:
        fh.write("]}")
        fh.close()

    # Index entry lives in the main repo (small), bodies in the shard repo.
    index_path = os.path.join(PAGES, "index.json")
    with open(index_path, encoding="utf-8") as f:
        idx = json.load(f)
    idx.setdefault("sources", {})["jy"] = {"pages": pages_meta}
    dump(index_path, idx)
    print(f"index updated: jy {len(pages_meta)} shards, {total} items", flush=True)

    dump(os.path.join(DATA, "latest-jy.json"),
         {"updated": STAMP, "source": "jy", "total": total, "count": len(latest), "items": latest})
    dump(os.path.join(DATA, "latest18-jy.json"),
         {"updated": STAMP, "total": total, "items": latest[:18]})
    dump(os.path.join(DATA, "top-jy.json"),
         {"updated": STAMP, "source": "jy", "top": PER_TYPE, "counts": counts, "items": groups})
    home_cats = {}
    for cat in ("movie", "tv", "variety", "anime", "short"):
        pool = [x for tid, arr in groups.items() if TYPE_CAT.get(int(tid)) == cat for x in arr]
        pool.sort(key=lambda x: str(x.get("vod_time") or ""), reverse=True)
        home_cats[cat] = pool[:18]
    dump(os.path.join(DATA, "home-jy.json"), {"updated": STAMP, "source": "jy", "cats": home_cats})
    print("counts:", json.dumps(counts, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    if "--build" not in sys.argv:
        crawl()
    build()
