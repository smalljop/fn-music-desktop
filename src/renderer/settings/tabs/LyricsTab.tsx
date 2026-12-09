import { useEffect, useRef, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import {
  LYRIC_THEME_COLOR_MAP,
  LYRIC_THEME_PRESETS,
  LYRICS_OFFSET_STEP_MS,
  MAX_LYRICS_FONT_SIZE,
  MIN_LYRICS_FONT_SIZE,
} from '../../../shared/constants';
import type { AppConfig, LyricThemeId } from '../../../shared/types';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Slider } from '../../components/ui/Slider';
import { Switch } from '../../components/ui/Switch';
import { cn } from '../../lib/cn';
import { formatOffsetLabel } from '../../lib/hooks';
import { SettingCard, SettingRow } from '../components/SettingRow';

interface LyricsTabProps {
  config: AppConfig;
  patchConfig: (partial: Partial<AppConfig>, toast?: string | null) => Promise<void>;
  showToast: (msg: string, isError?: boolean) => void;
}

export function LyricsTab({ config, patchConfig, showToast }: LyricsTabProps) {
  const [lyricApiInput, setLyricApiInput] = useState(config.onlineLyricApiUrl);
  const [draftFontSize, setDraftFontSize] = useState<number | null>(null);
  const [draftColor, setDraftColor] = useState<string | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingPatchRef = useRef<Partial<AppConfig> | null>(null);
  const patchConfigRef = useRef(patchConfig);
  patchConfigRef.current = patchConfig;

  useEffect(() => {
    setLyricApiInput(config.onlineLyricApiUrl);
  }, [config.onlineLyricApiUrl]);

  // 外部配置刷新且对应字段无待提交防抖载荷时，同步清理本地草稿态
  useEffect(() => {
    if (pendingPatchRef.current?.desktopLyricsFontSize === undefined) {
      setDraftFontSize(null);
    }
  }, [config.desktopLyricsFontSize]);

  useEffect(() => {
    if (pendingPatchRef.current?.desktopLyricsColor === undefined) {
      setDraftColor(null);
    }
  }, [config.desktopLyricsColor, config.desktopLyricsTheme]);

  // 切换标签页或关闭设置窗口时立即冲刷尚未落盘的防抖调参
  useEffect(() => {
    const flushPending = () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      const pending = pendingPatchRef.current;
      if (pending) {
        pendingPatchRef.current = null;
        void patchConfigRef.current(pending, null);
      }
    };
    window.addEventListener('pagehide', flushPending);
    return () => {
      window.removeEventListener('pagehide', flushPending);
      flushPending();
    };
  }, []);

  const scheduleDebouncedPatch = (partial: Partial<AppConfig>) => {
    pendingPatchRef.current = { ...pendingPatchRef.current, ...partial };
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      const pending = pendingPatchRef.current;
      pendingPatchRef.current = null;
      if (pending) {
        void patchConfigRef.current(pending, null);
      }
    }, 100);
  };

  const fontSize = draftFontSize ?? config.desktopLyricsFontSize;
  const persistedColor =
    (config.desktopLyricsColor && /^#[0-9a-f]{6}$/i.test(config.desktopLyricsColor)
      ? config.desktopLyricsColor
      : LYRIC_THEME_COLOR_MAP[config.desktopLyricsTheme]) || '#ffffff';
  const activeColor = draftColor ?? persistedColor;

  const handleSelectTheme = (themeId: LyricThemeId) => {
    if (pendingPatchRef.current) {
      delete pendingPatchRef.current.desktopLyricsColor;
      if (Object.keys(pendingPatchRef.current).length === 0) {
        pendingPatchRef.current = null;
        if (saveTimerRef.current) {
          clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
        }
      }
    }
    setDraftColor(null);
    void patchConfig({ desktopLyricsTheme: themeId, desktopLyricsColor: '' }, '歌词配色已更新');
  };

  const handleCustomColor = (hex: string) => {
    if (!/^#[0-9a-f]{6}$/i.test(hex)) return;
    const normalized = hex.toLowerCase();
    setDraftColor(normalized);
    scheduleDebouncedPatch({ desktopLyricsColor: normalized });
  };

  return (
    <div className="space-y-4">
      <SettingCard title="菜单栏与悬浮歌词">
        <SettingRow label="在顶部菜单栏显示实时歌词" description="在 macOS 菜单栏托盘图标旁滚动展示当前句">
          <Switch
            checked={config.showTrayLyric}
            onCheckedChange={(checked) => void patchConfig({ showTrayLyric: checked })}
          />
        </SettingRow>

        <SettingRow label="开启桌面歌词浮窗" description="置顶透明歌词条，全屏应用上方依然可见">
          <Switch
            checked={config.desktopLyricsEnabled}
            onCheckedChange={(checked) =>
              void window.fnMusic
                .setDesktopLyricsVisible(checked)
                .then(() => showToast(checked ? '已开启桌面歌词' : '已关闭桌面歌词'))
            }
          />
        </SettingRow>

        <SettingRow
          label="锁定桌面歌词"
          description="锁定后歌词不可拖拽、不挡下方鼠标点击，可在菜单栏或此处解锁"
          disabled={!config.desktopLyricsEnabled}
        >
          <Switch
            checked={config.desktopLyricsLocked}
            onCheckedChange={(checked) =>
              void patchConfig(
                { desktopLyricsLocked: checked },
                checked ? '已锁定桌面歌词' : '已解锁桌面歌词',
              )
            }
          />
        </SettingRow>

        <SettingRow
          label="无内嵌歌词时自动在线兜底"
          description="NAS 无歌词时按「自定义源 → 网易云 → LrcApi → LRCLIB」自动级联匹配同步 LRC"
        >
          <Switch
            checked={config.onlineLyricFallback}
            onCheckedChange={(checked) => void patchConfig({ onlineLyricFallback: checked })}
          />
        </SettingRow>

        <SettingRow
          label="自定义 LrcApi 歌词源（可选）"
          description="支持填写 NAS 自建 HisAtri/LrcApi 地址；留空则使用内置多源级联"
          disabled={!config.onlineLyricFallback}
        >
          <div className="flex w-64 items-center gap-1.5">
            <Input
              value={lyricApiInput}
              disabled={!config.onlineLyricFallback}
              placeholder="http://192.168.1.100:28883/lyrics"
              onChange={(e) => setLyricApiInput(e.target.value)}
              onBlur={() => {
                const trimmed = lyricApiInput.trim();
                if (trimmed !== config.onlineLyricApiUrl) {
                  void patchConfig({ onlineLyricApiUrl: trimmed }, trimmed ? '自定义歌词源已保存' : '已恢复内置多源');
                }
              }}
              className="h-7 text-xs"
            />
          </div>
        </SettingRow>
      </SettingCard>

      <SettingCard title="字号、时间轴与配色">
        <SettingRow label="桌面歌词字号" description="实时调节字号并自动适配窗口高度">
          <div className="flex w-44 items-center gap-3">
            <Slider
              min={MIN_LYRICS_FONT_SIZE}
              max={MAX_LYRICS_FONT_SIZE}
              step={1}
              value={[fontSize]}
              onValueChange={([size]) => {
                setDraftFontSize(size);
                scheduleDebouncedPatch({ desktopLyricsFontSize: size });
              }}
            />
            <span className="w-11 text-right text-xs text-white/75 tabular-nums">
              {fontSize} px
            </span>
          </div>
        </SettingRow>

        <SettingRow label="歌词时间偏移微调" description="解决个别歌曲歌词略快或略慢">
          <div className="flex items-center gap-1">
            <Button
              variant="glass"
              size="iconSm"
              title="延后 0.5s"
              onClick={() =>
                void patchConfig(
                  { desktopLyricsOffsetMs: (config.desktopLyricsOffsetMs || 0) - LYRICS_OFFSET_STEP_MS },
                  '歌词已延后 0.5s',
                )
              }
            >
              <Minus className="h-3 w-3" strokeWidth={1.9} />
            </Button>
            <Button
              variant={config.desktopLyricsOffsetMs !== 0 ? 'active' : 'glass'}
              size="xs"
              className="min-w-[46px] tabular-nums"
              onClick={() =>
                void patchConfig({ desktopLyricsOffsetMs: 0 }, '歌词偏移已归零')
              }
            >
              {formatOffsetLabel(config.desktopLyricsOffsetMs || 0)}
            </Button>
            <Button
              variant="glass"
              size="iconSm"
              title="提前 0.5s"
              onClick={() =>
                void patchConfig(
                  { desktopLyricsOffsetMs: (config.desktopLyricsOffsetMs || 0) + LYRICS_OFFSET_STEP_MS },
                  '歌词已提前 0.5s',
                )
              }
            >
              <Plus className="h-3 w-3" strokeWidth={1.9} />
            </Button>
          </div>
        </SettingRow>

        <SettingRow label="歌词配色方案" description="支持 6 种预设配色及任意自定义颜色">
          <div className="flex items-center gap-2">
            {LYRIC_THEME_PRESETS.map((preset) => {
              const isActive = activeColor.toLowerCase() === preset.color.toLowerCase();
              return (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.label}
                  onClick={() => handleSelectTheme(preset.id)}
                  className={cn(
                    'h-5 w-5 rounded-full border transition-transform hover:scale-110 cursor-pointer',
                    isActive ? 'scale-110 border-white ring-2 ring-brand' : 'border-white/30',
                  )}
                  style={{ backgroundColor: preset.color }}
                />
              );
            })}
            <label
              title="自定义歌词颜色"
              className="relative flex h-5 w-5 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-white/35 bg-[conic-gradient(#ff3b5c,#ffe394,#7ef0b8,#9be8ff,#c9a8ff,#ff3b5c)] transition-transform hover:scale-110"
            >
              <input
                type="color"
                value={activeColor}
                onChange={(e) => handleCustomColor(e.target.value)}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </label>
          </div>
        </SettingRow>
      </SettingCard>
    </div>
  );
}
