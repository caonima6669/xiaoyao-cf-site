#!/usr/bin/env python3
"""A 号电影院 · 片库分页每日增量更新（xiaoyao-list2 → 预建新仓双仓）

老仓 `xiaoyao-list2` 的 manifest 文件数到 19,900（含本次新增）就冻结：之后老仓一个文件不改，
所有新行/更新行写进预建新仓 `xiaoyao-list3`，两仓由前端合并读取。

新仓格式（overlay）：
  - list/<src>/<catkey>/pNNN.json：只放冻结后新增/更新的行，按原规则排序（新行插前，已有 overlay 行原位更新）
  - list/<src>/<catkey>/ov.json：{pages: {老仓页码: [被 overlay 覆盖的 vod_id]}}，前端合并时跳过老仓重复行并扣减总数
  - list/meta.json：sources/subs 计数只统计新仓 overlay 行数，每个分类额外带 old_overrides 数量
"""
import copy
import json
import os
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import type_rules  # noqa: E402
import split_state  # noqa: E402
from cf_pages_api import CF, deploy_incremental, load_manifest, log  # noqa: E402

ORIGIN = os.environ.get("LIST_ORIGIN") or "https://xiaoyao-list2.pages.dev"
PROJECT = "xiaoyao-list2"
MANIFEST = os.path.join(ROOT, "manifests", PROJECT + ".tsv.gz")
CST = timezone(timedelta(hours=8))
UA = "asite-list-updater"
SESS = requests.Session()
SESS.headers.update({"User-Agent": UA})
LIST_HEADERS = (b"/*\n  Access-Control-Allow-Origin: *\n"
                b"  Cache-Control: public, max-age=0, must-revalidate\n")

# 与片库构建脚本（build_list_index.norm_area）同一套地区归一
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


def clean(v, limit=120):
    return str(v or "").strip()[:limit]


def fetch_from(origin, rel, timeout=90):
    url = f"{origin.rstrip('/')}/{rel}?u={int(time.time())}"
    last = None
    for attempt in range(4):
        try:
            r = SESS.get(url, timeout=timeout)
            if r.status_code == 404:
                return None
            if r.status_code != 200:
                raise RuntimeError(f"HTTP {r.status_code}")
            return r.content
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(1 + attempt * 2)
    raise RuntimeError(f"fetch {rel}: {last}")


def fetch_new_optional(origin, rel):
    """预建新项目首次部署前 pages.dev 会返回 404/522/530，视为还没有内容；其它错误照常抛出。"""
    try:
        return fetch_from(origin, rel)
    except Exception as e:  # noqa: BLE001
        msg = str(e)
        if "HTTP 522" in msg or "HTTP 530" in msg:
            return None
        raise


def fetch(rel, timeout=90):
    return fetch_from(ORIGIN, rel, timeout)


def records_for(src, fresh):
    """fresh 条目 → {catkey: [(vod_time, id, 行), ...]}；catkey = 主分类 / 子分类 cat-sub / all。"""
    groups = {}
    for it in fresh or []:
        vid = str(it.get("vod_id") or "")
        name = clean(it.get("vod_name"), 120)
        if not vid or not name or not it.get("vod_play_url"):
            continue
        try:
            tid = int(it.get("type_id") or 0)
        except (TypeError, ValueError):
            tid = 0
        tname = clean(it.get("type_name"), 60)
        cat, sub, _mapped = type_rules.classify(src, tid, tname, name)
        if not cat:
            continue
        pic = str(it.get("vod_pic") or "").strip()
        if pic.startswith("//"):
            pic = "https:" + pic
        score = clean(it.get("vod_score"), 12)
        if score in ("", "0", "0.0", "0.00"):
            score = ""
        rec = [vid, name, pic, clean(it.get("vod_year"), 12), norm_area(it.get("vod_area")),
               clean(it.get("vod_remarks"), 120), tname, score]
        tup = (str(it.get("vod_time") or ""), vid, rec)
        groups.setdefault(cat, []).append(tup)
        if sub:
            groups.setdefault(f"{cat}-{sub}", []).append(tup)
        groups.setdefault("all", []).append(tup)
    return groups


def _meta_entry(meta, src, catkey, is_sub):
    if is_sub:
        return ((meta.get("subs") or {}).get(src) or {}).get(catkey)
    return ((meta.get("sources") or {}).get(src) or {}).get(catkey)


def _set_meta_entry(meta, src, catkey, is_sub, total, pages, old_overrides):
    if is_sub:
        meta.setdefault("subs", {}).setdefault(src, {})[catkey] = {
            "total": total, "pages": pages, "old_overrides": old_overrides,
        }
    else:
        meta.setdefault("sources", {}).setdefault(src, {})[catkey] = {
            "total": total, "pages": pages, "old_overrides": old_overrides,
        }


def _build_tasks(fresh_by_source, meta):
    tasks = []
    for src, fresh in (fresh_by_source or {}).items():
        if src not in (meta.get("sources") or {}):
            continue
        for catkey, rows in records_for(src, fresh).items():
            is_sub = "-" in catkey
            ent = _meta_entry(meta, src, catkey, is_sub)
            tasks.append({
                "src": src, "catkey": catkey, "rows": rows, "is_sub": is_sub,
                "old_pages": int((ent or {}).get("pages") or 0),
                "old_total": int((ent or {}).get("total") or 0),
            })
    return tasks


def _estimate_extra_files(meta, fresh_by_source, ps):
    """粗估本次更新会让老仓新增多少页文件（用于不越过 19,900 才冻结）。"""
    added = 0
    for src, fresh in (fresh_by_source or {}).items():
        if src not in (meta.get("sources") or {}):
            continue
        for catkey, rows in records_for(src, fresh).items():
            is_sub = "-" in catkey
            ent = _meta_entry(meta, src, catkey, is_sub) or {}
            old_total = int(ent.get("total") or 0)
            old_pages = int(ent.get("pages") or 0)
            uniq = len({r[1] for r in rows})
            new_pages = (old_total + uniq + ps - 1) // ps
            added += max(0, new_pages - old_pages)
    return added


def _legacy_build(fresh_by_source, meta, ps, now, old_origin, old_manifest_path):
    """冻结前老逻辑：重排受影响分类整列分页。返回 (changed, stats)。"""
    meta = copy.deepcopy(meta)
    stats = {"added": 0, "upd": 0, "files": 0, "cats": 0, "overrides": 0}
    subs_meta = meta.setdefault("subs", {})
    tasks = _build_tasks(fresh_by_source, meta)
    if not tasks:
        log("list: nothing to update")
        return {}, stats
    stats["cats"] = len(tasks)
    log(f"list: {len(tasks)} categories, old pages={sum(t['old_pages'] for t in tasks)}")

    jobs = [(ti, p) for ti, t in enumerate(tasks) for p in range(1, t["old_pages"] + 1)]
    raws = {}
    if jobs:
        def _get(job):
            ti, p = job
            t = tasks[ti]
            return job, fetch_from(old_origin, f"list/{t['src']}/{t['catkey']}/p{p:03d}.json")

        with ThreadPoolExecutor(max_workers=16) as ex:
            for job, raw in ex.map(_get, jobs):
                raws[job] = raw

    changed = {}
    for ti, t in enumerate(tasks):
        src, catkey = t["src"], t["catkey"]
        old, old_docs = [], []
        for p in range(1, t["old_pages"] + 1):
            raw = raws.get((ti, p))
            doc = json.loads(raw) if raw else {"items": []}
            old_docs.append(doc)
            old.extend(doc.get("items") or [])
        idx = {str(r[0]): i for i, r in enumerate(old) if isinstance(r, list) and r}
        new_rows, upd = [], 0
        uniq = {}
        for tup in t["rows"]:
            uniq[tup[1]] = tup
        for tup in uniq.values():
            j = idx.get(tup[1])
            if j is not None:
                if old[j] != tup[2]:
                    old[j] = tup[2]
                    upd += 1
            else:
                new_rows.append(tup)
        if not new_rows and not upd:
            continue
        stats["upd"] += upd
        new_rows.sort(key=lambda x: x[1])
        new_rows.sort(key=lambda x: x[0], reverse=True)
        final = [r for _, _, r in new_rows] + old
        stats["added"] += len(new_rows)
        pages_new = (len(final) + ps - 1) // ps
        for i in range(pages_new):
            chunk = final[i * ps:(i + 1) * ps]
            od = old_docs[i] if i < len(old_docs) else None
            if od is not None and od.get("items") == chunk and od.get("pages") == pages_new and od.get("total") == len(final):
                continue
            doc = {"cat": catkey, "source": src, "page": i + 1, "pages": pages_new,
                   "total": len(final), "updated": now, "items": chunk}
            rel = f"list/{src}/{catkey}/p{i + 1:03d}.json"
            changed[rel] = json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        m = _meta_entry(meta, src, catkey, t["is_sub"])
        if m is None:
            if t["is_sub"]:
                m = subs_meta.setdefault(src, {}).setdefault(catkey, {})
            else:
                m = meta["sources"][src].setdefault(catkey, {})
        m["total"] = len(final)
        m["pages"] = pages_new

    if not changed:
        log("list: no changes")
        return {}, stats

    total = pages_sum = 0
    for cats in meta["sources"].values():
        for c in cats.values():
            total += int(c.get("total") or 0)
            pages_sum += int(c.get("pages") or 0)
    for subs in subs_meta.values():
        for c in subs.values():
            total += int(c.get("total") or 0)
            pages_sum += int(c.get("pages") or 0)
    meta["total"] = total
    meta["pages"] = pages_sum
    meta["updated"] = now
    changed["list/meta.json"] = json.dumps(meta, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    stats["files"] = len(changed)
    log(f"list: +{stats['added']} rows, ~{stats['upd']} updated, {stats['files']} files")
    return changed, stats


def _overlay_update(fresh_by_source, old_meta, old_proj, new_proj, ps, now, dry=False):
    """冻结后写预建新仓：新仓只存新增/覆盖行 + ov.json。"""
    stats = {"added": 0, "upd": 0, "files": 0, "cats": 0, "overrides": 0}
    old_origin = split_state.origin(old_proj)
    new_origin = split_state.origin(new_proj)
    new_manifest = load_manifest(split_state.manifest_path(new_proj))
    if "list/meta.json" in new_manifest:
        new_meta_raw = fetch_from(new_origin, "list/meta.json")
        if not new_meta_raw:
            raise RuntimeError(f"new list meta missing: {new_origin}/list/meta.json")
    else:
        new_meta_raw = fetch_new_optional(new_origin, "list/meta.json")
    if new_meta_raw:
        new_meta = json.loads(new_meta_raw)
    else:
        new_meta = {"pageSize": ps, "sources": {}, "subs": {}, "total": 0, "pages": 0,
                    "updated": now, "overlay": True}
    new_meta["pageSize"] = ps
    new_meta["overlay"] = True
    tasks = _build_tasks(fresh_by_source, old_meta)
    if not tasks:
        log("list: nothing to update")
        return ({}, stats) if dry else (False, None, stats)
    stats["cats"] = len(tasks)

    jobs_old = [(ti, p) for ti, t in enumerate(tasks) for p in range(1, t["old_pages"] + 1)]
    old_raws = {}
    if jobs_old:
        def _get_old(job):
            ti, p = job
            t = tasks[ti]
            return job, fetch_from(old_origin, f"list/{t['src']}/{t['catkey']}/p{p:03d}.json")

        with ThreadPoolExecutor(max_workers=16) as ex:
            for job, raw in ex.map(_get_old, jobs_old):
                old_raws[job] = raw

    jobs_new = []
    for ti, t in enumerate(tasks):
        ent = _meta_entry(new_meta, t["src"], t["catkey"], t["is_sub"]) or {}
        t["new_pages"] = int(ent.get("pages") or 0)
        jobs_new.extend((ti, p) for p in range(1, t["new_pages"] + 1))
    new_raws = {}
    if jobs_new:
        def _get_new(job):
            ti, p = job
            t = tasks[ti]
            return job, fetch_from(new_origin, f"list/{t['src']}/{t['catkey']}/p{p:03d}.json")

        with ThreadPoolExecutor(max_workers=16) as ex:
            for job, raw in ex.map(_get_new, jobs_new):
                new_raws[job] = raw

    changed = {}
    for ti, t in enumerate(tasks):
        src, catkey = t["src"], t["catkey"]
        old_id_page = {}
        for p in range(1, t["old_pages"] + 1):
            raw = old_raws.get((ti, p))
            doc = json.loads(raw) if raw else {"items": []}
            for r in doc.get("items") or []:
                if isinstance(r, list) and r:
                    old_id_page[str(r[0])] = p

        new_docs, overlay_rows = [], []
        for p in range(1, t["new_pages"] + 1):
            raw = new_raws.get((ti, p))
            doc = json.loads(raw) if raw else {"items": []}
            new_docs.append(doc)
            overlay_rows.extend(doc.get("items") or [])
        overlay_idx = {str(r[0]): i for i, r in enumerate(overlay_rows) if isinstance(r, list) and r}

        ov_rel = f"list/{src}/{catkey}/ov.json"
        if ov_rel in new_manifest:
            ov_raw = fetch_from(new_origin, ov_rel)
            if not ov_raw:
                raise RuntimeError(f"new list ov missing: {new_origin}/{ov_rel}")
        else:
            ov_raw = fetch_new_optional(new_origin, ov_rel)
        try:
            ov_doc = json.loads(ov_raw) if ov_raw else {}
        except Exception:  # noqa: BLE001
            ov_doc = {}
        ov_sets = {}
        for k, v in (ov_doc.get("pages") or {}).items():
            if isinstance(v, list) and v:
                ov_sets[str(k)] = {str(x) for x in v}
        ov_before = {k: sorted(v) for k, v in ov_sets.items() if v}

        uniq = {}
        for tup in t["rows"]:
            uniq[tup[1]] = tup
        new_rows, upd = [], 0
        for vid, tup in uniq.items():
            if vid in overlay_idx:
                i = overlay_idx[vid]
                if overlay_rows[i] != tup[2]:
                    overlay_rows[i] = tup[2]
                    upd += 1
            else:
                new_rows.append(tup)
                if vid in old_id_page:
                    pnum = str(old_id_page[vid])
                    ov_sets.setdefault(pnum, set()).add(vid)
        if not new_rows and not upd:
            continue
        stats["upd"] += upd
        new_rows.sort(key=lambda x: x[1])
        new_rows.sort(key=lambda x: x[0], reverse=True)
        final = [r for _, _, r in new_rows] + overlay_rows
        stats["added"] += len(new_rows)
        pages_new = (len(final) + ps - 1) // ps if final else 0
        for i in range(pages_new):
            chunk = final[i * ps:(i + 1) * ps]
            od = new_docs[i] if i < len(new_docs) else None
            if od is not None and od.get("items") == chunk and od.get("pages") == pages_new and od.get("total") == len(final):
                continue
            doc = {"cat": catkey, "source": src, "page": i + 1, "pages": pages_new,
                   "total": len(final), "updated": now, "items": chunk}
            rel = f"list/{src}/{catkey}/p{i + 1:03d}.json"
            changed[rel] = json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode("utf-8")

        ov_out_pages = {k: sorted(v) for k, v in sorted(ov_sets.items(), key=lambda kv: int(kv[0])) if v}
        ov_total = sum(len(v) for v in ov_out_pages.values())
        if ov_out_pages != ov_before:
            rel_ov = f"list/{src}/{catkey}/ov.json"
            changed[rel_ov] = json.dumps({"pages": ov_out_pages, "total": ov_total},
                                         ensure_ascii=False, separators=(",", ":")).encode("utf-8")
            stats["overrides"] += max(0, ov_total - sum(len(v) for v in ov_before.values()))
        _set_meta_entry(new_meta, src, catkey, t["is_sub"], len(final), pages_new, ov_total)

    if not changed:
        log("list(overlay): no changes")
        stats["files"] = 0
        return ({}, stats) if dry else (False, None, stats)

    total = pages_sum = 0
    for cats in (new_meta.get("sources") or {}).values():
        for c in cats.values():
            total += int(c.get("total") or 0)
            pages_sum += int(c.get("pages") or 0)
    for subs in (new_meta.get("subs") or {}).values():
        for c in subs.values():
            total += int(c.get("total") or 0)
            pages_sum += int(c.get("pages") or 0)
    new_meta["total"] = total
    new_meta["pages"] = pages_sum
    new_meta["updated"] = now
    changed["list/meta.json"] = json.dumps(new_meta, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    stats["files"] = len(changed)
    log(f"list(overlay->{new_proj}): +{stats['added']} rows, ~{stats['upd']} updated, "
        f"overrides={stats['overrides']}, {stats['files']} files")
    if dry:
        return changed, stats

    cf = CF()
    msg = time.strftime("A号 list 增量 overlay %Y-%m-%d %H:%M UTC", time.gmtime())
    deployed, manifest, url = deploy_incremental(
        cf, new_proj, split_state.manifest_path(new_proj), changed,
        special_files={"_headers": LIST_HEADERS}, message=msg, upload_workers=12)
    return deployed, url, stats


def update(fresh_by_source, dry=False):
    """把今日新片写进片库分页；到 19,900 自动冻结老仓、切预建新仓。返回 (deployed, url, stats)。"""
    st = split_state.load()
    ls = st["list"]
    old_proj, new_proj = ls["old"], ls["new"]
    threshold = int(st.get("threshold") or 19900)
    old_origin = split_state.origin(old_proj)
    meta_raw = fetch_from(old_origin, "list/meta.json")
    if not meta_raw:
        log("list: meta.json missing, skip")
        return False, None, {"added": 0, "upd": 0, "files": 0, "cats": 0, "overrides": 0}
    old_meta = json.loads(meta_raw)
    ps = int(old_meta.get("pageSize") or 500)
    now = datetime.now(CST).isoformat(timespec="seconds")
    old_manifest_path = split_state.manifest_path(old_proj)
    old_manifest = load_manifest(old_manifest_path)

    if not ls.get("split"):
        est = _estimate_extra_files(old_meta, fresh_by_source, ps)
        if len(old_manifest) >= threshold or len(old_manifest) + est >= threshold:
            log(f"list: {old_proj} files={len(old_manifest)} + est={est} >= {threshold}, freeze -> {new_proj}")
            if not dry:
                ls["split"] = True
                st["list"] = ls
                split_state.save(st)
            return _overlay_update(fresh_by_source, old_meta, old_proj, new_proj, ps, now, dry=dry)

        changed, stats = _legacy_build(fresh_by_source, old_meta, ps, now, old_origin, old_manifest_path)
        if not changed:
            return False, None, stats
        new_files = sum(1 for rel in changed if rel not in old_manifest)
        if len(old_manifest) + new_files >= threshold:
            log(f"list: {old_proj} files={len(old_manifest)} + new={new_files} >= {threshold}, freeze before deploy -> {new_proj}")
            if not dry:
                ls["split"] = True
                st["list"] = ls
                split_state.save(st)
            return _overlay_update(fresh_by_source, old_meta, old_proj, new_proj, ps, now, dry=dry)
        if dry:
            return changed, stats
        cf = CF()
        msg = time.strftime("A号 list 自动更新 %Y-%m-%d %H:%M UTC", time.gmtime())
        deployed, manifest, url = deploy_incremental(
            cf, old_proj, old_manifest_path, changed,
            special_files={"_headers": LIST_HEADERS}, message=msg, upload_workers=12)
        return deployed, url, stats

    return _overlay_update(fresh_by_source, old_meta, old_proj, new_proj, ps, now, dry=dry)
