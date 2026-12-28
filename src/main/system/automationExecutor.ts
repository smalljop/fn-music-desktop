import { applyQuickSoundScene } from '../../shared/audioEffects';
import type { AutomationAction, ToggleMode } from '../../shared/protocol';
import type { ConfigStore } from '../config/ConfigStore';
import type { MainWindow } from '../windows/MainWindow';
import type { MiniPlayerWindow } from '../windows/MiniPlayerWindow';
import type { SettingsWindow } from '../windows/SettingsWindow';

export interface AutomationExecutionDeps {
  configStore: ConfigStore;
  mainWindow: MainWindow;
  miniPlayerWindow: MiniPlayerWindow;
  settingsWindow: SettingsWindow;
}

function resolveToggledBoolean(current: boolean, mode: ToggleMode): boolean {
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  return !current;
}

/**
 * 统一执行来自 fnmusic:// URL Scheme 或本地 127.0.0.1 HTTP API 的自动化控制动作
 */
export function executeAutomationAction(
  action: AutomationAction,
  deps: AutomationExecutionDeps,
): void {
  const { configStore, mainWindow, miniPlayerWindow, settingsWindow } = deps;

  switch (action.type) {
    case 'player':
      mainWindow.sendPlayerCommand(action.command);
      break;
    case 'seek':
      mainWindow.sendPlayerCommand('seek', action.positionSec);
      break;
    case 'lyrics':
      configStore.update((prev) => ({
        ...prev,
        desktopLyricsEnabled: resolveToggledBoolean(prev.desktopLyricsEnabled, action.mode),
      }));
      break;
    case 'mini': {
      const next = resolveToggledBoolean(miniPlayerWindow.isVisible(), action.mode);
      if (next) miniPlayerWindow.show();
      else miniPlayerWindow.hide();
      break;
    }
    case 'notch':
      configStore.update((prev) => ({
        ...prev,
        notchPlayerEnabled: resolveToggledBoolean(prev.notchPlayerEnabled, action.mode),
      }));
      break;
    case 'scene': {
      const currentEffects = configStore.get().audioEffects;
      const nextEffects =
        action.sceneId === 'none'
          ? { ...currentEffects, enabled: false, scene: 'none' as const }
          : applyQuickSoundScene(currentEffects, action.sceneId);
      configStore.save({ audioEffects: nextEffects });
      break;
    }
    case 'window':
      if (action.target === 'settings') {
        settingsWindow.open();
      } else {
        mainWindow.showAndFocus();
      }
      break;
  }
}
