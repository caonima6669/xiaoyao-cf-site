#!/usr/bin/env python3
"""Build the JULIANG (jl) line data from an offline pack or the live API.

Input: an unpacked juliang pack directory (items-*.jsonl.gz + categories.json)
       or a single JSONL(.gz) file, e.g.
         python3 scripts/build_jl.py --pack /tmp/juliang/juliang-20261116T1043Z

Outputs (main repo):
  data/top-jl.json             newest 120 per type + real totals
  data/latest-jl.json          newest 120 overall
  data/latest18-jl.json        newest 18 overall
  data/home-jl.json            newest 18 per home module
  data/catalog/*.json          merged into the server-side search catalog
  data/catalog/search/*.json   rebuilt by build_catalog_search.build_search_index

Filter policy (per product owner):
  - keep 伦理片 (tid 190)
  - drop 体育赛事 (601-605), 影视解说 (121), 预告片 (122),
    写真热舞 (191), 擦边短剧 (590)
  - drop names/types matching the shared BLOCK_WORDS (解说 / 预告 / 擦边 ...)

vod_id is kept as a decimal string in generated JSON: juliang ids are 18-digit
(> 2^53), a JS number would lose precision and break detail lookups.
"""
import argparse
import glob
import gzip
import heapq
import html as htmllib
import json
import os
import re
import sys
import time
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
CATALOG_DIR = os.path.join(DATA, "catalog")
CST = timezone(timedelta(hours=8))
STAMP = datetime.now(CST).strftime("%Y-%m-%dT%H:%M:%S+08:00")
PER_TYPE = 120
LATEST = 120
HOME_N = 18
BIG_ID = 9007199254740991
DIRECT_HOST_ALIAS = {"jimaoys94.com": "jimaoys88.com"}  # 94 已被上游拒绝，镜像内容一致

# tid -> (site cat, site sub) ; subs must exist in scripts/catalog_type_map.json
TYPE_MAP = {
    101: ("movie", "action"), 102: ("movie", "comedy"), 103: ("movie", "romance"),
    104: ("movie", "scifi"), 105: ("movie", "horror"), 106: ("movie", "drama"),
    107: ("movie", ""), 108: ("movie", ""), 109: ("movie", ""), 110: ("movie", ""),
    112: ("movie", "war"), 113: ("movie", ""), 114: ("movie", ""),
    115: ("movie", "docfilm"), 116: ("movie", "animation"), 117: ("movie", ""),
    118: ("movie", ""), 119: ("movie", ""), 120: ("movie", ""),
    190: ("movie", "ethic"), 192: ("movie", ""), 199: ("movie", ""),
    201: ("tv", "mainland"), 202: ("tv", "hktw"), 203: ("tv", "hktw"),
    204: ("tv", "jpk"), 205: ("tv", "jpk"), 206: ("tv", "western"),
    207: ("tv", "thai"), 208: ("tv", ""), 299: ("tv", ""),
    301: ("anime", "domestic"), 302: ("anime", "jpk"), 303: ("anime", "western"),
    304: ("anime", "jpk"), 305: ("anime", ""), 306: ("anime", ""),
    307: ("anime", "ai"), 399: ("anime", ""), 701: ("anime", "ai"),
    401: ("variety", "mainland"), 402: ("variety", "hktw"), 403: ("variety", "hktw"),
    404: ("variety", "jpk"), 405: ("variety", "jpk"), 406: ("variety", "western"),
    407: ("variety", ""), 499: ("variety", ""),
    501: ("short", ""), 502: ("short", ""), 503: ("short", ""),
    504: ("short", ""), 505: ("short", ""), 506: ("short", ""), 599: ("short", ""),
}
DROP_TIDS = {121, 122, 191, 590, 601, 602, 603, 604, 605}
BLOCK_WORDS = re.compile(
    r"福利|擦边|擦邊|里番|写真|約炮|约炮|色情|电影解说|解说|预告", re.I)


def parent_tid(tid):
    if tid >= 700:
        return 7
    return tid // 100


def fix_urls(s):
    if not s or "jimaoys" not in s:
        return s
    for bad, good in DIRECT_HOST_ALIAS.items():
        s = s.replace("://" + bad, "://" + good)
    return s


def cut_episodes(raw, limit=20000):
    """Truncate a m3u8 episode list on an episode boundary (never mid URL)."""
    if len(raw) <= limit:
        return raw
    cut = raw[:limit].rfind("#")
    return raw[:cut] if cut > 0 else ""


def convert(d):
    try:
        tid = int(d.get("type_id") or 0)
    except (TypeError, ValueError):
        return None
    if tid in DROP_TIDS or tid not in TYPE_MAP:
        return None
    name = str(d.get("vod_name") or "").replace("\x00", "").strip()
    for _ in range(3):
        un = htmllib.unescape(name)
        if un == name:
            break
        name = un
    if not name:
        return None
    type_name = str(d.get("type_name") or "").strip()
    if BLOCK_WORDS.search(type_name + " " + name):
        return None
    rid = str(d.get("resource_id") or "")
    vid = rid.split(":")[-1] if ":" in rid else str(d.get("vod_id") or "")
    if not vid.isdigit():
        return None
    play_from = str(d.get("vod_play_from") or "")
    play_url = str(d.get("vod_play_url") or "")
    if "$$$" in play_url:
        play_url = play_url.split("$$$", 1)[0]
        play_from = play_from.split("$$$", 1)[0] or "jlm3u8"
    play_url = fix_urls(play_url)
    t = d.get("vod_time")
    if isinstance(t, (int, float)) or (isinstance(t, str) and t.isdigit()):
        try:
            vt = datetime.fromtimestamp(int(t), CST).strftime("%Y-%m-%d %H:%M:%S")
        except (ValueError, OSError, OverflowError):
            vt = ""
    else:
        vt = str(t or "")[:40]
    score = str(d.get("vod_douban_score") or "")
    if score in ("0", "0.0", "0.00"):
        score = ""
    return {
        "vod_id": vid,
        "vod_name": name[:120],
        "vod_sub": htmllib.unescape(str(d.get("vod_sub") or ""))[:120],
        "vod_pic": fix_urls(str(d.get("vod_pic") or "")[:500]),
        "type_id": tid,
        "type_id_1": parent_tid(tid),
        "type_name": type_name[:60],
        "vod_year": str(d.get("vod_year") or "")[:12],
        "vod_area": str(d.get("vod_area") or "")[:40],
        "vod_lang": str(d.get("vod_lang") or "")[:30],
        "vod_remarks": htmllib.unescape(str(d.get("vod_remarks") or ""))[:120],
        "vod_actor": htmllib.unescape(str(d.get("vod_actor") or ""))[:600],
        "vod_director": htmllib.unescape(str(d.get("vod_director") or ""))[:300],
        "vod_douban_score": score[:12],
        "vod_hits": "",
        "vod_time": vt,
        "vod_play_from": play_from[:20000],
        "vod_play_url": cut_episodes(play_url[:40000]),
    }


def title_key(name):
    t = re.sub(r"\s+", "", name or "")
    t = re.sub(r"[《》【】\[\]（）()·•.,，。:：!！?？'\"“”‘’\-_/\\|]", "", t)
    return t.lower()


def episodes_of(it, raw_item=None):
    raw = it.get("vod_play_url") or ""
    best = 0
    for group in raw.split("$$$"):
        cnt = sum(1 for seg in group.split("#") if seg.strip())
        best = max(best, cnt)
    if best <= 0:
        rem = str(it.get("vod_remarks") or "")
        m = re.search(r"(?:更新至|更新到|全|共)\s*第?\s*(\d+)\s*集?", rem)
        if m:
            best = int(m.group(1))
    return best


def year_num(y):
    m = re.match(r"(\d{4})", str(y or ""))
    return int(m.group(1)) if m else 0


class CatalogMerger:
    def __init__(self):
        with open(os.path.join(CATALOG_DIR, "index.json"), encoding="utf-8") as f:
            self.meta = json.load(f)
        self.docs = {}
        self.lookup = {}
        self.touched = set()
        cat_meta = {c.get("key"): c for c in self.meta.get("categories") or []}
        keys = list((cat_meta or {}).keys()) or ["movie", "tv", "anime", "variety", "short", "sports", "doc", "other"]
        for key in keys:
            path = os.path.join(CATALOG_DIR, f"{key}.json")
            if not os.path.exists(path):
                continue
            with open(path, encoding="utf-8") as f:
                doc = json.load(f)
            self.docs[key] = doc
            self.lookup[key] = {}
            for idx, row in enumerate(doc.get("items") or []):
                self.lookup[key][title_key(row[1]) + "|" + str(row[2] or "")] = idx
        self.added = 0
        self.merged = 0

    def add(self, it, src_bit=1 << 8):
        tid = int(it["type_id"])
        cat, subkey = TYPE_MAP.get(tid, ("", ""))
        if cat not in self.docs:
            return
        doc = self.docs[cat]
        key = title_key(it["vod_name"]) + "|" + str(it.get("vod_year") or "")
        try:
            vid = int(it["vod_id"])
        except (TypeError, ValueError):
            return
        subs = doc.get("subs") or []
        sub_idx = -1
        if subkey:
            for i, s in enumerate(subs):
                if s.get("key") == subkey:
                    sub_idx = i
                    break
        ep = episodes_of(it)
        old_idx = self.lookup[cat].get(key)
        if old_idx is not None:
            old = doc["items"][old_idx]
            while len(old) < 7:
                old.append(0)
            old_mask = int(old[6]) if old[6] else 0
            if not (old_mask & src_bit):
                old[6] = old_mask | src_bit
                self.touched.add(cat)
                self.merged += 1
            if ep and not old[5]:
                old[5] = ep
            return
        srcs = doc.setdefault("sources", [])
        if "jl" not in srcs:
            srcs.append("jl")
        src_idx = srcs.index("jl")
        doc.setdefault("items", []).append([vid, it["vod_name"], str(it.get("vod_year") or ""),
                                             sub_idx, src_idx, ep, src_bit])
        self.lookup[cat][key] = len(doc["items"]) - 1
        self.touched.add(cat)
        self.added += 1

    def finish(self):
        cat_meta = {c.get("key"): c for c in self.meta.get("categories") or []}
        for cat in self.touched:
            doc = self.docs[cat]
            items = doc.get("items") or []
            items.sort(key=lambda r: (-year_num(r[2]), str(r[1] or "")))
            subs = doc.get("subs") or []
            counts = [0] * len(subs)
            for row in items:
                si = row[3] if len(row) > 3 else -1
                if isinstance(si, int) and 0 <= si < len(counts):
                    counts[si] += 1
            for i, sub in enumerate(subs):
                sub["count"] = counts[i]
            doc["count"] = len(items)
            path = os.path.join(CATALOG_DIR, f"{cat}.json")
            with open(path + ".tmp", "w", encoding="utf-8") as f:
                json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
            os.replace(path + ".tmp", path)
            cm = cat_meta.get(cat)
            if cm is not None:
                cm["count"] = len(items)
                cm["bytes"] = os.path.getsize(path)
                cm["subs"] = [[s.get("key"), s.get("name"), s.get("count", 0)] for s in subs]
        self.meta["updated"] = STAMP
        self.meta["total"] = sum(int(c.get("count") or 0) for c in (self.meta.get("categories") or []))
        self.meta["rawTotal"] = int(self.meta.get("rawTotal") or 0)
        with open(os.path.join(CATALOG_DIR, "index.json.tmp"), "w", encoding="utf-8") as f:
            json.dump(self.meta, f, ensure_ascii=False, separators=(",", ":"))
        os.replace(os.path.join(CATALOG_DIR, "index.json.tmp"), os.path.join(CATALOG_DIR, "index.json"))
        print(f"catalog: +{self.added} new rows, {self.merged} rows tagged jl, touched={sorted(self.touched)}", flush=True)
        sys.path.insert(0, os.path.join(ROOT, "scripts"))
        from build_catalog_search import build_search_index
        build_search_index(CATALOG_DIR)


def dump(path, obj):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


def read_items(pack):
    files = sorted(glob.glob(os.path.join(pack, "items-*.jsonl.gz"))) or sorted(glob.glob(os.path.join(pack, "*.jsonl.gz")))
    if not files and os.path.isfile(pack):
        files = [pack]
    for path in files:
        opener = gzip.open if path.endswith(".gz") else open
        with opener(path, "rt", encoding="utf-8") as f:
            for line in f:
                if line.strip():
                    try:
                        yield json.loads(line)
                    except ValueError:
                        continue


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pack", required=True, help="unpacked juliang dir with items-*.jsonl.gz")
    ap.add_argument("--no-catalog", action="store_true")
    args = ap.parse_args()

    counts = {}
    heaps = {}        # tid -> min-heap of (vod_time, seq, item)
    latest = []       # min-heap (vod_time, seq, item)
    catalog = None if args.no_catalog else CatalogMerger()
    seq = 0
    total = 0
    kept = 0
    t0 = time.time()
    for raw in read_items(args.pack):
        total += 1
        it = convert(raw)
        if not it:
            continue
        kept += 1
        tid = it["type_id"]
        counts[tid] = counts.get(tid, 0) + 1
        seq += 1
        key = str(it["vod_time"] or "")
        h = heaps.setdefault(tid, [])
        if len(h) < PER_TYPE:
            heapq.heappush(h, (key, seq, it))
        elif key > h[0][0]:
            heapq.heapreplace(h, (key, seq, it))
        if len(latest) < LATEST:
            heapq.heappush(latest, (key, seq, it))
        elif key > latest[0][0]:
            heapq.heapreplace(latest, (key, seq, it))
        if catalog is not None:
            catalog.add(it)
        if kept % 50000 == 0:
            print(f"  ... {kept}/{total} kept, {time.time()-t0:.0f}s", flush=True)

    print(f"pack: total={total} kept={kept} dropped={total-kept} types={len(counts)} in {time.time()-t0:.0f}s", flush=True)
    groups = {}
    for tid, h in sorted(heaps.items()):
        arr = sorted(h, key=lambda x: (x[0], x[1]), reverse=True)
        groups[str(tid)] = [x[2] for x in arr]
    latest_items = [x[2] for x in sorted(latest, key=lambda x: (x[0], x[1]), reverse=True)]

    dump(os.path.join(DATA, "top-jl.json"),
         {"updated": STAMP, "source": "jl", "top": PER_TYPE,
          "counts": {str(k): v for k, v in counts.items()},
          "items": groups})
    dump(os.path.join(DATA, "latest-jl.json"),
         {"updated": STAMP, "source": "jl", "total": kept, "count": len(latest_items),
          "items": latest_items})
    dump(os.path.join(DATA, "latest18-jl.json"),
         {"updated": STAMP, "total": kept, "items": latest_items[:18]})
    home = {}
    for cat in ("movie", "tv", "variety", "anime", "short", "doc"):
        pool = []
        for tid_s, arr in groups.items():
            if TYPE_MAP.get(int(tid_s), ("", ""))[0] == cat:
                pool.extend(arr)
        pool.sort(key=lambda x: str(x.get("vod_time") or ""), reverse=True)
        home[cat] = pool[:HOME_N]
    dump(os.path.join(DATA, "home-jl.json"),
         {"updated": STAMP, "source": "jl", "cats": home})
    print("top-jl.json", os.path.getsize(os.path.join(DATA, "top-jl.json")) // 1024, "KiB")
    print("counts total", sum(counts.values()))

    if catalog is not None:
        catalog.finish()


if __name__ == "__main__":
    main()