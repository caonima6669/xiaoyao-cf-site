#!/usr/bin/env bash
# 第三条 VIP 独立线路（奶香线路）：抓取 -> 生成静态片库 -> 部署 xiaoyao-vip 项目
# 源站会拦截部分机房 IP；若当前机器访问返回 503 / TLS 超时，请设置 VIP3_FETCH_PROXY
# 指向可访问源站的转发端点（接受 ?url=<encoded target>），抓取会在该端点取数。
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FORCE_FLAG="${VIP_FORCE_REFRESH:-1}"
OUT_DIR="${VIP_OUT_DIR:-/home/user/xiaoyao-vip}"
CACHE_DIR="${VIP3_CACHE_DIR:-/home/user/xiaoyao-vip3-cache}"
export VIP3_CACHE_DIR="$CACHE_DIR"
if [[ -n "${VIP3_FETCH_PROXY:-}" ]]; then export VIP3_FETCH_PROXY; fi
if [[ "$FORCE_FLAG" == "1" ]]; then
  python3 "$ROOT/scripts/crawl_vip3.py" --refresh --force
else
  python3 "$ROOT/scripts/crawl_vip3.py" --refresh
fi
VIP_LINE_ID=vip3 VIP_CACHE_DIR="$CACHE_DIR" VIP_OUT_DIR="$OUT_DIR" python3 "$ROOT/scripts/build_vip_data.py"
if [[ "${1:-}" == "--build-only" ]]; then
  echo "VIP3 数据已构建到 $OUT_DIR/vip3（未部署）"
  exit 0
fi
: "${CLOUDFLARE_API_TOKEN:?请先设置 CLOUDFLARE_API_TOKEN}"
export CLOUDFLARE_API_TOKEN
export CLOUDFLARE_ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID:-304744fef9600141d59ce00f5a5e0a95}"
npx --yes wrangler@3 pages deploy "$OUT_DIR" --project-name=xiaoyao-vip --branch=main --commit-dirty=true
