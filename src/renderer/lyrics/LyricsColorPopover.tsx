import { Palette } from 'lucide-react';
import { LYRIC_THEME_PRESETS } from '../../shared/constants';
import type { LyricThemeId } from '../../shared/types';
import { Button } from '../components/ui/Button';
import { Popover, PopoverContent, PopoverTrigger } from '../components/ui/Popover';
import { cn } from '../lib/cn';

interface LyricsColorPopoverProps {
  open: boolean;
  activeColor: string;
  onOpenChange: (open: boolean) => void;
  onSelectPreset: (themeId: LyricThemeId) => void;
  onSelectCustomColor: (hex: string) => void;
}

export function LyricsColorPopover({
  open,
  activeColor,
  onOpenChange,
  onSelectPreset,
  onSelectCustomColor,
}: LyricsColorPopoverProps) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button variant={open ? 'active' : 'ghost'} size="iconSm" title="歌词配色">
          <Palette className="h-3.5 w-3.5" strokeWidth={1.9} />
        </Button>
      </PopoverTrigger>
      <PopoverContent side="bottom" align="center" className="w-auto p-2">
        <div className="flex items-center gap-1.5">
          {LYRIC_THEME_PRESETS.map((preset) => {
            const isActive = activeColor.toLowerCase() === preset.color.toLowerCase();
            return (
              <button
                key={preset.id}
                type="button"
                title={preset.label}
                onClick={() => onSelectPreset(preset.id)}
                className={cn(
                  'h-5 w-5 cursor-pointer rounded-full border transition-transform hover:scale-110',
                  isActive ? 'scale-110 border-white ring-2 ring-brand' : 'border-white/30',
                )}
                style={{ backgroundColor: preset.color }}
              />
            );
          })}
          <label
            title="自定义颜色"
            className="relative flex h-5 w-5 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-white/35 bg-[conic-gradient(#ff3b5c,#ffe394,#7ef0b8,#9be8ff,#c9a8ff,#ff3b5c)] transition-transform hover:scale-110"
          >
            <input
              type="color"
              value={activeColor}
              onChange={(e) => onSelectCustomColor(e.target.value)}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
          </label>
        </div>
      </PopoverContent>
    </Popover>
  );
}
