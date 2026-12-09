#!/usr/bin/env bash
set -euo pipefail

# 飞牛音乐 macOS 一键发布脚本（同步版本号 -> 构建测试 -> 提交 -> 打 Tag -> 推送触发 GitHub Releases 自动打包）
# 用法：
#   bash scripts/release.sh 0.2                    # 更新到 v0.2（package.json 写入 0.2.0），构建测试后推送 tag 触发 GitHub Actions 发布 Universal DMG
#   bash scripts/release.sh 0.2 --local-dmg        # 同上，并同时在本机额外打包一份 Universal .dmg 到 release/ 目录
#   bash scripts/release.sh 0.1 --force            # 强制覆盖已存在的 v0.1 标签并重新触发 GitHub Releases 打包替换

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if [ $# -lt 1 ] || [ "${1:-}" = "-h" ] || [ "${1:-}" = "--help" ]; then
  echo "用法: bash scripts/release.sh <版本号> [--local-dmg] [--force]"
  echo "示例: bash scripts/release.sh 0.2"
  echo "      bash scripts/release.sh 0.2.1 --local-dmg"
  echo "      bash scripts/release.sh 0.1 --force"
  exit 1
fi

RAW_VERSION="${1#v}"
shift
LOCAL_DMG="false"
FORCE_TAG="false"

for arg in "$@"; do
  case "$arg" in
    --local-dmg) LOCAL_DMG="true" ;;
    --force|-f) FORCE_TAG="true" ;;
    *)
      echo "[release] 未知参数: $arg"
      exit 1
      ;;
  esac
done

# 校验版本号格式（支持 X.Y 或 X.Y.Z）
if [[ "$RAW_VERSION" =~ ^[0-9]+\.[0-9]+$ ]]; then
  SEMVER_VERSION="${RAW_VERSION}.0"
  DISPLAY_VERSION="v${RAW_VERSION}"
elif [[ "$RAW_VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  SEMVER_VERSION="${RAW_VERSION}"
  DISPLAY_VERSION="v${RAW_VERSION}"
else
  echo "[release] 版本号格式无效: $1（请输入如 0.2 或 0.2.1）"
  exit 1
fi

TAG_NAME="$DISPLAY_VERSION"

# 1. 检查 Git 工作区与标签冲突
if [ -n "$(git status --porcelain)" ]; then
  echo "[release] 当前工作区存在未提交改动，请先提交或暂存后再执行发布。"
  git status --short
  exit 1
fi

if [ "$FORCE_TAG" != "true" ]; then
  if git rev-parse "$TAG_NAME" >/dev/null 2>&1; then
    echo "[release] 本地标签 ${TAG_NAME} 已存在，请更换新版本号或追加 --force 覆盖。"
    exit 1
  fi

  if git ls-remote --tags origin "refs/tags/${TAG_NAME}" | grep -q "$TAG_NAME"; then
    echo "[release] 远端标签 ${TAG_NAME} 已存在，请更换新版本号或追加 --force 覆盖。"
    exit 1
  fi
fi

echo "[release] 准备发布版本: ${DISPLAY_VERSION} (package.json: ${SEMVER_VERSION})"

# 2. 同步更新 package.json 与 src/shared/constants.ts 中的版本号
node -e '
const fs = require("node:fs");
const [semver, display] = process.argv.slice(1);

const pkgPath = "package.json";
const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
pkg.version = semver;
fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, "utf8");

const constPath = "src/shared/constants.ts";
const raw = fs.readFileSync(constPath, "utf8");
const next = raw.replace(
  /export const APP_VERSION = '\''[^'\'']*'\'';/,
  `export const APP_VERSION = '\''${display}'\'';`
);
if (raw === next && !raw.includes(`export const APP_VERSION = '\''${display}'\'';`)) {
  throw new Error("未能在 src/shared/constants.ts 中匹配到 APP_VERSION");
}
fs.writeFileSync(constPath, next, "utf8");
' "$SEMVER_VERSION" "$DISPLAY_VERSION"

# 3. 执行构建与单元测试验证
echo "[release] 1/3 执行类型检查与全量构建..."
pnpm run build

echo "[release] 2/3 运行单元测试..."
pnpm test

if [ "$LOCAL_DMG" = "true" ]; then
  echo "[release] 2.5/3 打包本地 macOS Universal DMG..."
  pnpm exec electron-builder --mac dmg --universal
fi

# 4. 提交版本变更、创建标签并推送到 GitHub
echo "[release] 3/3 提交版本变更并推送标签 ${TAG_NAME} 到 GitHub..."
if [ -n "$(git status --porcelain package.json src/shared/constants.ts)" ]; then
  git add package.json src/shared/constants.ts
  git commit -m "release: 发布 ${TAG_NAME}"
fi

if [ "$FORCE_TAG" = "true" ]; then
  git tag -f -a "$TAG_NAME" -m "Release ${TAG_NAME} (macOS Universal)"
  git push origin main
  git push -f origin "$TAG_NAME"
  if git remote get-url gitee >/dev/null 2>&1; then
    echo "[release] 同步推送 main 与 ${TAG_NAME} 到 Gitee..."
    GIT_TERMINAL_PROMPT=0 git push gitee main || echo "[release] 提示：Gitee main 推送失败（可能未配置凭据），请稍后手动同步"
    GIT_TERMINAL_PROMPT=0 git push -f gitee "$TAG_NAME" || echo "[release] 提示：Gitee 标签推送失败（可能未配置凭据），请稍后手动同步"
  fi
else
  git tag -a "$TAG_NAME" -m "Release ${TAG_NAME} (macOS Universal)"
  git push origin main
  git push origin "$TAG_NAME"
  if git remote get-url gitee >/dev/null 2>&1; then
    echo "[release] 同步推送 main 与 ${TAG_NAME} 到 Gitee..."
    GIT_TERMINAL_PROMPT=0 git push gitee main || echo "[release] 提示：Gitee main 推送失败（可能未配置凭据），请稍后手动同步"
    GIT_TERMINAL_PROMPT=0 git push gitee "$TAG_NAME" || echo "[release] 提示：Gitee 标签推送失败（可能未配置凭据），请稍后手动同步"
  fi
fi

REPO_URL="$(git remote get-url origin | sed 's/\.git$//')"
echo ""
echo "[release] 发布触发成功！GitHub Actions 正在自动打包并上传 Universal .dmg 到 Releases："
echo "  Actions:  ${REPO_URL}/actions"
echo "  Releases: ${REPO_URL}/releases"
if [ "$LOCAL_DMG" = "true" ]; then
  echo "  本地产物: ${ROOT_DIR}/release/fn-music-${SEMVER_VERSION}-mac-universal.dmg"
fi
