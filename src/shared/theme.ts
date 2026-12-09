/**
 * 飞牛音乐官方主题色定义、解析与色板推导（纯逻辑，零 Electron/DOM 依赖）
 *
 * 飞牛音乐 Web 端通过 `html[data-theme-accent]` 切换 5 套内置主题色，
 * 并同步更新 `--semi-color-primary` / `--semi-color-primary-hover` CSS 变量。
 */

export const THEME_ACCENT_IDS = ['red', 'pink', 'purple', 'blue', 'green'] as const;

export type ThemeAccentId = (typeof THEME_ACCENT_IDS)[number];

export interface ThemeColorPalette {
  id: ThemeAccentId;
  primary: string;
  hover: string;
  rgb: string;
  softText: string;
}

export const DEFAULT_THEME_ACCENT: ThemeAccentId = 'red';

/**
 * 飞牛音乐 Web 端 5 套官方主题色板（dark 模式下 primary = semi-*-4, hover = semi-*-5）
 */
export const THEME_ACCENT_PALETTES: Record<ThemeAccentId, ThemeColorPalette> = {
  red: {
    id: 'red',
    primary: '#f93d63',
    hover: '#fa637d',
    rgb: '249, 61, 99',
    softText: '#ffdce3',
  },
  pink: {
    id: 'pink',
    primary: '#ec2f58',
    hover: '#f05672',
    rgb: '236, 47, 88',
    softText: '#ffdbe4',
  },
  purple: {
    id: 'purple',
    primary: '#ac34b6',
    hover: '#c054c5',
    rgb: '172, 52, 182',
    softText: '#f2d9f7',
  },
  blue: {
    id: 'blue',
    primary: '#147dfd',
    hover: '#439afd',
    rgb: '20, 125, 253',
    softText: '#d6e8ff',
  },
  green: {
    id: 'green',
    primary: '#46b65a',
    hover: '#64c573',
    rgb: '70, 182, 90',
    softText: '#d9f7df',
  },
};

export const DEFAULT_THEME_COLOR = THEME_ACCENT_PALETTES[DEFAULT_THEME_ACCENT].primary;

const VALID_THEME_ACCENTS = new Set<string>(THEME_ACCENT_IDS);

export function isThemeAccentId(value: unknown): value is ThemeAccentId {
  return typeof value === 'string' && VALID_THEME_ACCENTS.has(value);
}

export function sanitizeThemeAccent(value: unknown): ThemeAccentId {
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (isThemeAccentId(normalized)) {
      return normalized;
    }
  }
  return DEFAULT_THEME_ACCENT;
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (v: number) => clampByte(v).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * 将 CSS 颜色字符串（#rgb / #rrggbb / rgb(...) / rgba(...)）标准化为小写 #rrggbb；非法值返回空字符串
 */
export function normalizeCssColorToHex(input: unknown): string {
  if (typeof input !== 'string') return '';
  const raw = input.trim();
  if (!raw) return '';

  const hex6 = /^#([0-9a-f]{6})$/i.exec(raw);
  if (hex6) {
    return `#${hex6[1].toLowerCase()}`;
  }

  const hex3 = /^#([0-9a-f]{3})$/i.exec(raw);
  if (hex3) {
    const [r, g, b] = hex3[1].toLowerCase();
    return `#${r}${r}${g}${g}${b}${b}`;
  }

  const rgbMatch =
    /^rgba?\(\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})(?:\s*[,/]\s*[\d.]+%?)?\s*\)$/i.exec(
      raw,
    );
  if (rgbMatch) {
    const r = Number(rgbMatch[1]);
    const g = Number(rgbMatch[2]);
    const b = Number(rgbMatch[3]);
    if (r <= 255 && g <= 255 && b <= 255) {
      return rgbToHex(r, g, b);
    }
  }

  return '';
}

export function hexToRgbTuple(hex: string): string {
  const normalized = normalizeCssColorToHex(hex) || DEFAULT_THEME_COLOR;
  const r = parseInt(normalized.slice(1, 3), 16);
  const g = parseInt(normalized.slice(3, 5), 16);
  const b = parseInt(normalized.slice(5, 7), 16);
  return `${r}, ${g}, ${b}`;
}

/**
 * 将指定 hex 颜色与白色按比例混合，用于为未知自定义主题色推导 hover / softText 色值
 */
export function mixHexWithWhite(hex: string, whiteRatio: number): string {
  const normalized = normalizeCssColorToHex(hex) || DEFAULT_THEME_COLOR;
  const ratio = Math.max(0, Math.min(1, whiteRatio));
  const r = parseInt(normalized.slice(1, 3), 16);
  const g = parseInt(normalized.slice(3, 5), 16);
  const b = parseInt(normalized.slice(5, 7), 16);
  return rgbToHex(r + (255 - r) * ratio, g + (255 - g) * ratio, b + (255 - b) * ratio);
}

/**
 * 结合主题 ID 与页面实际解析出的 CSS 色值生成完整色板
 * - 若 customColor 与官方预设主色一致，直接返回精确官方色板；
 * - 若飞牛未来新增其它颜色，自动基于 customColor 推导 hover / rgb / softText。
 */
export function resolveThemePalette(
  accent?: unknown,
  customColor?: unknown,
  customHoverColor?: unknown,
): ThemeColorPalette {
  const accentId = sanitizeThemeAccent(accent);
  const preset = THEME_ACCENT_PALETTES[accentId];
  const parsedPrimary = normalizeCssColorToHex(customColor);
  const parsedHover = normalizeCssColorToHex(customHoverColor);

  if (!parsedPrimary) {
    return { ...preset };
  }

  if (parsedPrimary === preset.primary) {
    return {
      ...preset,
      hover: parsedHover || preset.hover,
    };
  }

  return {
    id: accentId,
    primary: parsedPrimary,
    hover: parsedHover || mixHexWithWhite(parsedPrimary, 0.18),
    rgb: hexToRgbTuple(parsedPrimary),
    softText: mixHexWithWhite(parsedPrimary, 0.78),
  };
}
