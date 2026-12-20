#!/usr/bin/env bash
# 第五条 VIP 独立线路（奥斯卡）：抓取 -> 生成静态片库 -> 部署 xiaoyao-vip 项目
# 默认直连源站 JSON 接口（?ac=detail&pg=N&pagesize=100），主域名不可用时会自动探测奥斯卡备用域名；如当前网络访问异常，
# 可设置 VIP5_FETCH_PROXY 指向接受 ?url=<encoded target> 的转发端点。
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FORCE_FLAG="${VIP_FORCE_REFRESH:-1}"
OUT_DIR="${VIP_OUT_DIR:-/home/user/xiaoyao-vip}"
CACHE_DIR="${VIP5_CACHE_DIR:-/home/user/xiaoyao-vip5-cache}"
export VIP5_CACHE_DIR="$CACHE_DIR"
if [[ -n "${VIP5_FETCH_PROXY:-}" ]]; then export VIP5_FETCH_PROXY; fi
if [[ "$FORCE_FLAG" == "1" ]]; then
  python3 "$ROOT/scripts/crawl_vip5.py" --refresh --force
else
  python3 "$ROOT/scripts/crawl_vip5.py" --refresh
fi
VIP_LINE_ID=vip5 VIP_CACHE_DIR="$CACHE_DIR" VIP_OUT_DIR="$OUT_DIR" python3 "$ROOT/scripts/build_vip_data.py"
if [[ "${1:-}" == "--build-only" ]]; then
  echo "VIP5 数据已构建到 $OUT_DIR/vip5（未部署）"
  exit 0
fi
: "${CLOUDFLARE_API_TOKEN:?请先设置 CLOUDFLARE_API_TOKEN}"
export CLOUDFLARE_API_TOKEN
export CLOUDFLARE_ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID:-304744fef9600141d59ce00f5a5e0a95}"
npx --yes wrangler@3 pages deploy "$OUT_DIR" --project-name=xiaoyao-vip --branch=main --commit-dirty=true
