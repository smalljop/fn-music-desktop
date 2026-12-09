#!/usr/bin/env bash
set -euo pipefail

# 飞牛音乐 macOS 一键测试、构建、签名与 DMG 打包脚本
# 用法：
#   bash scripts/build-mac.sh        # 运行测试 + 构建 + 签名 + 生成 .dmg 与 .app
#   bash scripts/build-mac.sh --app  # 仅生成已签名的 .app（不生成 .dmg）

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if ! command -v pnpm >/dev/null 2>&1; then
  echo "[build-mac] 未检测到 pnpm，请先安装 pnpm（如：corepack enable && corepack prepare pnpm@latest --activate）"
  exit 1
fi

if [ ! -d "node_modules" ]; then
  echo "[build-mac] 正在安装依赖..."
  pnpm install --frozen-lockfile
fi

echo "[build-mac] 1/2 运行单元测试..."
pnpm test

if [ "${1:-}" = "--app" ]; then
  echo "[build-mac] 2/2 构建并打包已签名的 macOS .app..."
  pnpm run pack:mac
  echo "[build-mac] 完成！应用包位置：$ROOT_DIR/release/mac-arm64/飞牛音乐.app"
else
  echo "[build-mac] 2/2 构建并打包已签名的 macOS .dmg 与 .app..."
  pnpm run dist:mac
  echo "[build-mac] 完成！产物目录：$ROOT_DIR/release/"
  ls -lh "$ROOT_DIR/release"/*.dmg 2>/dev/null || true
fi
