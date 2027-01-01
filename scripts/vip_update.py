#!/usr/bin/env python3
"""A号 电影院 · VIP 线路独立更新（GitHub Actions 单独 workflow：vip-update.yml）

跟主站「每日更新」（update.yml）完全分开的一套，只干 VIP 线路（vip/vip2/vip3/vip4/vip5）的更新：
  1) 抓源：crawl_vip*.py → runner 临时缓存（不入库，actions/cache 续传）
  2) 构建：build_vip_data.py → 每条线的静态片库（list/detail/search/meta）
  3) 部署：xiaoyao-vip（vip..vip5 一个项目）、xiaoyao-vip-match（跨线匹配）
     → Cloudflare Pages API 增量上传（check-missing → upload → upsert → deployment）
     → 仓库里只存 manifests/xiaoyao-vip*.tsv.gz 文本清单
  4) VIP 精灵图：VIP 线路全部封面 URL → 索引里没有的（新片）→ 下载 140×200 → 拼新 sheet
     → 传 xiaoyao-covers2 → 索引桶 + meta.json 并进 xiaoyao 的部署（bump 版本号）

健壮性（2027-01-01 修）：
  · VIP5 源站对 GitHub runner 的 IP 限速严重（~50 页/30 分钟，全量 2244 页要 20+ 小时），
    以前每天 --force 重抓全部页面，5 小时 workflow 必超时被取消、整趟白跑。
  · 现在：抓源不再 --force（配合 actions/cache 的 raw 缓存，只补缺页）；
    每条线单独限时，超时/失败只跳过这一条线（保留线上旧数据），其余线路照常更新部署；
    总时长有预算，保证不会撞 workflow 5 小时上限。

CF 凭据：全部在 A号 账号（CF_ACCOUNT_ID / CLOUDFLARE_API_TOKEN）。
"""
import json
import os
import signal
import subprocess
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRIPTS = os.path.join(ROOT, "scripts")
VIPSCRIPTS = os.path.join(SCRIPTS, "vip")
sys.path.insert(0, SCRIPTS)

from cf_pages_api import CF, deploy_incremental, file_hash, load_manifest, log  # noqa: E402
import split_state  # noqa: E402

WORK = os.environ.get("VIP_WORK") or os.path.join(ROOT, "_vipwork")
PY = sys.executable

LINES = ["vip", "vip2", "vip3", "vip4", "vip5"]
FULL_LINES = list(LINES)
_env_lines = [x.strip() for x in (os.environ.get("VIP_LINES") or "").split(",") if x.strip()]
if _env_lines:  # 手动测试用：VIP_LINES=vip 只跑指定线路
    LINES = [l for l in LINES if l in _env_lines]
CRAWLER = {
    "vip": "crawl_vip.py", "vip2": "crawl_vip2.py", "vip3": "crawl_vip3.py",
    "vip4": "crawl_vip4.py", "vip5": "crawl_vip5.py",
}
CACHE_ENV = {
    "vip": "VIP_CACHE_DIR", "vip2": "VIP2_CACHE_DIR", "vip3": "VIP3_CACHE_DIR",
    "vip4": "VIP4_CACHE_DIR", "vip5": "VIP5_CACHE_DIR",
}
# 每条线抓源最多给多少秒（到点就跳过该线，留着缓存下次接着抓）
# 所有线路统一 3 分钟上限（含 vip4），不办事/抓不完直接跳过，下次有缓存再接着补
LINE_TIMEOUT = {
    "vip": 180, "vip2": 180, "vip3": 180, "vip4": 180, "vip5": 180,
}
# 超过 3 分钟没有新页落盘（没动静/源站不让更）立刻掐掉跳过，不等长超时
STALL_TIMEOUT = int(os.environ.get("VIP_STALL_TIMEOUT", "180"))
BUILD_TIMEOUT = 900
# 每个项目：产物目录 + 源线路
PROJECTS = [("xiaoyao-vip", ["vip", "vip2", "vip3", "vip4", "vip5"])]
MATCH_PROJECT = "xiaoyao-vip-match"
SITE_PROJECT = "xiaoyao"
SITE_LABEL = "A号"


def out_dir(line):
    return os.path.join(WORK, "xiaoyao-vip")


def cache_dir(line):
    return os.path.join(WORK, "cache-" + line)


def run_cmd(cmd, env=None, timeout=None):
    """跑子进程，超时杀掉整个进程组。返回 returncode；超时返回 None。"""
    p = subprocess.Popen(cmd, env=env, start_new_session=True)
    try:
        return p.wait(timeout=timeout)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(os.getpgid(p.pid), signal.SIGKILL)
        except Exception:  # noqa: BLE001
            pass
        try:
            p.wait(timeout=10)
        except Exception:  # noqa: BLE001
            pass
        return None


def crawl_line(line, timeout):
    """抓源。缓存目录保留（actions/cache 会存），--refresh 只重抓第 1 页元数据+缺页。
    超过 STALL_TIMEOUT 秒没有新页落盘（没动静/不让更）或超过 timeout 总时长，就掐掉并跳过该线。"""
    env = os.environ.copy()
    cdir = cache_dir(line)
    env[CACHE_ENV[line]] = cdir
    raw = os.path.join(cdir, "raw")
    os.makedirs(raw, exist_ok=True)

    def snap():
        cnt = 0
        mt = 0
        sz = 0
        for dp, _dns, fns in os.walk(cdir):
            for f in fns:
                try:
                    st = os.stat(os.path.join(dp, f))
                    cnt += 1
                    mt = max(mt, st.st_mtime_ns)
                    sz += st.st_size
                except OSError:
                    pass
        return (cnt, mt, sz)

    p = subprocess.Popen([PY, os.path.join(VIPSCRIPTS, CRAWLER[line]), "--refresh"],
                         env=env, start_new_session=True)
    start = time.time()
    last_move = start
    last = snap()
    reason = None
    while True:
        rc = p.poll()
        if rc is not None:
            break
        now = time.time()
        cur = snap()
        if cur != last:
            last = cur
            last_move = now
        if now - last_move > STALL_TIMEOUT:
            reason = f"no progress for {int(now - last_move)}s"
            break
        if now - start > timeout:
            reason = "timeout"
            break
        time.sleep(3)
    if reason:
        try:
            os.killpg(os.getpgid(p.pid), signal.SIGKILL)
        except Exception:  # noqa: BLE001
            pass
        try:
            p.wait(timeout=10)
        except Exception:  # noqa: BLE001
            pass
        raise RuntimeError(f"crawl {line}: skipped ({reason})")
    if rc != 0:
        raise RuntimeError(f"crawl {line}: rc={rc}")
    n = len([f for f in os.listdir(raw) if f.endswith(".json")]) if os.path.isdir(raw) else 0
    dbp = os.path.join(cdir, "vip_items.sqlite")
    dbn = 0
    if os.path.exists(dbp):
        try:
            import sqlite3
            con = sqlite3.connect(dbp)
            dbn = con.execute("SELECT COUNT(*) FROM items").fetchone()[0]
            con.close()
        except Exception:  # noqa: BLE001
            dbn = 0
    if n == 0 and dbn == 0:
        raise RuntimeError(f"crawl {line}: cache empty")
    log(f"vip crawl {line}: raw_pages={n} db={dbn}")


def build_line(line):
    env = os.environ.copy()
    env["VIP_CACHE_DIR"] = cache_dir(line)
    env["VIP_OUT_DIR"] = out_dir(line)
    env["VIP_LINE_ID"] = line
    rc = run_cmd([PY, os.path.join(VIPSCRIPTS, "build_vip_data.py")], env=env, timeout=BUILD_TIMEOUT)
    if rc != 0:
        raise RuntimeError(f"build {line}: {'timeout' if rc is None else 'rc=%s' % rc}")


def fetch_prev_match(dest):
    """把线上旧 match 索引（256 个桶）下载到本地，供部分线路重建时保留失败线路的旧数据。"""
    import requests
    base = (os.environ.get("VIP_MATCH_PREV_URL") or f"https://{MATCH_PROJECT}.pages.dev").rstrip("/")
    bdir = os.path.join(dest, "vipmatch")
    os.makedirs(bdir, exist_ok=True)
    stamp = str(int(time.time()))
    hdr = {"User-Agent": "bsite-vip-update", "Cache-Control": "no-cache"}
    meta = None
    last = ""
    for at in range(3):
        try:
            r = requests.get(f"{base}/vipmatch/meta.json?t={stamp}", headers=hdr, timeout=30)
            r.raise_for_status()
            meta = r.json()
            break
        except Exception as e:  # noqa: BLE001
            last = str(e)[:160]
            time.sleep(1 + at)
    if not meta:
        raise RuntimeError(f"prev match meta: {last}")
    buckets = int(meta.get("buckets") or 256)

    def one(i):
        name = f"b{i:03d}.json"
        err = ""
        for at in range(4):
            try:
                r = requests.get(f"{base}/vipmatch/{name}?t={stamp}", headers=hdr, timeout=30)
                r.raise_for_status()
                json.loads(r.content)
                with open(os.path.join(bdir, name), "wb") as f:
                    f.write(r.content)
                return len(r.content)
            except Exception as e:  # noqa: BLE001
                err = str(e)[:120]
                time.sleep(0.8 + at)
        raise RuntimeError(f"prev match {name}: {err}")

    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(max_workers=12) as pool:
        sizes = list(pool.map(one, range(buckets)))
    log(f"prev match downloaded: buckets={buckets} size={sum(sizes) / 2 ** 20:.1f}MB")


def build_match(rebuild_lines, prev_dir=None):
    env = os.environ.copy()
    env["VIP_MATCH_OUT_DIR"] = os.path.join(WORK, "xiaoyao-vip-match")
    env["VIP_MATCH_ROOTS"] = ",".join(f"{l}={os.path.join(out_dir(l), l)}" for l in rebuild_lines)
    env["VIP_MATCH_REBUILD_LINES"] = ",".join(rebuild_lines)
    if prev_dir:
        env["VIP_MATCH_PREV_DIR"] = prev_dir
    rc = run_cmd([PY, os.path.join(VIPSCRIPTS, "build_vip_match.py")], env=env, timeout=BUILD_TIMEOUT)
    if rc != 0:
        raise RuntimeError(f"build match: {'timeout' if rc is None else 'rc=%s' % rc}")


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
                                                   message=msg,
                                                   upload_workers=int(os.environ.get("VIP_UPLOAD_WORKERS", "12")))
    if deployed:
        log(f"{project}: deployed {url}")
    return deployed


def _dist_files(dist):
    """读取构建产物里所有要上云的文件（不含 _headers，_headers 单独作为 special_files 传）。"""
    files = {}
    for dirpath, _dirnames, filenames in os.walk(dist):
        for fn in filenames:
            if fn == ".DS_Store":
                continue
            full = os.path.join(dirpath, fn)
            rel = os.path.relpath(full, dist).replace(os.sep, "/")
            if rel == "_headers":
                continue
            files[rel] = open(full, "rb").read()
    return files


def _special_headers(dist):
    hp = os.path.join(dist, "_headers")
    return {"_headers": open(hp, "rb").read()} if os.path.exists(hp) else {}


def deploy_vip_project(cf, project, dist):
    """VIP 数据项目双仓：老项目文件数到阈值(19,900)就冻结不动，
    之后所有新增/变化文件写预建新项目（xiaoyao[-b]-vip2）；前端先读新仓、404/失败回退老仓。
    未到阈值前仍按旧逻辑只传 changed 到老项目。"""
    st = split_state.load()
    vp = st.get("vip") or {}
    old_project = vp.get("old") or project
    new_project = vp.get("new") or ""
    if not vp or not new_project:
        return deploy_project(cf, project, dist)
    threshold = int(st.get("threshold") or 19900)
    split = bool(vp.get("split"))
    old_mp = split_state.manifest_path(old_project)
    new_mp = split_state.manifest_path(new_project)
    old_man = load_manifest(old_mp)
    new_man = load_manifest(new_mp)
    files = _dist_files(dist)
    if not files:
        log(f"{project}: no files")
        return False

    switched = False
    if split:
        active, active_mp = new_project, new_mp
        # 新仓只存覆盖/新增文件；没在新仓的文件仍由老仓兜底，所以比较基准 = 老仓 + 新仓覆盖
        effective = dict(old_man)
        effective.update(new_man)
        changed = {rel: b for rel, b in files.items() if file_hash(rel, b) != effective.get(rel)}
    else:
        new_paths = [rel for rel in files if rel not in old_man]
        if len(old_man) >= threshold or len(old_man) + len(new_paths) >= threshold:
            log(f"{old_project}: files={len(old_man)} + new_paths={len(new_paths)} >= {threshold}, freeze old -> {new_project}")
            active, active_mp = new_project, new_mp
            effective = dict(old_man)
            effective.update(new_man)
            changed = {rel: b for rel, b in files.items() if file_hash(rel, b) != effective.get(rel)}
            switched = True
        else:
            active, active_mp = old_project, old_mp
            changed = {rel: b for rel, b in files.items() if file_hash(rel, b) != old_man.get(rel)}

    deployed = False
    if changed:
        msg = time.strftime(f"{SITE_LABEL} VIP {active} 自动更新 %Y-%m-%d %H:%M UTC", time.gmtime())
        deployed, _manifest, url = deploy_incremental(
            cf, active, active_mp, changed, special_files=_special_headers(dist),
            message=msg, upload_workers=int(os.environ.get("VIP_UPLOAD_WORKERS", "12")))
        if deployed:
            log(f"{active}: deployed {url}")
    else:
        log(f"{active}: no changes")

    if switched:
        if deployed or load_manifest(new_mp):
            vp["split"] = True
            st["vip"] = vp
            split_state.save(st)
            log(f"{old_project}: frozen; active VIP data project -> {new_project}")
        else:
            log(f"!! {new_project}: split needed but new project is still empty; keep {old_project}")
    return deployed


def publish_vip_split_state():
    """VIP 切仓状态变了：把主站 data/split_state.json 发上线并 bump 主站版本（前端据此启用 VIP 双仓）。"""
    st = split_state.load()
    if not bool((st.get("vip") or {}).get("split")):
        return False
    import update_site
    pub = split_state.public_bytes(st)
    main_mp = os.path.join(ROOT, "manifests", SITE_PROJECT + ".tsv.gz")
    man = load_manifest(main_mp)
    changed = {}
    if file_hash("data/split_state.json", pub) != man.get("data/split_state.json"):
        changed["data/split_state.json"] = pub
    if not changed:
        return False
    update_site.bump_version(changed)
    cf = CF()
    headers = open(os.path.join(ROOT, "site_headers"), "rb").read()
    msg = time.strftime(f"{SITE_LABEL} 主站 VIP 切仓状态更新 %Y-%m-%d %H:%M UTC", time.gmtime())
    deployed, _man, url = deploy_incremental(
        cf, SITE_PROJECT, main_mp, changed, special_files={"_headers": headers},
        message=msg, upload_workers=int(os.environ.get("VIP_UPLOAD_WORKERS", "12")))
    log(f"split_state: {SITE_PROJECT} deployed={deployed} {url or ''}")
    return deployed


def collect_vip_pics(lines=None):
    """VIP 线路构建出来的 detail 桶里所有封面 URL（列 2）。"""
    urls = []
    for line in (lines or LINES):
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


DEAD_MANIFEST = os.path.join(ROOT, "manifests", "vip_dead_pics.txt")


def _record_dead_hashes(hashes):
    """把补精灵图时下载失败的死图 hash 落盘，后续构建在采集入库时直接丢弃这些资源。"""
    if not hashes:
        return
    try:
        old = set()
        if os.path.exists(DEAD_MANIFEST):
            with open(DEAD_MANIFEST, encoding="utf-8") as f:
                old = {x.strip().lower() for x in f if x.strip()}
        new = {"%08x" % int(h) for h in hashes} - old
        if not new:
            return
        old |= new
        os.makedirs(os.path.dirname(DEAD_MANIFEST), exist_ok=True)
        tmp = DEAD_MANIFEST + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            for x in sorted(old):
                f.write(x + "\n")
        os.replace(tmp, DEAD_MANIFEST)
        log(f"vip sprite: dead pics +{len(new)} total={len(old)}")
    except Exception as e:  # noqa: BLE001
        log(f"!! vip sprite: write dead manifest failed: {e}")


def update_vip_sprite(lines=None):
    """VIP 线路封面 → 精灵图增量（索引里没有的才下）。返回 changed dict。"""
    urls = collect_vip_pics(lines)
    log(f"vip sprite: pics={len(urls)}")
    import update_sprite
    changed, stats = update_sprite.update_urls(urls)
    _record_dead_hashes(stats.get("dead_hashes") or [])
    log(f"vip sprite: cand={stats.get('cand')} have={stats.get('have')} new={stats.get('new')} "
        f"ok={stats.get('ok')} fail={stats.get('fail')} sheets={stats.get('sheets')}")
    if not changed:
        return {}
    import update_site
    update_site.bump_version(changed)
    cf = CF()
    headers = open(os.path.join(ROOT, "site_headers"), "rb").read()
    msg = time.strftime("A号 VIP 线路精灵图增量 %Y-%m-%d %H:%M UTC", time.gmtime())
    deployed, _man, url = deploy_incremental(cf, SITE_PROJECT, os.path.join(ROOT, "manifests", SITE_PROJECT + ".tsv.gz"),
                                              changed, special_files={"_headers": headers}, message=msg,
                                              upload_workers=int(os.environ.get("VIP_UPLOAD_WORKERS", "12")))
    log(f"vip sprite: {SITE_PROJECT} deployed={deployed} {url or ''}")
    return changed


def main():
    t0 = time.time()
    os.makedirs(WORK, exist_ok=True)
    dry = os.environ.get("VIP_DRY") == "1"
    # 总预算：默认 290 分钟（workflow timeout 350 分钟，留出 checkout/commit 余量）；预留 25 分钟给构建+部署
    total_budget = float(os.environ.get("VIP_TOTAL_BUDGET_MIN", "290")) * 60
    reserve = float(os.environ.get("VIP_DEPLOY_RESERVE_MIN", "25")) * 60
    deadline = t0 + total_budget - reserve

    # 1-2) 抓源 + 构建（逐条线，超时/失败只跳过该线）
    ok_lines = []
    skipped = {}
    for line in LINES:
        remain = deadline - time.time()
        if remain < 300:
            skipped[line] = "out of budget"
            log(f"== VIP line {line}: skip (out of budget)")
            continue
        cap = int(os.environ.get("VIP_TIMEOUT_" + line.upper(), "") or LINE_TIMEOUT.get(line, 1800))
        budget = min(cap, int(remain))
        log(f"== VIP line {line}: crawl (budget {budget / 60:.0f}min)")
        try:
            crawl_line(line, timeout=budget)
        except Exception as e:  # noqa: BLE001
            skipped[line] = str(e)[:120]
            log(f"!! VIP line {line}: crawl failed, skip this line: {e}")
            continue
        log(f"== VIP line {line}: build")
        try:
            build_line(line)
        except Exception as e:  # noqa: BLE001
            skipped[line] = str(e)[:120]
            log(f"!! VIP line {line}: build failed, skip this line: {e}")
            continue
        ok_lines.append(line)
    log(f"== VIP lines ok={ok_lines} skipped={skipped}")

    # 跨线匹配：哪条线成功就重建哪条线的行，失败线沿用线上旧索引里的旧行
    match_ok = False
    if not ok_lines:
        log("== VIP match index build: skipped (no line updated)")
    elif len(ok_lines) == len(FULL_LINES):
        log("== VIP match index build (all lines)")
        try:
            build_match(ok_lines)
            match_ok = True
        except Exception as e:  # noqa: BLE001
            log(f"!! VIP match build failed, keep old: {e}")
    else:
        log(f"== VIP match index build (partial, rebuild={ok_lines})")
        prev = os.path.join(WORK, "xiaoyao-vip-match-prev")
        try:
            import shutil
            shutil.rmtree(prev, ignore_errors=True)
            fetch_prev_match(prev)
            build_match(ok_lines, prev)
            match_ok = True
        except Exception as e:  # noqa: BLE001
            log(f"!! VIP match partial build failed, keep old: {e}")

    # 3) 部署 VIP 项目（只部署本次构建过线路对应的项目）
    if dry:
        log("VIP_DRY=1: skip VIP project deploys")
    else:
        cf_vip = CF()
        for project, _lines in PROJECTS:
            if not any(l in ok_lines for l in _lines):
                log(f"== deploy {project}: skipped (no line updated)")
                continue
            dist = out_dir(_lines[0])
            log(f"== deploy {project}")
            try:
                deploy_vip_project(cf_vip, project, dist)
            except Exception as e:  # noqa: BLE001
                log(f"!! deploy {project} failed: {e}")
        try:
            publish_vip_split_state()
        except Exception as e:  # noqa: BLE001
            log(f"!! publish VIP split_state failed: {e}")
        if match_ok:
            log(f"== deploy {MATCH_PROJECT}")
            try:
                deploy_project(cf_vip, MATCH_PROJECT, os.path.join(WORK, "xiaoyao-vip-match"))
            except Exception as e:  # noqa: BLE001
                log(f"!! deploy {MATCH_PROJECT} failed: {e}")
        else:
            log(f"== deploy {MATCH_PROJECT}: skipped")

    # 4) VIP 精灵图增量（只针对本次构建成功的线路的新封面）
    if dry:
        log("VIP_DRY=1: skip sprite")
    elif not ok_lines:
        log("== VIP sprite: skipped (no line updated)")
    else:
        log("== VIP sprite")
        try:
            update_vip_sprite(ok_lines)
        except Exception as e:  # noqa: BLE001
            log(f"!! vip sprite failed: {e}")
            raise

    log(f"vip update done in {time.time() - t0:.0f}s ok={ok_lines} skipped={list(skipped)}")


if __name__ == "__main__":
    main()
