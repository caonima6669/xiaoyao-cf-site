#!/usr/bin/env python3
"""Backfill 伦理片 (ethic) titles for sources whose crawler used to block them.

After the ethic category is unblocked (2026-12-19), this one-off script pulls
every page of the ethic type from each source's upstream API (raw pages are
cached for resumability) and merges the titles into:

  data/top-<src>.json                 counts + items[<ethic tid>] (newest 120)
  data/catalog/movie.json             catalog rows (sub = ethic)
  data/catalog/index.json             counts / bytes / updated
  data/topcat/counts.json             movie / movie-ethic / all totals
  <detail repo>/data/<src>/dNNN.json  detail bucket rows (play urls)
  <detail repo>/meta.json             counts / bytes / updated

Topcat files and the search index are rebuilt afterwards by their own scripts:
  python3 scripts/split_top_categories.py
  python3 scripts/build_catalog_search.py

Usage:
  python3 scripts/backfill_ethic.py --src lz,ff,hy,bd,hh,sub,yy
"""
import argparse
import html as htmllib
import json
import os
import re
import sys
import threading
import time
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone

import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
DETAIL_DIR = os.environ.get("DETAIL_DIR") or "/home/user/xiaoyao-detail"
CST = timezone(timedelta(hours=8))
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
PER_TYPE = 120
BUCKETS = 512

# source -> (kind, api, ethic tid, type_id_1 for movie)
SRC = {
    "lz": ("json", "https://lzzyapi.com/api.php/provide/vod/from/lzm3u8/at/json/", 34, 1),
    "ff": ("json", "http://ffzy.tv/api.php/provide/vod/from/ffm3u8/at/json/", 34, 1),
    "yy": ("xml", "https://api.yyzy-tv.vip/inc/ldg_api.php", 61, 0),
    "hy": ("xml", "https://www.huyaapi.com/api.php/provide/vod/from/hym3u8/at/xml/", 8, 1),
    "bd": ("xml", "https://api.apibdzy.com/api.php/provide/vod/at/xml/", 55, 0),
    "hh": ("xml", "https://hhzyapi.com/api.php/provide/vod/from/hhm3u8/at/xml/", 8, 0),
    "sub": ("xml", "https://subocj.com/api.php/provide/vod/from/subm3u8/at/xml/", 22, 0),
}
# catalog source bitmask (same order the existing catalog was built with)
SRC_BIT = {"lz": 1, "ff": 2, "hy": 4, "ry": 8, "bd": 16, "hh": 32, "jy": 64, "yy": 128, "jl": 256, "sub": 512}

_print_lock = threading.Lock()


def log(*a):
    with _print_lock:
        print(*a, flush=True)


def s(v, limit=10000):
    return str(v if v is not None else "").replace("\x00", "").strip()[:limit]


def http_get(url, timeout=60, retries=5):
    last = None
    for attempt in range(retries):
        try:
            r = requests.get(url, headers={"User-Agent": UA, "Accept": "*/*"}, timeout=timeout)
            if r.status_code == 200 and len(r.content) > 100:
                return r.content
            last = RuntimeError(f"HTTP {r.status_code}")
        except Exception as e:  # noqa: BLE001
            last = e
        time.sleep(1.2 + attempt * 1.8)
    raise RuntimeError(f"{url}: {last}")


def page_url(kind, api, tid, pg):
    extra = "&pagesize=100" if kind == "json" else ""
    if kind == "json":
        return f"{api}?ac=videolist&t={tid}&pg={pg}&pagesize=100"
    # bd ignores pagesize (stays 20/page); the others honour pagesize=100.
    return f"{api}?ac=videolist&t={tid}&pg={pg}&pagesize=100"


def parse_page(kind, raw, src, tid, type1):
    """Return (items, total, pagecount, n_raw)."""
    if kind == "json":
        doc = json.loads(raw.decode("utf-8", "replace"))
        arr = doc.get("list") or []
        total = int(doc.get("total") or 0)
        pagecount = int(doc.get("pagecount") or 0)
        items = [norm_json(v, src, tid, type1) for v in arr]
    else:
        root = ET.fromstring(raw)
        lst = root.find("./list")
        total = int((lst.get("recordcount") if lst is not None else 0) or 0)
        pagecount = int((lst.get("pagecount") if lst is not None else 0) or 0)
        arr = root.findall(".//video")
        items = [norm_xml(v, src, tid, type1) for v in arr]
    return [x for x in items if x], total, pagecount, len(arr)


def norm_json(v, src, tid, type1):
    try:
        vid = int(v.get("vod_id"))
        rtid = int(v.get("type_id") or tid)
    except (TypeError, ValueError):
        return None
    name = s(v.get("vod_name"), 120)
    if not vid or not name:
        return None
    pic = s(v.get("vod_pic"), 500)
    if pic.startswith("//"):
        pic = "https:" + pic
    tid1 = v.get("type_id_1")
    try:
        tid1 = int(tid1) if tid1 not in (None, "") else type1
    except (TypeError, ValueError):
        tid1 = type1
    return {
        "vod_id": str(vid) if vid > 9007199254740991 else vid,
        "vod_name": htmllib.unescape(name),
        "vod_sub": s(v.get("vod_sub"), 120),
        "vod_pic": pic,
        "type_id": rtid,
        "type_id_1": tid1,
        "type_name": s(v.get("type_name"), 60),
        "vod_year": s(v.get("vod_year"), 12),
        "vod_area": s(v.get("vod_area"), 40),
        "vod_lang": s(v.get("vod_lang"), 30),
        "vod_remarks": s(v.get("vod_remarks"), 120),
        "vod_actor": s(v.get("vod_actor"), 500),
        "vod_director": s(v.get("vod_director"), 300),
        "vod_douban_score": s(v.get("vod_douban_score") or v.get("vod_score"), 12),
        "vod_hits": s(v.get("vod_hits"), 20),
        "vod_time": s(v.get("vod_time"), 40),
        "vod_play_from": s(v.get("vod_play_from"), 20000),
        "vod_play_url": s(v.get("vod_play_url"), 20000),
    }


def _xtext(node, tag):
    el = node.find(tag)
    return (el.text or "").strip() if el is not None and el.text else ""


def norm_xml(node, src, tid, type1):
    try:
        vid = int(_xtext(node, "id"))
    except (TypeError, ValueError):
        return None
    name = s(_xtext(node, "name"), 120)
    if not vid or not name:
        return None
    dds = node.findall("./dl/dd")
    try:
        rtid = int(_xtext(node, "tid") or tid)
    except (TypeError, ValueError):
        rtid = tid
    return {
        "vod_id": vid,
        "vod_name": htmllib.unescape(name),
        "vod_sub": "",
        "vod_pic": s(_xtext(node, "pic"), 500),
        "type_id": rtid,
        "type_id_1": type1,
        "type_name": s(_xtext(node, "type"), 60),
        "vod_year": s(_xtext(node, "year"), 12),
        "vod_area": s(_xtext(node, "area"), 40),
        "vod_lang": s(_xtext(node, "lang"), 30),
        "vod_remarks": s(_xtext(node, "note"), 120),
        "vod_actor": s(_xtext(node, "actor"), 500),
        "vod_director": s(_xtext(node, "director"), 300),
        "vod_douban_score": s(_xtext(node, "score"), 12),
        "vod_hits": s(_xtext(node, "hits"), 20) or "",
        "vod_time": s(_xtext(node, "last"), 40),
        "vod_play_from": "$$$".join((dd.get("flag") or "line").strip() for dd in dds),
        "vod_play_url": "$$$".join((dd.text or "").strip() for dd in dds),
    }


def fetch_source(src, cache_dir, workers=5):
    kind, api, tid, type1 = SRC[src]
    cdir = os.path.join(cache_dir, src)
    os.makedirs(cdir, exist_ok=True)

    def cache_path(pg, suffix="json"):
        return os.path.join(cdir, f"{pg:04d}.{suffix}")

    def get_page(pg):
        p = cache_path(pg)
        if os.path.exists(p) and os.path.getsize(p) > 200:
            return p, open(p, "rb").read(), True
        raw = http_get(page_url(kind, api, tid, pg))
        with open(p + ".tmp", "wb") as f:
            f.write(raw)
        os.replace(p + ".tmp", p)
        return p, raw, False

    # page 1 first -> learn total / pagecount
    _, raw1, cached1 = get_page(1)
    items1, total, pagecount, n1 = parse_page(kind, raw1, src, tid, type1)
    if not pagecount and total:
        pagecount = max(1, (total + max(n1, 1) - 1) // max(n1, 1))
    log(f"[{src}] page1: {n1} raw, total={total}, pagecount={pagecount}, cached={cached1}")

    pages = {1: items1}
    todo = [pg for pg in range(2, pagecount + 1)]
    if todo:
        with ThreadPoolExecutor(max_workers=workers) as ex:
            futs = {ex.submit(get_page, pg): pg for pg in todo}
            done = 0
            for fut in as_completed(futs):
                pg = futs[fut]
                try:
                    _, raw, c = fut.result()
                    its, _, _, _ = parse_page(kind, raw, src, tid, type1)
                    pages[pg] = its
                except Exception as e:  # noqa: BLE001
                    pages[pg] = None
                    log(f"[{src}] page {pg} FAILED: {e}")
                done += 1
                if done % 20 == 0 or done == len(todo):
                    log(f"[{src}] {done}/{len(todo)} pages done")

    failed = [pg for pg, v in pages.items() if v is None]
    if failed:
        # retry failures sequentially once
        for pg in failed[:]:
            try:
                _, raw, _ = get_page(pg)
                its, _, _, _ = parse_page(kind, raw, src, tid, type1)
                pages[pg] = its
            except Exception as e:  # noqa: BLE001
                log(f"[{src}] page {pg} retry FAILED: {e}")
    failed = [pg for pg, v in pages.items() if v is None]
    if failed:
        raise RuntimeError(f"{src}: {len(failed)} pages failed: {failed[:10]}")

    all_items = []
    seen = set()
    for pg in sorted(pages):
        for it in pages[pg]:
            key = str(it["vod_id"])
            if key in seen:
                continue
            seen.add(key)
            all_items.append(it)
    log(f"[{src}] fetched {len(all_items)} unique ethic items (total={total})")
    return all_items, total


def title_key(name):
    t = re.sub(r"\s+", "", name or "")
    t = re.sub(r"[《》【】\[\]（）()·•.,，。:：!！?？'\"“”‘’\-_/\\|]", "", t)
    return t.lower()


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


def year_num(y):
    m = re.match(r"(\d{4})", str(y or ""))
    return int(m.group(1)) if m else 0


def now_iso():
    return datetime.now(CST).strftime("%Y-%m-%dT%H:%M:%S+08:00")


def write_json(path, obj):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


def merge_top(src, items, total, tid):
    path = os.path.join(DATA, f"top-{src}.json")
    with open(path, encoding="utf-8") as f:
        doc = json.load(f)
    doc.setdefault("counts", {})[str(tid)] = int(total or len(items))
    doc.setdefault("items", {})[str(tid)] = sorted(
        items, key=lambda x: str(x.get("vod_time") or ""), reverse=True)[:PER_TYPE]
    doc["updated"] = now_iso()
    write_json(path, doc)
    log(f"[{src}] top-{src}.json: counts[{tid}]={total}, items[{tid}]={len(doc['items'][str(tid)])}")


def merge_catalog(src, items, tid):
    path = os.path.join(DATA, "catalog", "movie.json")
    with open(path, encoding="utf-8") as f:
        doc = json.load(f)
    subs = doc.get("subs") or []
    sub_idx = next((i for i, x in enumerate(subs) if x.get("key") == "ethic"), -1)
    if sub_idx < 0:
        raise RuntimeError("movie.json has no ethic sub")
    sources = doc.get("sources") or []
    if src not in sources:
        raise RuntimeError(f"movie.json sources has no {src}")
    src_i = sources.index(src)
    bit = SRC_BIT[src]
    arr = doc.get("items") or []
    seen = {}
    for i, row in enumerate(arr):
        seen.setdefault(title_key(row[1]) + "|" + str(row[2] or ""), i)
    added = 0
    merged = 0
    for it in items:
        name = str(it.get("vod_name") or "").strip()
        if not name:
            continue
        year = str(it.get("vod_year") or "").strip()[:10]
        key = title_key(name) + "|" + year
        if key in seen:
            idx = seen[key]
            arr[idx][6] = int(arr[idx][6] or 0) | bit
            merged += 1
            continue
        vid = it["vod_id"]
        try:
            vid = int(vid)
        except (TypeError, ValueError):
            continue
        row = [vid, name, year, sub_idx, src_i, item_episodes(it), bit]
        seen[key] = len(arr)
        arr.append(row)
        added += 1
    arr.sort(key=lambda r: (-year_num(r[2]), str(r[1] or "")))
    doc["items"] = arr
    doc["count"] = len(arr)
    # recount subs
    counts = {}
    for row in arr:
        si = row[3]
        counts[si] = counts.get(si, 0) + 1
    for i, x in enumerate(subs):
        if i in counts:
            x["count"] = counts[i]
    write_json(path, doc)
    log(f"[{src}] catalog movie.json: +{added} new, {merged} merged, count={len(arr)}, ethic={subs[sub_idx]['count']}")
    return added, merged


def update_catalog_index():
    path = os.path.join(DATA, "catalog", "index.json")
    with open(path, encoding="utf-8") as f:
        meta = json.load(f)
    total = 0
    for c in meta.get("categories") or []:
        key = c.get("key")
        fp = os.path.join(DATA, "catalog", c.get("file") or f"{key}.json")
        if not os.path.exists(fp):
            continue
        with open(fp, encoding="utf-8") as f:
            d = json.load(f)
        c["count"] = len(d.get("items") or [])
        c["bytes"] = os.path.getsize(fp)
        sub_out = []
        for x in d.get("subs") or []:
            sub_out.append([x.get("key"), x.get("name"), x.get("count") or 0])
        c["subs"] = sub_out
        total += c["count"]
    meta["total"] = total
    meta["updated"] = now_iso()
    write_json(path, meta)
    log(f"catalog index.json updated: total={total}")


def update_counts(src, tid, total):
    path = os.path.join(DATA, "topcat", "counts.json")
    with open(path, encoding="utf-8") as f:
        counts = json.load(f)
    c = counts.setdefault(src, {})
    old_ethic = int(c.get("movie-ethic") or 0)
    delta = int(total) - old_ethic
    c["movie-ethic"] = int(total)
    c["movie"] = int(c.get("movie") or 0) + delta
    c["all"] = int(c.get("all") or 0) + delta
    write_json(path, counts)
    log(f"[{src}] counts.json: movie={c['movie']} all={c['all']} movie-ethic={c['movie-ethic']}")


def bucket_of(vid):
    h = 2166136261
    for ch in str(vid):
        h ^= ord(ch)
        h = (h * 16777619) & 0xFFFFFFFF
    return h % BUCKETS


def merge_detail(src, items):
    out_dir = os.path.join(DETAIL_DIR, "data", src)
    os.makedirs(out_dir, exist_ok=True)
    buckets = {}
    added = 0
    for it in items:
        vid = str(it["vod_id"])
        no = bucket_of(vid)
        if no not in buckets:
            fp = os.path.join(out_dir, f"d{no:03d}.json")
            if os.path.exists(fp):
                with open(fp, encoding="utf-8") as f:
                    doc = json.load(f)
            else:
                doc = {"i": []}
            buckets[no] = doc
        doc = buckets[no]
        rows = doc.setdefault("i", [])
        # 去重：同 id 已存在就跳过（续跑安全）
        if any(str(r[0]) == vid for r in rows):
            continue
        rows.append([
            vid,
            str(it.get("vod_name") or ""),
            str(it.get("vod_pic") or ""),
            str(it.get("vod_year") or ""),
            str(it.get("type_name") or ""),
            str(it.get("vod_remarks") or ""),
            str(it.get("vod_play_from") or ""),
            str(it.get("vod_play_url") or ""),
        ])
        added += 1
    for no, doc in buckets.items():
        write_json(os.path.join(out_dir, f"d{no:03d}.json"), doc)
    log(f"[{src}] detail buckets: +{added} rows in {len(buckets)} buckets")
    return added


def update_detail_meta(deltas):
    path = os.path.join(DETAIL_DIR, "meta.json")
    with open(path, encoding="utf-8") as f:
        meta = json.load(f)
    total = 0
    for src, added in deltas.items():
        d = os.path.join(DETAIL_DIR, "data", src)
        n = 0
        b = 0
        for fn in os.listdir(d):
            if fn.endswith(".json"):
                fp = os.path.join(d, fn)
                b += os.path.getsize(fp)
                try:
                    with open(fp, encoding="utf-8") as fh:
                        n += len(json.load(fh).get("i") or [])
                except Exception:  # noqa: BLE001
                    pass
        meta.setdefault("sources", {})[src] = {"items": n, "bytes": b}
    for src, v in (meta.get("sources") or {}).items():
        total += int(v.get("items") or 0)
    meta["total"] = total
    meta["updated"] = now_iso()
    write_json(path, meta)
    log(f"detail meta.json updated: total={total}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True, help="comma separated: lz,ff,hy,bd,hh,sub,yy")
    ap.add_argument("--cache", default="/tmp/ethic_cache")
    ap.add_argument("--workers", type=int, default=5)
    ap.add_argument("--skip-catalog", action="store_true")
    ap.add_argument("--skip-detail", action="store_true")
    args = ap.parse_args()
    os.makedirs(args.cache, exist_ok=True)

    srcs = [x.strip() for x in args.src.split(",") if x.strip()]
    deltas = {}
    for src in srcs:
        if src not in SRC:
            raise SystemExit(f"unknown source: {src}")
        kind, api, tid, type1 = SRC[src]
        items, total = fetch_source(src, args.cache, args.workers)
        if not items:
            log(f"[{src}] WARNING: no items fetched, skip")
            continue
        merge_top(src, items, total, tid)
        if not args.skip_catalog:
            merge_catalog(src, items, tid)
        update_counts(src, tid, total)
        if not args.skip_detail:
            added = merge_detail(src, items)
            deltas[src] = added
    if not args.skip_catalog:
        update_catalog_index()
    if deltas:
        update_detail_meta(deltas)
    log("done")


if __name__ == "__main__":
    main()