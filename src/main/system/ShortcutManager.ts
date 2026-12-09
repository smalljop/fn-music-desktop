import { globalShortcut } from 'electron';
import {
  DEFAULT_SHORTCUTS,
  SHORTCUT_ACTION_KEYS,
  normalizeAccelerator,
  sanitizeShortcuts,
  type ShortcutActionKey,
  type ShortcutMap,
  type ShortcutRegistrationStatus,
} from '../../shared/shortcuts';
import type { PlayerCommand } from '../../shared/types';

export interface ShortcutCallbacks {
  onPlayerCommand: (cmd: PlayerCommand) => void;
  onToggleMainWindow: () => void;
  onToggleDesktopLyrics: () => void;
  onToggleMiniPlayer: () => void;
}

function createInitialStatus(): ShortcutRegistrationStatus {
  return SHORTCUT_ACTION_KEYS.reduce((acc, key) => {
    acc[key] = true;
    return acc;
  }, {} as ShortcutRegistrationStatus);
}

/**
 * 全局快捷键管理器（支持运行时自定义重绑定与注册冲突状态追踪）
 */
export class ShortcutManager {
  private lastSignature = '';
  private registrationStatus: ShortcutRegistrationStatus = createInitialStatus();

  constructor(private readonly callbacks: ShortcutCallbacks) {}

  registerAll(shortcuts: Partial<ShortcutMap> = DEFAULT_SHORTCUTS): ShortcutRegistrationStatus {
    const sanitized = sanitizeShortcuts(shortcuts);
    const signature = JSON.stringify(sanitized);
    if (signature === this.lastSignature) {
      return this.getRegistrationStatus();
    }
    this.lastSignature = signature;

    globalShortcut.unregisterAll();

    const bindings: Array<[ShortcutActionKey, string, () => void]> = [
      ['togglePlay', sanitized.togglePlay, () => this.callbacks.onPlayerCommand('toggle')],
      ['previousTrack', sanitized.previousTrack, () => this.callbacks.onPlayerCommand('previous')],
      ['nextTrack', sanitized.nextTrack, () => this.callbacks.onPlayerCommand('next')],
      ['toggleFavorite', sanitized.toggleFavorite, () => this.callbacks.onPlayerCommand('favorite')],
      ['toggleMainWindow', sanitized.toggleMainWindow, () => this.callbacks.onToggleMainWindow()],
      [
        'toggleDesktopLyrics',
        sanitized.toggleDesktopLyrics,
        () => this.callbacks.onToggleDesktopLyrics(),
      ],
      ['toggleMiniPlayer', sanitized.toggleMiniPlayer, () => this.callbacks.onToggleMiniPlayer()],
    ];

    const nextStatus = createInitialStatus();
    const used = new Set<string>();
    for (const [actionKey, accelerator, handler] of bindings) {
      if (!accelerator) {
        nextStatus[actionKey] = true;
        continue;
      }
      const canonical = normalizeAccelerator(accelerator);
      if (used.has(canonical)) {
        nextStatus[actionKey] = false;
        continue;
      }
      used.add(canonical);
      try {
        const registered = globalShortcut.register(accelerator, handler);
        nextStatus[actionKey] = registered;
        if (!registered) {
          console.warn(`[FnMusic] 全局快捷键 ${accelerator} 已被系统或其他应用占用，注册失败`);
        }
      } catch (err) {
        nextStatus[actionKey] = false;
        console.warn(`[FnMusic] 注册全局快捷键 ${accelerator} 失败:`, err);
      }
    }

    this.registrationStatus = nextStatus;
    return this.getRegistrationStatus();
  }

  getRegistrationStatus(): ShortcutRegistrationStatus {
    return { ...this.registrationStatus };
  }

  unregisterAll(): void {
    this.lastSignature = '';
    this.registrationStatus = createInitialStatus();
    globalShortcut.unregisterAll();
  }
}
