#!/usr/bin/env python3
"""按 vod_id 比对的 VIP 增量抓源循环（各 crawl_vip*.py 共用）。

条件：缓存里已经有 complete 的 sqlite 库（首次由旧 raw 快照灌入，之后一直增量）。
做法：从第 1 页开始只抓最新几页（最多 VIP_INC_MAX_PAGES 页，默认 20 页 = 2000 条），
每页拿 vod_id 和库里已有记录比对：
  · 库里没有的 = 新片，插入；
  · 库里已有的 = 老片（可能更新了集数/时间），覆盖刷新；
  · 某一页全部都是已有 ID（new=0）→ 说明再往后没有更新数据了，立刻停止。
抓到的页逐页提交进 sqlite，进程中途被超时杀掉也不会丢已经抓到的条目。
"""
import json
import os
import time
from datetime import datetime, timedelta, timezone

CST = timezone(timedelta(hours=8))


def _touch_meta(meta_path, pc, total, pagesize):
    old = {}
    if os.path.exists(meta_path):
        try:
            old = json.load(open(meta_path, encoding="utf-8"))
        except Exception:  # noqa: BLE001
            old = {}
    if pc:
        old["pagecount"] = int(pc)
    if total:
        old["total"] = int(total)
    if pagesize:
        old["pagesize"] = int(pagesize)
    old["updated"] = datetime.now(CST).strftime("%Y-%m-%dT%H:%M:%S+08:00")
    tmp = meta_path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(old, f, ensure_ascii=False, indent=1)
    os.replace(tmp, meta_path)


def run_incremental(label, fetch_page, raw_path, meta_path, store, page_size=100):
    max_pages = int(os.environ.get("VIP_INC_MAX_PAGES") or "20")
    t0 = time.time()
    total_new = 0
    total_refreshed = 0
    pages_done = 0
    pc = 0
    total = 0
    reason = "max_pages"
    seen_earlier = set()
    pg = 1
    while pg <= max_pages:
        res = fetch_page(pg, force=True)
        pages_done += 1
        pc = int(res.get("pagecount") or pc or 0)
        total = int(res.get("total") or total or 0)
        path = raw_path(pg)
        try:
            arr = json.load(open(path, encoding="utf-8"))
        finally:
            try:
                os.remove(path)
            except OSError:
                pass
        if not arr:
            raise RuntimeError(f"empty page {pg}")
        ids = []
        seen_local = set()
        for it in arr:
            vid = it.get("vod_id")
            if vid is None:
                continue
            sv = str(vid)
            if sv not in seen_local:
                seen_local.add(sv)
                ids.append(sv)
        have = store.existing_ids([i for i in ids if i not in seen_earlier])
        new_cnt = sum(1 for i in ids if i not in have and i not in seen_earlier)
        refreshed = len(ids) - new_cnt
        # 前面页（更新的页）已经出现过的同 ID 不再用后面旧页覆盖
        to_upsert = [it for it in arr
                     if it.get("vod_id") is not None and str(it.get("vod_id")) not in seen_earlier]
        store.upsert(to_upsert)
        seen_earlier.update(ids)
        total_new += new_cnt
        total_refreshed += refreshed
        print(f"[{label}] inc page {pg}: items={len(arr)} new={new_cnt} known={refreshed} "
              f"db={store.count()}", flush=True)
        if new_cnt == 0:
            reason = "all_known"
            break
        if pc and pg >= pc:
            reason = "last_page"
            break
        pg += 1
    _touch_meta(meta_path, pc, total, page_size)
    store.set_meta("updated", datetime.now(CST).strftime("%Y-%m-%dT%H:%M:%S+08:00"))
    print(f"[{label}] inc done: pages={pages_done} new={total_new} refreshed={total_refreshed} "
          f"db={store.count()} pagecount={pc} stop={reason} time={time.time() - t0:.1f}s", flush=True)
    return {"pages": pages_done, "new": total_new, "refreshed": total_refreshed, "reason": reason}
