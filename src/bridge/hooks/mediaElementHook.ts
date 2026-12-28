import type { PlaybackState } from '../../shared/types';
import type { AudioEffectsEngine } from '../audioEngine';
import type { LyricCoordinator } from '../features/lyricCoordinator';

interface SinkCapableMediaElement extends HTMLMediaElement {
  __fnMusicBound?: boolean;
}

interface SinkCapableAudioContext extends AudioContext {
  setSinkId?: (sinkId: string) => Promise<void>;
}

export interface MediaElementHookController {
  getActivePlayableAudio(): HTMLMediaElement | null;
  syncSystemAudioOutput(): void;
}

export interface MediaElementHookContext {
  state: PlaybackState;
  audioEngine: AudioEffectsEngine;
  lyricCoordinator: LyricCoordinator;
}

async function resetTargetToSystemDefaultOutput(
  target: { setSinkId?: (sinkId: string) => Promise<void> },
): Promise<void> {
  if (typeof target.setSinkId !== 'function') return;
  try {
    await target.setSinkId('');
  } catch {
    // 忽略浏览器权限或上下文状态异常
  }
}

/**
 * 拦截 HTMLMediaElement.prototype.play 与 AudioContext 构造函数：
 * - 过滤静音循环 stub <audio> 元素
 * - 同步播放进度与时长
 * - 始终跟随系统默认音频输出，并在设备热插拔/系统唤醒时实时重同步 <audio> 与 AudioContext 路由
 */
export function installMediaElementHook(ctx: MediaElementHookContext): MediaElementHookController {
  const { state, audioEngine, lyricCoordinator } = ctx;
  const trackedMediaElements = new Set<SinkCapableMediaElement>();
  const trackedAudioContexts = new Set<SinkCapableAudioContext>();
  let activeAudio: SinkCapableMediaElement | null = null;

  function isLikelyStubAudio(el: HTMLMediaElement | null): boolean {
    if (!el) return true;
    const src = typeof el.currentSrc === 'string' && el.currentSrc ? el.currentSrc : el.src || '';
    if (el.loop) return true;
    if (typeof src === 'string' && src.startsWith('data:')) return true;
    if (Number.isFinite(el.duration) && el.duration > 0 && el.duration < 5 && state.duration > 15) {
      return true;
    }
    return false;
  }

  function pruneDisconnectedMedia(exclude?: SinkCapableMediaElement): void {
    for (const el of Array.from(trackedMediaElements)) {
      if (el === exclude) continue;
      if (el.isConnected === false && el.paused) {
        trackedMediaElements.delete(el);
        if (activeAudio === el) {
          activeAudio = null;
        }
      }
    }
  }

  function pruneClosedAudioContexts(): void {
    for (const audioCtx of Array.from(trackedAudioContexts)) {
      if (audioCtx.state === 'closed') {
        trackedAudioContexts.delete(audioCtx);
      }
    }
  }

  function bindAudioElement(el: SinkCapableMediaElement): void {
    if (!el || el.__fnMusicBound) return;
    el.__fnMusicBound = true;
    pruneDisconnectedMedia(el);
    trackedMediaElements.add(el);

    if (!isLikelyStubAudio(el)) {
      activeAudio = el;
      audioEngine.attachMediaElement(el);
    }

    el.addEventListener('play', () => {
      if (isLikelyStubAudio(el)) return;
      activeAudio = el;
      state.isPlaying = true;
      audioEngine.ensureAudible();
      if (Number.isFinite(el.currentTime)) {
        state.position = el.currentTime;
        lyricCoordinator.setPositionAnchor(el.currentTime, el.playbackRate);
      }
      lyricCoordinator.syncProgressLoop();
      lyricCoordinator.scheduleReport(true);
    });

    el.addEventListener('pause', () => {
      if (activeAudio === el && !isLikelyStubAudio(el)) {
        state.isPlaying = false;
        if (Number.isFinite(el.currentTime)) {
          state.position = el.currentTime;
          lyricCoordinator.setPositionAnchor(el.currentTime, el.playbackRate);
        }
        lyricCoordinator.syncProgressLoop();
        lyricCoordinator.scheduleReport(true);
      }
    });

    el.addEventListener('timeupdate', () => {
      if (activeAudio === el && !isLikelyStubAudio(el)) {
        if (Number.isFinite(el.currentTime)) {
          state.position = el.currentTime;
          lyricCoordinator.setPositionAnchor(el.currentTime, el.playbackRate);
        }
        if (Number.isFinite(el.duration) && el.duration > 0) {
          state.duration = el.duration;
        }
        lyricCoordinator.scheduleReport(false);
      }
    });

    el.addEventListener('loadedmetadata', () => {
      if (
        activeAudio === el &&
        !isLikelyStubAudio(el) &&
        Number.isFinite(el.duration) &&
        el.duration > 0
      ) {
        state.duration = el.duration;
        lyricCoordinator.scheduleReport(false);
      }
    });
  }

  if (typeof HTMLMediaElement !== 'undefined' && HTMLMediaElement.prototype?.play) {
    const origPlay = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (this: SinkCapableMediaElement) {
      bindAudioElement(this);
      return origPlay.apply(this);
    };
  }

  if (typeof window.AudioContext === 'function') {
    const NativeAudioContext = window.AudioContext;
    const ProxiedAudioContext = new Proxy(NativeAudioContext, {
      construct(target, args, newTarget) {
        const audioCtx = Reflect.construct(target, args, newTarget) as SinkCapableAudioContext;
        pruneClosedAudioContexts();
        trackedAudioContexts.add(audioCtx);
        // 监听 AudioContext 关闭事件及时释放强引用，避免泄漏耗尽 Chromium/CoreAudio 音频线程上限；
        // 音效链改为在节点实际 connect(ctx.destination) 时按需懒创建，避免临时上下文白建音频图
        if (typeof audioCtx.addEventListener === 'function') {
          const onStateChange = () => {
            if (audioCtx.state === 'closed') {
              trackedAudioContexts.delete(audioCtx);
              if (typeof audioCtx.removeEventListener === 'function') {
                audioCtx.removeEventListener('statechange', onStateChange);
              }
            }
          };
          audioCtx.addEventListener('statechange', onStateChange);
        }
        return audioCtx;
      },
    });
    window.AudioContext = ProxiedAudioContext;
    if (window.webkitAudioContext === NativeAudioContext) {
      window.webkitAudioContext = ProxiedAudioContext;
    }
  }

  function syncSystemAudioOutput(): void {
    const domMedia =
      typeof document !== 'undefined'
        ? Array.from(document.querySelectorAll<SinkCapableMediaElement>('audio, video'))
        : [];
    for (const el of domMedia) {
      trackedMediaElements.add(el);
    }
    pruneDisconnectedMedia();
    for (const el of trackedMediaElements) {
      void resetTargetToSystemDefaultOutput(el);
    }
    pruneClosedAudioContexts();
    for (const audioCtx of trackedAudioContexts) {
      void resetTargetToSystemDefaultOutput(audioCtx).then(() => {
        if (!state.isPlaying || audioCtx.state === 'closed') return;
        const ctxState = audioCtx.state as string;
        if (
          (ctxState === 'suspended' || ctxState === 'interrupted') &&
          typeof audioCtx.resume === 'function'
        ) {
          void audioCtx.resume().catch(() => {});
        }
      });
    }
    if (state.isPlaying) {
      audioEngine.ensureAudible();
    }
  }

  return {
    getActivePlayableAudio(): HTMLMediaElement | null {
      return activeAudio && !isLikelyStubAudio(activeAudio) ? activeAudio : null;
    },
    syncSystemAudioOutput,
  };
}
