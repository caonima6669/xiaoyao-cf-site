#!/usr/bin/env python3
"""Incrementally merge the 光速线路(gs) full shards into the existing catalog.

Unlike build_catalog_index.py (which needs every source's local shards), this
reads the already-published data/catalog/*.json, appends gs at the end of each
category's source list with bit 262144, adds new titles, and ORs the new bit onto
titles that already exist from another line.
"""
import html as htmllib
import json
import os
import re
import sys
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import type_rules  # noqa: E402

DATA = os.path.join(ROOT, "data")
CATALOG = os.path.join(DATA, "catalog")
PAGES = os.path.join(DATA, "pages")
SRC = "gs"
BIT = 262144
CST = timezone(timedelta(hours=8))


def title_key(name):
    s = re.sub(r"\s+", "", name or "")
    s = re.sub(r"[《》【】\[\]（）()·•.,，。:：!！?？'\"“”‘’\-_/\\|]", "", s)
    return s.lower()


def clean_name(raw):
    name = str(raw or "").replace("\x00", "")
    for _ in range(3):
        un = htmllib.unescape(name)
        if un == name:
            break
        name = un
    return name.strip()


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


def norm_vid(raw):
    s = str(raw).strip()
    if not s:
        return None
    try:
        n = int(s)
    except ValueError:
        return s
    return n if n <= 9007199254740991 else s


def write_json(path, obj):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


def main():
    shard_dir = os.path.join(PAGES, SRC)
    if not os.path.isdir(shard_dir):
        raise SystemExit(f"missing shards: {shard_dir}")

    meta = json.load(open(os.path.join(CATALOG, "index.json"), encoding="utf-8"))
    cat_meta = {c["key"]: c for c in (meta.get("categories") or [])}
    docs = {}
    where = {}
    for c in list(cat_meta):
        p = os.path.join(CATALOG, cat_meta[c]["file"])
        if not os.path.exists(p):
            continue
        doc = json.load(open(p, encoding="utf-8"))
        docs[c] = doc
        for i, row in enumerate(doc.get("items") or []):
            where.setdefault(title_key(str(row[1])) + "|" + str(row[2] or ""), (c, i))

    # 1) gs shards -> unique candidates keyed by title|year (freshest wins)
    cands = {}
    raw_count = 0
    play_count = 0
    for fn in sorted(f for f in os.listdir(shard_dir) if f.endswith(".json")):
        with open(os.path.join(shard_dir, fn), encoding="utf-8") as f:
            items = (json.load(f) or {}).get("items") or []
        for it in items:
            if not isinstance(it, dict):
                continue
            raw_count += 1
            if not it.get("vod_play_url"):
                continue
            play_count += 1
            name = clean_name(it.get("vod_name"))
            if not name:
                continue
            vid = norm_vid(it.get("vod_id"))
            if vid is None:
                continue
            try:
                tid = int(it.get("type_id") or 0)
            except (TypeError, ValueError):
                tid = 0
            cat, sub, _mapped = type_rules.classify(SRC, tid, it.get("type_name"), it.get("vod_name"))
            if cat not in docs:
                continue
            year = str(it.get("vod_year") or "").strip()[:10]
            key = title_key(name) + "|" + year
            item = {
                "vid": vid, "name": name, "year": year, "cat": cat, "sub": sub,
                "episodes": item_episodes(it),
                "time": str(it.get("vod_time") or ""),
            }
            old = cands.get(key)
            if old is None or (item["time"], item["episodes"]) > (old["time"], old["episodes"]):
                cands[key] = item

    changed = set()
    added = merged = 0
    for key, it in cands.items():
        hit = where.get(key)
        if hit:
            c, idx = hit
            doc = docs[c]
            srcs = doc.setdefault("sources", [])
            if SRC not in srcs:
                srcs.append(SRC)
            row = doc["items"][idx]
            while len(row) < 7:
                row.append(0)
            mask = int(row[6] or 0)
            if not (mask & BIT):
                row[6] = mask | BIT
                changed.add(c)
            if it["episodes"] and not row[5]:
                row[5] = it["episodes"]
                changed.add(c)
            merged += 1
        else:
            doc = docs[it["cat"]]
            srcs = doc.setdefault("sources", [])
            if SRC not in srcs:
                srcs.append(SRC)
            src_idx = srcs.index(SRC)
            subs = doc.get("subs") or []
            sub_idx = -1
            if it["sub"]:
                for si, sub in enumerate(subs):
                    if sub.get("key") == it["sub"]:
                        sub_idx = si
                        break
            row = [it["vid"], it["name"], it["year"], sub_idx, src_idx, it["episodes"], BIT]
            doc.setdefault("items", []).append(row)
            where[key] = (it["cat"], len(doc["items"]) - 1)
            changed.add(it["cat"])
            added += 1

    print(f"[gs] raw={raw_count} playable={play_count} unique={len(cands)} added={added} merged={merged}", flush=True)

    for c in changed:
        doc = docs[c]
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
        write_json(os.path.join(CATALOG, cat_meta[c]["file"]), doc)
        cm = cat_meta[c]
        cm["count"] = len(items)
        cm["bytes"] = os.path.getsize(os.path.join(CATALOG, cm["file"]))
        cm["subs"] = [[s.get("key"), s.get("name"), s.get("count", 0)] for s in subs]
        print(f"  {c}: {len(items)} titles", flush=True)

    meta["updated"] = datetime.now(CST).strftime("%Y-%m-%dT%H:%M:%S+08:00")
    meta["rawTotal"] = int(meta.get("rawTotal") or 0) + raw_count
    meta["total"] = sum(int(c.get("count") or 0) for c in (meta.get("categories") or []))
    write_json(os.path.join(CATALOG, "index.json"), meta)
    print(f"[gs] catalog total={meta['total']} rawTotal={meta['rawTotal']}", flush=True)


if __name__ == "__main__":
    main()