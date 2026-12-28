import {
  applyQuickSoundScene,
  createDefaultAudioEffectsConfig,
  getPresetBands,
  REVERB_ROOMS,
  type AudioEffectsConfig,
  type EqPresetId,
  type QuickSoundSceneIconKey,
} from '../shared/audioEffects';
import type { BridgeOverlayState, SleepTimerCommand } from '../shared/types';
import { computeFullscreenControlsDockPosition, positionPopoverElement } from './domGeometry';
import { DomInjector } from './domInjector';
import {
  isFullscreenNowPlayingPage,
  resolveFullscreenControlsAnchor,
  resolveTopSettingsCapsule,
} from './hostAnchors';
import IN_PAGE_CONTROLS_CSS from './inPageControls.css';
import {
  formatTimerBadge,
  renderControlBarMarkup,
  renderEqPanelMarkup,
  renderSleepMenuMarkup,
  renderTopSettingsButtonMarkup,
  syncEqPanelState,
  syncSleepMenuState,
} from './inPagePanels';

export interface InPageControlsCallbacks {
  getAudioEffects: () => AudioEffectsConfig;
  onChangeAudioEffects: (next: AudioEffectsConfig) => void;
  onSetBypassPreview?: (bypass: boolean) => void;
  onToggleDesktopLyrics: () => void;
  onSetSleepTimer: (cmd: SleepTimerCommand) => void;
  onToggleMiniPlayer: () => void;
  onOpenSettings: () => void;
}

const STYLE_ID = 'fn-music-injected-controls-css';
const BAR_ID = 'fn-music-injected-controls';
const TOP_SETTINGS_ID = 'fn-music-top-settings-btn';
const EQ_PANEL_ID = 'fn-music-eq-panel';
const SLEEP_MENU_ID = 'fn-music-sleep-menu';
const PLAYER_BAR_SELECTOR = '.music-player-glass';
const MOUNT_MODE_PLAYER_BAR = 'player-bar';
const MOUNT_MODE_FALLBACK = 'fallback';
const POPOVER_GAP_PX = 12;
const FALLBACK_ANCHOR_RECHECK_COOLDOWN_MS = 250;
const FALLBACK_DOCK_DEFAULT_BAR_WIDTH_PX = 244;

const HOST_ANCHOR_IDS = {
  barId: BAR_ID,
  topSettingsId: TOP_SETTINGS_ID,
  eqPanelId: EQ_PANEL_ID,
  sleepMenuId: SLEEP_MENU_ID,
} as const;

const CLS_PLAYER_BAR_HOST = 'fn-has-injected-controls';
const CLS_PLAYER_BAR_WRAPPER = 'fn-has-player-controls';
const CLS_TOP_SETTINGS_PARENT = 'fn-has-top-settings';

/**
 * 页面内注入的原生风格控制条 + 毛玻璃 EQ 面板 + 睡眠定时菜单
 * 优先注入飞牛音乐底部播放条（.music-player-glass），进入全屏播放页等无底栏场景时自动回退至右下角极简毛玻璃胶囊
 */
export class InPageControlsOverlay {
  private readonly injector = new DomInjector();
  private overlayState: BridgeOverlayState;
  private eqOpen = false;
  private sleepMenuOpen = false;
  private installed = false;
  private pageHidden = false;
  private resizeRafId = 0;
  private fallbackSyncTimers: ReturnType<typeof setTimeout>[] = [];
  private lastFallbackDockCheckAtMs = -Infinity;
  private fallbackAnchored = false;
  private fallbackAnchorConfident = false;
  private fallbackAnchorEl: Element | null = null;
  private fallbackAnchorOrigin: { left: number; top: number } | null = null;
  private playerBarWrapperEl: HTMLElement | null = null;
  private topSettingsParentEl: HTMLElement | null = null;
  private bypassHolding = false;
  private readonly releaseAbBypass = () => {
    if (!this.bypassHolding) return;
    this.bypassHolding = false;
    this.callbacks.onSetBypassPreview?.(false);
    const eqPanel = this.injector.getElement(EQ_PANEL_ID);
    const abBtn = eqPanel?.querySelector<HTMLButtonElement>('[data-eq-ab]');
    const abLabel = eqPanel?.querySelector<HTMLElement>('[data-eq-ab-label]');
    abBtn?.classList.remove('is-holding');
    if (abLabel) abLabel.textContent = '按住听原声';
  };
  private readonly handleDocumentClick = (event: MouseEvent) => {
    if (!this.eqOpen && !this.sleepMenuOpen) return;
    const target = event.target as HTMLElement | null;
    if (!target) return;
    if (target.closest(`#${BAR_ID}, #${EQ_PANEL_ID}, #${SLEEP_MENU_ID}`)) return;
    this.closePopovers();
  };
  private readonly handleWindowResize = () => {
    if (this.resizeRafId) return;
    const schedule = typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame
      : (cb: () => void) => setTimeout(cb, 16) as unknown as number;
    this.resizeRafId = schedule(() => {
      this.resizeRafId = 0;
      this.syncFallbackDockPosition();
      if (this.injector.getMode(BAR_ID) === MOUNT_MODE_FALLBACK) {
        this.scheduleFallbackDockRecheck();
      }
      if (this.eqOpen || this.sleepMenuOpen) {
        this.repositionOpenPopover();
      }
    });
  };

  constructor(
    initialState: BridgeOverlayState,
    private readonly callbacks: InPageControlsCallbacks,
  ) {
    this.overlayState = initialState;
  }

  install(): void {
    if (this.installed || typeof document === 'undefined') return;
    this.installed = true;

    this.injector
      .registerStyle(STYLE_ID, IN_PAGE_CONTROLS_CSS)
      .registerSlot({
        id: BAR_ID,
        create: () => this.createControlBarElement(),
        targets: [
          {
            mode: MOUNT_MODE_PLAYER_BAR,
            resolve: PLAYER_BAR_SELECTOR,
            position: 'append',
          },
          {
            mode: MOUNT_MODE_FALLBACK,
            resolve: () => (isFullscreenNowPlayingPage(HOST_ANCHOR_IDS) ? document.body : null),
            position: 'append',
          },
        ],
        onMount: (_el, mode, anchor) => {
          if (mode === MOUNT_MODE_PLAYER_BAR) {
            anchor.classList.add(CLS_PLAYER_BAR_HOST);
            const wrapper = anchor.parentElement;
            if (this.playerBarWrapperEl && this.playerBarWrapperEl !== wrapper) {
              this.playerBarWrapperEl.classList.remove(CLS_PLAYER_BAR_WRAPPER);
            }
            this.playerBarWrapperEl = wrapper;
            wrapper?.classList.add(CLS_PLAYER_BAR_WRAPPER);
          }
          this.syncFallbackDockPosition();
          if (mode === MOUNT_MODE_FALLBACK) {
            this.scheduleFallbackDockRecheck();
          } else {
            this.clearFallbackDockRecheck();
          }
          this.syncVisualState();
          if (this.eqOpen || this.sleepMenuOpen) {
            this.repositionOpenPopover();
          }
        },
        onSync: (_el, mode) => {
          if (mode !== MOUNT_MODE_FALLBACK) return;
          if (this.pageHidden || (typeof document !== 'undefined' && document.hidden)) return;
          const now = performance.now();
          if (
            this.fallbackAnchored &&
            this.fallbackAnchorConfident &&
            this.fallbackAnchorEl?.isConnected &&
            this.fallbackAnchorOrigin
          ) {
            // 仅在命中高置信度播放操作行且锚点连通时走 O(1) 位移检测；低置信度/兜底锚点继续定期重探测
            if (now - this.lastFallbackDockCheckAtMs < FALLBACK_ANCHOR_RECHECK_COOLDOWN_MS) return;
            this.lastFallbackDockCheckAtMs = now;
            const rect = this.fallbackAnchorEl.getBoundingClientRect();
            if (
              Math.abs(rect.left - this.fallbackAnchorOrigin.left) <= 2 &&
              Math.abs(rect.top - this.fallbackAnchorOrigin.top) <= 2
            ) {
              return;
            }
            this.syncFallbackDockPosition();
            this.scheduleFallbackDockRecheck();
            if (this.eqOpen || this.sleepMenuOpen) {
              this.repositionOpenPopover();
            }
            return;
          } else {
            const cooldownMs = this.fallbackAnchored ? 1000 : 400;
            if (now - this.lastFallbackDockCheckAtMs < cooldownMs) return;
          }
          this.syncFallbackDockPosition();
        },
        onUnmount: (_el, prevAnchor) => {
          if (prevAnchor && prevAnchor !== document.body) {
            prevAnchor.classList.remove(CLS_PLAYER_BAR_HOST);
          }
          if (this.playerBarWrapperEl) {
            this.playerBarWrapperEl.classList.remove(CLS_PLAYER_BAR_WRAPPER);
            this.playerBarWrapperEl = null;
          }
          this.clearFallbackDockRecheck();
          this.closePopovers();
        },
      })
      .registerSlot({
        id: SLEEP_MENU_ID,
        create: () => this.createSleepMenuElement(),
        targets: [{ mode: 'body', resolve: () => document.body, position: 'append' }],
        onMount: () => this.syncOverlayChrome(),
      })
      .registerSlot({
        id: EQ_PANEL_ID,
        create: () => this.createEqPanelElement(),
        targets: [{ mode: 'body', resolve: () => document.body, position: 'append' }],
        onMount: () => this.syncVisualState(),
      })
      .registerSlot({
        id: TOP_SETTINGS_ID,
        create: () => this.createTopSettingsElement(),
        targets: [
          {
            mode: 'top-capsule-sibling',
            resolve: () => resolveTopSettingsCapsule(HOST_ANCHOR_IDS),
            position: 'before',
          },
        ],
        onMount: (_el, _mode, anchor) => {
          const parent = anchor.parentElement;
          if (this.topSettingsParentEl && this.topSettingsParentEl !== parent) {
            this.topSettingsParentEl.classList.remove(CLS_TOP_SETTINGS_PARENT);
          }
          this.topSettingsParentEl = parent;
          parent?.classList.add(CLS_TOP_SETTINGS_PARENT);
          this.syncOverlayChrome();
        },
        onUnmount: () => {
          if (this.topSettingsParentEl) {
            this.topSettingsParentEl.classList.remove(CLS_TOP_SETTINGS_PARENT);
            this.topSettingsParentEl = null;
          }
        },
      });

    this.injector.start();

    document.addEventListener('click', this.handleDocumentClick);
    document.addEventListener('fullscreenchange', this.handleWindowResize);
    window.addEventListener('resize', this.handleWindowResize);
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('pointerup', this.releaseAbBypass);
      window.addEventListener('pointercancel', this.releaseAbBypass);
      window.addEventListener('blur', this.releaseAbBypass);
    }
  }

  updateOverlayState(next: BridgeOverlayState): void {
    this.overlayState = next;
    // 睡眠定时倒计时每秒触发一次 overlay 更新，仅刷新控制条徽章与定时菜单，不做全页布局测量
    this.syncOverlayChrome();
  }

  setPageHidden(hidden: boolean): void {
    this.pageHidden = Boolean(hidden);
    this.injector.setExternalHidden(this.pageHidden);
  }

  syncAudioEffects(): void {
    this.syncVisualState();
  }

  dispose(): void {
    this.installed = false;
    this.fallbackAnchored = false;
    this.fallbackAnchorEl = null;
    this.fallbackAnchorOrigin = null;
    this.clearFallbackDockRecheck();
    if (this.resizeRafId) {
      if (typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this.resizeRafId);
      } else {
        clearTimeout(this.resizeRafId);
      }
      this.resizeRafId = 0;
    }
    this.releaseAbBypass();
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('click', this.handleDocumentClick);
      document.removeEventListener('fullscreenchange', this.handleWindowResize);
    }
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('resize', this.handleWindowResize);
      window.removeEventListener('pointerup', this.releaseAbBypass);
      window.removeEventListener('pointercancel', this.releaseAbBypass);
      window.removeEventListener('blur', this.releaseAbBypass);
    }
    this.injector.stop();
  }

  private clearFallbackDockRecheck(): void {
    for (const timer of this.fallbackSyncTimers) {
      clearTimeout(timer);
    }
    this.fallbackSyncTimers = [];
  }

  /**
   * 刚进入全屏播放页时，宿主入场过渡动画可能尚未稳定，补测两次以确保胶囊对齐到操作按钮正下方
   */
  private scheduleFallbackDockRecheck(): void {
    this.clearFallbackDockRecheck();
    for (const delayMs of [150, 450, 900]) {
      const timer = setTimeout(() => {
        if (this.injector.getMode(BAR_ID) !== MOUNT_MODE_FALLBACK) return;
        this.syncFallbackDockPosition();
        if (this.eqOpen || this.sleepMenuOpen) {
          this.repositionOpenPopover();
        }
      }, delayMs);
      this.fallbackSyncTimers.push(timer);
    }
  }

  /**
   * 同步全屏回退胶囊的动态对齐样式；切回底部播放条模式时清理内联坐标避免干扰
   */
  private syncFallbackDockPosition(): void {
    const bar = this.injector.getElement(BAR_ID);
    if (!bar) return;

    if (this.injector.getMode(BAR_ID) !== MOUNT_MODE_FALLBACK) {
      this.fallbackAnchored = false;
      this.fallbackAnchorConfident = false;
      this.fallbackAnchorEl = null;
      this.fallbackAnchorOrigin = null;
      bar.removeAttribute('data-fn-dock-anchored');
      bar.style.left = '';
      bar.style.right = '';
      bar.style.top = '';
      bar.style.bottom = '';
      bar.style.height = '';
      bar.style.transform = '';
      return;
    }

    this.lastFallbackDockCheckAtMs = performance.now();
    const measuredWidth = bar.getBoundingClientRect().width || bar.offsetWidth || undefined;
    const isCurrentlyAnchored = bar.getAttribute('data-fn-dock-anchored') === 'true';
    const barWidth = isCurrentlyAnchored
      ? measuredWidth
      : Math.max(measuredWidth ?? 0, FALLBACK_DOCK_DEFAULT_BAR_WIDTH_PX);
    const anchor = resolveFullscreenControlsAnchor(HOST_ANCHOR_IDS);
    const dock = computeFullscreenControlsDockPosition({
      anchorRect: anchor?.rect ?? null,
      viewportWidth: window.innerWidth || 1280,
      viewportHeight: window.innerHeight || 800,
      barWidth,
    });
    this.fallbackAnchored = dock.anchored;
    this.fallbackAnchorConfident = Boolean(dock.anchored && anchor?.confident);
    if (dock.anchored && anchor?.sampleElement) {
      const sampleRect = anchor.sampleElement.getBoundingClientRect();
      this.fallbackAnchorEl = anchor.sampleElement;
      this.fallbackAnchorOrigin = { left: sampleRect.left, top: sampleRect.top };
    } else {
      this.fallbackAnchorEl = null;
      this.fallbackAnchorOrigin = null;
    }
    const nextAnchoredAttr = dock.anchored ? 'true' : 'false';
    if (bar.getAttribute('data-fn-dock-anchored') !== nextAnchoredAttr) {
      bar.setAttribute('data-fn-dock-anchored', nextAnchoredAttr);
    }

    const nextLeft = `${dock.left}px`;
    const nextRight = 'auto';
    const nextTop = dock.top !== null ? `${dock.top}px` : 'auto';
    const nextBottom = dock.bottom !== null ? `${dock.bottom}px` : 'auto';
    const nextHeight = `${dock.height}px`;
    const nextTransform = dock.centered ? 'translateX(-50%)' : 'none';

    let positionChanged = false;
    if (bar.style.left !== nextLeft) {
      bar.style.left = nextLeft;
      positionChanged = true;
    }
    if (bar.style.right !== nextRight) {
      bar.style.right = nextRight;
      positionChanged = true;
    }
    if (bar.style.top !== nextTop) {
      bar.style.top = nextTop;
      positionChanged = true;
    }
    if (bar.style.bottom !== nextBottom) {
      bar.style.bottom = nextBottom;
      positionChanged = true;
    }
    if (bar.style.height !== nextHeight) {
      bar.style.height = nextHeight;
      positionChanged = true;
    }
    if (bar.style.transform !== nextTransform) {
      bar.style.transform = nextTransform;
      positionChanged = true;
    }

    if (positionChanged && (this.eqOpen || this.sleepMenuOpen)) {
      this.repositionOpenPopover();
    }
  }

  private createTopSettingsElement(): HTMLElement {
    const btn = document.createElement('button');
    btn.id = TOP_SETTINGS_ID;
    btn.type = 'button';
    btn.className = 'no-drag';
    btn.setAttribute('aria-label', '桌面偏好设置');
    btn.innerHTML = renderTopSettingsButtonMarkup();

    btn.addEventListener('click', (event) => {
      event.stopPropagation();
      this.closePopovers();
      this.callbacks.onOpenSettings();
    });

    return btn;
  }

  private createControlBarElement(): HTMLElement {
    const bar = document.createElement('div');
    bar.id = BAR_ID;
    bar.className = 'no-drag';
    bar.innerHTML = renderControlBarMarkup();

    bar.addEventListener('click', (event) => {
      const btn = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-fn-btn]');
      if (!btn) return;
      event.stopPropagation();

      const action = btn.dataset.fnBtn;
      if (action === 'eq') {
        this.eqOpen = !this.eqOpen;
        this.sleepMenuOpen = false;
        this.syncPanelVisibility();
      } else if (action === 'lyrics') {
        this.callbacks.onToggleDesktopLyrics();
      } else if (action === 'sleep') {
        this.sleepMenuOpen = !this.sleepMenuOpen;
        this.eqOpen = false;
        this.syncPanelVisibility();
      } else if (action === 'mini') {
        this.callbacks.onToggleMiniPlayer();
      }
    });

    return bar;
  }

  private createSleepMenuElement(): HTMLElement {
    const menu = document.createElement('div');
    menu.id = SLEEP_MENU_ID;
    menu.className = 'no-drag';
    menu.innerHTML = renderSleepMenuMarkup();

    menu.addEventListener('click', (event) => {
      const opt = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>('.fn-sleep-opt');
      if (!opt) return;
      const mode = opt.dataset.sleepMode as SleepTimerCommand['mode'];
      const mins = opt.dataset.sleepMins ? Number(opt.dataset.sleepMins) : undefined;
      this.callbacks.onSetSleepTimer({ mode, minutes: mins });
      this.sleepMenuOpen = false;
      this.syncPanelVisibility();
    });

    return menu;
  }

  private createEqPanelElement(): HTMLElement {
    const panel = document.createElement('div');
    panel.id = EQ_PANEL_ID;
    panel.className = 'no-drag';
    panel.innerHTML = renderEqPanelMarkup();

    panel.addEventListener('click', (event) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;

      const sceneBtn = target.closest<HTMLButtonElement>('[data-eq-scene]');
      if (sceneBtn) {
        this.releaseAbBypass();
        const sceneId = sceneBtn.dataset.eqScene as QuickSoundSceneIconKey;
        const next = applyQuickSoundScene(this.callbacks.getAudioEffects(), sceneId);
        this.callbacks.onChangeAudioEffects(next);
        this.syncVisualState();
        return;
      }

      const reverbRoomBtn = target.closest<HTMLButtonElement>('[data-eq-reverb-room]');
      if (reverbRoomBtn) {
        this.releaseAbBypass();
        const current = this.callbacks.getAudioEffects();
        const idx = REVERB_ROOMS.findIndex((r) => r.id === current.reverbRoom);
        const nextRoom = REVERB_ROOMS[(idx + 1) % REVERB_ROOMS.length].id;
        const nextAmount = nextRoom !== 'off' && current.reverbAmount <= 0 ? 30 : current.reverbAmount;
        this.callbacks.onChangeAudioEffects({
          ...current,
          enabled: nextRoom !== 'off' ? true : current.enabled,
          scene: 'none',
          reverbRoom: nextRoom,
          reverbAmount: nextAmount,
        });
        this.syncVisualState();
        return;
      }

      const presetBtn = target.closest<HTMLButtonElement>('[data-eq-preset]');
      if (presetBtn) {
        this.releaseAbBypass();
        const presetId = presetBtn.dataset.eqPreset as EqPresetId;
        const current = this.callbacks.getAudioEffects();
        this.callbacks.onChangeAudioEffects({
          ...current,
          enabled: true,
          scene: 'none',
          preset: presetId,
          bands: presetId === 'custom' ? current.bands : getPresetBands(presetId),
        });
        this.syncVisualState();
        return;
      }

      if (target.closest('[data-eq-reset]')) {
        this.releaseAbBypass();
        this.callbacks.onChangeAudioEffects(createDefaultAudioEffectsConfig());
        this.syncVisualState();
        return;
      }

      if (target.closest('[data-eq-close]')) {
        this.releaseAbBypass();
        this.eqOpen = false;
        this.syncPanelVisibility();
      }
    });

    panel.addEventListener('pointerdown', (event) => {
      if ((event as PointerEvent).button !== 0) return;
      const abBtn = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-eq-ab]');
      if (!abBtn || abBtn.disabled) return;
      this.bypassHolding = true;
      abBtn.classList.add('is-holding');
      const abLabel = panel.querySelector<HTMLElement>('[data-eq-ab-label]');
      if (abLabel) abLabel.textContent = '正在听原声…';
      this.callbacks.onSetBypassPreview?.(true);
    });
    panel.addEventListener('pointerup', this.releaseAbBypass);
    panel.addEventListener('pointercancel', this.releaseAbBypass);
    panel.addEventListener('pointerleave', this.releaseAbBypass);

    panel.addEventListener('input', (event) => {
      const target = event.target as HTMLInputElement | null;
      if (!target) return;
      this.releaseAbBypass();
      const current = this.callbacks.getAudioEffects();

      if (target.dataset.eqBand !== undefined) {
        const idx = Number(target.dataset.eqBand);
        const bands = [...current.bands];
        bands[idx] = Number(target.value);
        this.callbacks.onChangeAudioEffects({
          ...current,
          enabled: true,
          scene: 'none',
          preset: 'custom',
          bands,
        });
        this.syncVisualState();
      } else if (target.hasAttribute('data-eq-vocal')) {
        this.callbacks.onChangeAudioEffects({
          ...current,
          enabled: true,
          scene: 'none',
          vocalEnhancement: Number(target.value),
        });
        this.syncVisualState();
      } else if (target.hasAttribute('data-eq-stereo')) {
        this.callbacks.onChangeAudioEffects({
          ...current,
          enabled: true,
          scene: 'none',
          stereoWidth: Number(target.value),
        });
        this.syncVisualState();
      } else if (target.hasAttribute('data-eq-reverb')) {
        const amount = Number(target.value);
        this.callbacks.onChangeAudioEffects({
          ...current,
          enabled: true,
          scene: 'none',
          reverbRoom: amount > 0 && current.reverbRoom === 'off' ? 'livehouse' : current.reverbRoom,
          reverbAmount: amount,
        });
        this.syncVisualState();
      } else if (target.hasAttribute('data-eq-warmth')) {
        this.callbacks.onChangeAudioEffects({
          ...current,
          enabled: true,
          scene: 'none',
          tubeWarmth: Number(target.value),
        });
        this.syncVisualState();
      }
    });

    panel.addEventListener('change', (event) => {
      const target = event.target as HTMLInputElement | null;
      if (!target) return;
      this.releaseAbBypass();
      const current = this.callbacks.getAudioEffects();

      if (target.hasAttribute('data-eq-enabled')) {
        this.callbacks.onChangeAudioEffects({ ...current, enabled: target.checked });
        this.syncVisualState();
      } else if (target.hasAttribute('data-eq-loudness')) {
        this.callbacks.onChangeAudioEffects({ ...current, loudnessNormalization: target.checked });
        this.syncVisualState();
      } else if (target.hasAttribute('data-eq-fade')) {
        this.callbacks.onChangeAudioEffects({ ...current, smoothFade: target.checked });
        this.syncVisualState();
      } else if (target.hasAttribute('data-eq-surround3d')) {
        this.callbacks.onChangeAudioEffects({
          ...current,
          enabled: target.checked ? true : current.enabled,
          scene: 'none',
          surround3d: target.checked,
        });
        this.syncVisualState();
      } else if (target.hasAttribute('data-eq-vocal-remover')) {
        this.callbacks.onChangeAudioEffects({
          ...current,
          enabled: target.checked ? true : current.enabled,
          scene: 'none',
          vocalRemover: target.checked,
        });
        this.syncVisualState();
      }
    });

    return panel;
  }

  private closePopovers(): void {
    this.releaseAbBypass();
    if (!this.eqOpen && !this.sleepMenuOpen) return;
    this.eqOpen = false;
    this.sleepMenuOpen = false;
    this.syncPanelVisibility();
  }

  private repositionOpenPopover(): void {
    const bar = this.injector.getElement(BAR_ID);
    if (!bar) return;

    if (this.eqOpen) {
      const eqPanel = this.injector.getElement(EQ_PANEL_ID);
      const eqBtn = bar.querySelector<HTMLElement>('[data-fn-btn="eq"]');
      if (eqPanel && eqBtn) {
        positionPopoverElement(eqPanel, eqBtn, 'top', POPOVER_GAP_PX);
      }
    }

    if (this.sleepMenuOpen) {
      const sleepMenu = this.injector.getElement(SLEEP_MENU_ID);
      const sleepBtn = bar.querySelector<HTMLElement>('[data-fn-btn="sleep"]');
      if (sleepMenu && sleepBtn) {
        positionPopoverElement(sleepMenu, sleepBtn, 'top', POPOVER_GAP_PX);
      }
    }
  }

  private syncPanelVisibility(): void {
    const bar = this.injector.getElement(BAR_ID);
    const eqPanel = this.injector.getElement(EQ_PANEL_ID);
    const sleepMenu = this.injector.getElement(SLEEP_MENU_ID);
    const anyOpen = this.eqOpen || this.sleepMenuOpen;

    bar?.classList.toggle('is-popover-open', anyOpen);
    eqPanel?.classList.toggle('is-open', this.eqOpen);
    sleepMenu?.classList.toggle('is-open', this.sleepMenuOpen);
    this.syncOverlayChrome();

    // 打开面板后立即测量其实际渲染宽高并锚定到对应按钮上方
    if (anyOpen) {
      this.syncFallbackDockPosition();
      this.repositionOpenPopover();
    }
  }

  private syncOverlayChrome(): void {
    const bar = this.injector.getElement(BAR_ID);
    const effects = this.callbacks.getAudioEffects();

    if (bar) {
      bar.querySelector('[data-fn-btn="eq"]')?.classList.toggle('is-active', effects.enabled || this.eqOpen);
      bar.querySelector('[data-fn-btn="lyrics"]')?.classList.toggle('is-active', this.overlayState.desktopLyricsEnabled);
      bar.querySelector('[data-fn-btn="mini"]')?.classList.toggle('is-active', this.overlayState.miniPlayerVisible);

      const timerActive = this.overlayState.sleepTimer.mode !== 'off';
      const badgeText = formatTimerBadge(this.overlayState.sleepTimer);
      const sleepBtn = bar.querySelector('[data-fn-btn="sleep"]');
      sleepBtn?.classList.toggle('is-active', timerActive || this.sleepMenuOpen);
      sleepBtn?.classList.toggle('has-badge', Boolean(badgeText));
      const sleepBadge = bar.querySelector('[data-fn-sleep-badge]');
      if (sleepBadge && sleepBadge.textContent !== badgeText) {
        sleepBadge.textContent = badgeText;
      }
    }

    const sleepMenu = this.injector.getElement(SLEEP_MENU_ID);
    if (sleepMenu) syncSleepMenuState(sleepMenu, this.overlayState.sleepTimer);

    const topSettingsBtn = this.injector.getElement(TOP_SETTINGS_ID);
    if (topSettingsBtn) {
      const hasEnhancedActive =
        effects.enabled ||
        this.overlayState.desktopLyricsEnabled ||
        this.overlayState.miniPlayerVisible ||
        this.overlayState.sleepTimer.mode !== 'off';
      topSettingsBtn.classList.toggle('has-active-feature', hasEnhancedActive);
    }
  }

  private syncVisualState(): void {
    this.syncOverlayChrome();
    const eqPanel = this.injector.getElement(EQ_PANEL_ID);
    if (eqPanel) syncEqPanelState(eqPanel, this.callbacks.getAudioEffects());
  }
}
