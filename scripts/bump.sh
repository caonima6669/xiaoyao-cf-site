#!/usr/bin/env bash
# 一处改版本，全站同步。用法：bash scripts/bump.sh 20261220a
# 同步位置：version.txt / app.html(?v= 与 sw.js 注册) / index.html(sw.js 注册) /
#          assets/js/api.js(DATA_V) / sw.js(SW_V)
# 说明：SW_V 与 DATA_V 必须同版本，SW 激活时会清掉旧版本缓存重新拉新数据。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NEW="${1:-}"
if [[ -z "$NEW" ]]; then
  echo "用法: bash scripts/bump.sh <新版本号，如 20261220a>" >&2
  exit 1
fi
if ! [[ "$NEW" =~ ^[0-9a-z]+$ ]]; then
  echo "版本号只允许小写字母和数字: $NEW" >&2
  exit 1
fi

OLD="$(tr -d '[:space:]' < "$ROOT/version.txt")"
if [[ "$NEW" == "$OLD" ]]; then
  echo "版本号未变化: $OLD"
  exit 0
fi

python3 - "$ROOT" "$OLD" "$NEW" <<'PY'
import os, re, sys
root, old, new = sys.argv[1:4]
files = ["app.html", "index.html", "assets/js/api.js", "sw.js", "version.txt"]
# 先校验：每个文件都要能找到旧版本号（除 version.txt 直接覆写）
for f in files[:-1]:
    s = open(os.path.join(root, f), encoding="utf-8").read()
    if old not in s:
        raise SystemExit(f"[bump] {f} 里找不到旧版本号 {old}，中止")
for f in files:
    p = os.path.join(root, f)
    s = open(p, encoding="utf-8").read()
    s = s.replace(old, new)
    if f == "version.txt":
        s = new + "\n"
    open(p, "w", encoding="utf-8").write(s)
    print(f"  {f}: {s.count(new)} 处 -> {new}")
PY
echo "已从 $OLD 升到 $NEW。下一步：bash scripts/rebuild.sh --deploy 或手动部署。"
echo "注意：SW_V 已随版本变化，用户下次打开会清旧缓存并重新拉一遍数据。"