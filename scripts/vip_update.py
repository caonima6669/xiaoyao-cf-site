#!/usr/bin/env python3
"""A 号电影院 · VIP 线路独立更新（GitHub Actions 单独 workflow：vip-update.yml）

跟主站「每日更新」（update.yml）完全分开的一套，只干 VIP 线路（vip/vip2/vip3/vip4/vip5/vip10）的更新：
  1) 抓源：crawl_vip*.py → runner 临时缓存（不入库，跑完即删）
  2) 构建：build_vip_data.py → 每条线的静态片库（list/detail/search/meta）
  3) 部署：xiaoyao-vip（vip..vip5 一个项目）、xiaoyao-vip10、xiaoyao-vip-match（跨线匹配）
     → Cloudflare Pages API 增量上传（check-missing → upload → upsert → deployment）
     → 仓库里只存 manifests/xiaoyao-vip*.tsv.gz 文本清单
  4) VIP 精灵图：VIP 线路全部封面 URL → 索引里没有的（新片）→ 下载 140×200 → 拼新 sheet
     → 传 xiaoyao-covers2 → 索引桶 + meta.json 并进 xiaoyao 的部署（bump 版本号）
     · VIP 索引上线前自动 skip（看线上 meta.json 的 vip 标记）—— 等云主机那趟 VIP 全量拼完
     · 排槽用 manifests/sprite_state.json 的 next_sheet（跟每日更新共用；
       workflow 的 concurrency group 跟每日更新是同一个，保证俩不会同时改状态）

CF 凭据：VIP 线路 3 个项目在 A 账号（CF_VIP_ACCOUNT_ID / CF_VIP_API_TOKEN），
xiaoyao / covers2 在 B 账号（CF_ACCOUNT_ID / CLOUDFLARE_API_TOKEN）。
"""
import json
import os
import subprocess
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRIPTS = os.path.join(ROOT, "scripts")
VIPSCRIPTS = os.path.join(SCRIPTS, "vip")
sys.path.insert(0, SCRIPTS)

from cf_pages_api import CF, deploy_incremental, file_hash, load_manifest, log  # noqa: E402

WORK = os.environ.get("VIP_WORK") or os.path.join(ROOT, "_vipwork")
PY = sys.executable

LINES = ["vip", "vip2", "vip3", "vip4", "vip5", "vip10"]
CRAWLER = {
    "vip": "crawl_vip.py", "vip2": "crawl_vip2.py", "vip3": "crawl_vip3.py",
    "vip4": "crawl_vip4.py", "vip5": "crawl_vip5.py", "vip10": "crawl_vip10.py",
}
CACHE_ENV = {
    "vip": "VIP_CACHE_DIR", "vip2": "VIP2_CACHE_DIR", "vip3": "VIP3_CACHE_DIR",
    "vip4": "VIP4_CACHE_DIR", "vip5": "VIP5_CACHE_DIR", "vip10": "VIP10_CACHE_DIR",
}
# 每个项目：产物目录 + 源线路
PROJECTS = [
    ("xiaoyao-vip", ["vip", "vip2", "vip3", "vip4", "vip5"]),
    ("xiaoyao-vip10", ["vip10"]),
]


def out_dir(line):
    return os.path.join(WORK, "xiaoyao-vip10") if line == "vip10" else os.path.join(WORK, "xiaoyao-vip")


def cache_dir(line):
    return os.path.join(WORK, "cache-" + line)


def crawl_line(line):
    env = os.environ.copy()
    env[CACHE_ENV[line]] = cache_dir(line)
    subprocess.check_call([PY, os.path.join(VIPSCRIPTS, CRAWLER[line]), "--refresh", "--force"], env=env)
    raw = os.path.join(cache_dir(line), "raw")
    n = len([f for f in os.listdir(raw)]) if os.path.isdir(raw) else 0
    if n == 0:
        raise RuntimeError(f"crawl {line}: raw cache empty")
    log(f"vip crawl {line}: {n} raw pages")


def build_line(line):
    env = os.environ.copy()
    env["VIP_CACHE_DIR"] = cache_dir(line)
    env["VIP_OUT_DIR"] = out_dir(line)
    env["VIP_LINE_ID"] = line
    subprocess.check_call([PY, os.path.join(VIPSCRIPTS, "build_vip_data.py")], env=env)


def build_match():
    env = os.environ.copy()
    env["VIP_MATCH_OUT_DIR"] = os.path.join(WORK, "xiaoyao-vip-match")
    env["VIP_MATCH_ROOTS"] = ",".join(f"{l}={os.path.join(out_dir(l), l)}" for l in LINES)
    subprocess.check_call([PY, os.path.join(VIPSCRIPTS, "build_vip_match.py")], env=env)


def deploy_project(cf, project, dist):
    """把 dist 目录里跟 manifests/<project>.tsv.gz 不一样的文件增量传上去并部署。"""
    manifest_path = os.path.join(ROOT, "manifests", project + ".tsv.gz")
    man = load_manifest(manifest_path)
    changed = {}
    for dirpath, _dirnames, filenames in os.walk(dist):
        for fn in filenames:
            if fn == ".DS_Store":
                continue
            full = os.path.join(dirpath, fn)
            rel = os.path.relpath(full, dist).replace(os.sep, "/")
            if rel == "_headers":
                continue
            b = open(full, "rb").read()
            if file_hash(rel, b) != man.get(rel):
                changed[rel] = b
    if not changed:
        log(f"{project}: no changes")
        return False
    special = {}
    hp = os.path.join(dist, "_headers")
    if os.path.exists(hp):
        special["_headers"] = open(hp, "rb").read()
    msg = time.strftime(f"A号 VIP {project} 自动更新 %Y-%m-%d %H:%M UTC", time.gmtime())
    deployed, _manifest, url = deploy_incremental(cf, project, manifest_path, changed, special_files=special,
                                                   message=msg, upload_workers=12)
    if deployed:
        log(f"{project}: deployed {url}")
    return deployed


def collect_vip_pics():
    """VIP 六条线构建出来的 detail 桶里所有封面 URL（列 2）。"""
    urls = []
    for line in LINES:
        ddir = os.path.join(out_dir(line), line, "detail")
        if not os.path.isdir(ddir):
            continue
        for fn in sorted(os.listdir(ddir)):
            if not fn.endswith(".json"):
                continue
            try:
                d = json.load(open(os.path.join(ddir, fn), encoding="utf-8"))
            except Exception:  # noqa: BLE001
                continue
            for row in d.get("i") or []:
                if isinstance(row, list) and len(row) > 2 and row[2]:
                    urls.append(row[2])
    return urls


def update_vip_sprite():
    """VIP 线路封面 → 精灵图增量（索引里没有的才下）。返回 changed dict。"""
    urls = collect_vip_pics()
    log(f"vip sprite: pics={len(urls)}")
    import update_sprite
    changed, stats = update_sprite.update_urls(urls)
    log(f"vip sprite: cand={stats.get('cand')} have={stats.get('have')} new={stats.get('new')} "
        f"ok={stats.get('ok')} fail={stats.get('fail')} sheets={stats.get('sheets')}")
    if not changed:
        return {}
    import update_site
    update_site.bump_version(changed)
    cf = CF()
    headers = open(os.path.join(ROOT, "site_headers"), "rb").read()
    msg = time.strftime("A号 VIP 线路精灵图增量 %Y-%m-%d %H:%M UTC", time.gmtime())
    deployed, _man, url = deploy_incremental(cf, "xiaoyao", os.path.join(ROOT, "manifests", "xiaoyao.tsv.gz"),
                                              changed, special_files={"_headers": headers}, message=msg,
                                              upload_workers=12)
    log(f"vip sprite: xiaoyao deployed={deployed} {url or ''}")
    return changed


def main():
    t0 = time.time()
    os.makedirs(WORK, exist_ok=True)
    dry = os.environ.get("VIP_DRY") == "1"

    # 1-2) 抓源 + 构建（六条线）
    for line in LINES:
        log(f"== VIP line {line}: crawl")
        crawl_line(line)
        log(f"== VIP line {line}: build")
        build_line(line)
    log("== VIP match index build")
    build_match()

    # 3) 部署 VIP 三个项目（A 账号）
    vip_acct = os.environ.get("CF_VIP_ACCOUNT_ID", "").strip() or os.environ.get("CF_ACCOUNT_ID", "").strip()
    vip_tok = os.environ.get("CF_VIP_API_TOKEN", "").strip() or os.environ.get("CLOUDFLARE_API_TOKEN", "").strip()
    if dry:
        log("VIP_DRY=1: skip VIP project deploys")
    elif not vip_acct or not vip_tok:
        raise SystemExit("missing CF account / token env")
    else:
        cf_vip = CF(account=vip_acct, token=vip_tok)
        for project, _lines in PROJECTS:
            dist = out_dir(_lines[0])
            log(f"== deploy {project}")
            deploy_project(cf_vip, project, dist)
        log("== deploy xiaoyao-vip-match")
        deploy_project(cf_vip, "xiaoyao-vip-match", os.path.join(WORK, "xiaoyao-vip-match"))

    # 4) VIP 精灵图增量（索引里没有的新封面才补；VIP 索引没上线自动 skip）
    if dry:
        log("VIP_DRY=1: skip sprite")
    else:
        log("== VIP sprite")
        try:
            update_vip_sprite()
        except Exception as e:  # noqa: BLE001
            log(f"!! vip sprite failed: {e}")
            raise

    log(f"vip update done in {time.time() - t0:.0f}s")


if __name__ == "__main__":
    main()
