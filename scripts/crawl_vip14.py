#!/usr/bin/env python3
"""Crawl the fourteenth VIP source (小鸡资源) JSON API into an isolated raw cache.

Source API: https://api.xjzyapi.com/provide/vod
Detail endpoint: ?ac=videolist&pg=N&pagesize=100 (fallback: ac=detail)
Raw cache (resumable):  /home/user/xiaoyao-vip14-cache/raw/0001.json ...
Meta:                   /home/user/xiaoyao-vip14-cache/meta.json
Source categories:      /home/user/xiaoyao-vip14-cache/categories.json

Set VIP14_FETCH_PROXY to a CORS-style proxy endpoint accepting ?url=<encoded>
if the current network cannot reach the origin directly.
"""
import argparse
import gzip
import json
import os
import random
import re
import threading
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone

DEFAULT_API_BASES = [
    "https://api.xjzyapi.com/provide/vod",
]
_env_api = (os.environ.get("VIP14_API_URL") or "").strip()
API_URLS = [x.strip() for x in _env_api.split(",") if x.strip()] if _env_api else DEFAULT_API_BASES[:]
API_URL = API_URLS[0]
PROXY = (os.environ.get("VIP14_FETCH_PROXY") or "").strip()
PAGE_SIZE = int(os.environ.get("VIP14_PAGE_SIZE") or 50)
WORKERS = int(os.environ.get("VIP14_WORKERS") or 4)
TIMEOUT = float(os.environ.get("VIP14_TIMEOUT") or 45)
CACHE_DIR = os.environ.get("VIP14_CACHE_DIR") or "/home/user/xiaoyao-vip14-cache"
RAW_DIR = os.path.join(CACHE_DIR, "raw")
META_PATH = os.path.join(CACHE_DIR, "meta.json")
CAT_PATH = os.path.join(CACHE_DIR, "categories.json")
CST = timezone(timedelta(hours=8))
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")

_tls = threading.local()


def session():
    s = getattr(_tls, "s", None)
    if s is None:
        s = urllib.request.build_opener()
        s.addheaders = [("User-Agent", UA), ("Accept", "*/*"), ("Accept-Encoding", "gzip")]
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


def normalize(v):
    if not isinstance(v, dict):
        return None
    vid = fit_id(v.get("vod_id"))
    name = clip(v.get("vod_name"), 200)
    if vid is None or not name:
        return None
    try:
        tid = int(v.get("type_id") or 0)
    except Exception:
        tid = 0
    try:
        tid1 = int(v.get("type_id_1") or 0)
    except Exception:
        tid1 = 0
    pic = clip(v.get("vod_pic") or v.get("vod_pic_thumb") or "", 600)
    if pic.startswith("//"):
        pic = "https:" + pic
    return {
        "vod_id": vid,
        "type_id": tid,
        "type_id_1": tid1,
        "type_name": clip(v.get("type_name") or v.get("vod_class") or "", 60),
        "vod_name": name,
        "vod_pic": pic,
        "vod_year": clip(v.get("vod_year") or "", 12),
        "vod_area": clip(v.get("vod_area") or "", 60),
        "vod_lang": clip(v.get("vod_lang") or "", 40),
        "vod_remarks": clip(v.get("vod_remarks") or "", 160),
        "vod_time": clip(v.get("vod_time") or "", 40),
        "vod_play_from": clip(v.get("vod_play_from") or "", 20000),
        "vod_play_url": clip(v.get("vod_play_url") or "", 40000),
        "vod_douban_score": clip(v.get("vod_douban_score") or v.get("vod_score") or "", 12),
    }


def xml_text(node, *tags):
    for tag in tags:
        el = node.find(tag)
        if el is not None and el.text:
            val = el.text.strip()
            if val:
                return val
    return ""


def xml_to_dict(node):
    dds = node.findall("./dl/dd")
    if dds:
        play_from = "$$$".join((dd.get("flag") or "line").strip() for dd in dds)
        play_url = "$$$".join((dd.text or "").strip() for dd in dds)
    else:
        dts = [(el.text or "").strip() for el in node.findall("./dt")]
        dds = node.findall("./dd")
        if dds:
            flags = []
            for i, dd in enumerate(dds):
                flag = (dd.get("flag") or "").strip()
                if not flag and i < len(dts):
                    flag = dts[i]
                flags.append(flag or "line")
            play_from = "$$$".join(flags)
            play_url = "$$$".join((dd.text or "").strip() for dd in dds)
        else:
            play_from = xml_text(node, "from", "vod_play_from")
            play_url = xml_text(node, "playurl", "url", "vod_play_url")
    return {
        "vod_id": xml_text(node, "id", "vod_id"),
        "vod_name": xml_text(node, "name", "vod_name"),
        "type_id": xml_text(node, "tid", "type_id"),
        "type_name": xml_text(node, "type", "type_name"),
        "vod_pic": xml_text(node, "pic", "vod_pic"),
        "vod_year": xml_text(node, "year", "vod_year"),
        "vod_area": xml_text(node, "area", "vod_area"),
        "vod_lang": xml_text(node, "lang", "vod_lang"),
        "vod_remarks": xml_text(node, "note", "vod_remarks"),
        "vod_time": xml_text(node, "last", "vod_time"),
        "vod_douban_score": xml_text(node, "score", "vod_douban_score"),
        "vod_play_from": play_from,
        "vod_play_url": play_url,
    }


def clean_xml_text(text):
    text = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", text)
    text = re.sub(r"&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)", "&amp;", text)
    return text


def parse_classes(root):
    out = {}
    for node in root.findall(".//class/ty") + root.findall("./class/ty"):
        raw_id = node.get("id") or xml_text(node, "id")
        try:
            tid = int(raw_id or 0)
        except Exception:
            continue
        name = (node.text or "").strip() or xml_text(node, "name")
        if tid > 0 and name:
            out[tid] = name
    return out


def parse_page_body(body):
    head = body[:200].lstrip()
    if head.startswith(b"{") or head.startswith(b"\xef\xbb\xbf{"):
        d = json.loads(body.decode("utf-8-sig", "replace"))
        if int(d.get("code") or 0) != 1 or not isinstance(d.get("list"), list):
            raise RuntimeError("bad json response: " + str(d.get("msg") or "")[:80])
        items = [x for v in d.get("list") or [] if (x := normalize(v))]
        classes = {}
        for c in d.get("class") or []:
            try:
                tid = int(c.get("type_id") or 0)
            except Exception:
                continue
            name = str(c.get("type_name") or "").strip()
            if tid > 0 and name:
                classes[tid] = name
        return int(d.get("pagecount") or 1), int(d.get("limit") or len(items) or 0), int(d.get("total") or 0), items, classes
    text = clean_xml_text(body.decode("utf-8-sig", "replace"))
    root = ET.fromstring(text)
    lst = root.find("./list")
    pc = int((lst.get("pagecount") if lst is not None else 1) or 1)
    ps = int((lst.get("pagesize") if lst is not None else 0) or 0)
    total = int((lst.get("recordcount") if lst is not None else 0) or 0)
    nodes = root.findall(".//video")
    items = [x for n in nodes if (x := normalize(xml_to_dict(n)))]
    return pc, ps, total, items, parse_classes(root)


def raw_path(pg):
    return os.path.join(RAW_DIR, f"{pg:04d}.json")


def make_target(base, params):
    sep = "&" if "?" in base else "?"
    params = dict(params)
    params.setdefault("limit", params.get("pagesize", PAGE_SIZE))
    target = base + sep + urllib.parse.urlencode(params)
    if PROXY:
        psep = "&" if "?" in PROXY else "?"
        target = PROXY + psep + urllib.parse.urlencode({"url": target})
    return target


def get_url(url, timeout=45):
    r = session().open(url, timeout=timeout)
    data = r.read()
    if (r.headers.get("Content-Encoding") or "").lower() == "gzip":
        data = gzip.decompress(data)
    return data


def choose_api():
    global API_URL
    for base in API_URLS:
        for ac in ("videolist", "detail"):
            try:
                target = make_target(base, {"ac": ac, "pg": 1, "pagesize": PAGE_SIZE})
                raw = get_url(target, timeout=min(TIMEOUT, 20))
                _pc, _ps, _total, items, _classes = parse_page_body(raw)
                if items:
                    API_URL = base
                    return True
            except Exception as e:
                print(f"[vip14] source probe failed {base} {ac}: {str(e)[:110]}", flush=True)
    return False


def fetch_page(pg, force=False):
    path = raw_path(pg)
    if not force and os.path.exists(path):
        try:
            arr = json.load(open(path, encoding="utf-8"))
            if isinstance(arr, list) and arr:
                return {"pg": pg, "cached": True, "count": len(arr), "pagecount": 0, "total": 0, "limit": PAGE_SIZE}
        except Exception:
            try:
                os.remove(path)
            except OSError:
                pass
    last = ""
    for at in range(10):
        try:
            raw = None
            err = None
            for ac in ("videolist", "detail"):
                try:
                    body = get_url(make_target(API_URL, {"ac": ac, "pg": pg, "pagesize": PAGE_SIZE}), timeout=TIMEOUT)
                    raw = parse_page_body(body)
                    if raw[3]:
                        break
                    err = f"empty page ({ac})"
                except Exception as e:
                    err = str(e)[:140]
            if raw is None or not raw[3]:
                raise RuntimeError(err or "empty response")
            pc, ps, total, items, _classes = raw
            tmp = path + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(items, f, ensure_ascii=False, separators=(",", ":"))
            os.replace(tmp, path)
            return {
                "pg": pg,
                "cached": False,
                "count": len(items),
                "pagecount": pc,
                "total": total,
                "limit": ps or PAGE_SIZE,
            }
        except Exception as e:
            last = str(e)[:180]
            if at < 9:
                time.sleep(min(8.0, 0.7 + 0.5 * at + random.random() * 0.8))
    raise RuntimeError(f"page {pg} failed: {last}")


def fetch_class_names():
    try:
        target = make_target(API_URL, {"ac": "list", "pg": 1, "pagesize": 1})
        raw = get_url(target, timeout=min(TIMEOUT, 20))
        text = clean_xml_text(raw.decode("utf-8-sig", "replace"))
        if text.lstrip().startswith("{"):
            data = json.loads(text)
            classes = {}
            for c in data.get("class") or []:
                try:
                    tid = int(c.get("type_id") or 0)
                except Exception:
                    continue
                name = str(c.get("type_name") or "").strip()
                if tid > 0 and name:
                    classes[tid] = name
            if classes:
                return classes
            _pc, _ps, _total, _items, classes = parse_page_body(raw)
            return classes
        root = ET.fromstring(text)
        return parse_classes(root)
    except Exception as e:
        print(f"[vip14] class metadata failed: {str(e)[:100]}", flush=True)
        return {}


def scan_categories(pc):
    cats = fetch_class_names()
    for pg in range(1, pc + 1):
        p = raw_path(pg)
        try:
            arr = json.load(open(p, encoding="utf-8"))
        except Exception:
            continue
        for it in arr:
            tid = int(it.get("type_id") or 0)
            name = str(it.get("type_name") or "").strip()
            if tid > 0 and name and tid not in cats:
                cats[tid] = name
    out = [{"id": k, "name": cats[k]} for k in sorted(cats)]
    tmp = CAT_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    os.replace(tmp, CAT_PATH)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--refresh", action="store_true", help="re-fetch page 1 metadata and all missing pages")
    ap.add_argument("--force", action="store_true", help="re-fetch every raw page even if cached")
    ap.add_argument("--workers", type=int, default=WORKERS)
    a = ap.parse_args()
    os.makedirs(RAW_DIR, exist_ok=True)
    if choose_api():
        print(f"[vip14] source={API_URL}", flush=True)
    else:
        print("[vip14] no healthy source host during probe; retrying primary", flush=True)

    first = fetch_page(1, force=a.force or a.refresh)
    pc = int(first.get("pagecount") or 0)
    total = int(first.get("total") or 0)
    if pc <= 0:
        old = {}
        if os.path.exists(META_PATH):
            old = json.load(open(META_PATH, encoding="utf-8"))
        pc = int(old.get("pagecount") or 1)
        total = int(old.get("total") or 0)
    stamp = datetime.now(CST).strftime("%Y-%m-%dT%H:%M:%S+08:00")
    meta = {
        "pagecount": pc,
        "pagesize": int(first.get("limit") or PAGE_SIZE),
        "total": total,
        "categories": [],
        "updated": stamp,
    }
    tmp = META_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=1)
    os.replace(tmp, META_PATH)
    print(f"[vip14] pagecount={pc} pagesize={meta['pagesize']} total={total} proxy={'yes' if PROXY else 'no'}", flush=True)

    todo = [pg for pg in range(2, pc + 1) if a.force or not os.path.exists(raw_path(pg))]
    print(f"[vip14] missing={len(todo)} workers={a.workers}", flush=True)
    done_now = 0
    total_done = pc - len(todo)
    left = todo
    for rnd in range(1, 8):
        if not left:
            break
        fails = []
        with ThreadPoolExecutor(max_workers=a.workers) as pool:
            futs = {pool.submit(fetch_page, pg, a.force): pg for pg in left}
            for fut in as_completed(futs):
                pg = futs[fut]
                try:
                    fut.result()
                    total_done += 1
                    done_now += 1
                    if done_now % 50 == 0:
                        print(f"[vip14] {total_done}/{pc} (round {rnd}, fails-so-far={len(fails)})", flush=True)
                except Exception as e:
                    fails.append((pg, str(e)[:160]))
        if fails:
            print(f"[vip14] round {rnd} failed {len(fails)}: {[p for p, _ in fails[:20]]}", flush=True)
            time.sleep(2.0 + rnd)
            left = [p for p, _ in fails]
        else:
            left = []
    if left:
        fail_path = os.path.join(CACHE_DIR, "fails.json")
        with open(fail_path, "w") as f:
            json.dump(left, f)
        raise SystemExit(f"[vip14] still missing {len(left)} pages: {left[:30]}")
    cats = scan_categories(pc)
    meta["categories"] = cats
    meta["updated"] = datetime.now(CST).strftime("%Y-%m-%dT%H:%M:%S+08:00")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=1)
    os.replace(tmp, META_PATH)
    print(f"[vip14] crawl complete: {pc} pages, categories={len(cats)}: {[(c['id'], c['name']) for c in cats]}", flush=True)


if __name__ == "__main__":
    main()