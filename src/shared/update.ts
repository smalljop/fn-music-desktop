import { APP_RELEASES_URL, GITHUB_MIRROR_PREFIXES } from './constants';

/**
 * 将版本号（如 v0.1、0.1.0、v1.2.3-beta.1）解析为三段数字元组 [major, minor, patch]
 */
export function parseVersionTuple(raw: string): [number, number, number] {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/^v/i, '')
    .split(/[-+]/)[0];
  const parts = cleaned.split('.').map((seg) => {
    const n = Number.parseInt(seg, 10);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  });
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
}

/**
 * 语义化版本号比较：a > b 返回 1，a < b 返回 -1，相等返回 0
 */
export function compareVersions(a: string, b: string): number {
  const va = parseVersionTuple(a);
  const vb = parseVersionTuple(b);
  for (let i = 0; i < 3; i += 1) {
    if (va[i] > vb[i]) return 1;
    if (va[i] < vb[i]) return -1;
  }
  return 0;
}

export function isNewerVersion(latest: string, current: string): boolean {
  return compareVersions(latest, current) > 0;
}

/**
 * 规范化对外展示的标签名（确保带 v 前缀，如 v0.2）
 */
export function normalizeVersionTag(raw: string): string {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return '';
  return /^v/i.test(trimmed) ? `v${trimmed.slice(1)}` : `v${trimmed}`;
}

/**
 * 根据版本号生成默认的 macOS Universal DMG 官方下载直链
 */
export function buildDefaultDmgDownloadUrl(tag: string): string {
  const normalizedTag = normalizeVersionTag(tag);
  const [major, minor, patch] = parseVersionTuple(normalizedTag);
  const semver = `${major}.${minor}.${patch}`;
  return `${APP_RELEASES_URL}/download/${normalizedTag}/fn-music-${semver}-mac-universal.dmg`;
}

/**
 * 为 GitHub 官方链接拼接国内镜像加速前缀；非 github.com 链接保持原样
 */
export function buildMirrorDownloadUrl(
  rawUrl: string,
  mirrorPrefix: string = GITHUB_MIRROR_PREFIXES[0],
): string {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.hostname.toLowerCase() !== 'github.com') {
      return trimmed;
    }
    const prefix = mirrorPrefix.endsWith('/') ? mirrorPrefix : `${mirrorPrefix}/`;
    return `${prefix}${trimmed}`;
  } catch {
    return '';
  }
}
