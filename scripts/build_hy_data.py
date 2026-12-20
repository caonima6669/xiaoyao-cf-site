#!/usr/bin/env python3
"""Build the first-screen data files for the new Huya line (hy).

The Huya API is a standard maccms XML feed. It is used for the home page,
the "latest" rail and the first six library pages. Deep library pages stay
on the existing shard system, so this build only keeps 120 titles per type.
"""
import json
import os
import re
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
API = "https://www.huyaapi.com/api.php/provide/vod/from/hym3u8/at/xml/"
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
CST = timezone(timedelta(hours=8))
STAMP = datetime.now(CST).strftime("%Y-%m-%dT%H:%M:%S+08:00")
PER_TYPE = 120

TYPE_CAT = {
    3: "tv", 4: "tv", 5: "tv", 6: "tv", 7: "tv", 20: "tv", 28: "tv",
    9: "movie", 10: "movie", 11: "movie", 12: "movie", 13: "movie",
    14: "movie", 15: "movie", 16: "movie", 23: "movie", 31: "movie",
    38: "variety", 39: "variety", 40: "variety", 41: "variety",
    24: "anime", 25: "anime", 26: "anime", 50: "anime",
    42: "short", 43: "short", 44: "short", 45: "short",
    46: "short", 47: "short", 48: "short",
    29: "sports", 32: "sports", 33: "sports", 35: "sports",
}
PARENT = {"movie": 1, "tv": 2, "variety": 3, "anime": 4, "doc": 1,
          "short": 6, "sports": 0}
BLOCK_IDS = {49}
BLOCK_WORDS = re.compile(r"福利|擦边|擦邊|情色|成人|里番|写真|裸|約炮|约炮|色情|三级|三級|电影解说|影视解说|解说|解說", re.I)


def get(url, timeout=35, retries=2):
    last = None
    for attempt in range(retries + 1):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            last = e
            if attempt < retries:
                time.sleep(1 + attempt * 2)
    raise last


def text(node, tag):
    el = node.find(tag)
    return (el.text or "").strip() if el is not None and el.text else ""


def convert(node, tid):
    dds = node.findall("./dl/dd")
    raw = {
        "vod_id": text(node, "id"),
        "vod_name": text(node, "name"),
        "vod_sub": "",
        "vod_pic": text(node, "pic"),
        "type_id": text(node, "tid") or str(tid),
        "type_id_1": str(PARENT.get(TYPE_CAT.get(tid, ""), 0)),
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
    try:
        vid = int(raw["vod_id"])
        rtid = int(raw["type_id"])
    except (TypeError, ValueError):
        return None
    if not vid or not raw["vod_name"] or rtid in BLOCK_IDS or BLOCK_WORDS.search(raw["type_name"]):
        return None
    raw["vod_id"] = vid
    raw["type_id"] = rtid
    raw["type_id_1"] = int(raw["type_id_1"] or 0)
    return raw


def fetch_page(tid, pg):
    url = API + "?" + urllib.parse.urlencode({"ac": "videolist", "t": tid, "pg": pg, "pagesize": 100})
    root = ET.fromstring(get(url))
    lst = root.find("./list")
    total = int((lst.get("recordcount") if lst is not None else 0) or 0)
    return [convert(n, tid) for n in root.findall(".//video")], total


def main():
    # Discover the type list from the public feed, not from a guessed map.
    type_names = {}
    for pg in range(1, 31):
        url = API + "?" + urllib.parse.urlencode({"ac": "videolist", "pg": pg, "pagesize": 100})
        root = ET.fromstring(get(url))
        for node in root.findall(".//video"):
            tid = text(node, "tid")
            typ = text(node, "type")
            if tid and typ:
                type_names[int(tid)] = typ
        if len(type_names) >= 38:
            break

    groups = {}
    counts = {}
    for tid in sorted(type_names):
        cat = TYPE_CAT.get(tid, "")
        if not cat or tid in BLOCK_IDS:
            continue
        items = []
        total = 0
        for pg in (1, 2):
            batch, total = fetch_page(tid, pg)
            items.extend([x for x in batch if x])
            if len(items) >= PER_TYPE or len(batch) < 100:
                break
        items = items[:PER_TYPE]
        groups[str(tid)] = items
        counts[str(tid)] = total
        print(f"{tid} {type_names[tid]} -> {cat}: {len(items)} / {total}")

    all_items = []
    seen = set()
    for group in groups.values():
        for item in group:
            if item["vod_id"] not in seen:
                seen.add(item["vod_id"])
                all_items.append(item)
    all_items.sort(key=lambda x: str(x.get("vod_time") or ""), reverse=True)

    total_all = sum(counts.values())
    top = {
        "updated": STAMP,
        "source": "hy",
        "top": PER_TYPE,
        "counts": counts,
        "items": groups,
    }
    for name, obj in {
        "top-hy.json": top,
        "latest18-hy.json": {"updated": STAMP, "total": total_all, "items": all_items[:18]},
    }.items():
        path = os.path.join(DATA, name)
        with open(path + ".tmp", "w", encoding="utf-8") as f:
            json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
        os.replace(path + ".tmp", path)
        print(name, os.path.getsize(path) // 1024, "KiB")

    home_cats = {}
    for cat in ("movie", "tv", "variety", "anime", "short"):
        arr = [x for x in all_items if TYPE_CAT.get(x["type_id"]) == cat]
        home_cats[cat] = arr[:18]
    path = os.path.join(DATA, "home-hy.json")
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        json.dump({"updated": STAMP, "source": "hy", "cats": home_cats}, f,
                  ensure_ascii=False, separators=(",", ":"))
    os.replace(path + ".tmp", path)
    print("home-hy.json", os.path.getsize(path) // 1024, "KiB")


if __name__ == "__main__":
    main()
