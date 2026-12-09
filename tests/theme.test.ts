import { describe, expect, it } from 'vitest';
import { sanitizeConfig } from '../src/main/config/ConfigStore';
import {
  DEFAULT_THEME_ACCENT,
  DEFAULT_THEME_COLOR,
  hexToRgbTuple,
  normalizeCssColorToHex,
  resolveThemePalette,
  sanitizeThemeAccent,
  THEME_ACCENT_PALETTES,
} from '../src/shared/theme';

describe('theme palette & color normalization', () => {
  it('能正确标准化 hex / rgb / rgba 颜色格式', () => {
    expect(normalizeCssColorToHex('#147DFD')).toBe('#147dfd');
    expect(normalizeCssColorToHex('#0af')).toBe('#00aaff');
    expect(normalizeCssColorToHex('rgb(20, 125, 253)')).toBe('#147dfd');
    expect(normalizeCssColorToHex('rgba(70, 182, 90, 1)')).toBe('#46b65a');
    expect(normalizeCssColorToHex('rgba(249, 61, 99, 0.85)')).toBe('#f93d63');
    expect(normalizeCssColorToHex('rgb(300, 0, 0)')).toBe('');
    expect(normalizeCssColorToHex('not-a-color')).toBe('');
    expect(normalizeCssColorToHex(null)).toBe('');
  });

  it('能正确映射飞牛官方 5 套主题色板', () => {
    expect(resolveThemePalette('blue')).toEqual(THEME_ACCENT_PALETTES.blue);
    expect(resolveThemePalette('green', 'rgba(70, 182, 90, 1)')).toEqual(
      THEME_ACCENT_PALETTES.green,
    );
    expect(resolveThemePalette('purple')).toEqual(THEME_ACCENT_PALETTES.purple);
    expect(resolveThemePalette('pink')).toEqual(THEME_ACCENT_PALETTES.pink);
    expect(resolveThemePalette('red')).toEqual(THEME_ACCENT_PALETTES.red);
  });

  it('当页面解析出非预设自定义色时自动推导 hover / rgb / softText', () => {
    const palette = resolveThemePalette('blue', 'rgb(255, 128, 0)');
    expect(palette.id).toBe('blue');
    expect(palette.primary).toBe('#ff8000');
    expect(palette.rgb).toBe('255, 128, 0');
    expect(palette.hover).toMatch(/^#[0-9a-f]{6}$/);
    expect(palette.softText).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('对非法主题 ID 兜底为默认主题', () => {
    expect(sanitizeThemeAccent('unknown')).toBe(DEFAULT_THEME_ACCENT);
    expect(hexToRgbTuple('#147dfd')).toBe('20, 125, 253');
    expect(resolveThemePalette('invalid', '')).toEqual(THEME_ACCENT_PALETTES[DEFAULT_THEME_ACCENT]);
  });

  it('ConfigStore 规范化逻辑正确保留并兜底主题色配置', () => {
    const blueCfg = sanitizeConfig({ themeAccent: 'blue', themeColor: '#147dfd' });
    expect(blueCfg.themeAccent).toBe('blue');
    expect(blueCfg.themeColor).toBe('#147dfd');

    const fallbackCfg = sanitizeConfig({
      themeAccent: 'unknown' as never,
      themeColor: 'bad-color',
    });
    expect(fallbackCfg.themeAccent).toBe(DEFAULT_THEME_ACCENT);
    expect(fallbackCfg.themeColor).toBe(DEFAULT_THEME_COLOR);
  });
});
