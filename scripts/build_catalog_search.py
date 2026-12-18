#!/usr/bin/env python3
"""Build the server-side search index used by the Worker local-search API.

The browser never downloads these files. The Worker reads the small gram
buckets to locate candidate title chunks, then scans only those chunks.

Output (data/catalog/search/):
  meta.json        index metadata
  c000.json ...    compact item chunks (each chunk belongs to one category)
  g00.json  ...    gram -> candidate chunk numbers (64 hash buckets)
"""
import json
import os
import re
import sys
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CATALOG_DIR = os.path.join(ROOT, "data", "catalog")
SEARCH_DIR = os.path.join(CATALOG_DIR, "search")
# 全库约 30 万条，按 12000 条一片只切 30 片：
# Pages Functions 单次请求可以一次扫完所有候选分片（含 gram 桶仍 < 50 子请求），
# 搜索结果不再因分片上限被截断，分页也能拿到真实的 total。
CHUNK_SIZE = 12000
BUCKETS = 64
# detail 桶仓（本地副本）：从里面取每条片的海报 URL，直接写进搜索分片，
# 用户搜索时海报随分片一起回来，不用再额外逐条去 detail 桶里找（0 额外请求）。
DETAIL_DIR = os.environ.get("XIAOYAO_DETAIL_DIR") or os.path.join(os.path.dirname(ROOT), "xiaoyao-detail")


def load_pic_map(detail_dir=DETAIL_DIR):
    """扫 detail 桶：src|id -> pic。detail 行格式 [id,name,pic,year,typeName,remarks,from,url]"""
    pic_map = {}
    data_dir = os.path.join(detail_dir, "data")
    if not os.path.isdir(data_dir):
        print(f"[search-index] WARN detail dir not found: {data_dir}", flush=True)
        return pic_map
    for src in sorted(os.listdir(data_dir)):
        sd = os.path.join(data_dir, src)
        if not os.path.isdir(sd):
            continue
        for fn in sorted(os.listdir(sd)):
            if not fn.endswith(".json"):
                continue
            try:
                with open(os.path.join(sd, fn), encoding="utf-8") as f:
                    doc = json.load(f)
            except Exception:
                continue
            for row in doc.get("i") or []:
                if isinstance(row, list) and len(row) > 2 and row[0] is not None and row[2]:
                    pic_map[str(src) + "|" + str(row[0])] = str(row[2])
    return pic_map


def gram_bucket(gram):
    h = 2166136261
    for ch in gram:
        h ^= ord(ch)
        h = (h * 16777619) & 0xFFFFFFFF
    return h % BUCKETS


def compact_text(name, year, sub_name):
    s = f"{name or ''} {year or ''} {sub_name or ''}".lower()
    return re.sub(r"\s+", "", s)


def build_search_index(catalog_dir=CATALOG_DIR):
    meta_path = os.path.join(catalog_dir, "index.json")
    with open(meta_path, encoding="utf-8") as f:
        cat_meta = json.load(f)
    out_dir = os.path.join(catalog_dir, "search")
    os.makedirs(out_dir, exist_ok=True)
    # Clean old generated files only.
    for name in os.listdir(out_dir):
        if re.match(r"^(c\d+|g\d+)\.json$", name) or name == "meta.json":
            try:
                os.remove(os.path.join(out_dir, name))
            except OSError:
                pass

    pic_map = load_pic_map()
    chunk_no = 0
    total = 0
    pic_found = 0
    grams = {}  # gram -> list[chunk_no], filled by chunk sets to avoid duplicates

    for cat in cat_meta.get("categories") or []:
        key = cat.get("key")
        file = cat.get("file") or f"{key}.json"
        path = os.path.join(catalog_dir, file)
        if not os.path.exists(path):
            continue
        with open(path, encoding="utf-8") as f:
            doc = json.load(f)
        sources = doc.get("sources") or []
        subs = doc.get("subs") or []
        arr = doc.get("items") or []
        for start in range(0, len(arr), CHUNK_SIZE):
            part = arr[start:start + CHUNK_SIZE]
            records = []
            chunk_grams = set()
            for it in part:
                if not isinstance(it, list) or len(it) < 5:
                    continue
                vid, name, year = it[0], it[1], it[2] if len(it) > 2 else ""
                si = it[3] if len(it) > 3 else -1
                src_i = it[4] if len(it) > 4 else 0
                episodes = int(it[5]) if len(it) > 5 and it[5] else 0
                mask = int(it[6]) if len(it) > 6 and it[6] else 0
                if mask:
                    lines = bin(mask).count("1")
                else:
                    lines = 1
                sub_name = subs[si]["name"] if isinstance(si, int) and 0 <= si < len(subs) else ""
                src_id = sources[src_i] if isinstance(src_i, int) and 0 <= src_i < len(sources) else (sources[0] if sources else "")
                name = str(name or "")
                year = str(year or "")
                if isinstance(vid, int) and vid > 9007199254740991:
                    vid = str(vid)  # 超过 JS 安全整数 → 字符串避免丢精度
                pic = pic_map.get(str(src_id) + "|" + str(vid), "")
                if pic:
                    pic_found += 1
                records.append([vid, name, year, sub_name, src_id, episodes, lines, pic])
                compact = compact_text(name, year, sub_name)
                for i in range(len(compact)):
                    chunk_grams.add(compact[i])
                    if i + 1 < len(compact):
                        chunk_grams.add(compact[i:i + 2])
            if not records:
                continue
            chunk_doc = {
                "cat": key,
                "name": cat.get("name") or key,
                "items": records,
            }
            cname = f"c{chunk_no:03d}.json"
            with open(os.path.join(out_dir, cname), "w", encoding="utf-8") as f:
                json.dump(chunk_doc, f, ensure_ascii=False, separators=(",", ":"))
            for g in chunk_grams:
                grams.setdefault(g, []).append(chunk_no)
            total += len(records)
            chunk_no += 1

    buckets = [dict() for _ in range(BUCKETS)]
    for g, chunk_list in grams.items():
        buckets[gram_bucket(g)][g] = chunk_list
    for b, mapping in enumerate(buckets):
        with open(os.path.join(out_dir, f"g{b:02d}.json"), "w", encoding="utf-8") as f:
            json.dump(mapping, f, ensure_ascii=False, separators=(",", ":"))

    meta = {
        "v": 2,
        "updated": datetime.now(timezone(timedelta(hours=8))).strftime("%Y-%m-%dT%H:%M:%S+08:00"),
        "total": total,
        "chunks": chunk_no,
        "chunkSize": CHUNK_SIZE,
        "buckets": BUCKETS,
    }
    with open(os.path.join(out_dir, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, separators=(",", ":"))
    print(f"[search-index] {chunk_no} chunks, {len(grams)} grams, {total} titles, pic {pic_found}/{total} ({pic_found*100.0/max(total,1):.1f}%)", flush=True)
    return meta


if __name__ == "__main__":
    target = sys.argv[1] if len(sys.argv) > 1 else CATALOG_DIR
    build_search_index(target)