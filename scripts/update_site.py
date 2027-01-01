#!/usr/bin/env python3
"""A 号电影院 · 每日自动更新（GitHub Actions）

流程：
  1) 从 https://xiaoyao-9dw.pages.dev 把当前 data/（home-*.json、catalog、search）拉到 runner 的 data/（不入库）
  2) 跑 auto_update：19 条源抓今日新片 → 更新 home-*.json、catalog、搜索索引
  3) 和 manifests/xiaoyao.tsv.gz 对比，只把变了的文件内容算 hash → check-missing → upload → 建 deployment
  4) 写回 manifest（workflow 里 git commit 只提交 manifests/，data/ 不提交，跑完即删）

仓库里只有脚本 + manifest 文本，采集到的数据一律不进 git。
"""
import json
import os
import sys
import time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))

from cf_pages_api import CF, deploy_incremental, file_hash, load_manifest, log, save_manifest  # noqa: E402
import split_state  # noqa: E402

ORIGIN = "https://xiaoyao-9dw.pages.dev"
PROJECT = "xiaoyao"
DATA = os.path.join(ROOT, "data")
MANIFEST = os.path.join(ROOT, "manifests", PROJECT + ".tsv.gz")
HEADERS = os.path.join(ROOT, "site_headers")

SOURCES = ["lz", "ff", "yy", "hy", "ry", "bd", "hh", "sub", "jy", "bf", "kc", "mg", "zy", "jl", "mj", "yh", "wj", "uk", "gs"]


def fetch(rel):
    url = ORIGIN + "/" + rel.lstrip("/") + f"?u={int(time.time())}"
    last = None
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "asite-updater"})
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(1 + attempt * 2)
    raise last


def save(rel, b):
    p = os.path.join(ROOT, rel)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "wb") as f:
        f.write(b)


def download_current():
    for s in SOURCES:
        rel = f"data/home-{s}.json"
        save(rel, fetch(rel))
    raw = fetch("data/catalog/index.json")
    save("data/catalog/index.json", raw)
    idx = json.loads(raw)
    for c in idx.get("categories") or []:
        fn = c.get("file") or (str(c.get("key")) + ".json")
        rel = "data/catalog/" + fn
        save(rel, fetch(rel))
    raw = fetch("data/catalog/search/meta.json")
    save("data/catalog/search/meta.json", raw)
    sm = json.loads(raw)
    for i in range(int(sm.get("chunks") or 0)):
        rel = f"data/catalog/search/c{i:03d}.json"
        save(rel, fetch(rel))
    for b in range(int(sm.get("buckets") or 64)):
        rel = f"data/catalog/search/g{b:02d}.json"
        save(rel, fetch(rel))
    log(f"downloaded site data: home={len(SOURCES)} catalog cats={len(idx.get('categories') or [])} chunks={sm.get('chunks')}")


def main():
    os.makedirs(DATA, exist_ok=True)
    download_current()

    import auto_update
    fresh_by_source = auto_update.main(save=False) or {}

    # 对比 manifest，找出变化
    manifest = load_manifest(MANIFEST)
    changed = {}
    seen = set()
    for dirpath, _dirnames, filenames in os.walk(DATA):
        for fn in filenames:
            full = os.path.join(dirpath, fn)
            rel = os.path.relpath(full, ROOT).replace(os.sep, "/")
            seen.add(rel)
            b = open(full, "rb").read()
            if file_hash(rel, b) != manifest.get(rel):
                changed[rel] = b
    def _managed(rel):
        return rel.startswith("data/catalog/") or (rel.startswith("data/home-") and rel.endswith(".json"))
    removed = [k for k in manifest if _managed(k) and k not in seen]
    if removed:
        for k in removed:
            manifest.pop(k, None)
        save_manifest(MANIFEST, manifest)
        log(f"removed {len(removed)} data files from manifest")

    # 先更详情桶和片库分页，成功后才部署主站；避免主站先露出新片、点进去详情/片库还没就位
    detail_ok = True
    try:
        import update_detail
        update_detail.update(fresh_by_source)
    except Exception as e:  # noqa: BLE001
        detail_ok = False
        log(f"!! detail update failed: {e}")

    list_ok = True
    if not detail_ok:
        list_ok = False
        log("!! detail failed, skip list/main deploy this run")
    else:
        try:
            import update_list
            deployed, lurl, ls = update_list.update(fresh_by_source)
            log(f"list: +{ls['added']} rows / ~{ls['upd']} upd / {ls['files']} files; deployed={deployed} {lurl or ''}")
        except Exception as e:  # noqa: BLE001
            list_ok = False
            log(f"!! list update failed: {e}")

    if not (detail_ok and list_ok):
        log("!! detail/list not complete, skip main site deploy (keep old home/catalog; next run backfills)")
        return

    # 「匹配其它线路」索引：新片也要能对上（data/match/mNNN.json）
    match_ok = True
    try:
        import update_match
        ms = update_match.merge(fresh_by_source, changed)
        if ms.get("rows"):
            log(f"match: +{ms['rows']} rows / {ms['titles']} titles / {ms['files']} files")
    except Exception as e:  # noqa: BLE001
        match_ok = False
        log(f"match update skipped: {e}")

    # 每日增量精灵图：今天新片的海报 → 新 sheet 传当前 covers（到阈值自动切 covers3）+ 索引桶补条目
    sprite_ok = True
    try:
        import update_sprite
        sc, ss = update_sprite.update(fresh_by_source)
        if sc:
            changed.update(sc)
            log(f"sprite: 索引桶 +{len(sc) - 1} 个 + meta（+{ss.get('ok')} 张海报 / {ss.get('sheets')} 张 sheet / next_sheet={ss.get('next_sheet')}）")
    except Exception as e:  # noqa: BLE001
        sprite_ok = False
        log(f"!! sprite update failed: {e}")

    # 片库/精灵图切仓状态：主站前端靠 data/split_state.json 判断是否双仓读取 / covers3 从哪张 sheet 开始
    try:
        pub = split_state.public_bytes(split_state.load())
        if file_hash("data/split_state.json", pub) != manifest.get("data/split_state.json"):
            changed["data/split_state.json"] = pub
    except Exception as e:  # noqa: BLE001
        log(f"!! split_state build failed: {e}")

    if changed:
        bump_version(changed)

    cf = CF()
    special = {"_headers": open(HEADERS, "rb").read()}
    msg = time.strftime("A号 site 自动更新 %Y-%m-%d %H:%M UTC", time.gmtime())
    deployed, manifest, url = deploy_incremental(cf, PROJECT, MANIFEST, changed, special_files=special, message=msg)
    if not deployed:
        log("no changes; nothing deployed")
    if match_ok and sprite_ok:
        auto_update.commit_cursors()
    else:
        log("!! optional steps failed; keep old update cursors for retry next run")


def bump_version(changed):
    """数据有变化时，把版本号（version.txt / app.html / index.html / api.js / sw.js）升一档：
    回访用户的 Service Worker 靠版本号清旧缓存，不升的话他们看到的还是旧数据。"""
    old = fetch("version.txt").decode("utf-8").strip()
    new = time.strftime("%Y%m%d%H%M", time.gmtime(time.time() + 8 * 3600))
    if new == old:
        new += "b"
    for rel in ("app.html", "index.html", "assets/js/api.js", "sw.js"):
        raw = fetch(rel).decode("utf-8")
        if old in raw:
            changed[rel] = raw.replace(old, new).encode("utf-8")
    changed["version.txt"] = (new + "\n").encode("utf-8")
    log(f"bump site version {old} -> {new}")


if __name__ == "__main__":
    main()
