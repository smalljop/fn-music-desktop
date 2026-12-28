import {
  Disc3,
  Heart,
  Maximize2,
  Music2,
  Pause,
  Play,
  Share2,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react';
import type { PlaybackState } from '../../shared/types';
import { Button } from '../components/ui/Button';
import { Slider } from '../components/ui/Slider';
import { cn } from '../lib/cn';

interface VinylSkinViewProps {
  playback: PlaybackState;
  position: number;
  duration: number;
  onDragPosition: (val: number) => void;
  onCommitPosition: (val: number) => void;
  onSwitchSkin: () => void;
  onOpenPoster: () => void;
}

/**
 * 迷你播放器复古黑胶唱机皮肤：
 * - 拟真黑胶纹路圆盘（播放时匀速旋转，暂停时平滑原地停驻）+ 金属几何唱臂搭盘动画
 */
export function VinylSkinView({
  playback,
  position,
  duration,
  onDragPosition,
  onCommitPosition,
  onSwitchSkin,
  onOpenPoster,
}: VinylSkinViewProps) {
  return (
    <div className="app-drag relative flex h-full w-full items-center gap-3 overflow-hidden rounded-2xl border border-white/[0.15] bg-gradient-to-br from-[#211d31]/96 via-[#171424]/96 to-[#100e1a]/96 px-3.5 py-2.5 text-white ring-1 ring-inset ring-white/[0.06]">
      {/* 背景柔和品牌光晕 */}
      <div className="pointer-events-none absolute -top-8 -left-8 h-28 w-28 rounded-full bg-brand/18 blur-2xl" />

      {/* 左侧黑胶唱盘与唱臂 */}
      <div className="relative flex h-[96px] w-[96px] shrink-0 items-center justify-center">
        <button
          type="button"
          onClick={() => void window.fnMusic.showMainWindow()}
          title="打开主窗口"
          style={{
            animationDuration: '9s',
            animationPlayState: playback.isPlaying ? 'running' : 'paused',
          }}
          className="app-no-drag relative flex h-[88px] w-[88px] animate-spin items-center justify-center rounded-full border border-white/[0.18] bg-[repeating-radial-gradient(circle_at_center,#121118_0px,#121118_3px,#22202d_4px,#121118_5px)] shadow-[0_8px_20px_rgba(0,0,0,0.55)] cursor-pointer"
        >
          {/* 唱片高光反射层 */}
          <div className="pointer-events-none absolute inset-0 rounded-full bg-[conic-gradient(from_35deg,transparent_0deg,rgba(255,255,255,0.11)_40deg,transparent_85deg,transparent_180deg,rgba(255,255,255,0.09)_225deg,transparent_265deg)]" />

          {/* 中心专辑封面圆标 */}
          <div className="relative h-11 w-11 overflow-hidden rounded-full border border-white/25 bg-[#241f35]">
            {playback.artworkUrl ? (
              <img src={playback.artworkUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-brand/30">
                <Music2 className="h-4 w-4 text-white/75" strokeWidth={1.9} />
              </div>
            )}
            {/* 中心轴孔 */}
            <div className="absolute top-1/2 left-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-black/50 bg-[#12101b]" />
          </div>
        </button>

        {/* 金属唱臂（纯 CSS 几何渲染，随播放状态落下搭盘或抬起归位） */}
        <div
          className={cn(
            'pointer-events-none absolute top-0.5 right-0.5 z-20 origin-top-right transition-transform duration-500 ease-out',
            playback.isPlaying ? 'rotate-[20deg]' : '-rotate-[6deg]',
          )}
        >
          <div className="h-3 w-3 rounded-full border border-white/35 bg-gradient-to-b from-zinc-200 to-zinc-500 shadow" />
          <div className="ml-[5px] h-11 w-[2px] rounded-full bg-gradient-to-b from-zinc-200 via-zinc-300 to-zinc-400 shadow-sm" />
          <div className="ml-[3px] -mt-0.5 h-2.5 w-1.5 rotate-12 rounded-[2px] bg-brand shadow" />
        </div>
      </div>

      {/* 右侧曲目信息、播控与进度条 */}
      <div className="relative z-10 flex h-full min-w-0 flex-1 flex-col justify-between py-0.5">
        <div className="flex items-start justify-between gap-1">
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-semibold leading-tight text-white/95">
              {playback.title || '飞牛音乐'}
            </div>
            <div className="mt-0.5 truncate text-[11px] text-brand-hover">
              {playback.currentLyric ||
                playback.artist ||
                (playback.title ? playback.album || '未知歌手' : '黑胶唱机就绪')}
            </div>
          </div>

          <div className="app-no-drag flex shrink-0 items-center">
            <Button variant="ghost" size="iconSm" title="生成歌词分享海报" onClick={onOpenPoster}>
              <Share2 className="h-3 w-3" strokeWidth={1.9} />
            </Button>
            <Button variant="ghost" size="iconSm" title="切换为经典卡片皮肤" onClick={onSwitchSkin}>
              <Disc3 className="h-3 w-3 text-brand-hover" strokeWidth={1.9} />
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

        <div className="app-no-drag flex items-center justify-between pr-1">
          <Button
            variant="ghost"
            size="iconSm"
            title="收藏 / 取消收藏"
            onClick={() => void window.fnMusic.dispatchPlayerCommand('favorite')}
            className={cn(playback.isFavorite && 'text-brand hover:text-brand-hover')}
          >
            <Heart
              className="h-3.5 w-3.5"
              strokeWidth={1.9}
              fill={playback.isFavorite ? 'currentColor' : 'none'}
            />
          </Button>

          <div className="flex items-center gap-1.5">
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
          </div>

          <div className="w-6" />
        </div>

        <div className="app-no-drag">
          <Slider
            min={0}
            max={duration > 0 ? duration : 100}
            step={0.5}
            value={[Math.min(position, duration > 0 ? duration : 100)]}
            disabled={duration <= 0}
            onValueChange={([v]) => onDragPosition(v)}
            onValueCommit={([v]) => onCommitPosition(v)}
            className="h-2.5"
            trackClassName="h-1"
            thumbClassName="h-2.5 w-2.5"
          />
        </div>
      </div>
    </div>
  );
}
