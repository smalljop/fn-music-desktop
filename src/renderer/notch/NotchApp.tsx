import { useEffect, useRef, useState } from 'react';
import { Heart, Music2, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { DEFAULT_VISUALIZER_STYLE } from '../../shared/visualizer';
import { Button } from '../components/ui/Button';
import { Slider } from '../components/ui/Slider';
import { AudioVisualizer } from '../components/visualizer';
import { cn } from '../lib/cn';
import { formatClock, useAppConfig, usePlaybackState } from '../lib/hooks';

/**
 * 刘海屏灵动岛组件：
 * - 收起态：纯黑顶贴胶囊（276x34），中间避让 MacBook 物理刘海，左右两翼展示微缩封面与声波指示
 * - 展开态：鼠标移入丝滑展开（396x138），展示封面、实时歌词、频谱、进度条与完整播控
 */
export function NotchApp() {
  const { config } = useAppConfig();
  const playback = usePlaybackState();
  const [expanded, setExpanded] = useState(false);
  const [draggingPos, setDraggingPos] = useState<number | null>(null);
  const collapseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (collapseTimerRef.current) {
        clearTimeout(collapseTimerRef.current);
      }
    };
  }, []);

  const handleMouseEnter = () => {
    if (collapseTimerRef.current) {
      clearTimeout(collapseTimerRef.current);
      collapseTimerRef.current = null;
    }
    if (!expanded) {
      setExpanded(true);
      window.fnMusic.setNotchHover(true);
    }
  };

  const handleMouseLeave = () => {
    if (collapseTimerRef.current) clearTimeout(collapseTimerRef.current);
    collapseTimerRef.current = setTimeout(() => {
      collapseTimerRef.current = null;
      setExpanded(false);
      setDraggingPos(null);
      window.fnMusic.setNotchHover(false);
    }, 160);
  };

  const duration = Number.isFinite(playback.duration) && playback.duration > 0 ? playback.duration : 0;
  const position =
    draggingPos !== null
      ? draggingPos
      : Number.isFinite(playback.position) && playback.position >= 0
        ? playback.position
        : 0;

  return (
    <div className="flex h-full w-full items-start justify-center bg-transparent">
      <div
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        className={cn(
          'relative overflow-hidden border-x border-b border-white/[0.14] bg-[#050508] text-white transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
          expanded
            ? 'h-[138px] w-[396px] rounded-b-[26px] px-4 pt-3 pb-2.5 shadow-[0_14px_34px_rgba(0,0,0,0.62)]'
            : 'h-[34px] w-[276px] rounded-b-[18px] px-2.5 shadow-[0_4px_14px_rgba(0,0,0,0.45)] cursor-pointer',
        )}
      >
        {!expanded ? (
          /* 收起态：中间预留刘海宽度，左右两翼对称露出封面与动态律动条 */
          <div className="flex h-full w-full items-center justify-between">
            <div className="h-5 w-5 shrink-0 overflow-hidden rounded-md border border-white/[0.15] bg-white/[0.08]">
              {playback.artworkUrl ? (
                <img src={playback.artworkUrl} alt="" className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-brand/25">
                  <Music2 className="h-3 w-3 text-white/75" strokeWidth={1.9} />
                </div>
              )}
            </div>

            <div className="flex items-center gap-[3px] pr-0.5">
              {[0, 1, 2, 3].map((idx) => (
                <span
                  key={idx}
                  className={cn(
                    'w-[2.5px] rounded-full bg-brand transition-all duration-300',
                    playback.isPlaying ? 'animate-pulse' : 'h-1.5 opacity-45',
                  )}
                  style={
                    playback.isPlaying
                      ? {
                          height: idx % 2 === 0 ? '13px' : '8px',
                          animationDelay: `${idx * 140}ms`,
                        }
                      : undefined
                  }
                />
              ))}
            </div>
          </div>
        ) : (
          /* 展开态：完整灵动岛播控与频谱 */
          <div className="flex h-full flex-col justify-between">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => void window.fnMusic.showMainWindow()}
                title="打开主窗口"
                className="h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-white/[0.14] bg-white/[0.06] cursor-pointer transition-transform hover:scale-[1.04]"
              >
                {playback.artworkUrl ? (
                  <img src={playback.artworkUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-brand/30 to-[#252036]">
                    <Music2 className="h-5 w-5 text-white/65" strokeWidth={1.9} />
                  </div>
                )}
              </button>

              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-semibold leading-tight text-white/95">
                  {playback.title || '飞牛音乐'}
                </div>
                <div className="mt-0.5 truncate text-[11px] text-brand-hover">
                  {playback.currentLyric ||
                    playback.artist ||
                    (playback.title ? playback.album || '未知歌手' : '悬停灵动岛随时控歌')}
                </div>
              </div>

              <div className="w-20 shrink-0">
                <AudioVisualizer
                  isPlaying={playback.isPlaying}
                  variant={config?.visualizerStyle ?? DEFAULT_VISUALIZER_STYLE}
                  height={24}
                  intensity={1.15}
                />
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className="w-8 text-[10px] text-white/45 tabular-nums">
                {formatClock(position)}
              </span>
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
                className="flex-1"
                trackClassName="h-1"
                thumbClassName="h-2.5 w-2.5"
              />
              <span className="w-8 text-right text-[10px] text-white/45 tabular-nums">
                {formatClock(duration)}
              </span>
            </div>

            <div className="flex items-center justify-between px-1">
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

              <div className="flex items-center gap-3">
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
          </div>
        )}
      </div>
    </div>
  );
}
