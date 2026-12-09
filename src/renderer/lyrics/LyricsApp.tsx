import { useEffect, useRef, useState } from 'react';
import {
  GripHorizontal,
  Lock,
  Minus,
  Pause,
  Play,
  Plus,
  SkipBack,
  SkipForward,
  Unlock,
  X,
} from 'lucide-react';
import { LYRIC_THEME_COLOR_MAP, LYRICS_OFFSET_STEP_MS } from '../../shared/constants';
import { hexToRgbTuple } from '../../shared/theme';
import type { LyricThemeId } from '../../shared/types';
import { Button } from '../components/ui/Button';
import { cn } from '../lib/cn';
import { formatOffsetLabel, useAppConfig, usePlaybackState } from '../lib/hooks';
import { LyricsColorPopover } from './LyricsColorPopover';

function hexToRgba(hex: string, alpha: number): string {
  return `rgba(${hexToRgbTuple(hex)}, ${alpha})`;
}

export function LyricsApp() {
  const { config } = useAppConfig();
  const playback = usePlaybackState();
  const [hovered, setHovered] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [previewColor, setPreviewColor] = useState<string | null>(null);
  const colorSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingColorRef = useRef<string | null>(null);

  const locked = Boolean(config?.desktopLyricsLocked);
  const fontSize = config?.desktopLyricsFontSize ?? 24;
  const offsetMs = config?.desktopLyricsOffsetMs ?? 0;
  const persistedColor =
    (config?.desktopLyricsColor && /^#[0-9a-f]{6}$/i.test(config.desktopLyricsColor)
      ? config.desktopLyricsColor
      : LYRIC_THEME_COLOR_MAP[config?.desktopLyricsTheme ?? 'theme-white']) || '#ffffff';
  const activeColor = previewColor || persistedColor;

  useEffect(() => {
    // 若仍有更新的颜色正在防抖保存，暂不清零 previewColor，避免拖动取色器时回跳闪烁
    if (!colorSaveTimerRef.current) {
      setPreviewColor(null);
    }
  }, [persistedColor]);

  useEffect(() => {
    const flushPendingColor = () => {
      if (colorSaveTimerRef.current) {
        clearTimeout(colorSaveTimerRef.current);
        colorSaveTimerRef.current = null;
      }
      if (pendingColorRef.current) {
        const pending = pendingColorRef.current;
        pendingColorRef.current = null;
        void window.fnMusic.saveConfig({ desktopLyricsColor: pending });
      }
    };
    window.addEventListener('pagehide', flushPendingColor);
    return () => {
      window.removeEventListener('pagehide', flushPendingColor);
      flushPendingColor();
    };
  }, []);

  useEffect(() => {
    if (locked) {
      setHovered(false);
      setPaletteOpen(false);
    }
  }, [locked]);

  useEffect(() => {
    const onEnter = () => {
      if (!locked) setHovered(true);
    };
    const onLeave = () => {
      // showChrome 已包含 paletteOpen，此处无条件复位 hovered，避免弹窗在窗外关闭后工具栏永久卡住
      setHovered(false);
    };
    const onBlur = () => {
      // 点击其他应用或主窗口时 Radix Popover 收不到跨窗口 pointerdown，需主动收起色板；
      // 但打开 macOS 系统取色器时焦点停留在 input[type="color"] 上，此时不误关
      const active = document.activeElement;
      if (active instanceof HTMLInputElement && active.type === 'color') return;
      setHovered(false);
      setPaletteOpen(false);
    };
    document.addEventListener('mouseenter', onEnter);
    document.addEventListener('mouseleave', onLeave);
    window.addEventListener('blur', onBlur);
    return () => {
      document.removeEventListener('mouseenter', onEnter);
      document.removeEventListener('mouseleave', onLeave);
      window.removeEventListener('blur', onBlur);
    };
  }, [locked]);

  const showChrome = !locked && (hovered || paletteOpen);
  const primaryText = playback.currentLyric || playback.title || '飞牛音乐 · 等待播放';
  const secondaryText = playback.currentLyric
    ? playback.translatedLyric || playback.nextLyric || ''
    : playback.title
      ? playback.nextLyric || playback.artist || playback.album || ''
      : '';

  const handleSelectPreset = (themeId: LyricThemeId) => {
    if (colorSaveTimerRef.current) {
      clearTimeout(colorSaveTimerRef.current);
      colorSaveTimerRef.current = null;
    }
    pendingColorRef.current = null;
    setPreviewColor(null);
    void window.fnMusic.saveConfig({ desktopLyricsTheme: themeId, desktopLyricsColor: '' });
    setPaletteOpen(false);
  };

  const handleCustomColor = (hex: string) => {
    if (!/^#[0-9a-f]{6}$/i.test(hex)) return;
    const normalized = hex.toLowerCase();
    setPreviewColor(normalized);
    pendingColorRef.current = normalized;
    if (colorSaveTimerRef.current) clearTimeout(colorSaveTimerRef.current);
    colorSaveTimerRef.current = setTimeout(() => {
      colorSaveTimerRef.current = null;
      pendingColorRef.current = null;
      void window.fnMusic.saveConfig({ desktopLyricsColor: normalized });
    }, 120);
  };

  return (
    <div
      className={cn(
        'flex h-full w-full flex-col items-center justify-center rounded-2xl px-4 py-2 transition-all duration-200',
        showChrome
          ? 'border border-white/[0.14] bg-[#14121d]/72 shadow-[0_10px_32px_rgba(0,0,0,0.45)] backdrop-blur-xl'
          : 'border border-transparent bg-transparent',
      )}
    >
      {/* 悬停工具栏（平时完全隐藏，不占视线且不挂载多余 backdrop-filter 合成层） */}
      <div
        className={cn(
          'mb-1.5 flex items-center gap-0.5 rounded-full border border-white/[0.12] bg-black/55 px-2 py-1 transition-opacity duration-150',
          showChrome ? 'opacity-100 backdrop-blur-md' : 'pointer-events-none opacity-0',
        )}
      >
        <span
          className="app-drag flex h-6 w-6 cursor-grab items-center justify-center text-white/55 hover:text-white/90"
          title="拖拽移动歌词窗口"
        >
          <GripHorizontal className="h-3.5 w-3.5" strokeWidth={1.9} />
        </span>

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
            variant="ghost"
            size="iconSm"
            title={playback.isPlaying ? '暂停' : '播放'}
            onClick={() => void window.fnMusic.dispatchPlayerCommand('toggle')}
          >
            {playback.isPlaying ? (
              <Pause className="h-3.5 w-3.5" strokeWidth={1.9} />
            ) : (
              <Play className="h-3.5 w-3.5" strokeWidth={1.9} />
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

          <span className="mx-1 h-3.5 w-px bg-white/15" />

          <Button
            variant="ghost"
            size="xs"
            title="减小字号"
            onClick={() => void window.fnMusic.saveConfig({ desktopLyricsFontSize: fontSize - 2 })}
          >
            A-
          </Button>
          <Button
            variant="ghost"
            size="xs"
            title="增大字号"
            onClick={() => void window.fnMusic.saveConfig({ desktopLyricsFontSize: fontSize + 2 })}
          >
            A+
          </Button>

          <span className="mx-1 h-3.5 w-px bg-white/15" />

          <Button
            variant="ghost"
            size="iconSm"
            title="歌词延后 0.5s"
            onClick={() =>
              void window.fnMusic.saveConfig({ desktopLyricsOffsetMs: offsetMs - LYRICS_OFFSET_STEP_MS })
            }
          >
            <Minus className="h-3 w-3" strokeWidth={1.9} />
          </Button>
          <Button
            variant={offsetMs !== 0 ? 'active' : 'ghost'}
            size="xs"
            className="min-w-[36px] tabular-nums"
            title="点击归零时间偏移"
            onClick={() => void window.fnMusic.saveConfig({ desktopLyricsOffsetMs: 0 })}
          >
            {formatOffsetLabel(offsetMs)}
          </Button>
          <Button
            variant="ghost"
            size="iconSm"
            title="歌词提前 0.5s"
            onClick={() =>
              void window.fnMusic.saveConfig({ desktopLyricsOffsetMs: offsetMs + LYRICS_OFFSET_STEP_MS })
            }
          >
            <Plus className="h-3 w-3" strokeWidth={1.9} />
          </Button>

          <span className="mx-1 h-3.5 w-px bg-white/15" />

          <LyricsColorPopover
            open={paletteOpen}
            activeColor={activeColor}
            onOpenChange={setPaletteOpen}
            onSelectPreset={handleSelectPreset}
            onSelectCustomColor={handleCustomColor}
          />

          <Button
            variant="ghost"
            size="iconSm"
            title={locked ? '已锁定歌词' : '锁定歌词位置（不挡鼠标点击）'}
            onClick={() => void window.fnMusic.saveConfig({ desktopLyricsLocked: true })}
          >
            {locked ? (
              <Lock className="h-3.5 w-3.5" strokeWidth={1.9} />
            ) : (
              <Unlock className="h-3.5 w-3.5" strokeWidth={1.9} />
            )}
          </Button>

          <Button
            variant="ghost"
            size="iconSm"
            title="关闭桌面歌词"
            onClick={() => void window.fnMusic.setDesktopLyricsVisible(false)}
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.9} />
          </Button>
        </div>
      </div>

      {/* 歌词主体（悬停未锁定时整个歌词区域均可直接按住拖拽，外层留白边保证 mouseenter/mouseleave 灵敏） */}
      <div
        className={cn(
          'flex w-full flex-1 flex-col items-center justify-center text-center',
          showChrome && 'app-drag cursor-grab',
        )}
      >
        <div
          className="w-full truncate font-semibold leading-[1.35] tracking-tight transition-colors"
          style={{
            fontSize: `${fontSize}px`,
            color: activeColor,
            textShadow: '0 2px 10px rgba(0,0,0,0.88), 0 0 2px rgba(0,0,0,0.95)',
          }}
        >
          {primaryText}
        </div>
        {secondaryText && (
          <div
            className="mt-0.5 w-full truncate font-medium leading-[1.35]"
            style={{
              fontSize: `${Math.max(12, Math.round(fontSize * 0.62))}px`,
              color: hexToRgba(activeColor, 0.82),
              textShadow: '0 1px 8px rgba(0,0,0,0.85)',
            }}
          >
            {secondaryText}
          </div>
        )}
      </div>
    </div>
  );
}
