#!/usr/bin/env python3
"""Build the cross-VIP title match index (VIP-only origin, isolated from public data).

Scans every VIP line's static detail buckets and emits compact buckets:
  /vipmatch/bNNN.json  ->  {"t":{"<titleKey>":[[lineIndex,id,year], ...]}}

The front-end fetches exactly one small bucket per VIP detail page instead of
scanning each VIP line's full-text search index.

部分线路成功时（其余线路 503/超时被跳过）：
  · VIP_MATCH_REBUILD_LINES 指定本次重建的线路；
  · VIP_MATCH_PREV_DIR 指向线上旧 match 索引下载下来的目录；
  · 本次重建的线路按新 detail 全量扫描，未重建线路沿用旧索引里对应行原样保留，
    再也不要求必须五条线全部成功才更新 match。
线路编号固定按 ALL_LINES 的顺序（vip=0,vip2=1,vip3=2,vip4=3,vip5=4）。
"""
import json
import os
import re
import shutil
import time
from datetime import datetime, timedelta, timezone

OUT_DIR = os.environ.get("VIP_MATCH_OUT_DIR") or "/home/user/xiaoyao-vip-match"
BUCKETS = int(os.environ.get("VIP_MATCH_BUCKETS") or 256)
CST = timezone(timedelta(hours=8))
ALL_LINES = ["vip", "vip2", "vip3", "vip4", "vip5"]
LINE_INDEX = {lid: i for i, lid in enumerate(ALL_LINES)}

LINE_ROOTS = []
_env_roots = (os.environ.get("VIP_MATCH_ROOTS") or "").strip()
if _env_roots:
    for seg in _env_roots.split(","):
        if "=" in seg:
            lid, path = seg.split("=", 1)
            LINE_ROOTS.append((lid.strip(), path.strip()))
else:
    for lid in ALL_LINES:
        LINE_ROOTS.append((lid, os.path.join("/home/user/xiaoyao-vip", lid)))

_env_rebuild = (os.environ.get("VIP_MATCH_REBUILD_LINES") or "").strip()
if _env_rebuild:
    REBUILD_LINES = [x.strip() for x in _env_rebuild.split(",") if x.strip()]
else:
    REBUILD_LINES = [x[0] for x in LINE_ROOTS]
PREV_DIR = (os.environ.get("VIP_MATCH_PREV_DIR") or "").strip()

TITLE_STRIP = re.compile(r"[《》【】\[\]（）()·•.,，。:：!！?？'\"“”‘’\-_/\\|]")


def title_key(title):
    s = re.sub(r"\s+", "", str(title or ""))
    s = TITLE_STRIP.sub("", s)
    return s.lower()


def bucket_no(key):
    h = 2166136261
    for ch in key:
        h ^= ord(ch)
        h = (h * 16777619) & 0xFFFFFFFF
    return h % BUCKETS


def load_prev_tables(rebuild_lis):
    """读旧 match 桶，丢掉本次要重建线路的旧行，其余线路原样保留。"""
    tables = [dict() for _ in range(BUCKETS)]
    bdir = os.path.join(PREV_DIR, "vipmatch")
    if not PREV_DIR or not os.path.isdir(bdir):
        return tables, 0
    kept = 0
    for i in range(BUCKETS):
        p = os.path.join(bdir, f"b{i:03d}.json")
        if not os.path.exists(p):
            continue
        try:
            d = json.load(open(p, encoding="utf-8"))
        except Exception as e:  # noqa: BLE001
            print(f"[vip-match] skip bad prev bucket {i}: {e}", flush=True)
            continue
        for key, rows in (d.get("t") or {}).items():
            keep = []
            for r in rows or []:
                if (isinstance(r, list) and len(r) >= 3 and isinstance(r[0], int)
                        and 0 <= r[0] < len(ALL_LINES) and r[0] not in rebuild_lis):
                    keep.append(r)
            if keep:
                tables[i][key] = keep
                kept += len(keep)
    return tables, kept


def main():
    t0 = time.time()
    rebuild = [x for x in ALL_LINES if x in set(REBUILD_LINES)]
    rebuild_lis = {LINE_INDEX[x] for x in rebuild}
    all_rebuilt = set(rebuild) == set(ALL_LINES)
    tables = [dict() for _ in range(BUCKETS)]
    total_rows = 0

    if not all_rebuilt:
        if not PREV_DIR or not os.path.isdir(os.path.join(PREV_DIR, "vipmatch")):
            raise SystemExit("[vip-match] partial rebuild needs VIP_MATCH_PREV_DIR old index")
        tables, kept = load_prev_tables(rebuild_lis)
        total_rows += kept
        print(f"[vip-match] kept {kept} rows from old index (lines not rebuilt)", flush=True)

    roots = dict(LINE_ROOTS)
    for lid in rebuild:
        if lid not in roots:
            raise SystemExit(f"[vip-match] rebuild line {lid} missing VIP_MATCH_ROOTS entry")
        li = LINE_INDEX[lid]
        ddir = os.path.join(roots[lid], "detail")
        if not os.path.isdir(ddir):
            raise SystemExit(f"[vip-match] rebuild line {lid} missing detail dir: {ddir}")
        files = sorted(f for f in os.listdir(ddir) if re.match(r"^d\d+\.json$", f))
        seen = set()
        n = 0
        for fn in files:
            try:
                data = json.load(open(os.path.join(ddir, fn), encoding="utf-8"))
            except Exception as e:
                print(f"[vip-match] skip bad {lid}/{fn}: {e}", flush=True)
                continue
            for row in data.get("i") or []:
                if not isinstance(row, list) or len(row) < 4:
                    continue
                vid = row[0]
                key = title_key(row[1])
                if not key or vid is None:
                    continue
                dk = (str(vid), key)
                if dk in seen:
                    continue
                seen.add(dk)
                year = str(row[3] or "")
                tables[bucket_no(key)].setdefault(key, []).append([li, vid, year])
                n += 1
        total_rows += n
        print(f"[vip-match] {lid}: {n} titles", flush=True)

    out_prefix = os.path.join(OUT_DIR, "vipmatch")
    if os.path.isdir(out_prefix):
        shutil.rmtree(out_prefix)
    os.makedirs(out_prefix, exist_ok=True)
    with open(os.path.join(OUT_DIR, "_headers"), "w") as f:
        f.write("/*\n  Access-Control-Allow-Origin: *\n  Cache-Control: public, max-age=300, s-maxage=86400\n")
    max_bytes = 0
    for i, table in enumerate(tables):
        path = os.path.join(out_prefix, f"b{i:03d}.json")
        tmp = path + ".tmp"
        raw = json.dumps({"t": table}, ensure_ascii=False, separators=(",", ":"))
        with open(tmp, "w", encoding="utf-8") as f:
            f.write(raw)
        os.replace(tmp, path)
        max_bytes = max(max_bytes, len(raw.encode("utf-8")))
    meta = {
        "v": 1,
        "updated": datetime.now(CST).strftime("%Y-%m-%dT%H:%M:%S+08:00"),
        "buckets": BUCKETS,
        "lines": list(ALL_LINES),
        "entries": total_rows,
    }
    with open(os.path.join(out_prefix, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, separators=(",", ":"))
    size_mb = sum(os.path.getsize(os.path.join(out_prefix, fn)) for fn in os.listdir(out_prefix)) / 1024 / 1024
    print(f"[vip-match] done entries={total_rows} buckets={BUCKETS} size={size_mb:.1f}MB "
          f"max_bucket={max_bytes/1024:.0f}KB time={time.time()-t0:.1f}s rebuilt={rebuild}", flush=True)


if __name__ == "__main__":
    main()
