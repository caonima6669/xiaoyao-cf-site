#!/usr/bin/env bash
# 手动重建/部署：主站静态数据（catalog/搜索索引/匹配索引/详情桶/片库/分类首屏）一键走完。
#
# 用法：
#   bash scripts/bump.sh 20261220a          # 发新版先改版本号（5 个文件同步）
#   bash scripts/rebuild.sh                 # 只构建不部署（全阶段）
#   bash scripts/rebuild.sh --deploy        # 构建并部署（主站 + detail + list）
#   bash scripts/rebuild.sh --stage match   # 只重建多源匹配索引
#   bash scripts/rebuild.sh --stage topcat --deploy
#   bash scripts/rebuild.sh --stage list --only bf,kc --deploy
#
# 阶段（按依赖顺序）：
#   catalog  从本地全量分片重建 data/catalog（无屏蔽、全 11 源）→ 搜索索引 → 匹配索引
#   detail   全 11 源详情桶（build_detail_new_sources.py，全量直建）
#   list     片库分页仓池 xiaoyao-list2~50（update_list_sources.py 选仓/迁移，95% 自动滚下一仓）
#   topcat   分类首屏 + counts.json（split_top_categories.py --counts）
#   all      以上全部
#
# 重要口径：
#   - 全量抓取后用 scripts/crawl_source.py 生成 data/pages 分片，再重建 catalog/detail/list/topcat。
#   - data/pages/ 不进部署包；data/top-*.json、latest*.json、catalog-*.json 前端不读也不上传。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

# 片库分页仓池：旧仓 /home/user/xiaoyao-list 已冻结；更新走 xiaoyao-list2~50，
# 单仓到 95%（19000 文件）自动把源滚到下一仓（scripts/update_list_sources.py 负责选仓）。
# 默认只纳入本机已存在的仓，避免把已部署但未同步到本机的旧仓误当空仓覆盖。
if [[ -z "${LIST_POOL:-}" ]]; then
  LIST_POOL=""
  for _i in $(seq 2 50); do
    [[ "$_i" == "7" ]] && continue
    if [[ -d "/home/user/xiaoyao-list${_i}" ]]; then
      LIST_POOL="${LIST_POOL:+$LIST_POOL }/home/user/xiaoyao-list${_i}"
    fi
  done
  if [[ -z "$LIST_POOL" ]]; then
    echo "!! 未找到本地片库仓（/home/user/xiaoyao-list2~50，跳过 list7），请先同步或设置 LIST_POOL" >&2
    exit 1
  fi
fi
DETAIL_DIR="${DETAIL_DIR:-/home/user/xiaoyao-detail}"
LIST_CACHE="${LIST_CACHE:-/home/user/list_shard_cache}"
ONLY=""
DEPLOY=0
STAGE="all"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --deploy) DEPLOY=1; shift ;;
    --only)   ONLY="$2"; shift 2 ;;
    --stage)  STAGE="$2"; shift 2 ;;
    catalog|detail|list|topcat|match|all) STAGE="$1"; shift ;;
    *) echo "未知参数: $1" >&2; exit 1 ;;
  esac
done

command -v python3 >/dev/null || { echo "缺 python3" >&2; exit 1; }
command -v wrangler >/dev/null 2>&1 || export PATH="$PATH:/home/user/.npm-global/bin"
command -v wrangler >/dev/null || { echo "缺 wrangler" >&2; exit 1; }
[[ -f "$HOME/.cf_token" ]] || { echo "缺 ~/.cf_token" >&2; exit 1; }

run_catalog() {
  echo "==> [catalog] 从本地全量分片重建 data/catalog（11 源，无屏蔽）"
  python3 scripts/build_catalog_index.py
  echo "==> [catalog] 重建搜索索引 data/catalog/search"
  python3 scripts/build_catalog_search.py
  echo "==> [match] 重建多源匹配索引 data/match"
  python3 scripts/build_match_index.py
}

run_match() {
  echo "==> [match] 重建多源匹配索引 data/match"
  python3 scripts/build_match_index.py
}

run_detail() {
  local srcs="${ONLY:-lz,ff,yy,hy,ry,bd,hh,sub,jy,bf,kc,mg,zy,jl,mj,yh,wj,uk,gs}"
  echo "==> [detail] 重建详情桶仓 $DETAIL_DIR（srcs=$srcs）"
  python3 scripts/build_detail_new_sources.py --srcs "$srcs" --out "$DETAIL_DIR"
}

run_list() {
  local srcs="$ONLY"
  if [[ -z "$srcs" ]]; then
    srcs="$(python3 -c "import json;print(','.join(json.load(open('data/pages/index.json'))['sources'].keys()))")"
  fi
  echo "==> [list] 更新片库分页仓池（$LIST_POOL；srcs=$srcs，95% 自动滚下一仓）"
  # shellcheck disable=SC2086
  python3 scripts/update_list_sources.py --srcs "$srcs" --pool $LIST_POOL --cache "$LIST_CACHE" --page-size 200
}

run_topcat() {
  echo "==> [topcat] 重建分类首屏 data/topcat + counts.json"
  if ! ls data/top-*.json >/dev/null 2>&1; then
    echo "  !! 主仓缺 data/top-<源>.json，跳过 topcat" >&2
    return 0
  fi
  python3 scripts/split_top_categories.py --counts
}

# ---------- 部署 ----------
# 只上传运行时真正需要的东西：data/pages（分片原片，700MB+）、data/top-*.json（~75MB，构建输入）、
# latest*.json（7.6MB）、catalog-<源>.json 占位文件 前端都不读。
deploy_main() {
  echo "==> 归集并部署主站 xiaoyao"
  rm -rf .deploy-dist && mkdir -p .deploy-dist
  rsync -a --relative \
    --exclude='pages/' \
    --exclude='ethic/' \
    --exclude='top-*.json' \
    --exclude='latest-*.json' \
    --exclude='latest18-*.json' \
    --exclude='catalog-*.json' \
    ./app.html ./portal.html ./index.html ./favicon.ico ./robots.txt ./version.txt ./_headers ./sw.js \
    ./assets/ ./data/ \
    .deploy-dist/
  echo "    部署包: $(du -sh .deploy-dist | cut -f1)，$(find .deploy-dist -type f | wc -l) 个文件"
  CLOUDFLARE_API_TOKEN="$(cat "$HOME/.cf_token")" \
    wrangler pages deploy .deploy-dist --project-name=xiaoyao --branch=main --commit-dirty=true
}

deploy_list() {
  local d name
  for d in $LIST_POOL; do
    [[ -d "$d" ]] || continue
    name="$(basename "$d")"
    echo "==> 部署片库索引仓 $name"
    CLOUDFLARE_API_TOKEN="$(cat "$HOME/.cf_token")" \
      wrangler pages deploy "$d" --project-name="$name" --branch=main
  done
}

deploy_detail() {
  echo "==> 部署详情桶仓 xiaoyao-detail"
  CLOUDFLARE_API_TOKEN="$(cat "$HOME/.cf_token")" \
    wrangler pages deploy "$DETAIL_DIR" --project-name=xiaoyao-detail --branch=main
}

case "$STAGE" in
  catalog) run_catalog ;;
  match)   run_match ;;
  detail)  run_detail ;;
  list)    run_list ;;
  topcat)  run_topcat ;;
  all)     run_catalog; run_detail; run_list; run_topcat ;;
esac

if [[ "$DEPLOY" -eq 1 ]]; then
  case "$STAGE" in
    catalog|match|topcat|all) deploy_main ;;
  esac
  [[ "$STAGE" == list  || "$STAGE" == all ]] && deploy_list
  [[ "$STAGE" == detail || "$STAGE" == all ]] && deploy_detail
else
  echo "==> 仅构建未部署（加 --deploy 才上线）"
fi