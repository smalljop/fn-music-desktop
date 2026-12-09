/**
 * 全局快捷键定义、校验、格式化与按键录制转换
 */

export type ShortcutActionKey =
  | 'togglePlay'
  | 'previousTrack'
  | 'nextTrack'
  | 'toggleFavorite'
  | 'toggleMainWindow'
  | 'toggleDesktopLyrics'
  | 'toggleMiniPlayer';

export type ShortcutMap = Record<ShortcutActionKey, string>;

export type ShortcutRegistrationStatus = Record<ShortcutActionKey, boolean>;

export const SHORTCUT_ACTION_KEYS: readonly ShortcutActionKey[] = [
  'togglePlay',
  'previousTrack',
  'nextTrack',
  'toggleFavorite',
  'toggleMainWindow',
  'toggleDesktopLyrics',
  'toggleMiniPlayer',
] as const;

/**
 * 旧版默认快捷键（历史 ⌘ ⌥ 组合与三修饰键 ⌃ ⌥ ⌘ 组合），仅用于识别未自定义的旧配置并自动迁移
 */
const LEGACY_DEFAULT_SHORTCUT_PRESETS: readonly ShortcutMap[] = [
  {
    togglePlay: 'CommandOrControl+Alt+Space',
    previousTrack: 'CommandOrControl+Alt+Left',
    nextTrack: 'CommandOrControl+Alt+Right',
    toggleFavorite: 'CommandOrControl+Alt+L',
    toggleMainWindow: 'CommandOrControl+Alt+M',
    toggleDesktopLyrics: 'CommandOrControl+Alt+D',
    toggleMiniPlayer: 'CommandOrControl+Alt+P',
  },
  {
    togglePlay: 'Control+Alt+CommandOrControl+Space',
    previousTrack: 'Control+Alt+CommandOrControl+Left',
    nextTrack: 'Control+Alt+CommandOrControl+Right',
    toggleFavorite: 'Control+Alt+CommandOrControl+L',
    toggleMainWindow: 'Control+Alt+CommandOrControl+M',
    toggleDesktopLyrics: 'Control+Alt+CommandOrControl+D',
    toggleMiniPlayer: 'Control+Alt+CommandOrControl+P',
  },
];

export const DEFAULT_SHORTCUTS: ShortcutMap = {
  togglePlay: 'Control+CommandOrControl+P',
  previousTrack: 'Control+CommandOrControl+Left',
  nextTrack: 'Control+CommandOrControl+Right',
  toggleFavorite: 'Control+CommandOrControl+L',
  toggleMainWindow: 'Control+CommandOrControl+M',
  toggleDesktopLyrics: 'Control+CommandOrControl+D',
  toggleMiniPlayer: 'Control+CommandOrControl+I',
};

export const SHORTCUT_LABELS: Record<ShortcutActionKey, string> = {
  togglePlay: '播放 / 暂停',
  previousTrack: '上一首',
  nextTrack: '下一首',
  toggleFavorite: '收藏 / 取消收藏当前歌曲',
  toggleMainWindow: '呼出 / 隐藏主窗口',
  toggleDesktopLyrics: '开关桌面歌词浮窗',
  toggleMiniPlayer: '切换迷你播放器',
};

const MODIFIER_TOKENS = new Set([
  'CommandOrControl',
  'CmdOrCtrl',
  'Command',
  'Cmd',
  'Control',
  'Ctrl',
  'Alt',
  'Option',
  'AltGr',
  'Shift',
  'Super',
  'Meta',
]);

/**
 * 校验 Electron Accelerator 字符串基本合法性（必须包含至少一个修饰键 + 一个主键，或空字符串表示禁用）
 */
export function isValidAccelerator(accelerator: string): boolean {
  const trimmed = accelerator.trim();
  if (!trimmed) return true;
  const parts = trimmed.split('+').map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return false;
  const key = parts[parts.length - 1];
  const modifiers = parts.slice(0, -1);
  if (MODIFIER_TOKENS.has(key)) return false;
  return modifiers.every((m) => MODIFIER_TOKENS.has(m));
}

const MODIFIER_CANONICAL_MAP: Record<string, string> = {
  Control: 'Control',
  Ctrl: 'Control',
  Alt: 'Alt',
  Option: 'Alt',
  AltGr: 'Alt',
  Shift: 'Shift',
  CommandOrControl: 'CommandOrControl',
  CmdOrCtrl: 'CommandOrControl',
  Command: 'CommandOrControl',
  Cmd: 'CommandOrControl',
  Super: 'Super',
  Meta: 'Meta',
};

const MODIFIER_ORDER = ['Control', 'Alt', 'Shift', 'CommandOrControl', 'Super', 'Meta'];

/**
 * 规范化快捷键修饰键顺序（遵循 macOS 标准 ⌃ ⌥ ⇧ ⌘ 顺序），便于判重与冲突匹配
 */
export function normalizeAccelerator(accelerator: string): string {
  const trimmed = (accelerator || '').trim();
  if (!trimmed) return '';
  const parts = trimmed
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 2) return trimmed;

  const key = parts[parts.length - 1];
  const modifiers = parts.slice(0, -1);
  if (MODIFIER_TOKENS.has(key) || !modifiers.every((m) => MODIFIER_TOKENS.has(m))) {
    return trimmed;
  }

  const uniqueModifiers = Array.from(
    new Set(modifiers.map((m) => MODIFIER_CANONICAL_MAP[m] ?? m)),
  ).sort((a, b) => {
    const ia = MODIFIER_ORDER.indexOf(a);
    const ib = MODIFIER_ORDER.indexOf(b);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });

  return [...uniqueModifiers, key].join('+');
}

function isLegacyDefaultShortcuts(shortcuts: ShortcutMap): boolean {
  return LEGACY_DEFAULT_SHORTCUT_PRESETS.some((preset) =>
    SHORTCUT_ACTION_KEYS.every(
      (key) => normalizeAccelerator(shortcuts[key]) === normalizeAccelerator(preset[key]),
    ),
  );
}

export function sanitizeShortcuts(raw: Partial<ShortcutMap> | null | undefined): ShortcutMap {
  const result: ShortcutMap = { ...DEFAULT_SHORTCUTS };
  if (!raw || typeof raw !== 'object') {
    return result;
  }
  for (const key of SHORTCUT_ACTION_KEYS) {
    const candidate = raw[key];
    if (typeof candidate === 'string') {
      const normalized = candidate.trim();
      if (isValidAccelerator(normalized)) {
        result[key] = normalized;
      }
    }
  }
  if (isLegacyDefaultShortcuts(result)) {
    return { ...DEFAULT_SHORTCUTS };
  }
  return result;
}

const SYSTEM_CONFLICT_HINTS: Record<string, string> = {
  'CommandOrControl+Space': 'macOS 聚焦搜索（Spotlight）',
  'Control+CommandOrControl+Space': 'macOS 表情与符号面板',
  'Control+CommandOrControl+Q': 'macOS 锁定屏幕',
  'Control+CommandOrControl+F': 'macOS 进入 / 退出全屏',
  'Alt+CommandOrControl+Space': 'macOS 访达搜索窗口',
  'Alt+CommandOrControl+D': 'macOS 显示 / 隐藏程序坞（Dock）',
  'Alt+CommandOrControl+M': 'macOS 最小化当前应用所有窗口',
  'Alt+CommandOrControl+L': '访达「下载」目录 / IDE 格式化代码',
  'Alt+CommandOrControl+P': '访达路径栏 / 编辑器命令面板',
  'Alt+CommandOrControl+Left': '浏览器与编辑器切换上一个标签页',
  'Alt+CommandOrControl+Right': '浏览器与编辑器切换下一个标签页',
  'Alt+CommandOrControl+Escape': 'macOS 强制退出应用程序',
  'CommandOrControl+Q': 'macOS 退出当前应用',
  'CommandOrControl+W': 'macOS 关闭当前窗口',
  'CommandOrControl+H': 'macOS 隐藏当前应用',
  'CommandOrControl+M': 'macOS 最小化当前窗口',
  'CommandOrControl+Tab': 'macOS 切换应用程序',
};

/**
 * 检查快捷键是否与常见 macOS 系统或主流应用高频快捷键冲突
 */
export function getSystemShortcutConflictHint(accelerator: string): string | null {
  const normalized = normalizeAccelerator(accelerator);
  if (!normalized) return null;
  return SYSTEM_CONFLICT_HINTS[normalized] ?? null;
}

const DISPLAY_TOKEN_MAP: Record<string, string> = {
  CommandOrControl: '⌘',
  CmdOrCtrl: '⌘',
  Command: '⌘',
  Cmd: '⌘',
  Control: '⌃',
  Ctrl: '⌃',
  Alt: '⌥',
  Option: '⌥',
  Shift: '⇧',
  Space: 'Space',
  Left: '←',
  Right: '→',
  Up: '↑',
  Down: '↓',
  Escape: 'Esc',
  Return: '↩',
  Enter: '↩',
  Backspace: '⌫',
  Delete: '⌦',
};

/**
 * 将 Electron 快捷键字符串渲染为 macOS 风格符号文本（如 "⌘ ⌥ Space"）
 */
export function formatAcceleratorForDisplay(accelerator: string): string {
  const trimmed = (accelerator || '').trim();
  if (!trimmed) return '未设置';
  return trimmed
    .split('+')
    .map((part) => DISPLAY_TOKEN_MAP[part] ?? part.toUpperCase())
    .join(' ');
}

export interface KeyEventLike {
  key: string;
  code?: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

const SPECIAL_KEY_MAP: Record<string, string> = {
  ' ': 'Space',
  Spacebar: 'Space',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  Enter: 'Return',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Tab: 'Tab',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  ',': ',',
  '.': '.',
  '/': '/',
  ';': ';',
  "'": "'",
  '[': '[',
  ']': ']',
  '\\': '\\',
  '-': '-',
  '=': '=',
  '`': '`',
};

const IGNORED_KEYS = new Set([
  'Meta',
  'Control',
  'Alt',
  'Shift',
  'CapsLock',
  'Dead',
  'Process',
  'Unidentified',
  'Escape',
]);

/**
 * 将浏览器 KeyboardEvent 转换为 Electron GlobalShortcut Accelerator 字符串；
 * 若缺少修饰键或仅为修饰键本身则返回 null
 */
export function keyEventToAccelerator(event: KeyEventLike): string | null {
  if (!event || IGNORED_KEYS.has(event.key)) {
    return null;
  }

  const modifiers: string[] = [];
  if (event.ctrlKey) {
    modifiers.push('Control');
  }
  if (event.altKey) {
    modifiers.push('Alt');
  }
  if (event.shiftKey) {
    modifiers.push('Shift');
  }
  if (event.metaKey) {
    modifiers.push('CommandOrControl');
  }
  if (modifiers.length === 0) {
    return null;
  }

  let primaryKey = '';
  if (event.code && /^Key([A-Z])$/.test(event.code)) {
    primaryKey = event.code.slice(3);
  } else if (event.code && /^Digit([0-9])$/.test(event.code)) {
    primaryKey = event.code.slice(5);
  } else if (event.code === 'Space') {
    primaryKey = 'Space';
  } else if (/^F([1-9]|1[0-2])$/.test(event.key)) {
    primaryKey = event.key;
  } else if (SPECIAL_KEY_MAP[event.key]) {
    primaryKey = SPECIAL_KEY_MAP[event.key];
  } else if (event.key.length === 1 && /^[a-z0-9]$/i.test(event.key)) {
    primaryKey = event.key.toUpperCase();
  }

  if (!primaryKey) {
    return null;
  }

  const accelerator = [...modifiers, primaryKey].join('+');
  return isValidAccelerator(accelerator) ? accelerator : null;
}
