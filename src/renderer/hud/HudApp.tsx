import { Disc3, Music2 } from 'lucide-react';
import { usePlaybackState, useSyncTheme } from '../lib/hooks';

/**
 * 后台切歌轻提示胶囊（纯鼠标穿透，右上角展示当前曲目封面、歌名与歌手）
 */
export function HudApp() {
  useSyncTheme();
  const playback = usePlaybackState();

  return (
    <div className="pointer-events-none flex h-full w-full items-center px-1.5 py-1">
      <div className="flex h-full w-full items-center gap-3 overflow-hidden rounded-2xl border border-white/[0.16] bg-gradient-to-r from-[#1a1726]/94 to-[#12101c]/94 px-3 py-2 text-white shadow-[0_10px_28px_rgba(0,0,0,0.45)] backdrop-blur-2xl ring-1 ring-inset ring-white/[0.06]">
        <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-white/[0.14] bg-white/[0.06]">
          {playback.artworkUrl ? (
            <img src={playback.artworkUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-brand/30 to-[#2b263d]">
              <Music2 className="h-5 w-5 text-white/65" strokeWidth={1.9} />
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[10px] font-medium tracking-wide text-brand-hover">
            <Disc3 className="h-3 w-3 animate-spin" style={{ animationDuration: '4s' }} strokeWidth={1.9} />
            <span>正在播放</span>
          </div>
          <div className="mt-0.5 truncate text-[13px] font-semibold leading-tight text-white/95">
            {playback.title || '飞牛音乐'}
          </div>
          <div className="mt-0.5 truncate text-[11px] text-white/60">
            {playback.artist || playback.album || '未知歌手'}
          </div>
        </div>
      </div>
    </div>
  );
}
