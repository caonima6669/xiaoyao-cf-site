#!/usr/bin/env python3
"""Remove the jl (JULIANG) line from data/catalog and merge bf (BAOFENG) +
kc (KUAICHE) rows in.

- jl-primary rows are dropped; rows where jl was only a secondary line just
  lose the jl bit. Rows that were merged with the ethic backfill (jl primary
  but carrying other-source bits) are re-pointed to a real source id found in
  /tmp/ethic_cache, so the title is not lost.
- bf/kc items come from the freshly built shards (data/pages/bf, data/pages/kc)
  and are merged by title_key|year exactly like build_catalog_index.py does.
- Updates data/catalog/index.json counts/bytes.

Usage: python3 scripts/merge_catalog_sources.py [--dry]
"""
import html as htmllib
import json
import os
import re
import sys
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
CATALOG = os.path.join(DATA, "catalog")
TYPE_MAP_PATH = os.path.join(ROOT, "scripts", "catalog_type_map.json")
ETHIC_CACHE = os.environ.get("ETHIC_CACHE", "/tmp/ethic_cache")

CATS = ["movie", "tv", "variety", "anime", "short", "sports", "doc", "other"]
# 与 backfill_ethic.py / auto_update.py 的位图保持一致；jl 清位后 256 交给 bf
SRC_BIT = {"lz": 1, "ff": 2, "hy": 4, "ry": 8, "bd": 16, "hh": 32, "jy": 64,
           "yy": 128, "bf": 256, "sub": 512, "kc": 1024}
OLD_JL_BIT = 256
NEW_SRCS = ("bf", "kc")
CST = timezone(timedelta(hours=8))


def log(*a):
    print(*a, flush=True)


def title_key(name):
    s = re.sub(r"\s+", "", name or "")
    s = re.sub(r"[《》【】\[\]（）()·•.,，。:：!！?？'\"“”‘’\-_/\\|]", "", s)
    return s.lower()


def year_num(y):
    m = re.match(r"(\d{4})", str(y or ""))
    return int(m.group(1)) if m else 0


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


def clean_name(raw):
    name = str(raw or "").replace("\x00", "")
    for _ in range(3):
        un = htmllib.unescape(name)
        if un == name:
            break
        name = un
    return name.strip()


def write_json(path, obj):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


def load_ethic_cache():
    """(title_key|year) -> [(src, vid)] built from the detail buckets.

    The detail repo holds every source's rows (including the ethic rows merged
    by backfill_ethic.py), so it doubles as the source-id lookup used to
    re-point jl-primary rows that were merged with other sources.
    """
    by_key, by_title = {}, {}
    detail_dir = os.environ.get("DETAIL_DIR", "/home/user/xiaoyao-detail/data")
    if not os.path.isdir(detail_dir):
        return by_key, by_title
    for sd in os.listdir(detail_dir):
        if sd == "jl":
            continue
        p = os.path.join(detail_dir, sd)
        if not os.path.isdir(p):
            continue
        for fn in sorted(os.listdir(p)):
            if not fn.endswith(".json"):
                continue
            try:
                with open(os.path.join(p, fn), encoding="utf-8") as f:
                    rows = json.load(f).get("i") or []
            except (OSError, ValueError):
                continue
            for r in rows:
                if not isinstance(r, list) or len(r) < 4:
                    continue
                try:
                    vid = int(r[0])
                except (TypeError, ValueError):
                    continue
                nm = str(r[1] or "")
                yr = str(r[3] or "")[:10]
                if not nm or not vid:
                    continue
                by_key.setdefault(title_key(nm) + "|" + yr, []).append((sd, vid))
                by_title.setdefault(title_key(nm), []).append((sd, vid, yr))
    return by_key, by_title


def iter_shard_items(src):
    out_dir = os.path.join(DATA, "pages", src)
    if not os.path.isdir(out_dir):
        return
    files = sorted(f for f in os.listdir(out_dir) if f.endswith(".json"))
    for fn in files:
        with open(os.path.join(out_dir, fn), encoding="utf-8") as f:
            doc = json.load(f)
        for it in doc.get("items") or []:
            yield it


def main():
    dry = "--dry" in sys.argv
    tmap = json.load(open(TYPE_MAP_PATH, encoding="utf-8"))["map"]
    docs = {}
    for c in CATS:
        p = os.path.join(CATALOG, f"{c}.json")
        if os.path.exists(p):
            docs[c] = json.load(open(p, encoding="utf-8"))

    # ---------- 1. remove jl ----------
    ekey, etitle = load_ethic_cache()
    log(f"ethic cache keys: {len(ekey)} titles: {len(etitle)}")
    for c, doc in docs.items():
        srcs = doc.get("sources") or []
        if "jl" not in srcs:
            continue
        ji = srcs.index("jl")
        items = doc.get("items") or []
        kept, dropped, repoint, cleaned = [], 0, 0, 0
        for r in items:
            if r[4] == ji:
                other = int(r[6] or 0) & ~OLD_JL_BIT
                if other:
                    k = title_key(str(r[1])) + "|" + str(r[2] or "")
                    cands = ekey.get(k) or []
                    pick = next(((sd, vid) for sd, vid in cands if sd in srcs and sd != "jl"), None)
                    if not pick:
                        cands = etitle.get(title_key(str(r[1]))) or []
                        pick = next(((sd, vid) for sd, vid, _y in cands if sd in srcs and sd != "jl"), None)
                    if pick:
                        sd, vid = pick
                        r = [vid, r[1], r[2], r[3], srcs.index(sd), r[5],
                             (int(r[6] or 0) & ~OLD_JL_BIT) | SRC_BIT[sd]]
                        # 这些都是伦理补录合并出来的片子，子类归到 ethic
                        subs = doc.get("subs") or []
                        for si, s in enumerate(subs):
                            if s.get("key") == "ethic":
                                r[3] = si
                                break
                        repoint += 1
                        kept.append(r)
                        continue
                dropped += 1
                continue
            if int(r[6] or 0) & OLD_JL_BIT:
                r[6] = int(r[6]) & ~OLD_JL_BIT
                cleaned += 1
            if r[4] > ji:
                r[4] -= 1
            kept.append(r)
        srcs.remove("jl")
        doc["items"] = kept
        log(f"[jl] {c}: dropped={dropped} repointed={repoint} bit-cleared={cleaned} kept={len(kept)}")

    # ---------- 2. merge bf / kc ----------
    for src in NEW_SRCS:
        smap = tmap.get(src) or {}
        bit = SRC_BIT[src]
        buckets = {}
        for it in iter_shard_items(src):
            try:
                tid = str(int(it.get("type_id") or 0))
                vid = int(it.get("vod_id"))
            except (TypeError, ValueError):
                continue
            m = smap.get(tid)
            if not m:
                continue
            cat = m.get("cat") or ""
            if cat not in docs:
                continue
            name = clean_name(it.get("vod_name"))
            if not name or not vid:
                continue
            year = str(it.get("vod_year") or "").strip()[:10]
            buckets.setdefault(cat, []).append(
                (vid, name, year, m.get("sub") or "", item_episodes(it)))
        added = merged = 0
        for c, rows in buckets.items():
            doc = docs[c]
            srcs = doc.setdefault("sources", [])
            if src not in srcs:
                srcs.append(src)
            src_idx = srcs.index(src)
            subs = doc.setdefault("subs", [])
            sub_idx = {s.get("key"): i for i, s in enumerate(subs)}
            items = doc.setdefault("items", [])
            lookup = {}
            for i, row in enumerate(items):
                lookup.setdefault(title_key(str(row[1])) + "|" + str(row[2] or ""), i)
            for vid, name, year, subkey, eps in rows:
                k = title_key(name) + "|" + year
                si = sub_idx.get(subkey, -1) if subkey else -1
                old_idx = lookup.get(k)
                if old_idx is not None:
                    row = items[old_idx]
                    old_mask = int(row[6] or 0)
                    if not (old_mask & bit):
                        row[6] = old_mask | bit
                    if eps and not row[5]:
                        row[5] = eps
                    merged += 1
                    continue
                items.append([vid, name, year, si, src_idx, eps, bit])
                lookup[k] = len(items) - 1
                added += 1
        log(f"[{src}] merged={merged} added={added} cats={ {c: len(v) for c, v in buckets.items()} }")

    # ---------- 3. recount / sort / write ----------
    stamp = datetime.now(CST).strftime("%Y-%m-%dT%H:%M:%S+08:00")
    meta_path = os.path.join(CATALOG, "index.json")
    meta = json.load(open(meta_path, encoding="utf-8"))
    cat_meta = {c.get("key"): c for c in meta.get("categories") or []}
    total = 0
    for c, doc in docs.items():
        items = doc.get("items") or []
        items.sort(key=lambda r: (-year_num(r[2]), str(r[1] or "")))
        subs = doc.get("subs") or []
        counts = [0] * len(subs)
        for row in items:
            si = row[3] if len(row) > 3 else -1
            if isinstance(si, int) and 0 <= si < len(counts):
                counts[si] += 1
        for i, s in enumerate(subs):
            s["count"] = counts[i]
        doc["count"] = len(items)
        p = os.path.join(CATALOG, f"{c}.json")
        if not dry:
            write_json(p, doc)
        cm = cat_meta.get(c)
        if cm is not None:
            cm["count"] = len(items)
            cm["bytes"] = os.path.getsize(p) if not dry else cm.get("bytes", 0)
            cm["subs"] = [[s.get("key"), s.get("name"), s.get("count", 0)] for s in subs]
        total += len(items)
        log(f"write {c}: {len(items)} items, subs={[(s.get('key'), s.get('count')) for s in subs]}")
    meta["total"] = total
    meta["updated"] = stamp
    if not dry:
        write_json(meta_path, meta)
    log(f"catalog total={total}{' (dry)' if dry else ''}")


if __name__ == "__main__":
    main()