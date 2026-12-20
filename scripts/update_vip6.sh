#!/usr/bin/env bash
# 第六条 VIP 独立线路（杏吧）：抓取 -> 生成静态片库 -> 部署 xiaoyao-vip6 独立项目
# 默认直连源站 HTTP JSON 接口（?ac=detail&pg=N&pagesize=100）；如当前网络访问异常，
# 可设置 VIP6_FETCH_PROXY 指向接受 ?url=<encoded target> 的转发端点。
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FORCE_FLAG="${VIP_FORCE_REFRESH:-1}"
OUT_DIR="${VIP_OUT_DIR:-/home/user/xiaoyao-vip6}"
CACHE_DIR="${VIP6_CACHE_DIR:-/home/user/xiaoyao-vip6-cache}"
export VIP6_CACHE_DIR="$CACHE_DIR"
if [[ -n "${VIP6_FETCH_PROXY:-}" ]]; then export VIP6_FETCH_PROXY; fi
if [[ "$FORCE_FLAG" == "1" ]]; then
  python3 "$ROOT/scripts/crawl_vip6.py" --refresh --force
else
  python3 "$ROOT/scripts/crawl_vip6.py" --refresh
fi
VIP_LINE_ID=vip6 VIP_CACHE_DIR="$CACHE_DIR" VIP_OUT_DIR="$OUT_DIR" python3 "$ROOT/scripts/build_vip_data.py"
if [[ "${1:-}" == "--build-only" ]]; then
  echo "VIP6 数据已构建到 $OUT_DIR/vip6（未部署）"
  exit 0
fi
: "${CLOUDFLARE_API_TOKEN:?请先设置 CLOUDFLARE_API_TOKEN}"
export CLOUDFLARE_API_TOKEN
export CLOUDFLARE_ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID:-304744fef9600141d59ce00f5a5e0a95}"
npx --yes wrangler@3 pages deploy "$OUT_DIR" --project-name=xiaoyao-vip6 --branch=main --commit-dirty=true
