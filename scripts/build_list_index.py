#!/usr/bin/env python3
"""Build the local browse pagination index (deployed to xiaoyao-list).

运行时浏览器只读本项目静态分页文件，不向上游资源站发任何请求；
本脚本只在构建期读取我们自己的分片仓（与详情桶同源）。

Output:
  <out>/list/<src>/<cat>/pNNN.json
  <out>/list/<src>/<cat>-<sub>/pNNN.json   子分类分页（与主分类同格式；按 type_id 的 sub 映射归组）
      {"cat","source","page","pages","total","updated","items":[[id,name,pic,year,area,remarks,typeName,score],...]}
  <out>/list/meta.json
      {"v":1,"updated","sources":{src:{cat:{total,pages}}},"subs":{src:{"<cat>-<sub>":{total,pages}}},"excluded":[...]}

说明：
  - 分类映射读 scripts/catalog_type_map.json（map[src][tid] = {cat, sub}）；
    映射缺失时按 type_name 关键词兜底归类；归类为 blocked 的条目直接剔除。
  - 屏蔽规则（BLOCK_IDS / BLOCK_WORDS）与 scripts/auto_update.py 保持同步，勿复制第二份规则源。
"""
import argparse
import json
import os
import re
import time
from datetime import datetime, timedelta, timezone

import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGES_INDEX = os.path.join(ROOT, "data", "pages", "index.json")
TYPE_MAP_PATH = os.path.join(ROOT, "scripts", "catalog_type_map.json")

# 与 auto_update.py + config.js BLOCK_WORDS 取并集，保持前端/索引口径一致
BLOCK_WORDS = re.compile(
    r"福利|擦边|擦邊|情色|成人|里番|写真|裸|約炮|约炮|色情|三级|三級|电影解说|解说|预告", re.I
)
BLOCK_IDS = {
    "lz": {45}, "ff": {35, 45}, "yy": {19, 118, 93},
    "hy": {49, 31}, "ry": {35, 45}, "bd": set(), "hh": {39},
    "sub": {28, 44}, "jy": {31, 47},
    "bf": {51, 52}, "kc": {51, 53, 61, 73},
}

RAW_REPOS = {"jy": "mujian-shard-04"}
HEADERS = {"user-agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36"}
PAGE_SIZE = 100
CST = timezone(timedelta(hours=8))

# 与前端 MJ.AREAS 枚举对齐
AREA_KEEP = {"美国", "日本", "韩国", "泰国", "印度", "英国", "法国"}
AREA_MAP = {
    "中国大陆": "大陆", "内地": "大陆", "内地剧": "大陆",
    "中国香港": "香港", "香港": "香港",
    "中国台湾": "台湾", "台湾": "台湾",
}


def norm_area(raw):
    a = str(raw or "").strip()
    if not a:
        return "其它"
    parts = [p.strip() for p in re.split(r"[/／]", a) if p.strip()]
    for p in parts:
        if p in AREA_MAP:
            return AREA_MAP[p]
        if p in AREA_KEEP:
            return p
    return "其它"


def classify_fallback(type_name):
    """config.js classifyType 的 Python 复刻；返回主分类或 ''。"""
    s = str(type_name or "")
    if re.search(r"短剧", s):
        return "short"
    if re.search(r"动漫|动画|漫剧", s):
        return "anime"
    if re.search(r"综艺", s):
        return "variety"
    if re.search(r"纪录|记录", s):
        return "doc"
    if re.search(r"福利|擦边|擦邊", s):
        return "blocked"
    if re.search(r"剧|连续", s):
        return "tv"
    if re.search(r"电影|片", s):
        return "movie"
    return "other"


def shard_urls(src, file):
    yield f"https://xiaoyao-{src}.pages.dev/data/{file}"
    repo = RAW_REPOS.get(src)
    if repo:
        yield f"https://raw.githubusercontent.com/caonima6669/{repo}/main/data/{file}"


def fetch_shard(src, file, cache_dir, timeout=180):
    cache_path = os.path.join(cache_dir, f"{src}_" + file.replace("/", "_"))
    if os.path.exists(cache_path) and os.path.getsize(cache_path) > 1000:
        with open(cache_path, encoding="utf-8") as f:
            return json.load(f)
    last = None
    for url in shard_urls(src, file):
        for attempt in range(3):
            try:
                r = requests.get(url, headers=HEADERS, timeout=timeout)
                if r.status_code != 200:
                    raise RuntimeError(f"HTTP {r.status_code}")
                r.encoding = "utf-8"
                doc = r.json()
                with open(cache_path, "w", encoding="utf-8") as f:
                    json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
                return doc
            except Exception as e:  # noqa: BLE001
                last = e
                if attempt < 2:
                    time.sleep(1.5 + attempt * 2)
    raise RuntimeError(f"{src}/{file}: {last}")


def clean(v, limit=120):
    return str(v or "").strip()[:limit]


ETHIC_DIR = os.path.join(ROOT, "data", "ethic")


def to_record(x, src, tmap):
    """分片原始条目 → (排序元组, 主分类, 子分类)；不符合入库规则返回 None。
    子分类按 type_id 的映射归组，口径与主分类一致。"""
    if not isinstance(x, dict):
        return None
    vid = str(x.get("vod_id") or "")
    name = clean(x.get("vod_name"), 120)
    if not vid or not name:
        return None
    if not x.get("vod_play_url"):
        return None
    try:
        tid = int(x.get("type_id") or 0)
    except (TypeError, ValueError):
        tid = 0
    type_name = clean(x.get("type_name"), 60)
    if tid in BLOCK_IDS.get(src, set()) or BLOCK_WORDS.search(type_name + " " + name):
        return None
    mapped = tmap.get(str(tid)) or tmap.get(tid)
    cat = mapped["cat"] if isinstance(mapped, dict) else ""
    if not cat:
        cat = classify_fallback(type_name)
    if cat == "blocked":
        return None
    pic = str(x.get("vod_pic") or "").strip()
    if pic.startswith("//"):
        pic = "https:" + pic
    score = clean(x.get("vod_douban_score") or x.get("vod_score"), 12)
    if score in ("", "0", "0.0", "0.00"):
        score = ""
    record = [
        vid,
        name,
        pic,
        clean(x.get("vod_year"), 12),
        norm_area(x.get("vod_area")),
        clean(x.get("vod_remarks"), 120),
        type_name,
        score,
    ]
    # 内部保留更新时间用于排序，落盘前去掉
    tup = (str(x.get("vod_time") or ""), vid, record)
    sub = mapped.get("sub") if isinstance(mapped, dict) else ""
    return tup, cat, sub or ""


def build(out_dir, cache_dir, only=None, page_size=PAGE_SIZE):
    pages_index = json.load(open(PAGES_INDEX, encoding="utf-8"))["sources"]
    type_map = json.load(open(TYPE_MAP_PATH, encoding="utf-8"))["map"]
    os.makedirs(cache_dir, exist_ok=True)

    # grouped[src][cat] = [record, ...]
    grouped = {}
    # grouped_subs[src]["<cat>-<sub>"] = [record, ...]（子分类分页，口径与主分类一致，按 type_id 的映射归组）
    grouped_subs = {}
    excluded = []

    for src, conf in pages_index.items():
        if only and src not in only:
            continue
        tmap = type_map.get(src, {})
        seen = 0

        def add_item(x):
            nonlocal seen
            res = to_record(x, src, tmap)
            if not res:
                return
            tup, cat, sub = res
            grouped.setdefault(src, {}).setdefault(cat, []).append(tup)
            if sub:
                grouped_subs.setdefault(src, {}).setdefault(f"{cat}-{sub}", []).append(tup)
            seen += 1

        try:
          for p in conf.get("pages", []):
            doc = fetch_shard(src, p["file"], cache_dir)
            arr = doc.get("items") if isinstance(doc, dict) else doc
            for x in arr or []:
                add_item(x)
            print(f"  {src} {p['file']} ok", flush=True)
          # 伦理片补录（backfill_ethic.py 抓取，未写入分片）：与分片条目同口径入库，避免分页/子分类缺伦理片
          extra_path = os.path.join(ETHIC_DIR, f"{src}.json")
          if os.path.exists(extra_path):
            extra = json.load(open(extra_path, encoding="utf-8"))
            before = seen
            for x in extra or []:
                add_item(x)
            print(f"  {src} ethic extra: +{seen - before} titles", flush=True)
        except Exception as e:  # 单源分片拉取失败：跳过并记入 excluded，不中断整盘构建
            print(f"!! {src} 分片拉取失败，跳过: {e}", flush=True)
            grouped.pop(src, None)
            grouped_subs.pop(src, None)
            excluded.append(src)
            continue
        print(f"{src}: {seen} titles", flush=True)

    meta_sources = {}
    meta_subs = {}
    total_pages = 0
    total_items = 0
    list_root = os.path.join(out_dir, "list")
    if os.path.isdir(list_root):
        for root, _dirs, files in os.walk(list_root):
            for f in files:
                if f.endswith(".json") and f != "meta.json":
                    os.remove(os.path.join(root, f))

    def write_pages(src, cat, tuples):
        tuples.sort(key=lambda t: t[1])
        tuples.sort(key=lambda t: t[0], reverse=True)
        records = [t[2] for t in tuples]
        cat_dir = os.path.join(list_root, src, cat)
        os.makedirs(cat_dir, exist_ok=True)
        pages = (len(records) + page_size - 1) // page_size
        for i in range(pages):
            chunk = records[i * page_size:(i + 1) * page_size]
            page_doc = {
                "cat": cat,
                "source": src,
                "page": i + 1,
                "pages": pages,
                "total": len(records),
                "updated": None,
                "items": chunk,
            }
            with open(os.path.join(cat_dir, f"p{i + 1:03d}.json"), "w", encoding="utf-8") as f:
                json.dump(page_doc, f, ensure_ascii=False, separators=(",", ":"))
        return {"total": len(records), "pages": pages}

    for src, cats in grouped.items():
        meta_sources[src] = {}
        merged = []
        for cat, tuples in cats.items():
            # 稳定排序：先按次要键 id 升序，再按主要键 vod_time 倒序
            meta_sources[src][cat] = write_pages(src, cat, tuples)
            total_pages += meta_sources[src][cat]["pages"]
            total_items += meta_sources[src][cat]["total"]
            merged.extend(tuples)
            print(f"{src}/{cat}: {meta_sources[src][cat]['total']} 条 / {meta_sources[src][cat]['pages']} 页", flush=True)
        # all：跨主分类聚合，按同一时间序合并（页数计入，条数不重复计入 total）
        meta_sources[src]["all"] = write_pages(src, "all", merged)
        total_pages += meta_sources[src]["all"]["pages"]
        print(f"{src}/all: {meta_sources[src]['all']['total']} 条 / {meta_sources[src]['all']['pages']} 页", flush=True)

    # 子分类分页：<src>/<cat>-<sub>/pNNN.json，与主分类同一套行格式，前端同样无限续页
    sub_pages = 0
    sub_items = 0
    for src, subs in grouped_subs.items():
        meta_subs[src] = {}
        for subkey, tuples in subs.items():
            info = write_pages(src, subkey, tuples)
            meta_subs[src][subkey] = info
            sub_pages += info["pages"]
            sub_items += info["total"]
            print(f"{src}/{subkey}: {info['total']} 条 / {info['pages']} 页", flush=True)

    updated = datetime.now(CST).isoformat(timespec="seconds")
    for root, _dirs, files in os.walk(list_root):
        for f in files:
            if f.startswith("p") and f.endswith(".json"):
                fp = os.path.join(root, f)
                doc = json.load(open(fp, encoding="utf-8"))
                doc["updated"] = updated
                with open(fp, "w", encoding="utf-8") as f:
                    json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))

    meta = {
        "v": 1,
        "updated": updated,
        "pageSize": page_size,
        "total": total_items,
        "pages": total_pages,
        "sources": meta_sources,
        "subs": meta_subs,
        "subTotal": sub_items,
        "subPages": sub_pages,
        "excluded": excluded,
    }
    with open(os.path.join(list_root, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, separators=(",", ":"))
    print(f"TOTAL {total_items} 条 / {total_pages} 页 -> {list_root}")
    n_files = sum(len(fs) for _r, _d, fs in os.walk(out_dir))
    print(f"files: {n_files}/20000 ({n_files * 100.0 / 20000:.1f}%)")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="/home/user/xiaoyao-list")
    ap.add_argument("--cache", default="/tmp/list_shard_cache")
    ap.add_argument("--only", default="")
    ap.add_argument("--page-size", type=int, default=PAGE_SIZE)
    a = ap.parse_args()
    build(a.out, a.cache, only=set(filter(None, a.only.split(","))) or None, page_size=a.page_size)
