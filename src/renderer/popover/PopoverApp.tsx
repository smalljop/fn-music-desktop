import { useEffect, useState } from 'react';
import {
  AppWindow,
  Captions,
  Heart,
  Lock,
  Music2,
  PanelTop,
  Pause,
  PictureInPicture2,
  Play,
  Power,
  Radio,
  Settings,
  Share2,
  SkipBack,
  SkipForward,
  Timer,
} from 'lucide-react';
import type { SleepTimerCommand, SleepTimerState } from '../../shared/types';
import { DEFAULT_VISUALIZER_STYLE } from '../../shared/visualizer';
import { Button } from '../components/ui/Button';
import { Slider } from '../components/ui/Slider';
import { AudioVisualizer } from '../components/visualizer';
import { cn } from '../lib/cn';
import {
  formatClock,
  useAppConfig,
  usePlaybackState,
  useSleepTimer,
} from '../lib/hooks';

const SLEEP_CYCLE: SleepTimerCommand[] = [
  { mode: 'countdown', minutes: 15 },
  { mode: 'countdown', minutes: 30 },
  { mode: 'countdown', minutes: 60 },
  { mode: 'after-track' },
  { mode: 'off' },
];

function getNextSleepCommand(current: SleepTimerState): SleepTimerCommand {
  if (current.mode === 'off') {
    return SLEEP_CYCLE[0];
  }
  const currentIdx = SLEEP_CYCLE.findIndex((item) => {
    if (item.mode !== current.mode) return false;
    return item.mode !== 'countdown' || item.minutes === current.durationMinutes;
  });
  if (currentIdx === -1) {
    return { mode: 'off' };
  }
  return SLEEP_CYCLE[(currentIdx + 1) % SLEEP_CYCLE.length];
}

export function PopoverApp() {
  const { config, setConfig } = useAppConfig();
  const playback = usePlaybackState();
  const { sleepTimer, setSleepTimerState } = useSleepTimer();
  const [miniVisible, setMiniVisible] = useState(false);
  const [draggingPos, setDraggingPos] = useState<number | null>(null);

  useEffect(() => {
    void window.fnMusic.getMiniPlayerVisible().then(setMiniVisible);
    const unsub = window.fnMusic.onMiniPlayerVisibilityChanged(setMiniVisible);
    return unsub;
  }, []);

  const duration = Number.isFinite(playback.duration) && playback.duration > 0 ? playback.duration : 0;
  const currentPos =
    draggingPos !== null
      ? draggingPos
      : Number.isFinite(playback.position) && playback.position >= 0
        ? playback.position
        : 0;

  const sleepText =
    sleepTimer.mode === 'after-track'
      ? '播完暂停'
      : sleepTimer.mode === 'countdown' && sleepTimer.remainingSec > 0
        ? formatClock(sleepTimer.remainingSec)
        : '定时关闭';

  const handleCycleSleep = () => {
    const cmd = getNextSleepCommand(sleepTimer);
    void window.fnMusic.setSleepTimer(cmd).then(setSleepTimerState);
  };

  return (
    <div className="flex h-full w-full flex-col justify-between rounded-2xl border border-white/[0.14] bg-gradient-to-b from-[#1e1b2d]/96 to-[#141220]/96 p-3.5 text-white ring-1 ring-inset ring-white/[0.05]">
      {/* 顶部曲目卡片 */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => void window.fnMusic.showMainWindow()}
          title="打开主窗口"
          className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-white/[0.12] bg-white/[0.06] cursor-pointer transition-transform hover:scale-[1.03]"
        >
          {playback.artworkUrl ? (
            <img src={playback.artworkUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-brand/30 to-[#2b263d]">
              <Music2 className="h-6 w-6 text-white/60" strokeWidth={1.9} />
            </div>
          )}
        </button>

        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold text-white/95">
            {playback.title || '飞牛音乐'}
          </div>
          <div className="truncate text-xs text-white/55">
            {playback.artist || (playback.title ? playback.album || '未知歌手' : '等待播放...')}
          </div>
          <div className="mt-0.5 truncate text-[11px] text-brand-hover">
            {playback.currentLyric ||
              playback.nextLyric ||
              (playback.isPlaying ? '正在播放中...' : '悬停菜单栏即可随时控歌')}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          <Button
            variant="ghost"
            size="iconSm"
            title="生成歌词分享海报"
            onClick={() => void window.fnMusic.openLyricPoster()}
          >
            <Share2 className="h-3.5 w-3.5" strokeWidth={1.9} />
          </Button>
          <Button
            variant="ghost"
            size="iconSm"
            title="收藏 / 取消收藏"
            onClick={() => void window.fnMusic.dispatchPlayerCommand('favorite')}
            className={cn(playback.isFavorite && 'text-brand hover:text-brand-hover')}
          >
            <Heart
              className="h-4 w-4"
              strokeWidth={1.9}
              fill={playback.isFavorite ? 'currentColor' : 'none'}
            />
          </Button>
        </div>
      </div>

      {/* 实时频谱律动（直连 IPC 零重渲染，支持点击切换 4 种效果）+ Radix Slider 进度条 */}
      <div className="my-2 space-y-1.5">
        <AudioVisualizer
          isPlaying={playback.isPlaying}
          variant={config?.visualizerStyle ?? DEFAULT_VISUALIZER_STYLE}
          height={38}
          intensity={1.22}
          interactive
          onVariantChange={(next) => {
            // 乐观更新本地状态，点击切换 0ms 瞬时生效
            setConfig((prev) => (prev ? { ...prev, visualizerStyle: next } : prev));
            void window.fnMusic.saveConfig({ visualizerStyle: next });
          }}
        />

        <Slider
          min={0}
          max={duration > 0 ? duration : 100}
          step={0.5}
          value={[Math.min(currentPos, duration > 0 ? duration : 100)]}
          disabled={duration <= 0}
          onValueChange={([v]) => setDraggingPos(v)}
          onValueCommit={([v]) => {
            setDraggingPos(null);
            if (duration > 0) void window.fnMusic.dispatchPlayerCommand('seek', v);
          }}
          trackClassName="h-1"
          thumbClassName="h-2.5 w-2.5"
        />

        <div className="flex justify-between text-[10px] text-white/45 tabular-nums">
          <span>{formatClock(currentPos)}</span>
          <span>{formatClock(duration)}</span>
        </div>
      </div>

      {/* 播放主控制 */}
      <div className="flex items-center justify-center gap-4">
        <Button
          variant="ghost"
          size="icon"
          title="上一首"
          onClick={() => void window.fnMusic.dispatchPlayerCommand('previous')}
        >
          <SkipBack className="h-4 w-4" strokeWidth={1.9} />
        </Button>
        <Button
          variant="primary"
          size="iconLg"
          title={playback.isPlaying ? '暂停' : '播放'}
          onClick={() => void window.fnMusic.dispatchPlayerCommand('toggle')}
        >
          {playback.isPlaying ? (
            <Pause className="h-4 w-4" strokeWidth={2} />
          ) : (
            <Play className="ml-0.5 h-4 w-4" strokeWidth={2} />
          )}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          title="下一首"
          onClick={() => void window.fnMusic.dispatchPlayerCommand('next')}
        >
          <SkipForward className="h-4 w-4" strokeWidth={1.9} />
        </Button>
      </div>

      {/* 快捷状态胶囊 */}
      <div className="mt-2.5 grid grid-cols-3 gap-1.5">
        <Button
          variant={config?.desktopLyricsEnabled ? 'active' : 'glass'}
          size="xs"
          onClick={() =>
            config && void window.fnMusic.setDesktopLyricsVisible(!config.desktopLyricsEnabled)
          }
        >
          <Captions className="h-3 w-3" strokeWidth={1.9} />
          桌面歌词
        </Button>
        <Button
          variant={config?.desktopLyricsLocked ? 'active' : 'glass'}
          size="xs"
          title="锁定后歌词不可拖拽，也不会挡住下方的鼠标点击"
          disabled={!config?.desktopLyricsEnabled}
          onClick={() =>
            config && void window.fnMusic.saveConfig({ desktopLyricsLocked: !config.desktopLyricsLocked })
          }
        >
          <Lock className="h-3 w-3" strokeWidth={1.9} />
          锁定歌词
        </Button>
        <Button
          variant={config?.showTrayLyric ? 'active' : 'glass'}
          size="xs"
          onClick={() =>
            config && void window.fnMusic.saveConfig({ showTrayLyric: !config.showTrayLyric })
          }
        >
          <Radio className="h-3 w-3" strokeWidth={1.9} />
          顶栏歌词
        </Button>
        <Button
          variant={miniVisible ? 'active' : 'glass'}
          size="xs"
          onClick={() => void window.fnMusic.toggleMiniPlayer().then(setMiniVisible)}
        >
          <PictureInPicture2 className="h-3 w-3" strokeWidth={1.9} />
          迷你窗
        </Button>
        <Button
          variant={config?.notchPlayerEnabled ? 'active' : 'glass'}
          size="xs"
          title="在屏幕顶部居中开启刘海灵动岛播放器"
          onClick={() =>
            config &&
            void window.fnMusic.saveConfig({ notchPlayerEnabled: !config.notchPlayerEnabled })
          }
        >
          <PanelTop className="h-3 w-3" strokeWidth={1.9} />
          灵动岛
        </Button>
        <Button
          variant={sleepTimer.mode !== 'off' ? 'active' : 'glass'}
          size="xs"
          className="tabular-nums"
          onClick={handleCycleSleep}
        >
          <Timer className="h-3 w-3" strokeWidth={1.9} />
          {sleepText}
        </Button>
      </div>

      {/* 极简底栏 */}
      <div className="mt-2.5 flex items-center justify-between border-t border-white/[0.08] pt-2">
        <Button variant="ghost" size="xs" onClick={() => void window.fnMusic.showMainWindow()}>
          <AppWindow className="h-3 w-3" strokeWidth={1.9} />
          主窗口
        </Button>
        <Button variant="ghost" size="xs" onClick={() => void window.fnMusic.openSettings()}>
          <Settings className="h-3 w-3" strokeWidth={1.9} />
          偏好设置
        </Button>
        <Button
          variant="ghost"
          size="xs"
          className="text-white/55 hover:text-red-300"
          onClick={() => void window.fnMusic.quitApp()}
        >
          <Power className="h-3 w-3" strokeWidth={1.9} />
          退出
        </Button>
      </div>
    </div>
  );
}
