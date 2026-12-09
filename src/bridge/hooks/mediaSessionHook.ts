import type { PlaybackState } from '../../shared/types';
import type { LyricCoordinator } from '../features/lyricCoordinator';

export interface MediaSessionHookContext {
  state: PlaybackState;
  actionHandlers: Map<MediaSessionAction, MediaSessionActionHandler>;
  lyricCoordinator: LyricCoordinator;
}

/**
 * 拦截 navigator.mediaSession，提取曲目元数据、播放状态、进度锚点与系统媒体键控制回调
 */
export function installMediaSessionHook(ctx: MediaSessionHookContext): void {
  if (typeof navigator === 'undefined' || !navigator.mediaSession) return;

  const { state, actionHandlers, lyricCoordinator } = ctx;
  const ms = navigator.mediaSession;
  let lastTrackKey = '';

  const origSetActionHandler = ms.setActionHandler ? ms.setActionHandler.bind(ms) : null;
  if (origSetActionHandler) {
    ms.setActionHandler = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      if (handler) {
        actionHandlers.set(action, handler);
      } else {
        actionHandlers.delete(action);
      }
      return origSetActionHandler(action, handler);
    };
  }

  const origSetPositionState = ms.setPositionState ? ms.setPositionState.bind(ms) : null;
  if (origSetPositionState) {
    ms.setPositionState = (posState?: MediaPositionState) => {
      if (posState && typeof posState === 'object') {
        if (typeof posState.duration === 'number' && Number.isFinite(posState.duration)) {
          state.duration = posState.duration;
        }
        if (typeof posState.position === 'number' && Number.isFinite(posState.position)) {
          state.position = posState.position;
          lyricCoordinator.setPositionAnchor(posState.position, posState.playbackRate);
        }
        lyricCoordinator.scheduleReport(false);
      }
      return origSetPositionState(posState);
    };
  }

  const proto = Object.getPrototypeOf(ms);
  const metaDesc = Object.getOwnPropertyDescriptor(proto, 'metadata');
  if (metaDesc?.set && metaDesc?.get) {
    Object.defineProperty(ms, 'metadata', {
      configurable: true,
      get() {
        return metaDesc.get!.call(ms);
      },
      set(meta: MediaMetadata | null) {
        metaDesc.set!.call(ms, meta);
        if (meta) {
          const nextKey = `${meta.title || ''}|${meta.artist || ''}|${meta.album || ''}`;
          if (nextKey !== lastTrackKey) {
            lastTrackKey = nextKey;
            lyricCoordinator.onTrackChanged();
          }
          state.title = meta.title || '';
          state.artist = meta.artist || '';
          state.album = meta.album || '';
          state.artworkUrl =
            Array.isArray(meta.artwork) && meta.artwork[0] ? meta.artwork[0].src || '' : '';
          if (!lyricCoordinator.hasLyrics()) {
            lyricCoordinator.scheduleOnlineLyricFallback();
          }
        } else {
          state.title = '';
          state.artist = '';
          state.album = '';
          state.artworkUrl = '';
        }
        lyricCoordinator.scheduleReport(true);
      },
    });
  }

  const playStateDesc = Object.getOwnPropertyDescriptor(proto, 'playbackState');
  if (playStateDesc?.set && playStateDesc?.get) {
    Object.defineProperty(ms, 'playbackState', {
      configurable: true,
      get() {
        return playStateDesc.get!.call(ms);
      },
      set(val: MediaSessionPlaybackState) {
        playStateDesc.set!.call(ms, val);
        state.isPlaying = val === 'playing';
        lyricCoordinator.setPositionAnchor(state.position);
        lyricCoordinator.syncProgressLoop();
        lyricCoordinator.scheduleReport(true);
      },
    });
  }
}
