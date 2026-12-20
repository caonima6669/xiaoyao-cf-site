#!/usr/bin/env bash
# 第九条 VIP 独立线路（精品98）：抓取 -> 生成静态片库 -> 部署 xiaoyao-vip9 独立项目
# 源站为 HTTPS XML 接口（?ac=videolist&pg=N&pagesize=100），当前云主机直连会被源站拦截，
# 默认通过限定仅转发 jp98.vip XML 接口的 Cloudflare 边缘端点抓取；可用 VIP9_FETCH_PROXY 覆盖。
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FORCE_FLAG="${VIP_FORCE_REFRESH:-1}"
OUT_DIR="${VIP_OUT_DIR:-/home/user/xiaoyao-vip9}"
CACHE_DIR="${VIP9_CACHE_DIR:-/home/user/xiaoyao-vip9-cache}"
export VIP9_CACHE_DIR="$CACHE_DIR"
export VIP9_FETCH_PROXY="${VIP9_FETCH_PROXY:-https://xiaoyao-jp98-fetch.pages.dev/}"
if [[ "$FORCE_FLAG" == "1" ]]; then
  python3 "$ROOT/scripts/crawl_vip9.py" --refresh --force
else
  python3 "$ROOT/scripts/crawl_vip9.py" --refresh
fi
VIP_LINE_ID=vip9 VIP_CACHE_DIR="$CACHE_DIR" VIP_OUT_DIR="$OUT_DIR" python3 "$ROOT/scripts/build_vip_data.py"
if [[ "${1:-}" == "--build-only" ]]; then
  echo "VIP9 数据已构建到 $OUT_DIR/vip9（未部署）"
  exit 0
fi
: "${CLOUDFLARE_API_TOKEN:?请先设置 CLOUDFLARE_API_TOKEN}"
export CLOUDFLARE_API_TOKEN
export CLOUDFLARE_ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID:-304744fef9600141d59ce00f5a5e0a95}"
npx --yes wrangler@3 pages deploy "$OUT_DIR" --project-name=xiaoyao-vip9 --branch=main --commit-dirty=true
# 同步刷新跨 VIP 轻量匹配索引（包含 vip9 最新数据）
export PATH="$PATH:/home/user/.npm-global/bin"
bash "$ROOT/scripts/update_vip_match.sh"
