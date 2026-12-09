import type { DockRect } from './domGeometry';

export interface HostAnchorIds {
  barId: string;
  topSettingsId: string;
  eqPanelId: string;
  sleepMenuId: string;
}

const FALLBACK_SCAN_COOLDOWN_MS = 1200;

let lastFallbackScanAtMs = -Infinity;
let lastFallbackScanPath = '';

export function isLoginPage(): boolean {
  const pathname = window.location?.pathname || '';
  return /\/login(?:\/|$)/i.test(pathname);
}

function isTopRightCapsule(el: HTMLElement, vw: number): boolean {
  const rect = el.getBoundingClientRect();
  return (
    rect.width >= 60 &&
    rect.width <= 260 &&
    rect.height >= 28 &&
    rect.height <= 68 &&
    rect.top >= 0 &&
    rect.top <= 110 &&
    rect.right >= vw - 140
  );
}

const ROW_Y_TOLERANCE_PX = 22;
const SAME_X_DEDUP_PX = 12;

interface IconCandidate {
  rect: DockRect;
  centerX: number;
  centerY: number;
}

/**
 * 探测全屏播放页左侧的播放操作按钮行（循环 / 上一首 / 播放暂停 / 下一首 / 音量），
 * 返回该行图标按钮的联合包围盒，用于将无框功能按钮行水平居中对齐到操作区正下方
 */
export function resolveFullscreenControlsRect(ids: HostAnchorIds): DockRect | null {
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 800;
  const injectedSelector = `#${ids.barId}, #${ids.eqPanelId}, #${ids.sleepMenuId}, #${ids.topSettingsId}`;
  const rawNodes = document.querySelectorAll<Element>('button, [role="button"], svg');
  const seenHosts = new Set<Element>();
  const candidates: IconCandidate[] = [];

  for (const node of rawNodes) {
    if (node.closest(injectedSelector)) continue;
    const host =
      node.tagName.toLowerCase() === 'svg'
        ? (node.closest<HTMLElement>('button, [role="button"]') ?? node)
        : node;
    if (seenHosts.has(host)) continue;
    seenHosts.add(host);

    const rect = host.getBoundingClientRect();
    if (rect.width < 14 || rect.width > 96 || rect.height < 14 || rect.height > 96) {
      continue;
    }

    const centerY = rect.top + rect.height / 2;
    if (centerY < vh * 0.42 || rect.bottom > vh - 8) {
      continue;
    }

    candidates.push({
      rect: {
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      },
      centerX: rect.left + rect.width / 2,
      centerY,
    });
  }

  if (candidates.length >= 3) {
    // 按中心纵坐标聚类为水平按钮行
    candidates.sort((a, b) => a.centerY - b.centerY);
    const rows: { avgY: number; items: IconCandidate[] }[] = [];

    for (const item of candidates) {
      const matchedRow = rows.find((row) => Math.abs(row.avgY - item.centerY) <= ROW_Y_TOLERANCE_PX);
      if (matchedRow) {
        matchedRow.items.push(item);
        matchedRow.avgY =
          matchedRow.items.reduce((sum, cur) => sum + cur.centerY, 0) / matchedRow.items.length;
      } else {
        rows.push({ avgY: item.centerY, items: [item] });
      }
    }

    let bestRect: DockRect | null = null;
    let bestScore = -1;

    for (const row of rows) {
      const sorted = [...row.items].sort((a, b) => a.centerX - b.centerX);
      const deduped: IconCandidate[] = [];
      for (const item of sorted) {
        const prev = deduped[deduped.length - 1];
        if (!prev || Math.abs(item.centerX - prev.centerX) > SAME_X_DEDUP_PX) {
          deduped.push(item);
        }
      }

      if (deduped.length < 3 || deduped.length > 7) continue;

      let minLeft = Infinity;
      let maxRight = -Infinity;
      let minTop = Infinity;
      let maxBottom = -Infinity;
      for (const item of deduped) {
        if (item.rect.left < minLeft) minLeft = item.rect.left;
        if (item.rect.right > maxRight) maxRight = item.rect.right;
        if (item.rect.top < minTop) minTop = item.rect.top;
        if (item.rect.bottom > maxBottom) maxBottom = item.rect.bottom;
      }

      const width = maxRight - minLeft;
      const height = maxBottom - minTop;
      if (width < 100 || width > Math.min(720, vw * 0.78)) continue;

      const rowCenterX = minLeft + width / 2;
      const countScore = deduped.length === 5 ? 100 : deduped.length * 15;
      const leftSideBonus = rowCenterX <= vw * 0.56 ? 60 : 0;
      const lowerBonus = (row.avgY / vh) * 20;
      const score = countScore + leftSideBonus + lowerBonus;

      if (score > bestScore) {
        bestScore = score;
        bestRect = {
          left: minLeft,
          right: maxRight,
          top: minTop,
          bottom: maxBottom,
          width,
          height,
        };
      }
    }

    if (bestRect) return bestRect;
  }

  // 二级兜底：通过左侧进度条滑块位置推算操作行区域
  const sliders = document.querySelectorAll<HTMLElement>(
    '.semi-slider, [role="slider"], input[type="range"]',
  );
  for (const slider of sliders) {
    if (slider.closest(injectedSelector)) continue;
    const rect = slider.getBoundingClientRect();
    if (
      rect.width >= 160 &&
      rect.width <= 640 &&
      rect.height > 0 &&
      rect.height <= 36 &&
      rect.top >= vh * 0.35 &&
      rect.bottom <= vh - 96 &&
      rect.left + rect.width / 2 <= vw * 0.56
    ) {
      const estBottom = Math.min(vh - 54, rect.bottom + 96);
      return {
        left: rect.left,
        right: rect.right,
        top: rect.bottom + 44,
        bottom: estBottom,
        width: rect.width,
        height: Math.max(32, estBottom - (rect.bottom + 44)),
      };
    }
  }

  return null;
}

/**
 * 定位飞牛音乐右上角原生的「设置 + 用户头像」毛玻璃胶囊容器，将桌面端设置按钮融于其左侧
 */
export function resolveTopSettingsCapsule(ids: HostAnchorIds): HTMLElement | null {
  if (isLoginPage()) return null;

  const vw = window.innerWidth || 1280;

  // 1. 优先从右上角 Semi Design 用户头像向上查找原生胶囊容器（O(1) 级节点）
  const avatars = document.querySelectorAll<HTMLElement>('.semi-avatar');
  for (const avatar of avatars) {
    const rect = avatar.getBoundingClientRect();
    if (rect.width === 0 || rect.top < 0 || rect.top > 110 || rect.right < vw * 0.7) continue;

    let cursor: HTMLElement | null = avatar.parentElement;
    for (let depth = 0; depth < 4 && cursor && cursor !== document.body; depth++) {
      if (isTopRightCapsule(cursor, vw) && cursor.querySelector('svg')) {
        return cursor;
      }
      cursor = cursor.parentElement;
    }
  }

  // 2. 兜底扫描：全屏播放页等无 .semi-avatar 场景下冷却节流，避免每 80ms 全页批量触发布局回流
  const now = performance.now();
  const pathname = window.location?.pathname || '';
  if (pathname === lastFallbackScanPath && now - lastFallbackScanAtMs < FALLBACK_SCAN_COOLDOWN_MS) {
    return null;
  }
  lastFallbackScanAtMs = now;
  lastFallbackScanPath = pathname;

  const topButtons = document.querySelectorAll<HTMLElement>('button, [role="button"]');
  for (const btn of topButtons) {
    if (btn.id === ids.topSettingsId || btn.closest(`#${ids.barId}`)) continue;
    const rect = btn.getBoundingClientRect();
    if (rect.width === 0 || rect.top < 0 || rect.top > 110 || rect.right < vw - 160) continue;
    const parent = btn.parentElement;
    if (parent && parent !== document.body && isTopRightCapsule(parent, vw)) {
      return parent;
    }
  }

  return null;
}
