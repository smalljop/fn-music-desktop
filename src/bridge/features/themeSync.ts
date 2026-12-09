import {
  isThemeAccentId,
  normalizeCssColorToHex,
  resolveThemePalette,
  type ThemeColorPalette,
} from '../../shared/theme';

const THEME_ACCENT_ATTR = 'data-theme-accent';
const OBSERVED_ATTRS = [THEME_ACCENT_ATTR, 'data-theme', 'theme-mode', 'style', 'class'];

/**
 * 读取飞牛音乐 Web 端当前激活的主题色。
 * 优先解析 `data-theme-accent` 属性，并结合计算后的 `--semi-color-primary` 获取真实生效色值。
 * 若页面尚未挂载主题属性且无法读出主色，则返回 null（避免首屏加载瞬间覆盖持久化配置）。
 */
export function detectPageThemePalette(doc: Document = document): ThemeColorPalette | null {
  const root = doc.documentElement;
  const body = doc.body;
  const rawAccent =
    root?.getAttribute(THEME_ACCENT_ATTR) || body?.getAttribute(THEME_ACCENT_ATTR) || '';
  const hasExplicitAccent = isThemeAccentId(rawAccent.trim().toLowerCase());

  const target = body ?? root;
  let computedPrimary = '';
  let computedHover = '';
  if (target && typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    try {
      const style = window.getComputedStyle(target);
      computedPrimary = normalizeCssColorToHex(style.getPropertyValue('--semi-color-primary'));
      computedHover = normalizeCssColorToHex(style.getPropertyValue('--semi-color-primary-hover'));
    } catch {
      // 忽略样式读取异常
    }
  }

  if (!hasExplicitAccent && !computedPrimary) {
    return null;
  }

  return resolveThemePalette(rawAccent, computedPrimary, computedHover);
}

/**
 * 将解析后的主题色板同步写入页面 CSS 变量，供页内注入控件实时跟随变色
 */
export function applyBridgeThemeCssVars(
  palette: ThemeColorPalette,
  doc: Document = document,
): void {
  const root = doc.documentElement;
  if (!root) return;
  root.style.setProperty('--fn-theme-primary', palette.primary);
  root.style.setProperty('--fn-theme-hover', palette.hover);
  root.style.setProperty('--fn-theme-rgb', palette.rgb);
  root.style.setProperty('--fn-theme-soft-text', palette.softText);
}

/**
 * 监听飞牛音乐 Web 端主题色切换并实时同步给页内控件与主进程：
 * - 通过微任务/动画帧合并同一帧内的多次属性变动，避免频繁触发 getComputedStyle 强制样式重算
 * - 仅在色板签名实际变化时才写入 CSS 变量，杜绝因写入 html.style 引发的 MutationObserver 自触发循环
 */
export class ThemeSyncController {
  private observer: MutationObserver | null = null;
  private bodyObserved = false;
  private syncScheduled = false;
  private lastSignature = '';
  private currentPalette: ThemeColorPalette = resolveThemePalette();

  constructor(private readonly onReportTheme?: (palette: ThemeColorPalette) => void) {}

  install(): void {
    this.sync();

    if (typeof MutationObserver === 'undefined') return;
    this.observer = new MutationObserver(() => {
      this.ensureBodyObserved();
      this.scheduleSync();
    });

    if (document.documentElement) {
      this.observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: OBSERVED_ATTRS,
        childList: true,
      });
    }
    this.ensureBodyObserved();

    if (document.readyState === 'loading') {
      document.addEventListener(
        'DOMContentLoaded',
        () => {
          this.ensureBodyObserved();
          this.sync();
        },
        { once: true },
      );
    }
  }

  getCurrentPalette(): ThemeColorPalette {
    return { ...this.currentPalette };
  }

  sync(): void {
    const detected = detectPageThemePalette(document);
    if (!detected) return;

    const sig = `${detected.id}|${detected.primary}|${detected.hover}`;
    if (sig === this.lastSignature) return;

    this.lastSignature = sig;
    this.currentPalette = detected;
    applyBridgeThemeCssVars(detected, document);
    this.onReportTheme?.(detected);
  }

  private scheduleSync(): void {
    if (this.syncScheduled) return;
    this.syncScheduled = true;
    const flush = () => {
      this.syncScheduled = false;
      this.sync();
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(flush);
    } else {
      queueMicrotask(flush);
    }
  }

  private ensureBodyObserved(): void {
    if (this.bodyObserved || !this.observer || !document.body) return;
    this.bodyObserved = true;
    this.observer.observe(document.body, {
      attributes: true,
      attributeFilter: OBSERVED_ATTRS,
    });
  }
}
