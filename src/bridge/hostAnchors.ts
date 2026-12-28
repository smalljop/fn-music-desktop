import type { DockRect } from './domGeometry';

export interface HostAnchorIds {
  barId: string;
  topSettingsId: string;
  eqPanelId: string;
  sleepMenuId: string;
}

const FALLBACK_SCAN_COOLDOWN_MS = 5000;
const MAX_TOP_BUTTON_FALLBACK_SCAN = 120;
const DRAG_STRIP_ID = 'fn-music-drag-strip-top';
const NOW_PLAYING_CORNER_SELECTOR =
  "[data-now-playing-corner-control='top-left'], [data-now-playing-corner-control='top-right'], [data-now-playing-corner-control]";

export interface FullscreenControlsAnchor {
  rect: DockRect;
  sampleElement: Element | null;
  /** 是否命中高置信度播放操作按钮行（4~5 键且位于进度条下方），仅高置信度锚点允许 O(1) 跳过重扫 */
  confident: boolean;
}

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
const MAX_ANCESTOR_STYLE_DEPTH = 6;
const MIN_CLUSTER_ITEMS = 3;
const MAX_CLUSTER_ITEMS = 7;

interface IconCandidate {
  element: Element;
  rect: DockRect;
  centerX: number;
  centerY: number;
}

function toDockRect(rect: DOMRect | DockRect): DockRect {
  return {
    left: rect.left,
    right: rect.right,
    top: rect.top,
    bottom: rect.bottom,
    width: rect.width,
    height: rect.height,
  };
}

function isCompactWrapperHit(
  hit: Element,
  el: Element,
  rect: DockRect,
  isSlider: boolean,
): boolean {
  if (typeof hit.getBoundingClientRect !== 'function') return false;
  const hitRect = hit.getBoundingClientRect();
  if (isSlider) {
    return hitRect.width <= rect.width + 80 && hitRect.height <= 96;
  }
  return (
    hitRect.width <= Math.max(rect.width + 64, 160) &&
    hitRect.height <= Math.max(rect.height + 64, 160)
  );
}

/**
 * 校验宿主元素是否处于视口内、样式可见且未被全屏浮层遮挡（兼容缺少完整浏览器 API 的单测环境）
 */
function isElementVisibleAndUnoccluded(
  el: Element,
  rect: DockRect,
  vw: number,
  vh: number,
  injectedSelector: string,
  isSlider: boolean,
): boolean {
  if (
    rect.width <= 0 ||
    rect.height <= 0 ||
    rect.right <= 0 ||
    rect.left >= vw ||
    rect.bottom <= 0 ||
    rect.top >= vh
  ) {
    return false;
  }

  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') {
      return false;
    }
    let cur: HTMLElement | null = (el as HTMLElement).parentElement ?? null;
    for (let depth = 0; depth < MAX_ANCESTOR_STYLE_DEPTH && cur && cur !== document.body; depth++) {
      const parentStyle = window.getComputedStyle(cur);
      if (parentStyle.display === 'none') {
        return false;
      }
      const opacity = Number.parseFloat(parentStyle.opacity);
      if (Number.isFinite(opacity) && opacity <= 0.05) {
        return false;
      }
      cur = cur.parentElement;
    }
  }

  if (typeof document !== 'undefined' && typeof document.elementFromPoint === 'function') {
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    if (cx >= 0 && cx < vw && cy >= 0 && cy < vh) {
      const hit = document.elementFromPoint(cx, cy);
      if (hit) {
        if (typeof hit.closest === 'function' && hit.closest(injectedSelector)) {
          return true;
        }
        if (hit.id === DRAG_STRIP_ID) {
          return true;
        }
        if (hit === el || (typeof el.contains === 'function' && el.contains(hit))) {
          return true;
        }
        if (
          hit !== document.body &&
          hit !== document.documentElement &&
          typeof hit.contains === 'function' &&
          hit.contains(el) &&
          isCompactWrapperHit(hit, el, rect, isSlider)
        ) {
          return true;
        }
        return false;
      }
    }
  }

  return true;
}

/**
 * 查找覆盖视口的全屏播放浮层根节点，优先将锚点扫描限定在全屏层内，屏蔽底层首页 DOM 干扰
 */
function findFullscreenOverlayRoot(vw: number, vh: number): HTMLElement | null {
  if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return null;
  const corner = document.querySelector(NOW_PLAYING_CORNER_SELECTOR);
  if (!corner) return null;

  let cur: HTMLElement | null = (corner as HTMLElement).parentElement ?? null;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    if (cur.id !== 'root' && cur.id !== 'app' && typeof cur.getBoundingClientRect === 'function') {
      const rect = cur.getBoundingClientRect();
      if (rect.width >= vw * 0.85 && rect.height >= vh * 0.85) {
        if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
          const pos = window.getComputedStyle(cur).position;
          if (pos === 'fixed' || pos === 'absolute') {
            return cur;
          }
        } else {
          return cur;
        }
      }
    }
    cur = cur.parentElement;
  }
  return null;
}

function findLeftProgressSlider(
  root: ParentNode,
  injectedSelector: string,
  vw: number,
  vh: number,
): { element: HTMLElement; rect: DockRect } | null {
  const sliders = root.querySelectorAll<HTMLElement>(
    '.semi-slider, [role="slider"], input[type="range"]',
  );
  for (const slider of sliders) {
    if (typeof slider.closest === 'function' && slider.closest(injectedSelector)) continue;
    const rect = toDockRect(slider.getBoundingClientRect());
    if (
      rect.width >= 160 &&
      rect.width <= 720 &&
      rect.height > 0 &&
      rect.height <= 40 &&
      rect.top >= vh * 0.35 &&
      rect.bottom <= vh - 48 &&
      rect.left + rect.width / 2 <= vw * 0.65 &&
      isElementVisibleAndUnoccluded(slider, rect, vw, vh, injectedSelector, true)
    ) {
      return { element: slider, rect };
    }
  }
  return null;
}

/**
 * 当宿主使用自定义非标准进度条时，提取全屏左侧专辑封面区域作为列中心辅助参考
 */
function findFullscreenCoverRect(
  root: ParentNode,
  injectedSelector: string,
  vw: number,
  vh: number,
): DockRect | null {
  if (typeof root.querySelectorAll !== 'function') return null;
  const images = root.querySelectorAll<HTMLImageElement>('img');
  let bestRect: DockRect | null = null;
  let bestArea = 0;

  for (const img of images) {
    if (typeof img.closest === 'function' && img.closest(injectedSelector)) continue;
    const rect = toDockRect(img.getBoundingClientRect());
    if (
      rect.width < 160 ||
      rect.height < 160 ||
      rect.width > vw * 0.6 ||
      rect.height > vh * 0.7 ||
      rect.bottom > vh * 0.82
    ) {
      continue;
    }
    const aspect = Math.min(rect.width, rect.height) / Math.max(rect.width, rect.height);
    const centerX = rect.left + rect.width / 2;
    if (aspect < 0.5 || centerX > vw * 0.65) continue;
    if (!isElementVisibleAndUnoccluded(img, rect, vw, vh, injectedSelector, true)) continue;

    const area = rect.width * rect.height;
    if (area > bestArea) {
      bestArea = area;
      bestRect = rect;
    }
  }
  return bestRect;
}

/**
 * 判断当前是否处于飞牛音乐全屏播放页（避免首页/骨架屏加载阶段无底栏时误触发左下角悬浮回退胶囊）
 */
export function isFullscreenNowPlayingPage(ids: HostAnchorIds): boolean {
  if (typeof document === 'undefined' || isLoginPage()) return false;
  if (typeof document.querySelector === 'function' && document.querySelector(NOW_PLAYING_CORNER_SELECTOR)) {
    return true;
  }
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 800;
  const injectedSelector = `#${ids.barId}, #${ids.eqPanelId}, #${ids.sleepMenuId}, #${ids.topSettingsId}`;
  return Boolean(findLeftProgressSlider(document, injectedSelector, vw, vh));
}

function splitRowByHorizontalGap(deduped: IconCandidate[], maxGapPx: number): IconCandidate[][] {
  if (deduped.length === 0) return [];
  const clusters: IconCandidate[][] = [[deduped[0]]];
  for (let i = 1; i < deduped.length; i++) {
    const prev = deduped[i - 1];
    const cur = deduped[i];
    if (cur.centerX - prev.centerX > maxGapPx) {
      clusters.push([cur]);
    } else {
      clusters[clusters.length - 1].push(cur);
    }
  }
  return clusters;
}

function resolveControlsAnchorInRoot(
  root: ParentNode,
  injectedSelector: string,
  vw: number,
  vh: number,
): FullscreenControlsAnchor | null {
  const leftSlider = findLeftProgressSlider(root, injectedSelector, vw, vh);
  const coverRect = leftSlider ? null : findFullscreenCoverRect(root, injectedSelector, vw, vh);
  const rawNodes = root.querySelectorAll<Element>('button, [role="button"], svg');
  const seenHosts = new Set<Element>();
  const candidates: IconCandidate[] = [];

  // 若检测到左侧进度条或专辑封面，排除其上方区域，避免误锚定歌名/收藏/更多按钮
  const minY = leftSlider
    ? leftSlider.rect.bottom + 8
    : coverRect
      ? coverRect.bottom + 12
      : vh * 0.42;

  for (const node of rawNodes) {
    if (typeof node.closest === 'function' && node.closest(injectedSelector)) continue;
    const host =
      node.tagName.toLowerCase() === 'svg'
        ? (typeof node.closest === 'function'
            ? (node.closest<HTMLElement>('button, [role="button"]') ?? node)
            : node)
        : node;
    if (seenHosts.has(host)) continue;
    seenHosts.add(host);

    const rect = toDockRect(host.getBoundingClientRect());
    if (rect.width < 14 || rect.width > 96 || rect.height < 14 || rect.height > 96) {
      continue;
    }

    const centerY = rect.top + rect.height / 2;
    if (centerY < minY || rect.bottom > vh - 8) {
      continue;
    }
    if (!isElementVisibleAndUnoccluded(host, rect, vw, vh, injectedSelector, false)) {
      continue;
    }

    candidates.push({
      element: host,
      rect,
      centerX: rect.left + rect.width / 2,
      centerY,
    });
  }

  if (candidates.length >= MIN_CLUSTER_ITEMS) {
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

    const refRect = leftSlider?.rect ?? coverRect;
    const maxGapPx = refRect
      ? Math.max(180, refRect.width * 0.48)
      : Math.max(180, Math.min(260, vw * 0.16));

    let bestAnchor: FullscreenControlsAnchor | null = null;
    let bestScore = 0;

    for (const row of rows) {
      const sorted = [...row.items].sort((a, b) => a.centerX - b.centerX);
      const deduped: IconCandidate[] = [];
      for (const item of sorted) {
        const prev = deduped[deduped.length - 1];
        if (!prev || Math.abs(item.centerX - prev.centerX) > SAME_X_DEDUP_PX) {
          deduped.push(item);
        }
      }

      const clusters = splitRowByHorizontalGap(deduped, maxGapPx);
      for (const cluster of clusters) {
        if (cluster.length < MIN_CLUSTER_ITEMS || cluster.length > MAX_CLUSTER_ITEMS) continue;

        let minLeft = Infinity;
        let maxRight = -Infinity;
        let minTop = Infinity;
        let maxBottom = -Infinity;
        let sumY = 0;
        for (const item of cluster) {
          if (item.rect.left < minLeft) minLeft = item.rect.left;
          if (item.rect.right > maxRight) maxRight = item.rect.right;
          if (item.rect.top < minTop) minTop = item.rect.top;
          if (item.rect.bottom > maxBottom) maxBottom = item.rect.bottom;
          sumY += item.centerY;
        }

        const width = maxRight - minLeft;
        const height = maxBottom - minTop;
        if (width < 100 || width > Math.min(720, vw * 0.78)) continue;

        const rowCenterX = minLeft + width / 2;
        const clusterAvgY = sumY / cluster.length;
        const countScore = cluster.length === 5 ? 100 : cluster.length === 4 ? 70 : cluster.length * 15;

        let alignScore = 0;
        let alignedWithRef = false;

        if (leftSlider) {
          const sliderCenterX = leftSlider.rect.left + leftSlider.rect.width / 2;
          const dx = Math.abs(rowCenterX - sliderCenterX);
          const dy = clusterAvgY - leftSlider.rect.bottom;
          if (dx <= Math.max(96, leftSlider.rect.width * 0.35) && dy >= 8 && dy <= 180) {
            alignedWithRef = true;
            alignScore = 180 - Math.min(60, dx * 0.4) - Math.min(40, Math.max(0, dy - 70) * 0.25);
          } else if (dy > 200 || dx > Math.max(180, leftSlider.rect.width * 0.65)) {
            alignScore = -80;
          }
        } else if (coverRect) {
          const coverCenterX = coverRect.left + coverRect.width / 2;
          const dx = Math.abs(rowCenterX - coverCenterX);
          const dy = clusterAvgY - coverRect.bottom;
          if (dx <= Math.max(96, coverRect.width * 0.35) && dy >= 40 && dy <= 320) {
            alignedWithRef = true;
            alignScore = 160 - Math.min(60, dx * 0.4);
          } else if (dx > Math.max(180, coverRect.width * 0.65)) {
            alignScore = -60;
          }
        } else {
          const leftSideBonus = rowCenterX <= vw * 0.62 ? 60 : 0;
          const midLowerBonus = clusterAvgY >= vh * 0.55 && clusterAvgY <= vh * 0.88 ? 10 : 0;
          alignScore = leftSideBonus + midLowerBonus;
        }

        const score = countScore + alignScore;
        if (score > bestScore) {
          bestScore = score;
          const confident = leftSlider || coverRect
            ? cluster.length >= 4 && cluster.length <= 6 && alignedWithRef
            : cluster.length >= 4 && cluster.length <= 6 && rowCenterX <= vw * 0.62;
          bestAnchor = {
            rect: {
              left: minLeft,
              right: maxRight,
              top: minTop,
              bottom: maxBottom,
              width,
              height,
            },
            sampleElement: cluster[Math.floor(cluster.length / 2)].element,
            confident,
          };
        }
      }
    }

    if (bestAnchor) return bestAnchor;
  }

  // 二级兜底：通过左侧进度条滑块位置推算操作行区域
  if (leftSlider) {
    const { rect, element: slider } = leftSlider;
    const estBottom = Math.min(vh - 54, rect.bottom + 96);
    return {
      rect: {
        left: rect.left,
        right: rect.right,
        top: rect.bottom + 44,
        bottom: estBottom,
        width: rect.width,
        height: Math.max(32, estBottom - (rect.bottom + 44)),
      },
      sampleElement: slider,
      confident: false,
    };
  }

  return null;
}

/**
 * 探测全屏播放页左侧的播放操作按钮行（循环 / 上一首 / 播放暂停 / 下一首 / 音量），
 * 返回该行图标按钮的联合包围盒与代表锚点元素，供全屏态 O(1) 位置稳定性检测复用
 */
export function resolveFullscreenControlsAnchor(ids: HostAnchorIds): FullscreenControlsAnchor | null {
  if (typeof document === 'undefined') return null;
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 800;
  const injectedSelector = `#${ids.barId}, #${ids.eqPanelId}, #${ids.sleepMenuId}, #${ids.topSettingsId}`;

  const overlayRoot = findFullscreenOverlayRoot(vw, vh);
  if (overlayRoot) {
    const scopedAnchor = resolveControlsAnchorInRoot(overlayRoot, injectedSelector, vw, vh);
    if (scopedAnchor) return scopedAnchor;
  }

  return resolveControlsAnchorInRoot(document, injectedSelector, vw, vh);
}

export function resolveFullscreenControlsRect(ids: HostAnchorIds): DockRect | null {
  return resolveFullscreenControlsAnchor(ids)?.rect ?? null;
}

/**
 * 定位飞牛音乐右上角原生的「设置 + 用户头像」毛玻璃胶囊容器，将桌面端设置按钮融于其左侧
 */
export function resolveTopSettingsCapsule(ids: HostAnchorIds): HTMLElement | null {
  if (isLoginPage() || (typeof document !== 'undefined' && document.hidden)) return null;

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
  const scanLimit = Math.min(topButtons.length, MAX_TOP_BUTTON_FALLBACK_SCAN);
  for (let i = 0; i < scanLimit; i++) {
    const btn = topButtons[i];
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
