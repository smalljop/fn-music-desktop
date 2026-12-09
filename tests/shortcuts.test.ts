import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SHORTCUTS,
  formatAcceleratorForDisplay,
  getSystemShortcutConflictHint,
  isValidAccelerator,
  keyEventToAccelerator,
  normalizeAccelerator,
  sanitizeShortcuts,
} from '../src/shared/shortcuts';

describe('全局快捷键工具 (shortcuts)', () => {
  it('校验快捷键合法性并规范化非法配置回退默认值', () => {
    expect(isValidAccelerator('CommandOrControl+Alt+Space')).toBe(true);
    expect(isValidAccelerator('Shift+F8')).toBe(true);
    expect(isValidAccelerator('')).toBe(true);
    expect(isValidAccelerator('Space')).toBe(false);
    expect(isValidAccelerator('CommandOrControl+Alt')).toBe(false);

    const sanitized = sanitizeShortcuts({
      togglePlay: 'CommandOrControl+Shift+P',
      nextTrack: 'InvalidOnlyKey',
      toggleMiniPlayer: '',
    });

    expect(sanitized.togglePlay).toBe('CommandOrControl+Shift+P');
    expect(sanitized.nextTrack).toBe(DEFAULT_SHORTCUTS.nextTrack);
    expect(sanitized.toggleMiniPlayer).toBe('');
  });

  it('将 Electron Accelerator 格式化为 macOS 风格符号', () => {
    expect(formatAcceleratorForDisplay('Control+CommandOrControl+P')).toBe('⌃ ⌘ P');
    expect(formatAcceleratorForDisplay('CommandOrControl+Shift+Left')).toBe('⌘ ⇧ ←');
    expect(formatAcceleratorForDisplay('')).toBe('未设置');
  });

  it('自动迁移未自定义的旧版默认快捷键（⌘ ⌥ 与 ⌃ ⌥ ⌘），同时保留用户自定义项', () => {
    const migratedLegacyAlt = sanitizeShortcuts({
      togglePlay: 'CommandOrControl+Alt+Space',
      previousTrack: 'CommandOrControl+Alt+Left',
      nextTrack: 'CommandOrControl+Alt+Right',
      toggleFavorite: 'CommandOrControl+Alt+L',
      toggleMainWindow: 'CommandOrControl+Alt+M',
      toggleDesktopLyrics: 'CommandOrControl+Alt+D',
      toggleMiniPlayer: 'CommandOrControl+Alt+P',
    });
    expect(migratedLegacyAlt).toEqual(DEFAULT_SHORTCUTS);

    const migratedLegacyTriple = sanitizeShortcuts({
      togglePlay: 'Control+Alt+CommandOrControl+Space',
      previousTrack: 'Control+Alt+CommandOrControl+Left',
      nextTrack: 'Control+Alt+CommandOrControl+Right',
      toggleFavorite: 'Control+Alt+CommandOrControl+L',
      toggleMainWindow: 'Control+Alt+CommandOrControl+M',
      toggleDesktopLyrics: 'Control+Alt+CommandOrControl+D',
      toggleMiniPlayer: 'Control+Alt+CommandOrControl+P',
    });
    expect(migratedLegacyTriple).toEqual(DEFAULT_SHORTCUTS);

    const customized = sanitizeShortcuts({
      togglePlay: 'Control+Alt+Space',
      previousTrack: 'CommandOrControl+Alt+Left',
      nextTrack: 'CommandOrControl+Alt+Right',
      toggleFavorite: 'CommandOrControl+Alt+L',
      toggleMainWindow: 'CommandOrControl+Alt+M',
      toggleDesktopLyrics: 'CommandOrControl+Alt+D',
      toggleMiniPlayer: 'CommandOrControl+Alt+P',
    });
    expect(customized.togglePlay).toBe('Control+Alt+Space');
    expect(customized.toggleDesktopLyrics).toBe('CommandOrControl+Alt+D');
  });

  it('识别常见 macOS 系统冲突快捷键并规范化修饰键顺序', () => {
    expect(normalizeAccelerator('CommandOrControl+Alt+Space')).toBe('Alt+CommandOrControl+Space');
    expect(getSystemShortcutConflictHint('CommandOrControl+Alt+D')).toContain('程序坞');
    expect(getSystemShortcutConflictHint('Control+CommandOrControl+Space')).toContain('表情');
    expect(getSystemShortcutConflictHint('Control+CommandOrControl+P')).toBeNull();
  });

  it('将浏览器 KeyboardEvent 转换为 Electron Accelerator（遵循 macOS ⌃ ⌥ ⇧ ⌘ 顺序）', () => {
    expect(
      keyEventToAccelerator({
        key: ' ',
        code: 'Space',
        metaKey: true,
        ctrlKey: false,
        altKey: true,
        shiftKey: false,
      }),
    ).toBe('Alt+CommandOrControl+Space');

    expect(
      keyEventToAccelerator({
        key: 'ArrowRight',
        code: 'ArrowRight',
        metaKey: true,
        ctrlKey: false,
        altKey: false,
        shiftKey: true,
      }),
    ).toBe('Shift+CommandOrControl+Right');

    expect(
      keyEventToAccelerator({
        key: 'k',
        code: 'KeyK',
        metaKey: false,
        ctrlKey: true,
        altKey: true,
        shiftKey: false,
      }),
    ).toBe('Control+Alt+K');

    expect(
      keyEventToAccelerator({
        key: 'p',
        code: 'KeyP',
        metaKey: true,
        ctrlKey: true,
        altKey: false,
        shiftKey: false,
      }),
    ).toBe('Control+CommandOrControl+P');

    // 无修饰键或纯修饰键 / Escape 必须拒绝
    expect(
      keyEventToAccelerator({
        key: 'a',
        code: 'KeyA',
        metaKey: false,
        ctrlKey: false,
        altKey: false,
        shiftKey: false,
      }),
    ).toBeNull();
    expect(
      keyEventToAccelerator({
        key: 'Meta',
        metaKey: true,
        ctrlKey: false,
        altKey: false,
        shiftKey: false,
      }),
    ).toBeNull();
    expect(
      keyEventToAccelerator({
        key: 'Escape',
        metaKey: true,
        ctrlKey: false,
        altKey: false,
        shiftKey: false,
      }),
    ).toBeNull();
  });
});
