#!/usr/bin/env python3
"""Append U酷线路(uk) rows into the existing data/match shard index."""
import json
import os
import re
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "match")
DETAIL = os.environ.get("UK_DETAIL_DIR", "/home/user/xiaoyao-detail-uk")
SRC = "uk"
BUCKETS = 128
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


def norm_id(vid):
    s = str(vid).strip()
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
    meta = json.load(open(os.path.join(OUT, "meta.json"), encoding="utf-8"))
    sources = list(meta.get("sources") or [])
    if SRC not in sources:
        sources.append(SRC)
    si = sources.index(SRC)
    shards = []
    for b in range(BUCKETS):
        p = os.path.join(OUT, f"m{b:03d}.json")
        shards.append(json.load(open(p, encoding="utf-8")) if os.path.exists(p) else {"s": sources, "m": {}})

    n = 0
    sdir = os.path.join(DETAIL, "data", SRC)
    for fn in sorted(f for f in os.listdir(sdir) if f.endswith(".json")):
        with open(os.path.join(sdir, fn), encoding="utf-8") as f:
            rows = (json.load(f) or {}).get("i") or []
        for r in rows:
            if not isinstance(r, list) or len(r) < 4:
                continue
            k = title_key(str(r[1] or ""))
            if not k:
                continue
            rec = [si, norm_id(r[0]), year4(r[3])]
            sh = shards[fnv(k) % BUCKETS]
            sh.setdefault("m", {}).setdefault(k, []).append(rec)
            n += 1

    for b, sh in enumerate(shards):
        sh["s"] = sources
        write_json(os.path.join(OUT, f"m{b:03d}.json"), sh)
    meta["sources"] = sources
    meta["total"] = int(meta.get("total") or 0) + n
    meta["titles"] = sum(len(sh.get("m") or {}) for sh in shards)
    meta["updated"] = datetime.now(CST).isoformat(timespec="seconds")
    write_json(os.path.join(OUT, "meta.json"), meta)
    print(f"[uk] match rows +{n}, total={meta['total']} titles={meta['titles']}", flush=True)


if __name__ == "__main__":
    main()