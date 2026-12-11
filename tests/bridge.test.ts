import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { AudioEffectsEngine } from '../src/bridge/audioEngine';
import { createInitialPlaybackState, resolveBridgeOptions } from '../src/bridge/bridgeOptions';
import { AudioDeviceMonitor } from '../src/bridge/deviceMonitor';
import { createCommandRouter } from '../src/bridge/features/commandRouter';
import { LyricCoordinator } from '../src/bridge/features/lyricCoordinator';
import { buildCleanChromeUserAgent } from '../src/main/windows/windowUtils';
import type { AudioEffectsConfig, PlaybackState } from '../src/shared/types';

function createBridgeSandbox(sandboxOptions?: { nowPlayingCorner?: boolean }) {
  const reportedStates: PlaybackState[] = [];
  const actionHandlers = new Map<string, (...args: unknown[]) => void>();
  const styleElements = new Map<string, FakeBridgeEl>();
  const bodyElements = new Map<string, FakeBridgeEl>();
  const activeIntervals = new Map<number, () => void>();
  let nextIntervalId = 1;
  const sinkCalls: string[] = [];

  interface FakeBridgeEl {
    tagName: string;
    id: string;
    className: string;
    innerHTML: string;
    textContent: string;
    style: Record<string, string>;
    parentElement: FakeBridgeEl | null;
    isConnected: boolean;
    firstChild: FakeBridgeEl | null;
    nextSibling: FakeBridgeEl | null;
    nextElementSibling: FakeBridgeEl | null;
    classList: {
      toggle: ReturnType<typeof vi.fn>;
      add: ReturnType<typeof vi.fn>;
      remove: ReturnType<typeof vi.fn>;
    };
    setAttribute: ReturnType<typeof vi.fn>;
    getAttribute: () => string | null;
    closest: () => null;
    getBoundingClientRect: () => { left: number; right: number; top: number; bottom: number; width: number; height: number };
    addEventListener: ReturnType<typeof vi.fn>;
    querySelector: () => null;
    querySelectorAll: () => never[];
    appendChild: (child: FakeBridgeEl) => FakeBridgeEl;
    insertBefore: (child: FakeBridgeEl) => FakeBridgeEl;
    remove: () => void;
  }

  let mediaMetadata: unknown = null;
  let mediaPlaybackState = 'none';

  const mediaSessionProto = {};
  Object.defineProperty(mediaSessionProto, 'metadata', {
    configurable: true,
    get: () => mediaMetadata,
    set: (v) => {
      mediaMetadata = v;
    },
  });
  Object.defineProperty(mediaSessionProto, 'playbackState', {
    configurable: true,
    get: () => mediaPlaybackState,
    set: (v) => {
      mediaPlaybackState = v;
    },
  });

  const mediaSession = Object.create(mediaSessionProto);
  mediaSession.setActionHandler = vi.fn((action: string, handler: (...args: unknown[]) => void) => {
    if (handler) actionHandlers.set(action, handler);
    else actionHandlers.delete(action);
  });
  mediaSession.setPositionState = vi.fn();

  const createMockAudioParam = (initial = 0) => ({
    value: initial,
    setTargetAtTime: vi.fn(),
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  });

  class MockAudioContext {
    state = 'running';
    currentTime = 0;
    destination = { kind: 'destination' };
    createGain = vi.fn(() => ({ gain: createMockAudioParam(1), connect: vi.fn(), disconnect: vi.fn() }));
    createBiquadFilter = vi.fn(() => ({
      type: 'peaking',
      frequency: createMockAudioParam(1000),
      Q: createMockAudioParam(1),
      gain: createMockAudioParam(0),
      connect: vi.fn(),
      disconnect: vi.fn(),
    }));
    createChannelSplitter = vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() }));
    createChannelMerger = vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() }));
    createDynamicsCompressor = vi.fn(() => ({
      threshold: createMockAudioParam(0),
      knee: createMockAudioParam(0),
      ratio: createMockAudioParam(1),
      attack: createMockAudioParam(0.005),
      release: createMockAudioParam(0.2),
      connect: vi.fn(),
      disconnect: vi.fn(),
    }));
    createAnalyser = vi.fn(() => ({
      fftSize: 512,
      smoothingTimeConstant: 0.55,
      minDecibels: -82,
      maxDecibels: -18,
      frequencyBinCount: 256,
      getByteFrequencyData: vi.fn(),
      connect: vi.fn(),
      disconnect: vi.fn(),
    }));
    setSinkId = vi.fn(async (id: string) => {
      sinkCalls.push(`ctx:${id}`);
    });
  }

  class MockHTMLMediaElement {
    paused = true;
    loop = false;
    src = 'https://nas/track.flac';
    currentSrc = 'https://nas/track.flac';
    currentTime = 0;
    duration = 180;
    playbackRate = 1;
    private listeners = new Map<string, Array<() => void>>();

    addEventListener(type: string, fn: () => void) {
      const list = this.listeners.get(type) ?? [];
      list.push(fn);
      this.listeners.set(type, list);
    }

    play() {
      this.paused = false;
      return Promise.resolve();
    }

    pause() {
      this.paused = true;
    }

    setSinkId = vi.fn(async (id: string) => {
      sinkCalls.push(`audio:${id}`);
    });
  }

  const fakeHead = {
    tagName: 'HEAD',
    isConnected: true,
    parentElement: null,
    appendChild(el: FakeBridgeEl) {
      el.parentElement = fakeHead as unknown as FakeBridgeEl;
      el.isConnected = true;
      styleElements.set(el.id, el);
      return el;
    },
  };
  const fakeBody = {
    tagName: 'BODY',
    isConnected: true,
    parentElement: null,
    classList: { toggle: vi.fn(), add: vi.fn(), remove: vi.fn() },
    getAttribute: () => null,
    appendChild(el: FakeBridgeEl) {
      el.parentElement = fakeBody as unknown as FakeBridgeEl;
      el.isConnected = true;
      bodyElements.set(el.id, el);
      return el;
    },
  };

  const fakeDocument = {
    readyState: 'complete',
    head: fakeHead,
    body: fakeBody,
    getElementById(id: string) {
      return styleElements.get(id) ?? bodyElements.get(id) ?? null;
    },
    createElement(tag: string) {
      const el: FakeBridgeEl = {
        tagName: tag.toUpperCase(),
        id: '',
        className: '',
        innerHTML: '',
        textContent: '',
        style: {},
        parentElement: null,
        isConnected: false,
        firstChild: null,
        nextSibling: null,
        nextElementSibling: null,
        classList: {
          toggle: vi.fn(),
          add: vi.fn(),
          remove: vi.fn(),
        },
        setAttribute: vi.fn(),
        getAttribute: () => null,
        closest: () => null,
        getBoundingClientRect: () => ({ left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 }),
        addEventListener: vi.fn(),
        querySelector: () => null,
        querySelectorAll: () => [],
        appendChild: (child: FakeBridgeEl) => child,
        insertBefore: (child: FakeBridgeEl) => child,
        remove() {
          el.parentElement = null;
          el.isConnected = false;
          styleElements.delete(el.id);
          bodyElements.delete(el.id);
        },
      };
      return el;
    },
    querySelector: (sel: string) =>
      sandboxOptions?.nowPlayingCorner && sel.includes('data-now-playing-corner-control')
        ? ({} as unknown as FakeBridgeEl)
        : null,
    querySelectorAll: () => [],
    addEventListener: vi.fn(),
  };

  let fakeNow = 1000;
  const fakeWindow: Record<string, unknown> = {
    location: { protocol: 'http:' },
    innerHeight: 800,
    performance: { now: () => fakeNow },
    navigator: { mediaSession },
    document: fakeDocument,
    HTMLMediaElement: MockHTMLMediaElement,
    AudioContext: MockAudioContext,
    fetch: vi.fn(async () => ({
      ok: true,
      clone: () => ({
        json: async () => ({
          data: {
            list: [{ content: '[00:05.00]第一句歌词\n[00:10.00]第二句歌词' }],
          },
        }),
      }),
    })),
    addEventListener: vi.fn(),
    setInterval: (fn: () => void) => {
      const id = nextIntervalId++;
      activeIntervals.set(id, fn);
      return id;
    },
    clearInterval: (id: number) => {
      activeIntervals.delete(id);
    },
    setTimeout: (fn: () => void) => {
      fn();
      return 1;
    },
    clearTimeout: vi.fn(),
    __FN_MUSIC_ELECTRON__: {
      reportPlaybackState(state: PlaybackState) {
        reportedStates.push(state);
      },
      toggleMaximize: vi.fn(),
      getInitialOptions: () => ({
        macosCssEnabled: true,
        audioOutputDeviceId: 'initial-sink',
      }),
    },
  };

  fakeWindow.window = fakeWindow;
  const context = vm.createContext(fakeWindow);
  const bridgePath = resolve(import.meta.dirname, '../dist/bridge/pageBridge.js');
  const code = readFileSync(bridgePath, 'utf8');
  vm.runInContext(code, context);

  return {
    fakeWindow,
    mediaSession,
    reportedStates,
    styleElements,
    bodyElements,
    sinkCalls,
    tick: (advanceMs: number) => {
      fakeNow += advanceMs;
      for (const fn of Array.from(activeIntervals.values())) fn();
    },
    MockAudioContext,
    MockHTMLMediaElement,
  };
}

describe('页面主世界桥接脚本 (pageBridge) 与 UA 净化', () => {
  it('净化 Electron User-Agent 使其通过飞牛音乐液态玻璃 Chrome 检测', () => {
    const raw =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) fn-music-desktop/2.0.0 Chrome/134.0.6998.205 Electron/35.7.5 Safari/537.36';
    const clean = buildCleanChromeUserAgent(raw);
    expect(clean).not.toContain('Electron/');
    expect(clean).not.toContain('fn-music-desktop/');
    expect(/(?:Chrome|Chromium|Edg)\//.test(clean)).toBe(true);
  });

  it('支持 FFmpeg WASM / AudioWorklet 锚点推算歌词进度与 fetch 歌词拦截', async () => {
    const env = createBridgeSandbox();
    const bridge = env.fakeWindow.__FN_MUSIC_BRIDGE__ as {
      command: (cmd: string, val?: unknown) => void;
      getState: () => PlaybackState;
    };

    // 1. 模拟切歌元数据与播放状态
    env.mediaSession.metadata = { title: '稻香', artist: '周杰伦', album: '魔杰座', artwork: [] };
    env.mediaSession.playbackState = 'playing';
    env.mediaSession.setPositionState({ duration: 220, position: 4, playbackRate: 1 });

    // 2. 模拟拦截 /lyric/list
    await (env.fakeWindow.fetch as (url: string) => Promise<unknown>)(
      'http://192.168.1.100:5666/api/lyric/list?guid=1',
    );
    await new Promise((r) => setTimeout(r, 10));

    // 此时 4s 在首句 5s 之前，currentLyric 应为空，nextLyric 预告首句
    expect(bridge.getState().currentLyric).toBe('');
    expect(bridge.getState().nextLyric).toBe('第一句歌词');

    // 3. 推进 2 秒（无 <audio> 元素，完全靠 positionAnchor 外推至 6s）
    env.tick(2000);
    expect(bridge.getState().currentLyric).toBe('第一句歌词');
    expect(bridge.getState().nextLyric).toBe('第二句歌词');

    // 4. 再推进 5 秒至 11s
    env.tick(5000);
    expect(bridge.getState().currentLyric).toBe('第二句歌词');
  });

  it('歌词接口先于 mediaSession.metadata 返回时不误清刚获取的新歌词', async () => {
    const env = createBridgeSandbox();
    const bridge = env.fakeWindow.__FN_MUSIC_BRIDGE__ as {
      getState: () => PlaybackState;
    };

    // 先返回新歌歌词
    await (env.fakeWindow.fetch as (url: string) => Promise<unknown>)(
      'http://192.168.1.100:5666/api/lyric/list?guid=2',
    );
    await new Promise((r) => setTimeout(r, 10));

    // 200ms 后才更新新歌 metadata
    env.tick(200);
    env.mediaSession.metadata = { title: '晴天', artist: '周杰伦', album: '叶惠美', artwork: [] };
    env.mediaSession.playbackState = 'playing';
    env.mediaSession.setPositionState({ duration: 260, position: 6, playbackRate: 1 });

    expect(bridge.getState().currentLyric).toBe('第一句歌词');
  });

  it('支持 setAudioOutput 同时切换 AudioContext 与 HTMLMediaElement 输出设备', () => {
    const env = createBridgeSandbox();
    const bridge = env.fakeWindow.__FN_MUSIC_BRIDGE__ as {
      command: (cmd: string, val?: unknown) => void;
    };

    const AudioCtxCtor = env.fakeWindow.AudioContext as new () => unknown;
    new AudioCtxCtor();

    const audioEl = new env.MockHTMLMediaElement();
    audioEl.play();

    // 初始化应自动应用 initial-sink
    expect(env.sinkCalls).toContain('ctx:initial-sink');
    expect(env.sinkCalls).toContain('audio:initial-sink');

    // 运行时切换输出设备
    bridge.command('setAudioOutput', 'airpods-pro');
    expect(env.sinkCalls).toContain('ctx:airpods-pro');
    expect(env.sinkCalls).toContain('audio:airpods-pro');
  });

  it('仅播放标准 <audio> 元素时，内部 mediaAudioContext 也能同步应用 setSinkId 输出设备', () => {
    const env = createBridgeSandbox();
    env.fakeWindow.URL = URL;
    (env.fakeWindow.location as { origin?: string }).origin = 'https://nas';
    const bridge = env.fakeWindow.__FN_MUSIC_BRIDGE__ as {
      command: (cmd: string, val?: unknown) => void;
    };

    const audioEl = new env.MockHTMLMediaElement();
    audioEl.play();

    expect(env.sinkCalls).toContain('audio:initial-sink');
    expect(env.sinkCalls).toContain('ctx:initial-sink');

    bridge.command('setAudioOutput', 'studio-display');
    expect(env.sinkCalls).toContain('audio:studio-display');
    expect(env.sinkCalls).toContain('ctx:studio-display');
  });

  it('支持动态开关 macOS 视觉融合样式，同时始终保留 38px 顶栏拖拽条与安全区', () => {
    const env = createBridgeSandbox();
    const bridge = env.fakeWindow.__FN_MUSIC_BRIDGE__ as {
      command: (cmd: string, val?: unknown) => void;
    };

    expect(env.styleElements.has('fn-music-chrome-css')).toBe(true);
    expect(env.styleElements.has('fn-music-macos-css')).toBe(true);
    expect(env.bodyElements.has('fn-music-drag-strip-top')).toBe(true);

    bridge.command('setCssEnabled', false);
    expect(env.styleElements.has('fn-music-macos-css')).toBe(false);
    expect(env.styleElements.has('fn-music-chrome-css')).toBe(true);
    expect(env.bodyElements.has('fn-music-drag-strip-top')).toBe(true);

    bridge.command('setCssEnabled', true);
    expect(env.styleElements.has('fn-music-macos-css')).toBe(true);
    expect(env.bodyElements.has('fn-music-drag-strip-top')).toBe(true);
  });

  it('注入页面内原生控制条、支持歌词时间偏移微调与实时音效更新', async () => {
    const homeEnv = createBridgeSandbox();
    // 首页加载期尚未渲染 .music-player-glass 且非全屏播放页时，不应误把回退控制条挂到左下角
    expect(homeEnv.bodyElements.has('fn-music-injected-controls')).toBe(false);
    expect(homeEnv.bodyElements.has('fn-music-eq-panel')).toBe(true);
    expect(homeEnv.bodyElements.has('fn-music-sleep-menu')).toBe(true);

    const env = createBridgeSandbox({ nowPlayingCorner: true });
    const bridge = env.fakeWindow.__FN_MUSIC_BRIDGE__ as {
      command: (cmd: string, val?: unknown) => void;
      getState: () => PlaybackState;
      getAudioEffects: () => AudioEffectsConfig;
    };

    // 全屏播放页模式下页面内控制条、EQ 面板、睡眠菜单均已注入
    expect(env.bodyElements.has('fn-music-injected-controls')).toBe(true);
    expect(env.bodyElements.has('fn-music-eq-panel')).toBe(true);
    expect(env.bodyElements.has('fn-music-sleep-menu')).toBe(true);

    // 歌词偏移测试：歌曲位于 4.2s，首句在 5.0s；提前 +1000ms 后应命中首句
    env.mediaSession.metadata = { title: '七里香', artist: '周杰伦', album: '七里香', artwork: [] };
    env.mediaSession.playbackState = 'playing';
    env.mediaSession.setPositionState({ duration: 240, position: 4.2, playbackRate: 1 });

    await (env.fakeWindow.fetch as (url: string) => Promise<unknown>)(
      'http://192.168.1.100:5666/api/lyric/list?guid=3',
    );
    await new Promise((r) => setTimeout(r, 10));
    expect(bridge.getState().currentLyric).toBe('');

    bridge.command('setLyricOffset', 1000);
    expect(bridge.getState().currentLyric).toBe('第一句歌词');

    // 实时更新 EQ 音效配置
    bridge.command('setAudioEffects', {
      enabled: true,
      preset: 'vocal',
      bands: [-2, -1, 0, 2, 4, 4, 3, 2, 1, 0],
      loudnessNormalization: true,
      vocalEnhancement: 60,
      stereoWidth: 70,
      smoothFade: true,
    });
    expect(bridge.getAudioEffects().enabled).toBe(true);
    expect(bridge.getAudioEffects().preset).toBe('vocal');
    expect(bridge.getAudioEffects().vocalEnhancement).toBe(60);
  });

  it('resolveBridgeOptions 正确回退缺失/空字段且隔离默认对象引用', () => {
    const fromUndefined = resolveBridgeOptions(undefined);
    const fromNull = resolveBridgeOptions(null);

    expect(fromUndefined.macosCssEnabled).toBe(true);
    expect(fromUndefined.audioOutputDeviceId).toBe('');
    expect(fromUndefined.desktopLyricsEnabled).toBe(false);
    expect(fromUndefined.desktopLyricsOffsetMs).toBe(0);
    expect(fromUndefined.onlineLyricFallback).toBe(true);
    expect(fromUndefined.pauseOnDeviceDisconnect).toBe(true);
    expect(fromUndefined.miniPlayerVisible).toBe(false);
    expect(fromUndefined.spectrumActive).toBe(false);
    expect(fromUndefined.sleepTimer).toEqual({ mode: 'off', remainingSec: 0, endAtMs: null });
    expect(fromUndefined.audioEffects).not.toBe(fromNull.audioEffects);
    expect(fromUndefined.sleepTimer).not.toBe(fromNull.sleepTimer);

    const partial = resolveBridgeOptions({
      macosCssEnabled: false,
      audioOutputDeviceId: 'usb-dac',
      desktopLyricsEnabled: true,
      desktopLyricsOffsetMs: -500,
      spectrumActive: true,
    });
    expect(partial.macosCssEnabled).toBe(false);
    expect(partial.audioOutputDeviceId).toBe('usb-dac');
    expect(partial.desktopLyricsEnabled).toBe(true);
    expect(partial.desktopLyricsOffsetMs).toBe(-500);
    expect(partial.spectrumActive).toBe(true);
    expect(partial.onlineLyricFallback).toBe(true);

    const s1 = createInitialPlaybackState();
    const s2 = createInitialPlaybackState();
    expect(s1).not.toBe(s2);
    expect(s1.isPlaying).toBe(false);
    expect(s1.currentLyric).toBe('');
  });

  it('耳机/音频输出设备断开时在播放中自动暂停，关闭开关时不暂停', async () => {
    const originalNavigator = globalThis.navigator;
    let devices = [
      { kind: 'audiooutput', deviceId: 'default', label: 'Default' },
      { kind: 'audiooutput', deviceId: 'airpods-1', label: 'AirPods Pro' },
    ];
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        mediaDevices: {
          enumerateDevices: vi.fn(async () => devices),
          addEventListener: vi.fn(),
        },
      },
    });

    try {
      const onAutoPause = vi.fn();
      const monitor = new AudioDeviceMonitor({
        enabled: true,
        isPlaying: () => true,
        onAutoPause,
      });

      // 首次快照
      await monitor.handleDeviceChange();
      expect(onAutoPause).not.toHaveBeenCalled();

      // 模拟拔出 AirPods
      devices = [{ kind: 'audiooutput', deviceId: 'default', label: 'Default' }];
      const triggered = await monitor.handleDeviceChange();
      expect(triggered).toBe(true);
      expect(onAutoPause).toHaveBeenCalledTimes(1);

      // 重新插上耳机再拔出，但关闭开关时不应触发暂停
      devices = [
        { kind: 'audiooutput', deviceId: 'default', label: 'Default' },
        { kind: 'audiooutput', deviceId: 'airpods-1', label: 'AirPods Pro' },
      ];
      await monitor.handleDeviceChange();
      monitor.setEnabled(false);
      devices = [{ kind: 'audiooutput', deviceId: 'default', label: 'Default' }];
      expect(await monitor.handleDeviceChange()).toBe(false);
      expect(onAutoPause).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: originalNavigator,
      });
    }
  });

  it('无结构化歌词时 DOM 兜底歌词查询按 600ms 节流且暂停态零 DOM 扫描', () => {
    const originalDocument = globalThis.document;
    const querySelector = vi.fn(() => ({ textContent: 'DOM 兜底歌词' }));
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: { querySelector },
    });

    let now = 1000;
    const perfSpy = vi.spyOn(performance, 'now').mockImplementation(() => now);
    try {
      const state = createInitialPlaybackState();
      const coordinator = new LyricCoordinator({
        state,
        initialOffsetMs: 0,
        initialOnlineFallback: false,
        getActivePlayableAudio: () => null,
      });

      // 暂停状态下不触发任何 DOM 扫描
      state.isPlaying = false;
      coordinator.syncLyricForCurrentTime();
      expect(querySelector).not.toHaveBeenCalled();

      // 播放状态下首次扫描生效
      state.isPlaying = true;
      coordinator.syncLyricForCurrentTime();
      expect(querySelector).toHaveBeenCalledTimes(1);
      expect(state.currentLyric).toBe('DOM 兜底歌词');

      // 200ms 后再次调用应命中 600ms 节流，不重复扫描 DOM
      now += 200;
      coordinator.syncLyricForCurrentTime();
      expect(querySelector).toHaveBeenCalledTimes(1);

      // 超过 600ms 后允许再次扫描
      now += 500;
      coordinator.syncLyricForCurrentTime();
      expect(querySelector).toHaveBeenCalledTimes(2);

      // 页面隐藏态即使超过冷却也不执行 DOM 兜底扫描
      Object.defineProperty(globalThis, 'document', {
        configurable: true,
        value: { querySelector, hidden: true },
      });
      now += 1000;
      coordinator.syncLyricForCurrentTime();
      expect(querySelector).toHaveBeenCalledTimes(2);
    } finally {
      perfSpy.mockRestore();
      Object.defineProperty(globalThis, 'document', {
        configurable: true,
        value: originalDocument,
      });
    }
  });

  it('LyricCoordinator 200ms 进度外推循环仅在播放时运行，暂停态彻底停表', () => {
    vi.useFakeTimers();
    try {
      const state = createInitialPlaybackState();
      const coordinator = new LyricCoordinator({
        state,
        initialOffsetMs: 0,
        initialOnlineFallback: false,
        getActivePlayableAudio: () => null,
      });

      coordinator.startProgressLoop();
      expect(vi.getTimerCount()).toBe(0);

      state.isPlaying = true;
      coordinator.syncProgressLoop();
      expect(vi.getTimerCount()).toBe(1);

      state.isPlaying = false;
      coordinator.syncProgressLoop();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('本地 EQ 滑块拖动或保存未完成时忽略主进程回声 setAudioEffects，避免覆盖本地状态', () => {
    const state = createInitialPlaybackState();
    const audioEngine = new AudioEffectsEngine({ enabled: true, vocalEnhancement: 80 });
    const syncAudioEffects = vi.fn();
    let localDirty = true;

    const router = createCommandRouter({
      state,
      actionHandlers: new Map(),
      audioEngine,
      mediaController: { getActivePlayableAudio: () => null, applyAudioOutputDevice: vi.fn() },
      networkController: {
        getCurrentTrackGuid: () => '',
        getFavoriteRequestSeq: () => 0,
        toggleFavoriteViaApi: async () => false,
      },
      lyricCoordinator: new LyricCoordinator({
        state,
        initialOffsetMs: 0,
        initialOnlineFallback: false,
        getActivePlayableAudio: () => null,
      }),
      macosAppearance: { apply: vi.fn() } as never,
      controlsOverlay: { syncAudioEffects, updateOverlayState: vi.fn() } as never,
      spectrumReporter: null,
      getDeviceMonitor: () => null,
      isLocalAudioEffectsDirty: () => localDirty,
    });

    // 本地拖动期间到达的旧回声应被忽略
    router('setAudioEffects', { enabled: true, vocalEnhancement: 20 });
    expect(audioEngine.getConfig().vocalEnhancement).toBe(80);
    expect(syncAudioEffects).not.toHaveBeenCalled();

    // 保存完成后来自外部设置窗口的真实变更应正常生效
    localDirty = false;
    router('setAudioEffects', { enabled: true, vocalEnhancement: 40 });
    expect(audioEngine.getConfig().vocalEnhancement).toBe(40);
    expect(syncAudioEffects).toHaveBeenCalledTimes(1);

    // 与当前配置等价的重复指令应短路跳过重刷
    router('setAudioEffects', { enabled: true, vocalEnhancement: 40 });
    expect(syncAudioEffects).toHaveBeenCalledTimes(1);
  });
});
