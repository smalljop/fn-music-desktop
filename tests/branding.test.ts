import { describe, expect, it } from 'vitest';
import {
  resolveAppDisplayName,
  sanitizeCustomAppName,
  sanitizeCustomIconPath,
} from '../src/shared/branding';
import { APP_DISPLAY_NAME, MAX_CUSTOM_APP_NAME_LENGTH } from '../src/shared/constants';

describe('应用名称与自定义图标规范化', () => {
  it('清洗空白、控制字符并按最大字符数截断自定义应用名称', () => {
    expect(sanitizeCustomAppName('  我的\t\n音乐  ')).toBe('我的音乐');
    expect(sanitizeCustomAppName('   My   Music  Player  ')).toBe('My Music Player');
    expect(sanitizeCustomAppName('   ')).toBe('');
    expect(sanitizeCustomAppName(null)).toBe('');
    expect(sanitizeCustomAppName(123)).toBe('');

    const tooLong = '音'.repeat(MAX_CUSTOM_APP_NAME_LENGTH + 10);
    expect(Array.from(sanitizeCustomAppName(tooLong))).toHaveLength(MAX_CUSTOM_APP_NAME_LENGTH);
  });

  it('自定义名称为空时回退默认应用显示名', () => {
    expect(resolveAppDisplayName('')).toBe(APP_DISPLAY_NAME);
    expect(resolveAppDisplayName('   ')).toBe(APP_DISPLAY_NAME);
    expect(resolveAppDisplayName(undefined)).toBe(APP_DISPLAY_NAME);
    expect(resolveAppDisplayName('  私人音乐盒  ')).toBe('私人音乐盒');
  });

  it('校验并过滤非法自定义图标路径', () => {
    expect(sanitizeCustomIconPath('  /Users/demo/custom-icons/dock.png  ')).toBe(
      '/Users/demo/custom-icons/dock.png',
    );
    expect(sanitizeCustomIconPath('')).toBe('');
    expect(sanitizeCustomIconPath('bad\npath.png')).toBe('');
    expect(sanitizeCustomIconPath('a'.repeat(1025))).toBe('');
    expect(sanitizeCustomIconPath(undefined)).toBe('');
  });
});
