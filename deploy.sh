#!/usr/bin/env bash
# 服务器端部署脚本：拉代码 → 装依赖 → 构建 → 同步到站点根目录
#
# 用法（在服务器上执行）：
#   bash /www/wwwroot/sources/BinaryStudy/deploy.sh
#
# 首次使用前按实际情况改下面两个路径，或直接传环境变量：
#   SITE_ROOT=/www/wwwroot/miyan.me bash deploy.sh

set -euo pipefail

REPO_DIR="${REPO_DIR:-/www/wwwroot/sources/BinaryStudy}"
SITE_ROOT="${SITE_ROOT:-/www/wwwroot/miyan.me}"

if [ ! -d "$REPO_DIR/.git" ]; then
  echo "✗ 找不到仓库：$REPO_DIR" >&2
  exit 1
fi

if [ ! -d "$SITE_ROOT" ]; then
  echo "✗ 找不到站点根目录：$SITE_ROOT" >&2
  exit 1
fi

cd "$REPO_DIR"

# 宝塔「Node 版本管理器」装的 node 不一定在 root 的 PATH 里，先探一下
if ! command -v npm >/dev/null 2>&1; then
  for d in /www/server/nodejs/*/bin; do
    if [ -d "$d" ]; then
      PATH="$d:$PATH"
      export PATH
      break
    fi
  done
fi

if ! command -v npm >/dev/null 2>&1; then
  echo "✗ 找不到 npm。请在宝塔「软件商店 → Node.js 版本管理器」装一个 Node 20，再重跑本脚本。" >&2
  exit 1
fi

echo "==> Node $(node -v) / npm $(npm -v)"

echo "==> 拉取最新代码（浅拉取，慢网络下不补齐完整历史）"
git fetch --depth=1 origin main
git reset --hard FETCH_HEAD

cd "$REPO_DIR/web"

echo "==> 安装依赖（按 package-lock.json 精确还原）"
npm ci --no-audit --no-fund

echo "==> 类型检查 + 构建"
npm run build

echo "==> 同步产物到 $SITE_ROOT"
# --delete 清掉上一次构建残留的旧哈希文件
# 排除 .user.ini：宝塔生成的防跨站文件，删了会自动重建，但会导致目录暂时不可用
rsync -a --delete --chown=www:www --exclude '.user.ini' "$REPO_DIR/web/dist/" "$SITE_ROOT/"

echo "==> 完成 $(date '+%Y-%m-%d %H:%M:%S')"
du -sh "$SITE_ROOT"
