#!/usr/bin/env python3
"""A 号电影院 · 每日增量精灵图（GitHub Actions 里跑，不靠云主机）

每天新片的海报 → 补进封面精灵图（当前 covers 追加新 sheet，到 19,900 自动切 covers3 + data/sprite 索引桶补条目）：
  1) 候选：今天 auto_update 采到的 fresh 条目的海报 URL（过滤规则同 update_list：解说/体育等不要）
  2) 查线上索引 data/sprite/bXXX.bin（fnv1a32(归一化 URL) >> 20 分桶，7 字节/条：u32 hash + u24 slot）
     已有 → 跳过
  3) 没有的 → 直连原图床下载（Referer=图床根），下不来的直接放弃（前端自动回退直连原图）
  4) 排槽：slot = sheet*100 + k，sheet 从 manifests/sprite_state.json 的 next_sheet 递增；
     每格 140×200，整张 1400×2000 webp q78（和云主机拼图一个规格）。
     covers 是 immutable 长缓存，老 sheet 一律不改：每天从新 sheet 开始排（残格空着，浪费几个槽无所谓）
  5) 新 sheet 传当前 covers（到阈值自动切 covers3）（check-missing → upload → upsert → deployment，写回对应 covers manifest）
  6) 新条目写回对应桶 bXXX.bin + meta.json → 作为 changed 返回，由 update_site 并进同一次 xiaoyao 部署 + bump 版本号

注意：VIP 索引上线前直接跳过（看线上 meta.json 的 vip 标记；老索引没这字段才退回 entries<2,500,000 判断），
      避免和云主机的大流水线打架。用标记不用条目数：以后删线路/删数据条目掉下来也不会误停。
"""
import glob
import io
import json
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor

import requests
from PIL import Image, ImageOps

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import type_rules  # noqa: E402
from cf_pages_api import CF, file_hash, load_manifest, log, save_manifest  # noqa: E402
import split_state  # noqa: E402

ORIGIN = "https://xiaoyao-9dw.pages.dev"
PROJECT = "xiaoyao"
COV_PROJECT = "xiaoyao-covers2"
MANIFEST = os.path.join(ROOT, "manifests", PROJECT + ".tsv.gz")
COV_MANIFEST = os.path.join(ROOT, "manifests", COV_PROJECT + ".tsv.gz")
STATE = os.path.join(ROOT, "manifests", "sprite_state.json")
SPRITE_HEADERS = b"/*\n  Cache-Control: public, max-age=31536000, immutable\n"
MIN_ENTRIES = 2500000
TW, TH, PER = 140, 200, 100
# 普通 / VIP 精灵图编号物理隔离（前端 sheet 文件名是 5 位：00000..99999）：
# 普通更新只用 0..59999；VIP 专用 60000..99999，各自独立计数器，互不占用
ORDINARY_SHEET_LIMIT = 60000
VIP_SHEET_START = 60000
SHEET_LIMIT = 100000
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36"

SESS = requests.Session()
SESS.headers.update({"User-Agent": UA})

# 可选本地缩略图缓存：云主机长时间补图时进程被杀也不丢已下载进度（失败也落标记，不反复重试）
THUMB_CACHE = os.environ.get("SPRITE_THUMB_CACHE") or ""


def _thumb_cache_paths(h):
    d = os.path.join(THUMB_CACHE, "%02x" % (h & 0xFF))
    base = os.path.join(d, "%08x" % h)
    return base + ".webp", base + ".bad"


def _cached_thumb(h):
    if not THUMB_CACHE:
        return None, False
    okp, badp = _thumb_cache_paths(h)
    if os.path.exists(badp):
        return None, True
    try:
        im = Image.open(okp)
        im.load()
        return im.convert("RGB"), True
    except Exception:  # noqa: BLE001
        return None, False


def _save_thumb(h, th):
    if not THUMB_CACHE or th is None:
        return
    okp, _ = _thumb_cache_paths(h)
    try:
        os.makedirs(os.path.dirname(okp), exist_ok=True)
        tmp = f"{okp}.tmp.{os.getpid()}"
        th.save(tmp, "WEBP", quality=90, method=4)
        os.replace(tmp, okp)
    except Exception:  # noqa: BLE001
        pass


def _mark_bad(h):
    if not THUMB_CACHE:
        return
    _, badp = _thumb_cache_paths(h)
    try:
        os.makedirs(os.path.dirname(badp), exist_ok=True)
        open(badp, "wb").close()
    except Exception:  # noqa: BLE001
        pass


def fetch_thumb(item):
    h, u = item
    th, cached = _cached_thumb(h)
    if cached:
        return th
    th = load_thumb(u)
    if th is not None:
        _save_thumb(h, th)
    else:
        _mark_bad(h)
    return th


def fetch(rel, timeout=90):
    cache_path = ""
    if THUMB_CACHE:
        cache_dir = os.environ.get("SPRITE_HTTP_CACHE") or os.path.join(os.path.dirname(THUMB_CACHE), "sprite_http_cache")
        cache_path = os.path.join(cache_dir, rel.replace("/", "__"))
        try:
            if time.time() - os.path.getmtime(cache_path) < 21600:
                with open(cache_path, "rb") as f:
                    return f.read()
        except Exception:  # noqa: BLE001
            pass
    url = f"{ORIGIN}/{rel.lstrip('/')}?u={int(time.time())}"
    last = None
    for attempt in range(5):
        try:
            r = SESS.get(url, timeout=timeout)
            if r.status_code == 404:
                return None
            if r.status_code != 200:
                raise RuntimeError(f"HTTP {r.status_code}")
            if cache_path:
                try:
                    os.makedirs(os.path.dirname(cache_path), exist_ok=True)
                    tmp = f"{cache_path}.tmp.{os.getpid()}"
                    with open(tmp, "wb") as f:
                        f.write(r.content)
                    os.replace(tmp, cache_path)
                except Exception:  # noqa: BLE001
                    pass
            return r.content
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(min(30, 1 + attempt * attempt * 2))
    raise RuntimeError(f"fetch {rel}: {last}")


# ---- 与前端 api.js / build_sprite_index.py 完全同一套归一化 & hash ----
def norm(u):
    u = str(u or "").strip()
    i = u.find("#err")
    if i > -1:
        u = u[:i]
    u = u.strip()
    if not u:
        return ""
    if u.startswith("//"):
        u = "https:" + u
    if u.startswith("http://"):
        u = "https://" + u[7:]
    return u


def fnv1a32(s):
    h = 2166136261
    b = s.encode("utf-16-le")
    for i in range(0, len(b), 2):
        h ^= b[i] | (b[i + 1] << 8)
        h = (h * 16777619) & 0xFFFFFFFF
    return h


def parse_bin(b):
    out = []
    for i in range(0, len(b) - 6, 7):
        out.append((int.from_bytes(b[i:i + 4], "little"), int.from_bytes(b[i + 4:i + 7], "little")))
    return out


def build_bin(pairs):
    pairs.sort(key=lambda x: x[0])
    buf = bytearray()
    for h, slot in pairs:
        buf += h.to_bytes(4, "little") + slot.to_bytes(3, "little")
    return bytes(buf)


def load_thumb(u):
    """下载一张海报 → 140×200 缩略（ImageOps.fit / BILINEAR），失败返回 None。"""
    parts = u.split("/")
    host = parts[2] if u.startswith("http") and len(parts) > 3 else ""
    ref = (parts[0] + "//" + host + "/") if host else ""
    for attempt in range(2):
        try:
            r = requests.get(u, headers={"User-Agent": UA, "Referer": ref}, timeout=25)
            if r.status_code == 200 and len(r.content) > 200:
                im = Image.open(io.BytesIO(r.content))
                im.load()
                im = im.convert("RGB")
                return ImageOps.fit(im, (TW, TH), Image.BILINEAR)
        except Exception:  # noqa: BLE001
            pass
        time.sleep(0.6 + attempt)
    return None


def _load_meta_and_gate():
    """能不能开工：以线上 meta.json 的 vip 标记为准（云主机全量建索引时写上 "vip":true）。
    老索引没有该字段时才退回 entries >= 2,500,000 的老判断（VIP 索引上线前 entries≈216万）。
    不拿 entries 当门槛：以后删线路/删数据索引条目掉下来也不会误判成"没上线"而停更。"""
    meta_raw = fetch("data/sprite/meta.json")
    if not meta_raw:
        log("sprite: meta.json missing, skip")
        return None, 0
    meta = json.loads(meta_raw)
    entries = int(meta.get("entries") or 0)
    if not meta.get("vip") and entries < MIN_ENTRIES:
        log(f"sprite: VIP 索引还没上线（meta.vip 未标记，entries={entries}），skip")
        return None, 0
    return meta, entries


def update(fresh_by_source):
    """每日更新用：候选 = 今天新片的海报 URL。返回 (changed, stats)：changed = {xiaoyao 相对路径: bytes}（索引桶 + meta.json）。"""
    stats = {"cand": 0, "have": 0, "new": 0, "ok": 0, "fail": 0, "sheets": 0, "next_sheet": None}
    meta, entries = _load_meta_and_gate()
    if meta is None:
        return {}, stats

    # 1) 今天新片的海报 URL（判重按 fnv1a32(norm(url))）
    cand, seen = [], set()
    for src, fresh in (fresh_by_source or {}).items():
        for it in fresh or []:
            vid = str(it.get("vod_id") or "")
            name = str(it.get("vod_name") or "").strip()
            if not vid or not name or not it.get("vod_play_url"):
                continue
            try:
                tid = int(it.get("type_id") or 0)
            except (TypeError, ValueError):
                tid = 0
            cat, _sub, _mapped = type_rules.classify(src, tid, str(it.get("type_name") or ""), name)
            if not cat:
                continue
            u = norm(it.get("vod_pic"))
            if not u:
                continue
            h = fnv1a32(u)
            if h in seen:
                continue
            seen.add(h)
            cand.append((h, u))
    stats["cand"] = len(cand)
    if not cand:
        log("sprite: no candidate poster")
        return {}, stats
    return _apply(cand, meta, entries, stats, state_key="next_sheet", default_sheet=25481, sheet_limit=ORDINARY_SHEET_LIMIT)


def update_urls(urls):
    """VIP 线路更新用（独立的 vip-update workflow）：候选 = 给定 URL 列表（VIP 线路全部封面的 URL；
    索引里已有的跳过，没有的才下载→拼新 sheet→传 covers2→索引桶补条目）。返回 (changed, stats)。"""
    stats = {"cand": 0, "have": 0, "new": 0, "ok": 0, "fail": 0, "sheets": 0, "next_sheet": None}
    meta, entries = _load_meta_and_gate()
    if meta is None:
        return {}, stats
    cand, seen = [], set()
    for raw in urls or []:
        u = norm(raw)
        if not u:
            continue
        h = fnv1a32(u)
        if h in seen:
            continue
        seen.add(h)
        cand.append((h, u))
    stats["cand"] = len(cand)
    if not cand:
        log("sprite(vip): no candidate poster")
        return {}, stats
    return _apply(cand, meta, entries, stats, state_key="next_sheet_vip", default_sheet=VIP_SHEET_START, sheet_limit=SHEET_LIMIT)


def _apply(cand, meta, entries, stats, state_key="next_sheet", default_sheet=25481, sheet_limit=SHEET_LIMIT):
    # 2) 查现有索引（只拉候选涉及的桶）
    need_buckets = sorted({h >> 20 for h, _ in cand})

    def _get_bucket(bk):
        return bk, (fetch("data/sprite/b%03x.bin" % bk) or b"")

    raw_by_bucket = {}
    with ThreadPoolExecutor(max_workers=4) as ex:
        for bk, raw in ex.map(_get_bucket, need_buckets):
            raw_by_bucket[bk] = raw
    pairs_by_bucket = {bk: parse_bin(raw) for bk, raw in raw_by_bucket.items()}
    have_sets = {bk: {h for h, _ in ps} for bk, ps in pairs_by_bucket.items()}

    new = []
    for h, u in cand:
        if h in have_sets[h >> 20]:
            stats["have"] += 1
        else:
            new.append((h, u))
    stats["new"] = len(new)
    log(f"sprite: cand={stats['cand']} have={stats['have']} new={stats['new']}")
    if THUMB_CACHE:
        log(f"sprite: thumb cache={THUMB_CACHE}")
    if not new:
        return {}, stats

    # 3) 下载新海报（失败就不要了，前端自动回退原图直连）
    # 分批下载 + 满 100 格就立即拼成一张 sheet，只保留当前这一张的缩略图，避免几万张图一起占内存
    try:
        st = json.loads(open(STATE, encoding="utf-8").read())
    except Exception:  # noqa: BLE001
        st = {}
    if not isinstance(st, dict):
        st = {}
    next_sheet = int(st.get(state_key) or default_sheet)
    if next_sheet < 0 or next_sheet >= sheet_limit:
        raise RuntimeError(f"sheet 号段不可用：{state_key}={next_sheet}（上限 {sheet_limit}）")
    dl_workers = max(1, int(os.environ.get("SPRITE_DL_WORKERS", "16")))
    dl_chunk = 600
    total_new = len(new)
    ok_slots = []          # (hash, slot)
    dead_hashes = []       # 下载失败/死图 hash（写入 manifests/vip_dead_pics.txt，采集构建时直接丢弃）
    sheet_bytes = {}
    pending = []           # (hash, thumb)
    sheet_no = next_sheet
    sheet_prefix = "v" if state_key == "next_sheet_vip" else "s"  # VIP 用 v 开头，普通用 s 开头

    def flush_sheet():
        nonlocal sheet_no
        if not pending:
            return
        canvas = Image.new("RGB", (TW * 10, TH * 10), (24, 24, 24))
        for k, (h, th) in enumerate(pending):
            canvas.paste(th, ((k % 10) * TW, (k // 10) * TH))
            ok_slots.append((h, sheet_no * PER + k))
        bio = io.BytesIO()
        canvas.save(bio, "WEBP", quality=78)
        sheet_bytes["%s%05d.webp" % (sheet_prefix, sheet_no)] = bio.getvalue()
        sheet_no += 1
        pending.clear()

    ok_n = 0
    for start in range(0, total_new, dl_chunk):
        batch = new[start:start + dl_chunk]
        with ThreadPoolExecutor(max_workers=dl_workers) as ex:
            thumbs = list(ex.map(fetch_thumb, batch))
        for (h, _u), th in zip(batch, thumbs):
            if th is None:
                dead_hashes.append(h)
                continue
            ok_n += 1
            pending.append((h, th))
            if len(pending) >= PER:
                flush_sheet()
        del thumbs
        if start and (start // dl_chunk) % 5 == 0:
            log(f"sprite: download {min(start + dl_chunk, total_new)}/{total_new} ok={ok_n} sheets={len(sheet_bytes)}")
    flush_sheet()
    stats["ok"] = ok_n
    stats["fail"] = total_new - ok_n
    stats["sheets"] = len(sheet_bytes)
    stats["dead_hashes"] = dead_hashes
    log(f"sprite: downloaded {ok_n}/{total_new}")
    if not ok_slots:
        return {}, stats
    used_sheets = (len(ok_slots) + PER - 1) // PER
    if next_sheet + used_sheets > sheet_limit:
        raise RuntimeError(f"sheet 号段超限：{state_key} 从 {next_sheet} 起需 {used_sheets} 张，上限 {sheet_limit}")

    # 5) 选当前 covers 项目：老仓 manifest 行数到阈值(19,900)就冻结，新 sheet 改传预建的新 covers3
    split_st = split_state.load()
    cv = split_st["covers"]
    threshold = int(split_st.get("threshold") or 19900)
    old_cov = cv["old"]
    new_cov = cv["new"]
    switched_now = False
    if cv.get("split"):
        cov_project = new_cov
        cov_manifest_path = split_state.manifest_path(cov_project)
        cov_manifest = load_manifest(cov_manifest_path)
    else:
        old_manifest_path = split_state.manifest_path(old_cov)
        old_manifest = load_manifest(old_manifest_path)
        if len(old_manifest) + len(sheet_bytes) >= threshold:
            switched_now = True
            cov_project = new_cov
            cov_manifest_path = split_state.manifest_path(cov_project)
            cov_manifest = load_manifest(cov_manifest_path)
            log(f"sprite: covers {old_cov} files={len(old_manifest)}+{len(sheet_bytes)} >= {threshold}, freeze -> {cov_project}")
        else:
            cov_project = old_cov
            cov_manifest_path = old_manifest_path
            cov_manifest = old_manifest
    # 发布前查重：任何 covers 清单里已有同名 sheet 就中止，绝不覆盖
    existing_rels = set(cov_manifest)
    for mp in glob.glob(os.path.join(ROOT, "manifests", "*covers*.tsv.gz")):
        existing_rels.update(load_manifest(mp))
    dups = sorted(set(sheet_bytes) & existing_rels)
    if dups:
        raise RuntimeError(f"sheet 编号冲突（已存在）：{', '.join(dups[:10])}，中止部署")

    cf = CF()
    jwt = cf.upload_token(cov_project)
    rel_hash = {}
    for rel, data in sheet_bytes.items():
        hsh = file_hash(rel, data)
        rel_hash[rel] = hsh
        cov_manifest[rel] = hsh
    missing = set(cf.check_missing(jwt, [rel_hash[r] for r in sheet_bytes]))
    to_upload = [(rel, rel_hash[rel], data) for rel, data in sheet_bytes.items() if rel_hash[rel] in missing]
    up_hashes = [h for _rel, h, _data in to_upload]
    if to_upload:
        up_workers = max(1, int(os.environ.get("SPRITE_UPLOAD_WORKERS") or os.environ.get("VIP_UPLOAD_WORKERS") or "8"))
        total_up = len(to_upload)

        def _upload_one(item):
            rel, h, data = item
            cf.upload(jwt, rel, h, data)
            return h

        if up_workers > 1 and total_up > 1:
            with ThreadPoolExecutor(max_workers=up_workers) as ex:
                for i, _h in enumerate(ex.map(_upload_one, to_upload), 1):
                    if i % 50 == 0 or i == total_up:
                        log(f"sprite: upload {i}/{total_up}")
        else:
            for i, item in enumerate(to_upload, 1):
                _upload_one(item)
                if i % 50 == 0 or i == total_up:
                    log(f"sprite: upload {i}/{total_up}")
    if up_hashes:
        cf.upsert_hashes(jwt, sorted(set(up_hashes)))
    cf.deploy(cov_project, cov_manifest, special_files={"_headers": SPRITE_HEADERS},
              message=time.strftime(f"{cov_project} 每日增量精灵图 %Y-%m-%d UTC", time.gmtime()))
    save_manifest(cov_manifest_path, cov_manifest)
    if switched_now:
        cv["split"] = True
        # 普通 / VIP 两段分别记录切到 covers3 的起始 sheet 号
        cv["split_sheet"] = int(st.get("next_sheet") or next_sheet)
        cv["split_sheet_vip"] = int(st.get("next_sheet_vip") or VIP_SHEET_START)
        split_st["covers"] = cv
        split_state.save(split_st)
    log(f"sprite: {cov_project} +{len(sheet_bytes)} sheets (uploaded {len(up_hashes)} assets)")

    # 6) 索引桶 + meta → 交给 update_site 并进 xiaoyao 的部署
    changed = {}
    touched = set()
    for h, slot in ok_slots:
        bk = h >> 20
        pairs_by_bucket[bk].append((h, slot))
        touched.add(bk)
    for bk in touched:
        changed["data/sprite/b%03x.bin" % bk] = build_bin(pairs_by_bucket[bk])
    meta["entries"] = entries + len(ok_slots)
    meta["updated"] = time.strftime("%Y-%m-%dT%H:%M:%S+08:00", time.localtime(time.time() + 8 * 3600))
    changed["data/sprite/meta.json"] = json.dumps(meta, separators=(",", ":")).encode("utf-8")

    new_next = next_sheet + used_sheets
    try:
        cur = json.loads(open(STATE, encoding="utf-8").read())
        if not isinstance(cur, dict):
            cur = {}
    except Exception:  # noqa: BLE001
        cur = {}
    cur[state_key] = new_next
    cur["updated"] = time.strftime("%Y-%m-%d %H:%M:%S")
    tmp = STATE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(cur, f)
    os.replace(tmp, STATE)
    stats["next_sheet"] = new_next
    log(f"sprite: +{len(ok_slots)} posters -> {used_sheets} sheets "
        f"({sheet_prefix}{next_sheet:05d}..{sheet_prefix}{next_sheet + used_sheets - 1:05d}), {state_key}={new_next}")
    return changed, stats
