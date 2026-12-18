#!/usr/bin/env python3
"""Crawl and build the full catalog for the BAOFENG line (bf), resumable.

Phase 1  data/pages/bf-raw/pgNNNN.json   one file per source page (resumable)
Phase 2  data/pages/bf/*.json            full catalog shards, streamed
         data/top-bf.json                newest 120 per type + totals
         data/latest-bf.json             newest 120 overall
         data/latest18-bf.json           newest 18 overall
         data/home-bf.json               newest 18 per home module

Usage:
  python3 scripts/build_bf.py            # crawl missing pages, then build
  python3 scripts/build_bf.py --build    # build from cached pages only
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
RAW = os.path.join(PAGES, "bf-raw")
OUT = os.path.join(PAGES, "bf")
PROXY = os.environ.get("BF_API", "https://apibfzy.com/api.php/provide/vod/at/xml/")
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36"
CAP = 24 * 1024 * 1024
CST = timezone(timedelta(hours=8))
STAMP = datetime.now(CST).strftime("%Y-%m-%dT%H:%M:%S+08:00")
PER_TYPE = 120

TYPE_CAT = {
    20: "movie", 21: "movie", 22: "movie", 23: "movie", 24: "movie",
    25: "movie", 26: "movie", 27: "movie", 28: "movie", 29: "movie",
    30: "tv", 31: "tv", 32: "tv", 33: "tv", 34: "tv", 35: "tv",
    36: "tv", 37: "tv", 38: "tv",
    45: "variety", 46: "variety", 47: "variety", 48: "variety", 49: "variety",
    39: "anime", 40: "anime", 41: "anime", 42: "anime", 43: "anime",
    44: "anime", 50: "anime", 68: "anime",
    58: "short", 59: "short", 60: "short", 61: "short", 62: "short",
    63: "short", 64: "short", 65: "short", 66: "short",
    53: "sports", 54: "sports", 55: "sports", 56: "sports", 57: "sports",
}
PARENT = {"movie": 0, "tv": 0, "variety": 0, "anime": 0, "short": 0, "doc": 0, "sports": 0}
BLOCK_IDS = {51, 52}
BLOCK_WORDS = re.compile(r"福利|擦边|擦邊|情色|成人|里番|写真|裸|約炮|约炮|色情|三级|三級|电影解说|解说", re.I)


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
    cat = TYPE_CAT.get(rtid, "")
    dds = node.findall("./dl/dd")
    return {
        "vod_id": vid,
        "vod_name": name,
        "vod_sub": "",
        "vod_pic": text(node, "pic"),
        "type_id": rtid,
        "type_id_1": PARENT.get(cat, 0),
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
    workers = int(os.environ.get("BF_WORKERS", "5"))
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
        pages_meta.append({"file": f"bf/{chunk_index:03d}.json", "page": chunk_index,
                           "count": chunk_count, "bytes": os.path.getsize(final)})
        print(f"bf/{chunk_index:03d}.json: {chunk_count} items, {os.path.getsize(final)/1048576:.1f} MB", flush=True)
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

    index_path = os.path.join(PAGES, "index.json")
    with open(index_path, encoding="utf-8") as f:
        idx = json.load(f)
    idx.setdefault("sources", {})["bf"] = {"pages": pages_meta}
    dump(index_path, idx)
    print(f"index updated: bf {len(pages_meta)} shards, {total} items", flush=True)

    dump(os.path.join(DATA, "latest-bf.json"),
         {"updated": STAMP, "source": "bf", "total": total, "count": len(latest), "items": latest})
    dump(os.path.join(DATA, "latest18-bf.json"),
         {"updated": STAMP, "total": total, "items": latest[:18]})
    dump(os.path.join(DATA, "top-bf.json"),
         {"updated": STAMP, "source": "bf", "top": PER_TYPE, "counts": counts, "items": groups})
    home_cats = {}
    for cat in ("movie", "tv", "variety", "anime", "short"):
        pool = [x for tid, arr in groups.items() if TYPE_CAT.get(int(tid)) == cat for x in arr]
        pool.sort(key=lambda x: str(x.get("vod_time") or ""), reverse=True)
        home_cats[cat] = pool[:18]
    dump(os.path.join(DATA, "home-bf.json"), {"updated": STAMP, "source": "bf", "cats": home_cats})
    print("counts:", json.dumps(counts, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    if "--build" not in sys.argv:
        crawl()
    build()