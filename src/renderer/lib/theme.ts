import { resolveThemePalette, type ThemeColorPalette } from '../../shared/theme';

/**
 * 将飞牛主题色板写入本地渲染窗口的根节点 CSS 变量，
 * 使 Tailwind `@theme` 中的 `brand` / `brand-hover` / `brand-soft` 与自定义阴影实时变色。
 */
export function applyRendererTheme(accent?: unknown, color?: unknown): ThemeColorPalette {
  const palette = resolveThemePalette(accent, color);
  if (typeof document !== 'undefined' && document.documentElement) {
    const rootStyle = document.documentElement.style;
    rootStyle.setProperty('--color-brand', palette.primary);
    rootStyle.setProperty('--color-brand-hover', palette.hover);
    rootStyle.setProperty('--color-brand-soft', palette.softText);
    rootStyle.setProperty('--color-brand-rgb', palette.rgb);
    document.documentElement.setAttribute('data-theme-accent', palette.id);
  }
  return palette;
}
