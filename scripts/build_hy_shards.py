#!/usr/bin/env python3
"""Build full-catalog shards for the Huya line.

CF Pages allows files below 25 MiB and up to 20k files, so the shards include
the full play list. Deep library pages and deep detail pages work entirely
from static data; the /hy proxy is only needed for search.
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

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
PAGES = os.path.join(DATA, "pages")
OUT = os.path.join(PAGES, "hy")
API = "https://www.huyaapi.com/api.php/provide/vod/from/hym3u8/at/xml/"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36"
CAP = 24 * 1024 * 1024

TYPE_CAT = {
    3: "tv", 4: "tv", 5: "tv", 6: "tv", 7: "tv", 20: "tv", 28: "tv",
    9: "movie", 10: "movie", 11: "movie", 12: "movie", 13: "movie",
    14: "movie", 15: "movie", 16: "movie", 23: "movie", 31: "movie",
    38: "variety", 39: "variety", 40: "variety", 41: "variety",
    24: "anime", 25: "anime", 26: "anime", 50: "anime",
    42: "short", 43: "short", 44: "short", 45: "short", 46: "short",
    47: "short", 48: "short",
    29: "sports", 32: "sports", 33: "sports", 35: "sports",
}
PARENT = {"movie": 1, "tv": 2, "variety": 3, "anime": 4, "short": 6, "sports": 0}
BLOCK_IDS = {8, 49}
BLOCK_WORDS = re.compile(r"福利|倫理|伦理|擦边|擦邊|情色|成人|里番|写真|裸|約炮|约炮|色情|三级|三級", re.I)


def get(url, timeout=40, retries=3):
    last = None
    for attempt in range(retries + 1):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            last = e
            if attempt < retries:
                time.sleep(0.8 + attempt * 1.5)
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


def fetch(pg):
    url = API + "?" + urllib.parse.urlencode({"ac": "videolist", "pg": pg, "pagesize": 100})
    root = ET.fromstring(get(url))
    lst = root.find("./list")
    return pg, [x for n in root.findall(".//video") if (x := convert(n))]


def main():
    first = ET.fromstring(get(API + "?ac=videolist&pg=1&pagesize=100"))
    lst = first.find("./list")
    pagecount = int((lst.get("pagecount") if lst is not None else 1) or 1)
    print(f"pages={pagecount}", flush=True)

    items = []
    seen = set()
    workers = 8
    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures = [pool.submit(fetch, pg) for pg in range(1, pagecount + 1)]
        done = 0
        for fut in as_completed(futures):
            pg, batch = fut.result()
            for it in batch:
                if it["vod_id"] in seen:
                    continue
                seen.add(it["vod_id"])
                items.append(it)
            done += 1
            if done % 100 == 0 or done == pagecount:
                print(f"{done}/{pagecount} pages, {len(items)} items", flush=True)

    items.sort(key=lambda x: (int(x.get("vod_year") or 0), str(x.get("vod_time") or "")), reverse=True)
    os.makedirs(OUT, exist_ok=True)
    chunks, cur, size = [], [], 0
    for it in items:
        b = len(json.dumps(it, ensure_ascii=False, separators=(",", ":")).encode()) + 1
        if cur and size + b > CAP:
            chunks.append(cur); cur = []; size = 0
        cur.append(it); size += b
    if cur:
        chunks.append(cur)

    pages = []
    for i, chunk in enumerate(chunks, 1):
        name = f"{i:03d}.json"
        path = os.path.join(OUT, name)
        with open(path + ".tmp", "w", encoding="utf-8") as f:
            json.dump({"items": chunk}, f, ensure_ascii=False, separators=(",", ":"))
        os.replace(path + ".tmp", path)
        size_mb = os.path.getsize(path) / 1048576
        pages.append({"file": f"hy/{name}", "page": i, "count": len(chunk), "bytes": os.path.getsize(path)})
        print(f"hy/{name}: {len(chunk)} items, {size_mb:.1f} MB", flush=True)

    index_path = os.path.join(PAGES, "index.json")
    with open(index_path, encoding="utf-8") as f:
        idx = json.load(f)
    idx.setdefault("sources", {})["hy"] = {"pages": pages}
    with open(index_path + ".tmp", "w", encoding="utf-8") as f:
        json.dump(idx, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(index_path + ".tmp", index_path)
    print(f"index updated: hy {len(pages)} shards, {len(items)} items", flush=True)


if __name__ == "__main__":
    main()
