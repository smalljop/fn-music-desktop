import { useState } from 'react';
import { Disc3, Maximize2, Music2, Pause, Play, Share2, SkipBack, SkipForward, X } from 'lucide-react';
import { DEFAULT_VISUALIZER_STYLE } from '../../shared/visualizer';
import { Button } from '../components/ui/Button';
import { Slider } from '../components/ui/Slider';
import { AudioVisualizer } from '../components/visualizer';
import { useAppConfig, usePlaybackState } from '../lib/hooks';
import { VinylSkinView } from './VinylSkinView';

export function MiniApp() {
  const { config, setConfig } = useAppConfig();
  const playback = usePlaybackState();
  const [draggingPos, setDraggingPos] = useState<number | null>(null);

  const duration = Number.isFinite(playback.duration) && playback.duration > 0 ? playback.duration : 0;
  const position =
    draggingPos !== null
      ? draggingPos
      : Number.isFinite(playback.position) && playback.position >= 0
        ? playback.position
        : 0;

  const toggleSkin = () => {
    const nextSkin = config?.miniPlayerSkin === 'vinyl' ? 'card' : 'vinyl';
    setConfig((prev) => (prev ? { ...prev, miniPlayerSkin: nextSkin } : prev));
    void window.fnMusic.saveConfig({ miniPlayerSkin: nextSkin });
  };

  const openPoster = () => {
    void window.fnMusic.openLyricPoster();
  };

  if (config?.miniPlayerSkin === 'vinyl') {
    return (
      <VinylSkinView
        playback={playback}
        position={position}
        duration={duration}
        onDragPosition={setDraggingPos}
        onCommitPosition={(v) => {
          setDraggingPos(null);
          if (duration > 0) void window.fnMusic.dispatchPlayerCommand('seek', v);
        }}
        onSwitchSkin={toggleSkin}
        onOpenPoster={openPoster}
      />
    );
  }

  return (
    <div className="app-drag relative flex h-full w-full flex-col justify-between overflow-hidden rounded-2xl border border-white/[0.15] bg-gradient-to-b from-[#1e1b2d]/96 to-[#141220]/96 px-3 py-2.5 text-white ring-1 ring-inset ring-white/[0.05]">
      {/* 底部极淡频谱律动背景（直连 IPC 零父组件重渲染） */}
      <AudioVisualizer
        isPlaying={playback.isPlaying}
        variant={config?.visualizerStyle ?? DEFAULT_VISUALIZER_STYLE}
        height={36}
        intensity={1.12}
        className="pointer-events-none absolute inset-x-3 bottom-1.5 opacity-35"
      />

      {/* 主行：封面 + 信息 + 播控 */}
      <div className="relative z-10 flex items-center gap-2.5">
        <button
          type="button"
          onClick={() => void window.fnMusic.showMainWindow()}
          title="打开主窗口"
          className="app-no-drag h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-white/[0.12] bg-white/[0.06] cursor-pointer transition-transform hover:scale-[1.04]"
        >
          {playback.artworkUrl ? (
            <img src={playback.artworkUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-brand/30 to-[#2b263d]">
              <Music2 className="h-5 w-5 text-white/65" strokeWidth={1.9} />
            </div>
          )}
        </button>

        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold leading-tight text-white/95">
            {playback.title || '飞牛音乐'}
          </div>
          <div className="mt-0.5 truncate text-[11px] text-white/60">
            {playback.currentLyric ||
              playback.artist ||
              (playback.title ? playback.album || '未知歌手' : '等待播放...')}
          </div>
        </div>

        <div className="app-no-drag flex items-center gap-0.5">
          <Button
            variant="ghost"
            size="iconSm"
            title="上一首"
            onClick={() => void window.fnMusic.dispatchPlayerCommand('previous')}
          >
            <SkipBack className="h-3.5 w-3.5" strokeWidth={1.9} />
          </Button>
          <Button
            variant="primary"
            size="icon"
            title={playback.isPlaying ? '暂停' : '播放'}
            onClick={() => void window.fnMusic.dispatchPlayerCommand('toggle')}
          >
            {playback.isPlaying ? (
              <Pause className="h-3.5 w-3.5" strokeWidth={2} />
            ) : (
              <Play className="ml-0.5 h-3.5 w-3.5" strokeWidth={2} />
            )}
          </Button>
          <Button
            variant="ghost"
            size="iconSm"
            title="下一首"
            onClick={() => void window.fnMusic.dispatchPlayerCommand('next')}
          >
            <SkipForward className="h-3.5 w-3.5" strokeWidth={1.9} />
          </Button>
          <Button
            variant="ghost"
            size="iconSm"
            title="生成歌词分享海报"
            onClick={openPoster}
          >
            <Share2 className="h-3 w-3" strokeWidth={1.9} />
          </Button>
          <Button
            variant="ghost"
            size="iconSm"
            title="切换为黑胶唱机皮肤"
            onClick={toggleSkin}
          >
            <Disc3 className="h-3 w-3" strokeWidth={1.9} />
          </Button>
          <Button
            variant="ghost"
            size="iconSm"
            title="还原主窗口"
            onClick={() => {
              void window.fnMusic.showMainWindow();
              void window.fnMusic.setMiniPlayerVisible(false);
            }}
          >
            <Maximize2 className="h-3 w-3" strokeWidth={1.9} />
          </Button>
          <Button
            variant="ghost"
            size="iconSm"
            title="关闭迷你窗"
            onClick={() => void window.fnMusic.setMiniPlayerVisible(false)}
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.9} />
          </Button>
        </div>
      </div>

      {/* 底部进度条 */}
      <div className="app-no-drag relative z-10 mt-1.5">
        <Slider
          min={0}
          max={duration > 0 ? duration : 100}
          step={0.5}
          value={[Math.min(position, duration > 0 ? duration : 100)]}
          disabled={duration <= 0}
          onValueChange={([v]) => setDraggingPos(v)}
          onValueCommit={([v]) => {
            setDraggingPos(null);
            if (duration > 0) void window.fnMusic.dispatchPlayerCommand('seek', v);
          }}
          className="h-2.5"
          trackClassName="h-1"
          thumbClassName="h-2.5 w-2.5"
        />
      </div>
    </div>
  );
}
