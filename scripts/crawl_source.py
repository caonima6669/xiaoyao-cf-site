#!/usr/bin/env python3
"""Full crawl + shard builder for one upstream source (no content blocking).

Raw normalized page cache:  data/pages/<src>-raw/0001.json  (resumable)
Shard bodies (24MB cap):    data/pages/<src>/001.json
First-screen files:         data/top-<src>.json / latest-<src>.json /
                            latest18-<src>.json / home-<src>.json

Usage:
  python3 scripts/crawl_source.py --src lz
  python3 scripts/crawl_source.py --src lz --build-only
"""
import argparse
import heapq
import json
import os
import random
import re
import sys
import threading
import time
import urllib.parse
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone

import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import type_rules  # noqa: E402

DATA = os.path.join(ROOT, "data")
PAGES = os.path.join(DATA, "pages")
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
CAP = 24 * 1024 * 1024
PER_TYPE = 120
CST = timezone(timedelta(hours=8))
STAMP = datetime.now(CST).strftime("%Y-%m-%dT%H:%M:%S+08:00")

SOURCES = {
    "lz": {"url": "https://lzzyapi.com/api.php/provide/vod/from/lzm3u8/at/json/", "kind": "json", "pagesize": 100, "workers": 10},
    "ff": {"url": "http://ffzy.tv/api.php/provide/vod/from/ffm3u8/at/json/", "kind": "json", "pagesize": 100, "workers": 10},
    "yy": {"url": "https://api.yyzy-tv.vip/inc/ldg_api.php", "kind": "xml", "pagesize": None, "workers": 10,
           "headers": {"Referer": "https://www.yyzy-tv.vip/"}},
    "hy": {"url": "https://www.huyaapi.com/api.php/provide/vod/from/hym3u8/at/xml/", "kind": "xml", "pagesize": 100, "workers": 10},
    "ry": {"url": "https://cj.rycjapi.com/api.php/provide/vod/from/rym3u8/at/xml/", "kind": "xml", "pagesize": 100, "workers": 6},
    "bd": {"url": "https://api.apibdzy.com/api.php/provide/vod/at/xml/", "kind": "xml", "pagesize": None, "workers": 8},
    "hh": {"url": "https://hhzyapi.com/api.php/provide/vod/from/hhm3u8/at/xml/", "kind": "xml", "pagesize": 100, "workers": 10},
    "sub": {"url": "https://subocj.com/api.php/provide/vod/from/subm3u8/at/xml/", "kind": "xml", "pagesize": 100, "workers": 10},
    "jy": {"url": "https://jyzyapi.com/provide/vod/from/jinyingm3u8/at/xml/", "kind": "xml", "pagesize": 100, "workers": 10},
    "bf": {"url": "https://apibfzy.com/api.php/provide/vod/at/xml/", "kind": "xml", "pagesize": 100, "workers": 8},
    "kc": {"url": "https://caiji.kuaichezy.top/api.php/provide/vod/from/kcm3u8/at/xml/", "kind": "xml", "pagesize": 100, "workers": 5},
    "mg": {"url": "https://caiji.mgzyapi.com/api.php/provide/vod/from/m3u8/at/xml/", "kind": "xml", "pagesize": 100, "workers": 10},
    "zy": {"url": "https://360zyzz.com/api.php/seaxml/vod/at/xml", "kind": "xml", "pagesize": 100, "workers": 10},
    "jl": {"url": "https://api.juliang.live/api/provide/vod/", "kind": "json", "pagesize": 100, "workers": 12},
    "mj": {"url": "https://mujiziyuan00.com/api.php/provide/vod/", "kind": "xml", "pagesize": 100, "workers": 6,
           "params": {"at": "xml"}},
    "yh": {"url": "https://api.apiyhzy.com/api.php/provide/vod/", "kind": "json", "pagesize": 100, "workers": 16},
    "wj": {"url": "https://api.wujinapi.me/api.php/provide/vod/from/wjm3u8/at/xmlsea/", "kind": "xml", "pagesize": 100, "workers": 12},
    "uk": {"url": "https://api.ukuapi88.com/api.php/provide/vod/from/ukm3u8/at/xml/", "kind": "xml", "pagesize": 100, "workers": 12},
    "gs": {"url": "https://api.guangsuapi.com/api.php/provide/vod/from/gsm3u8/at/xml/", "kind": "xml", "pagesize": 100, "workers": 16},
}

_tls = threading.local()


def session():
    s = getattr(_tls, "s", None)
    if s is None:
        s = requests.Session()
        s.headers.update({"User-Agent": UA, "Accept": "*/*"})
        _tls.s = s
    return s


def clip(v, n):
    return str(v or "").replace("\x00", "").strip()[:n]


def fit_id(raw):
    s = str(raw or "").strip()
    if not s:
        return None
    try:
        n = int(float(s))
    except Exception:
        return s[:64]
    if n <= 0:
        return None
    return n if n <= 9007199254740991 else s


def norm_common(vod_id, name, tid, type_name, pic, year, area, lang, remarks, time_s, score, play_from, play_url, sub=""):
    vid = fit_id(vod_id)
    if vid is None or not name:
        return None
    try:
        tid = int(tid or 0)
    except Exception:
        tid = 0
    if pic.startswith("//"):
        pic = "https:" + pic
    return {
        "vod_id": vid,
        "vod_name": clip(name, 160),
        "vod_sub": clip(sub, 120),
        "vod_pic": clip(pic, 600),
        "type_id": tid,
        "type_id_1": 0,
        "type_name": clip(type_name, 60),
        "vod_year": clip(year, 12),
        "vod_area": clip(area, 60),
        "vod_lang": clip(lang, 40),
        "vod_remarks": clip(remarks, 160),
        "vod_time": clip(time_s, 40),
        "vod_douban_score": clip(score, 12),
        "vod_play_from": clip(play_from, 20000),
        "vod_play_url": clip(play_url, 40000),
    }


def norm_json(v):
    if not isinstance(v, dict):
        return None
    return norm_common(
        v.get("vod_id"), v.get("vod_name"), v.get("type_id"), v.get("type_name"),
        v.get("vod_pic") or "", v.get("vod_year") or "", v.get("vod_area") or "",
        v.get("vod_lang") or "", v.get("vod_remarks") or "", v.get("vod_time") or "",
        v.get("vod_douban_score") or v.get("vod_score") or "",
        v.get("vod_play_from") or "", v.get("vod_play_url") or "",
        v.get("vod_sub") or "",
    )


def norm_xml(node):
    def t(tag):
        el = node.find(tag)
        return (el.text or "").strip() if el is not None and el.text else ""
    dds = node.findall("./dl/dd")
    play_from = "$$$".join((dd.get("flag") or "line").strip() for dd in dds)
    play_url = "$$$".join((dd.text or "").strip() for dd in dds)
    if not play_url:
        # some maccms XML variants use <dl><dd><![CDATA[flag$url]]></dd>
        play_from = play_from or t("from")
        play_url = t("playurl") or t("url")
    return norm_common(
        t("id"), t("name"), t("tid"), t("type"), t("pic"), t("year"), t("area"),
        t("lang"), t("note"), t("last"), t("score"), play_from, play_url, t("subname"),
    )


def parse_response(src, body):
    kind = SOURCES[src]["kind"]
    if kind == "json":
        d = json.loads(body.decode("utf-8", "replace"))
        arr = d.get("list") or []
        pc = int(d.get("pagecount") or 1)
        ps = int(d.get("limit") or len(arr) or 0)
        items = [x for v in arr if (x := norm_json(v)) and not type_rules.is_commentary(src, x.get("type_id"), x.get("type_name"), x.get("vod_name"))]
        return pc, ps, items
    text = body.decode("utf-8", "replace")
    # 上游描述里偶尔混入 XML 1.0 非法控制字符 / 未转义 &，清洗后再解析
    text = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", text)
    text = re.sub(r"&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)", "&amp;", text)
    root = ET.fromstring(text)
    lst = root.find("./list")
    pc = int((lst.get("pagecount") if lst is not None else 1) or 1)
    ps = int((lst.get("pagesize") if lst is not None else 0) or 0)
    nodes = root.findall(".//video")
    items = [x for n in nodes if (x := norm_xml(n)) and not type_rules.is_commentary(src, x.get("type_id"), x.get("type_name"), x.get("vod_name"))]
    return pc, ps, items


def page_url(src, pg):
    cfg = SOURCES[src]
    params = {"ac": "videolist", "pg": pg}
    params.update(cfg.get("params") or {})
    if cfg.get("pagesize"):
        params["pagesize"] = cfg["pagesize"]
    url = cfg["url"] + "?" + urllib.parse.urlencode(params)
    return url


def get_bytes(src, url, timeout=28, attempts=10):
    cfg = SOURCES[src]
    headers = dict(cfg.get("headers") or {})
    last = ""
    for at in range(attempts):
        try:
            r = session().get(url, timeout=timeout, headers=headers)
            if r.status_code != 200:
                last = f"HTTP {r.status_code}"
                raise RuntimeError(last)
            body = r.content
            head = body[:200].lstrip()
            if cfg["kind"] == "json":
                if not head.startswith(b"{"):
                    last = "not json: " + head[:40].decode("utf-8", "replace")
                    raise RuntimeError(last)
            else:
                if not (head.startswith(b"<?xml") or head.startswith(b"<rss")):
                    last = "not xml: " + head[:40].decode("utf-8", "replace")
                    raise RuntimeError(last)
            return body
        except Exception as e:
            if str(e) != last:
                last = str(e)[:160]
            if at + 1 < attempts:
                time.sleep(min(2.5, 0.35 + 0.25 * at + random.random() * 0.35))
    raise RuntimeError(f"fetch failed: {last}")


def raw_path(src, pg):
    return os.path.join(PAGES, f"{src}-raw", f"{pg:04d}.json")


def fetch_page(src, pg):
    path = raw_path(src, pg)
    if os.path.exists(path):
        try:
            arr = json.load(open(path, encoding="utf-8"))
            return {"pg": pg, "cached": True, "count": len(arr), "pagecount": 0, "pagesize": 0}
        except Exception:
            os.remove(path)
    body = get_bytes(src, page_url(src, pg))
    try:
        pc, ps, items = parse_response(src, body)
    except Exception as e:
        raise RuntimeError(f"parse pg{pg}: {e}")
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(items, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)
    return {"pg": pg, "cached": False, "count": len(items), "pagecount": pc, "pagesize": ps}


def crawl(src):
    cfg = SOURCES[src]
    os.makedirs(os.path.join(PAGES, f"{src}-raw"), exist_ok=True)
    meta_path = os.path.join(PAGES, f"{src}-crawl-meta.json")
    if os.path.exists(meta_path) and os.path.exists(raw_path(src, 1)):
        meta = json.load(open(meta_path, encoding="utf-8"))
    else:
        res = fetch_page(src, 1)
        meta = {"pagecount": res["pagecount"], "pagesize": res["pagesize"], "updated": STAMP}
        with open(meta_path, "w", encoding="utf-8") as f:
            json.dump(meta, f, ensure_ascii=False)
    pc = int(meta.get("pagecount") or 1)
    print(f"[{src}] pagecount={pc} pagesize={meta.get('pagesize')}", flush=True)
    todo = [pg for pg in range(2, pc + 1) if not os.path.exists(raw_path(src, pg))]
    print(f"[{src}] missing={len(todo)}", flush=True)
    workers = int(os.environ.get(f"{src.upper()}_WORKERS") or os.environ.get("CRAWL_WORKERS") or cfg.get("workers") or 8)
    done_now = 0
    total_done = pc - len(todo)

    def run_batch(pages, rounds=3):
        nonlocal total_done, done_now
        left = list(pages)
        for rnd in range(1, rounds + 1):
            if not left:
                return []
            fails = []
            with ThreadPoolExecutor(max_workers=workers) as pool:
                futs = {pool.submit(fetch_page, src, pg): pg for pg in left}
                for fut in as_completed(futs):
                    pg = futs[fut]
                    try:
                        fut.result()
                        total_done += 1
                        done_now += 1
                        if done_now % 200 == 0:
                            print(f"[{src}] {total_done}/{pc} (round {rnd}, fails-so-far={len(fails)})", flush=True)
                    except Exception as e:
                        fails.append((pg, str(e)[:140]))
            if fails:
                print(f"[{src}] round {rnd} failed {len(fails)}: {[p for p,_ in fails[:12]]}", flush=True)
                # retry failures after a short breather
                time.sleep(1.5 + rnd)
                left = [p for p, _ in fails]
            else:
                left = []
        return left

    left = run_batch(todo, rounds=3)
    if left:
        print(f"[{src}] !! still missing {len(left)} pages: {left[:30]}", flush=True)
        with open(os.path.join(PAGES, f"{src}-crawl-fails.json"), "w") as f:
            json.dump(left, f)
        raise SystemExit(2)
    print(f"[{src}] crawl complete: {pc} pages", flush=True)


def dump(path, obj):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


def build(src):
    raw_dir = os.path.join(PAGES, f"{src}-raw")
    out_dir = os.path.join(PAGES, src)
    os.makedirs(out_dir, exist_ok=True)
    for old in os.listdir(out_dir):
        if old.endswith(".json"):
            os.remove(os.path.join(out_dir, old))
    raw_files = sorted(f for f in os.listdir(raw_dir) if f.endswith(".json"))
    print(f"[{src}] build from {len(raw_files)} raw pages", flush=True)

    seen = set()
    counts = {}
    heaps = {}
    latest_heap = []
    total = 0
    seq = 0
    chunk_idx, chunk_count, chunk_bytes = 1, 0, 0
    pages_meta = []
    fh = open(os.path.join(out_dir, f"{chunk_idx:03d}.json.tmp"), "w", encoding="utf-8")
    fh.write('{"items":[')

    def close_chunk():
        nonlocal fh, chunk_idx, chunk_count, chunk_bytes
        fh.write("]}")
        fh.close()
        tmp = os.path.join(out_dir, f"{chunk_idx:03d}.json.tmp")
        final = os.path.join(out_dir, f"{chunk_idx:03d}.json")
        os.replace(tmp, final)
        pages_meta.append({"file": f"{src}/{chunk_idx:03d}.json", "page": chunk_idx,
                           "count": chunk_count, "bytes": os.path.getsize(final)})
        print(f"[{src}] {chunk_idx:03d}.json: {chunk_count} items, {os.path.getsize(final)/1048576:.2f} MB", flush=True)
        chunk_idx += 1
        chunk_count = 0
        chunk_bytes = 0

    for fn in raw_files:
        with open(os.path.join(raw_dir, fn), encoding="utf-8") as f:
            batch = json.load(f)
        for it in batch:
            if type_rules.is_commentary(src, it.get("type_id"), it.get("type_name"), it.get("vod_name")):
                continue
            vid = it.get("vod_id")
            key = str(vid)
            if key in seen:
                continue
            seen.add(key)
            total += 1
            tid = int(it.get("type_id") or 0)
            counts[str(tid)] = counts.get(str(tid), 0) + 1
            tkey = str(it.get("vod_time") or "")
            seq += 1
            # per-type top120
            h = heaps.setdefault(tid, [])
            if len(h) < PER_TYPE:
                heapq.heappush(h, (tkey, seq, it))
            elif tkey > h[0][0]:
                heapq.heapreplace(h, (tkey, seq, it))
            if len(latest_heap) < 120:
                heapq.heappush(latest_heap, (tkey, seq, it))
            elif tkey > latest_heap[0][0]:
                heapq.heapreplace(latest_heap, (tkey, seq, it))

            body = json.dumps(it, ensure_ascii=False, separators=(",", ":"))
            size = len(body.encode()) + 1
            if chunk_bytes and chunk_bytes + size > CAP:
                close_chunk()
                fh = open(os.path.join(out_dir, f"{chunk_idx:03d}.json.tmp"), "w", encoding="utf-8")
                fh.write('{"items":[')
            if chunk_count:
                fh.write(",")
            fh.write(body)
            chunk_count += 1
            chunk_bytes += size
        del batch
    if chunk_count:
        close_chunk()
    else:
        fh.write("]}")
        fh.close()
        try:
            os.remove(os.path.join(out_dir, f"{chunk_idx:03d}.json.tmp"))
        except OSError:
            pass

    index_path = os.path.join(PAGES, "index.json")
    idx = {}
    if os.path.exists(index_path):
        try:
            idx = json.load(open(index_path, encoding="utf-8"))
        except Exception:
            idx = {}
    idx.setdefault("pageLimitMB", 24)
    idx.setdefault("sources", {})[src] = {"pages": pages_meta}
    idx["updated"] = STAMP
    dump(index_path, idx)
    print(f"[{src}] shards: {len(pages_meta)}, items={total}", flush=True)

    groups = {}
    cat_top = {c: [] for c in ("movie", "tv", "variety", "anime", "short")}
    for tid, h in heaps.items():
        arr = [it for _, _, it in sorted(h, key=lambda x: (x[0], x[1]), reverse=True)]
        groups[str(tid)] = arr
        tname = arr[0].get("type_name") if arr else ""
        cat, _sub, _mapped = type_rules.classify(src, tid, tname, arr[0].get("vod_name") if arr else "")
        if cat in cat_top:
            cat_top[cat].extend(arr)
    for c in cat_top:
        cat_top[c].sort(key=lambda x: str(x.get("vod_time") or ""), reverse=True)
        cat_top[c] = cat_top[c][:18]

    latest = [it for _, _, it in sorted(latest_heap, key=lambda x: (x[0], x[1]), reverse=True)]
    dump(os.path.join(DATA, f"latest-{src}.json"),
         {"updated": STAMP, "source": src, "total": total, "count": len(latest), "items": latest})
    dump(os.path.join(DATA, f"latest18-{src}.json"),
         {"updated": STAMP, "total": total, "items": latest[:18]})
    dump(os.path.join(DATA, f"top-{src}.json"),
         {"updated": STAMP, "source": src, "top": PER_TYPE, "counts": counts, "items": groups})
    dump(os.path.join(DATA, f"home-{src}.json"),
         {"updated": STAMP, "source": src, "cats": cat_top})

    # type-name stats for audit
    tn = {}
    for fn in raw_files[:1]:
        pass
    # derive names from top groups + counts; full names saved below from all heaps only (top120 each covers all types)
    for tid, arr in groups.items():
        if arr:
            tn[tid] = arr[0].get("type_name") or ""
    dump(os.path.join(PAGES, f"{src}-types.json"), {"counts": counts, "names": tn})
    print(f"[{src}] counts={json.dumps(counts, ensure_ascii=False)}", flush=True)
    print(f"[{src}] DONE total={total}", flush=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True)
    ap.add_argument("--build-only", action="store_true")
    a = ap.parse_args()
    src = a.src.strip()
    if src not in SOURCES:
        raise SystemExit(f"unknown src {src}")
    if not a.build_only:
        crawl(src)
    build(src)


if __name__ == "__main__":
    main()
