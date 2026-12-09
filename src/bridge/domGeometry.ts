/**
 * 页面注入控件的浮层与全屏页悬浮胶囊定位几何计算
 */

export type PopoverPlacement = 'top' | 'bottom';

export interface PopoverPositionResult {
  left: number;
  top: number;
  placement: PopoverPlacement;
}

export interface DockRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}

export interface FullscreenDockStyle {
  left: number;
  top: number | null;
  bottom: number | null;
  height: number;
  centered: boolean;
  anchored: boolean;
}

const VIEWPORT_PADDING = 14;
const FALLBACK_CONTROLS_GAP_PX = 24;
const FALLBACK_DEFAULT_LEFT_PX = 24;
const FALLBACK_DEFAULT_BOTTOM_PX = 24;
const FALLBACK_DEFAULT_HEIGHT_PX = 40;
const FALLBACK_DEFAULT_BAR_WIDTH_PX = 244;

/**
 * 根据触发按钮与视口尺寸计算浮层面板的安全位置，自动防溢出裁剪
 */
export function computePopoverPosition(params: {
  anchorRect: Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom' | 'width' | 'height'>;
  panelWidth: number;
  panelHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  preferredPlacement: PopoverPlacement;
  gap?: number;
}): PopoverPositionResult {
  const {
    anchorRect,
    panelWidth,
    panelHeight,
    viewportWidth,
    viewportHeight,
    preferredPlacement,
    gap = 12,
  } = params;

  const anchorCenterX = anchorRect.left + anchorRect.width / 2;
  const maxLeft = Math.max(VIEWPORT_PADDING, viewportWidth - panelWidth - VIEWPORT_PADDING);
  const left = Math.min(Math.max(VIEWPORT_PADDING, anchorCenterX - panelWidth / 2), maxLeft);

  const spaceAbove = anchorRect.top - VIEWPORT_PADDING - gap;
  const spaceBelow = viewportHeight - anchorRect.bottom - VIEWPORT_PADDING - gap;

  let placement: PopoverPlacement = preferredPlacement;
  if (preferredPlacement === 'top' && spaceAbove < panelHeight && spaceBelow > spaceAbove) {
    placement = 'bottom';
  } else if (preferredPlacement === 'bottom' && spaceBelow < panelHeight && spaceAbove > spaceBelow) {
    placement = 'top';
  }

  const rawTop =
    placement === 'top' ? anchorRect.top - gap - panelHeight : anchorRect.bottom + gap;
  const maxTop = Math.max(VIEWPORT_PADDING, viewportHeight - panelHeight - VIEWPORT_PADDING);
  const top = Math.min(Math.max(VIEWPORT_PADDING, rawTop), maxTop);

  return {
    left: Math.round(left),
    top: Math.round(top),
    placement,
  };
}

/**
 * 将固定定位浮层面板锚定到指定触发按钮的上方或下方
 */
export function positionPopoverElement(
  panel: HTMLElement,
  anchor: HTMLElement | null,
  preferredPlacement: PopoverPlacement,
  gap = 12,
): void {
  if (!anchor) return;
  const anchorRect = anchor.getBoundingClientRect();
  if (anchorRect.width === 0 && anchorRect.height === 0) return;

  const panelRect = panel.getBoundingClientRect();
  const panelWidth = panelRect.width || panel.offsetWidth || 200;
  const panelHeight = panelRect.height || panel.offsetHeight || 180;

  const pos = computePopoverPosition({
    anchorRect,
    panelWidth,
    panelHeight,
    viewportWidth: window.innerWidth || 1280,
    viewportHeight: window.innerHeight || 800,
    preferredPlacement,
    gap,
  });

  panel.style.left = `${pos.left}px`;
  panel.style.top = `${pos.top}px`;
  panel.style.right = 'auto';
  panel.style.bottom = 'auto';
  panel.setAttribute('data-fn-placement', pos.placement);
}

/**
 * 计算全屏播放页悬浮胶囊的固定定位坐标：
 * 命中左侧播放操作按钮行时，水平居中紧贴其正下方；否则回退到左下角默认安全边距
 */
export function computeFullscreenControlsDockPosition(params: {
  anchorRect: DockRect | null;
  viewportWidth: number;
  viewportHeight: number;
  barWidth?: number;
  gap?: number;
}): FullscreenDockStyle {
  const {
    anchorRect,
    viewportWidth,
    viewportHeight,
    barWidth = FALLBACK_DEFAULT_BAR_WIDTH_PX,
    gap = FALLBACK_CONTROLS_GAP_PX,
  } = params;
  const height = FALLBACK_DEFAULT_HEIGHT_PX;

  if (!anchorRect || anchorRect.width <= 0 || anchorRect.height <= 0) {
    return {
      left: FALLBACK_DEFAULT_LEFT_PX,
      top: null,
      bottom: FALLBACK_DEFAULT_BOTTOM_PX,
      height,
      centered: false,
      anchored: false,
    };
  }

  const halfWidth = Math.max(40, barWidth / 2);
  const rawCenterX = anchorRect.left + anchorRect.width / 2;
  const minCenterX = VIEWPORT_PADDING + halfWidth;
  const maxCenterX = Math.max(minCenterX, viewportWidth - VIEWPORT_PADDING - halfWidth);
  const left = Math.round(Math.min(Math.max(minCenterX, rawCenterX), maxCenterX));

  const maxTop = Math.max(VIEWPORT_PADDING, viewportHeight - height - 10);
  const top = Math.round(Math.min(Math.max(VIEWPORT_PADDING, anchorRect.bottom + gap), maxTop));

  return {
    left,
    top,
    bottom: null,
    height,
    centered: true,
    anchored: true,
  };
}
