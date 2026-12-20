#!/usr/bin/env python3
"""Build the multi-source match index used by 详情页 「匹配其它线路」.

The catalog search index only stores ONE primary (source, id) per title, so
the old enrichDetail() could never find the other sources' ids. This builds a
compact lookup from the detail buckets (which hold every source's rows):

  data/match/m000.json ... m127.json
      {"s": ["lz","ff",...], "m": { "<titleKey>": [[srcIdx, id, year], ...] }}

Bucket = fnv1a(titleKey) % 128. The page fetches at most one shard when the
user clicks 「匹配其它线路」, then calls Api.detail(src, id) for the hits.

Usage: python3 scripts/build_match_index.py [--detail /home/user/xiaoyao-detail] [--out data/match]
"""
import argparse
import json
import os
import re
import sys
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import type_rules  # noqa: E402
DEFAULT_DETAIL = "/home/user/xiaoyao-detail"
BUCKETS = 128
SOURCES = ["lz", "ff", "hy", "ry", "bd", "hh", "jy", "yy", "sub", "bf", "kc", "mg", "zy", "jl", "mj", "yh", "wj", "uk", "gs"]
CST = timezone(timedelta(hours=8))


def title_key(name):
    s = re.sub(r"\s+", "", name or "")
    s = re.sub(r"[《》【】\[\]（）()·•.,，。:：!！?？'\"“”‘’\-_/\\|]", "", s)
    return s.lower()


def fnv(s):
    h = 2166136261
    for ch in s:
        h ^= ord(ch)
        h = (h * 16777619) & 0xFFFFFFFF
    return h


def year4(y):
    m = re.match(r"(\d{4})", str(y or ""))
    return m.group(1) if m else ""


def write_json(path, obj):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--detail", default=DEFAULT_DETAIL)
    ap.add_argument("--out", default=os.path.join(ROOT, "data", "match"))
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)

    shards = [dict() for _ in range(BUCKETS)]
    total = 0
    for si, src in enumerate(SOURCES):
        sdir = os.path.join(a.detail, "data", src)
        if not os.path.isdir(sdir):
            print(f"skip {src}: no detail dir")
            continue
        n = 0
        for fn in sorted(f for f in os.listdir(sdir) if f.endswith(".json")):
            try:
                with open(os.path.join(sdir, fn), encoding="utf-8") as f:
                    rows = json.load(f).get("i") or []
            except (OSError, ValueError):
                continue
            for r in rows:
                if not isinstance(r, list) or len(r) < 4:
                    continue
                vid = r[0]
                if type_rules.is_commentary(src, 0, r[4] if len(r) > 4 else "", r[1] if len(r) > 1 else ""):
                    continue
                nm = str(r[1] or "")
                k = title_key(nm)
                if not k:
                    continue
                try:
                    if isinstance(vid, str) and vid.isdigit():
                        vid = int(vid)
                except ValueError:
                    pass
                sh = shards[fnv(k) % BUCKETS]
                sh.setdefault(k, []).append([si, vid, year4(r[3])])
                n += 1
        total += n
        print(f"{src}: {n}", flush=True)

    for b, m in enumerate(shards):
        doc = {"s": SOURCES, "m": m}
        write_json(os.path.join(a.out, f"m{b:03d}.json"), doc)
    meta = {
        "v": 1,
        "buckets": BUCKETS,
        "sources": SOURCES,
        "total": total,
        "titles": sum(len(m) for m in shards),
        "updated": datetime.now(CST).isoformat(timespec="seconds"),
    }
    write_json(os.path.join(a.out, "meta.json"), meta)
    sz = sum(os.path.getsize(os.path.join(a.out, f)) for f in os.listdir(a.out))
    print(f"TOTAL {total} rows / {meta['titles']} titles / {sz/1e6:.1f} MB in {BUCKETS} shards")


if __name__ == "__main__":
    main()