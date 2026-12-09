import { app } from 'electron';
import { resolveAppDisplayName } from '../../shared/branding';
import type { ShortcutMap } from '../../shared/shortcuts';
import type { ConfigStore } from '../config/ConfigStore';
import { registerIpcHandlers } from '../ipc/registerIpc';
import { OnlineLyricService } from '../lyrics/OnlineLyricService';
import { probeNasEndpoints } from '../network/NetworkService';
import { UpdateService } from '../network/UpdateService';
import { PlaybackStore } from '../state/PlaybackStore';
import { SleepTimerService } from '../state/SleepTimerService';
import { CustomIconService } from '../system/CustomIconService';
import { DockController } from '../system/DockController';
import { type AppMenuCallbacks, setupApplicationMenu } from '../system/MenuController';
import { ShortcutManager } from '../system/ShortcutManager';
import { TrayController } from '../system/TrayController';
import { LyricsWindow } from '../windows/LyricsWindow';
import { MainWindow, shouldThrottleMainWindowBackground } from '../windows/MainWindow';
import { MiniPlayerWindow } from '../windows/MiniPlayerWindow';
import { SettingsWindow } from '../windows/SettingsWindow';
import { TrayPopoverWindow } from '../windows/TrayPopoverWindow';
import {
  registerCertificateErrorHandler,
  type SessionController,
  setupDefaultSession,
} from './setupSession';

/**
 * 主进程运行时容器：统一装配 Stores、Services、Windows、System Controllers 与生命周期事件
 */
export class AppRuntime {
  private readonly playbackStore = new PlaybackStore();
  private readonly onlineLyricService = new OnlineLyricService();
  private readonly updateService = new UpdateService();
  private readonly customIconService: CustomIconService;
  private readonly mainWindow: MainWindow;
  private readonly lyricsWindow: LyricsWindow;
  private readonly settingsWindow: SettingsWindow;
  private readonly menuCallbacks: AppMenuCallbacks;
  private readonly sleepTimerService: SleepTimerService;
  private readonly popoverWindow: TrayPopoverWindow;
  private readonly miniPlayerWindow: MiniPlayerWindow;
  private readonly trayController: TrayController;
  private readonly dockController: DockController;
  private readonly shortcutManager: ShortcutManager;
  private sessionController: SessionController | null = null;
  private lastSentSpectrumActive = false;
  private isQuitting = false;
  private gpuRecoveryTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly configStore: ConfigStore) {
    const initialConfig = configStore.get();
    this.customIconService = new CustomIconService(configStore);
    this.settingsWindow = new SettingsWindow(configStore);
    this.mainWindow = new MainWindow(configStore, (visible) => {
      this.syncMainWindowThrottling();
      if (visible) {
        // 主窗口从隐藏恢复显示时补发一次 overlay 快照，弥补隐藏态跳过的睡眠倒计时广播
        this.syncBridgeOverlayState(true);
      }
    });
    this.lyricsWindow = new LyricsWindow(configStore, () => {
      this.lyricsWindow.broadcastPlaybackState(this.playbackStore.get(), true);
    });
    this.sleepTimerService = new SleepTimerService(() => {
      this.mainWindow.sendPlayerCommand('pause');
    });

    this.popoverWindow = new TrayPopoverWindow((visible) => {
      if (visible) {
        // 弹窗由隐藏变为可见时立即同步最新配置、播放状态、睡眠定时与迷你窗状态，弥补隐藏态跳过的广播
        this.popoverWindow.broadcastConfig(this.configStore.get(), true);
        this.popoverWindow.broadcastPlaybackState(this.playbackStore.get(), true);
        this.popoverWindow.broadcastSleepTimer(this.sleepTimerService.getState(), true);
        this.popoverWindow.broadcastMiniPlayerVisibility(this.miniPlayerWindow.isVisible(), true);
      }
      this.syncBridgeOverlayState();
    });
    this.miniPlayerWindow = new MiniPlayerWindow(configStore, (visible) => {
      if (visible) {
        this.miniPlayerWindow.broadcastConfig(this.configStore.get(), true);
        this.miniPlayerWindow.broadcastPlaybackState(this.playbackStore.get(), true);
        this.miniPlayerWindow.broadcastSleepTimer(this.sleepTimerService.getState(), true);
      }
      this.popoverWindow.broadcastMiniPlayerVisibility(visible);
      this.syncBridgeOverlayState();
    });

    const toggleDesktopLyrics = () => {
      this.configStore.update((prev) => ({
        ...prev,
        desktopLyricsEnabled: !prev.desktopLyricsEnabled,
      }));
    };

    this.trayController = new TrayController(initialConfig, this.playbackStore.get(), {
      onTrayClick: (bounds) => this.popoverWindow.onTrayClick(bounds),
      onShowMain: () => {
        this.popoverWindow.hide();
        this.mainWindow.showAndFocus();
      },
      onOpenSettings: () => {
        this.popoverWindow.hide();
        this.settingsWindow.open();
      },
      onProbeAndConnect: () => void this.probeAndSwitch(),
      onPlayerCommand: (cmd) => this.mainWindow.sendPlayerCommand(cmd),
      onToggleTrayLyric: () => {
        this.configStore.update((prev) => ({ ...prev, showTrayLyric: !prev.showTrayLyric }));
      },
      onToggleDesktopLyrics: toggleDesktopLyrics,
      onToggleDesktopLyricsLock: () => {
        this.configStore.update((prev) => ({
          ...prev,
          desktopLyricsLocked: !prev.desktopLyricsLocked,
        }));
      },
      onQuit: () => this.quitApp(),
    });

    this.dockController = new DockController(initialConfig, this.playbackStore.get(), {
      onPlayerCommand: (cmd) => this.mainWindow.sendPlayerCommand(cmd),
      onToggleDesktopLyrics: toggleDesktopLyrics,
      onOpenSettings: () => this.settingsWindow.open(),
    });

    this.shortcutManager = new ShortcutManager({
      onPlayerCommand: (cmd) => this.mainWindow.sendPlayerCommand(cmd),
      onToggleMainWindow: () => this.mainWindow.toggleVisibility(),
      onToggleDesktopLyrics: toggleDesktopLyrics,
      onToggleMiniPlayer: () => {
        this.miniPlayerWindow.toggle();
      },
    });

    this.menuCallbacks = {
      onOpenSettings: () => this.settingsWindow.open(),
      onProbeAndConnect: () => void this.probeAndSwitch(),
      onPlayerCommand: (cmd) => this.mainWindow.sendPlayerCommand(cmd),
      onToggleDesktopLyrics: toggleDesktopLyrics,
      onToggleMiniPlayer: () => {
        this.miniPlayerWindow.toggle();
      },
      onQuit: () => this.quitApp(),
    };
  }

  start(): void {
    registerCertificateErrorHandler(this.configStore);
    this.bindAppLifecycleEvents();
    void app.whenReady().then(() => this.onAppReady());
  }

  private async onAppReady(): Promise<void> {
    this.sessionController = await setupDefaultSession(this.configStore);

    registerIpcHandlers({
      configStore: this.configStore,
      playbackStore: this.playbackStore,
      sleepTimerService: this.sleepTimerService,
      onlineLyricService: this.onlineLyricService,
      updateService: this.updateService,
      customIconService: this.customIconService,
      shortcutManager: this.shortcutManager,
      mainWindow: this.mainWindow,
      miniPlayerWindow: this.miniPlayerWindow,
      settingsWindow: this.settingsWindow,
      popoverWindow: this.popoverWindow,
      onClearSessionData: () => this.clearSessionData(),
      onQuitApp: () => this.quitApp(),
    });

    setupApplicationMenu(
      this.menuCallbacks,
      resolveAppDisplayName(this.configStore.get().customAppName),
    );

    this.bindStoreSubscriptions();

    this.mainWindow.create();
    // 托盘弹窗改为首次点击时懒创建，减少应用启动后的常驻 Renderer 进程与内存占用
    this.trayController.init();
    this.dockController.init();

    const current = this.configStore.get();
    this.shortcutManager.registerAll(current.shortcuts);
    this.applyAutostart(current.autostart);
    if (current.desktopLyricsEnabled) {
      this.lyricsWindow.applyConfig(current);
    }
  }

  private bindStoreSubscriptions(): void {
    this.configStore.subscribe((nextConfig, prevConfig) => {
      if (nextConfig.lanUrl !== prevConfig.lanUrl) {
        void this.sessionController?.updateProxyBypass(nextConfig.lanUrl);
      }

      this.mainWindow.applyConfig(nextConfig, prevConfig);
      this.lyricsWindow.applyConfig(nextConfig, prevConfig);
      this.settingsWindow.applyConfig(nextConfig, prevConfig);
      this.settingsWindow.broadcastConfig(nextConfig);
      this.popoverWindow.broadcastConfig(nextConfig);
      this.miniPlayerWindow.broadcastConfig(nextConfig);

      const overlayChanged =
        nextConfig.showTrayLyric !== prevConfig.showTrayLyric ||
        nextConfig.desktopLyricsEnabled !== prevConfig.desktopLyricsEnabled ||
        nextConfig.desktopLyricsLocked !== prevConfig.desktopLyricsLocked;
      const appNameChanged = nextConfig.customAppName !== prevConfig.customAppName;
      const dockIconChanged = nextConfig.customDockIconPath !== prevConfig.customDockIconPath;
      const trayIconChanged =
        nextConfig.customTrayIconPath !== prevConfig.customTrayIconPath ||
        nextConfig.customTrayIconTemplate !== prevConfig.customTrayIconTemplate;

      if (appNameChanged) {
        setupApplicationMenu(this.menuCallbacks, resolveAppDisplayName(nextConfig.customAppName));
      }

      if (overlayChanged || appNameChanged || trayIconChanged) {
        this.trayController.updateConfig(nextConfig);
      }

      if (overlayChanged || dockIconChanged) {
        this.dockController.updateConfig(nextConfig);
      }

      if (dockIconChanged && !nextConfig.customDockIconPath) {
        this.customIconService.cleanupUnusedIcons('dock', '');
      }

      if (trayIconChanged && !nextConfig.customTrayIconPath) {
        this.customIconService.cleanupUnusedIcons('tray', '');
      }

      if (overlayChanged) {
        this.syncBridgeOverlayState();
      }

      if (!areShortcutsEqual(nextConfig.shortcuts, prevConfig.shortcuts)) {
        this.shortcutManager.registerAll(nextConfig.shortcuts);
      }

      if (nextConfig.autostart !== prevConfig.autostart) {
        this.applyAutostart(nextConfig.autostart);
      }
    });

    this.playbackStore.subscribe((nextState) => {
      this.syncMainWindowThrottling(nextState.isPlaying);
      this.sleepTimerService.onPlaybackState(nextState);
      this.lyricsWindow.broadcastPlaybackState(nextState);
      this.popoverWindow.broadcastPlaybackState(nextState);
      this.miniPlayerWindow.broadcastPlaybackState(nextState);
      this.trayController.updatePlaybackState(nextState);
      this.dockController.updatePlaybackState(nextState);
    });

    this.sleepTimerService.subscribe((timerState) => {
      this.popoverWindow.broadcastSleepTimer(timerState);
      this.miniPlayerWindow.broadcastSleepTimer(timerState);
      this.syncBridgeOverlayState();
    });
  }

  private bindAppLifecycleEvents(): void {
    app.on('second-instance', () => {
      this.mainWindow.showAndFocus();
    });

    app.on('before-quit', () => {
      this.markAllQuitting();
      this.configStore.flushSync();
      void this.sessionController?.flushCookies();
    });

    app.on('will-quit', () => {
      this.shortcutManager.unregisterAll();
      this.trayController.destroy();
    });

    app.on('activate', () => {
      this.mainWindow.showAndFocus();
    });

    // GPU 进程异常退出后 Chromium 会自动拉起新 GPU 进程；延迟通知各可见窗口重绘合成帧，避免残留空白空壳
    app.on('child-process-gone', (_event, details) => {
      if (this.isQuitting || details.type !== 'GPU') return;
      if (this.gpuRecoveryTimer) clearTimeout(this.gpuRecoveryTimer);
      this.gpuRecoveryTimer = setTimeout(() => {
        this.gpuRecoveryTimer = null;
        if (this.isQuitting) return;
        this.mainWindow.invalidateIfVisible();
        this.settingsWindow.invalidateIfVisible();
        this.lyricsWindow.invalidateIfVisible();
        this.popoverWindow.invalidateIfVisible();
        this.miniPlayerWindow.invalidateIfVisible();
      }, 150);
    });

    app.on('window-all-closed', () => {
      // macOS 后台驻留托盘，不自动退出
      if (process.platform !== 'darwin') {
        app.quit();
      }
    });
  }

  private syncMainWindowThrottling(isPlaying = this.playbackStore.get().isPlaying): void {
    this.mainWindow.setBackgroundThrottling(
      shouldThrottleMainWindowBackground(this.mainWindow.isVisible(), isPlaying),
    );
  }

  private syncBridgeOverlayState(force = false): void {
    const spectrumActive = this.popoverWindow.isVisible() || this.miniPlayerWindow.isVisible();
    const spectrumChanged = spectrumActive !== this.lastSentSpectrumActive;
    // 主窗口隐藏时跳过无谓的睡眠倒计时/徽章广播；但频谱开关状态变化仍须即时送达以驱动托盘/迷你窗频谱
    if (!force && !this.mainWindow.isVisible() && !spectrumChanged) {
      return;
    }
    this.lastSentSpectrumActive = spectrumActive;

    const cfg = this.configStore.get();
    this.mainWindow.sendPlayerCommand('syncOverlayState', {
      desktopLyricsEnabled: cfg.desktopLyricsEnabled,
      miniPlayerVisible: this.miniPlayerWindow.isVisible(),
      sleepTimer: this.sleepTimerService.getState(),
      spectrumActive,
    });
  }

  private applyAutostart(enabled: boolean): void {
    if (process.platform === 'darwin' || process.platform === 'win32') {
      const currentSetting = app.getLoginItemSettings();
      if (currentSetting.openAtLogin === enabled) return;
      app.setLoginItemSettings({ openAtLogin: enabled });
    }
  }

  private async probeAndSwitch(): Promise<void> {
    this.mainWindow.showAndFocus();
    const result = await probeNasEndpoints(this.configStore.get());
    if (result.selectedUrl) {
      await this.mainWindow.navigateToMusicUrl(result.selectedUrl);
    } else {
      await this.mainWindow.loadLauncher();
    }
  }

  private async clearSessionData(): Promise<void> {
    await this.sessionController?.clearSessionData();
    this.playbackStore.update({});
    this.mainWindow.showAndFocus();
    await this.mainWindow.loadLauncher();
  }

  private markAllQuitting(): void {
    this.isQuitting = true;
    if (this.gpuRecoveryTimer) {
      clearTimeout(this.gpuRecoveryTimer);
      this.gpuRecoveryTimer = null;
    }
    this.mainWindow.markQuitting();
    this.settingsWindow.markQuitting();
    this.lyricsWindow.markQuitting();
    this.miniPlayerWindow.markQuitting();
    this.popoverWindow.markQuitting();
    this.sleepTimerService.dispose();
  }

  private quitApp(): void {
    this.markAllQuitting();
    app.quit();
  }
}

function areShortcutsEqual(a: ShortcutMap, b: ShortcutMap): boolean {
  const keys = Object.keys(a) as Array<keyof ShortcutMap>;
  for (const key of keys) {
    if (a[key] !== b[key]) return false;
  }
  return true;
}
