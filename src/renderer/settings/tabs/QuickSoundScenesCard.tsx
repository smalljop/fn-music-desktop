import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  Disc3,
  Globe,
  Headphones,
  Mic,
  MicVocal,
  Moon,
  Sparkles,
  Speaker,
  type LucideIcon,
} from 'lucide-react';
import {
  QUICK_SOUND_SCENES,
  REVERB_ROOMS,
  applyQuickSoundScene,
  type AudioEffectsConfig,
  type QuickSoundSceneIconKey,
  type ReverbRoomId,
} from '../../../shared/audioEffects';
import { Button } from '../../components/ui/Button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/Select';
import { Slider } from '../../components/ui/Slider';
import { Switch } from '../../components/ui/Switch';
import { cn } from '../../lib/cn';
import { SettingCard, SettingRow } from '../components/SettingRow';

interface QuickSoundScenesCardProps {
  effects: AudioEffectsConfig;
  onUpdateEffects: (next: AudioEffectsConfig, toast?: string, debounced?: boolean) => void;
}

const SCENE_ICON_MAP: Record<QuickSoundSceneIconKey, LucideIcon> = {
  livehouse: AudioLines,
  subwoofer: Speaker,
  vinyl: Disc3,
  surround3d: Globe,
  whisperVocal: Mic,
  karaoke: MicVocal,
  nightRadio: Moon,
  crystalHifi: Sparkles,
};

export function QuickSoundScenesCard({ effects, onUpdateEffects }: QuickSoundScenesCardProps) {
  const [holdingAb, setHoldingAb] = useState(false);
  const holdingAbRef = useRef(false);

  const releaseAb = useCallback(() => {
    if (!holdingAbRef.current) return;
    holdingAbRef.current = false;
    setHoldingAb(false);
    void window.fnMusic.dispatchPlayerCommand('setAudioEffectsBypass', false);
  }, []);

  useEffect(() => {
    window.addEventListener('pointerup', releaseAb);
    window.addEventListener('pointercancel', releaseAb);
    window.addEventListener('blur', releaseAb);
    return () => {
      window.removeEventListener('pointerup', releaseAb);
      window.removeEventListener('pointercancel', releaseAb);
      window.removeEventListener('blur', releaseAb);
      releaseAb();
    };
  }, [releaseAb]);

  useEffect(() => {
    if (!effects.enabled) {
      releaseAb();
    }
  }, [effects.enabled, releaseAb]);

  return (
    <SettingCard title="一键快捷音效 · 秒感魅力">
      <div className="space-y-3 py-3">
        <div className="flex items-center justify-between gap-3">
          <p className="text-[11px] text-white/55">
            无需看懂频段参数，点选氛围即刻听出差别；播歌时可按住右侧按钮瞬间对比原声
          </p>
          <Button
            variant={holdingAb ? 'primary' : 'active'}
            size="xs"
            disabled={!effects.enabled}
            title="按住实时切换原声，松手恢复音效"
            onPointerDown={(event) => {
              if (event.button !== 0 || !effects.enabled) return;
              holdingAbRef.current = true;
              setHoldingAb(true);
              void window.fnMusic.dispatchPlayerCommand('setAudioEffectsBypass', true);
            }}
            onPointerUp={releaseAb}
            onPointerCancel={releaseAb}
            onPointerLeave={releaseAb}
          >
            <Headphones className="h-3 w-3" strokeWidth={1.9} />
            {holdingAb ? '正在听原声…' : '按住听原声'}
          </Button>
        </div>

        <div className="grid grid-cols-4 gap-2">
          {QUICK_SOUND_SCENES.map((scene) => {
            const Icon = SCENE_ICON_MAP[scene.iconKey];
            const active = effects.enabled && effects.scene === scene.id;
            return (
              <button
                key={scene.id}
                type="button"
                title={scene.description}
                onClick={() =>
                  onUpdateEffects(
                    applyQuickSoundScene(effects, scene.id),
                    `已切换「${scene.name}」音效`,
                  )
                }
                className={cn(
                  'group flex min-w-0 cursor-pointer items-center gap-2 rounded-xl border px-2.5 py-2 text-left transition-all duration-150 active:scale-[0.98]',
                  active
                    ? 'border-brand/60 bg-brand/22 text-white shadow-[0_4px_16px_rgba(var(--color-brand-rgb,249,61,99),0.2)]'
                    : 'border-white/[0.1] bg-white/[0.045] text-white/85 hover:border-white/[0.2] hover:bg-white/[0.1]',
                )}
              >
                <span
                  className={cn(
                    'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors',
                    active
                      ? 'bg-brand/30 text-brand-soft'
                      : 'bg-white/[0.07] text-white/80 group-hover:bg-white/[0.12]',
                  )}
                >
                  <Icon className="h-3.5 w-3.5" strokeWidth={1.9} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[11.5px] font-semibold leading-tight">
                    {scene.name}
                  </span>
                  <span
                    className={cn(
                      'mt-0.5 block truncate text-[10px] leading-tight',
                      active ? 'text-white/80' : 'text-white/45',
                    )}
                  >
                    {scene.tagline}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <SettingRow label="空间混响（现场沉浸感）" description="纯算法合成录音棚 / Livehouse / 音乐厅声学空间">
        <div className="flex items-center gap-2.5">
          <Select
            value={effects.reverbRoom}
            onValueChange={(val) => {
              const room = val as ReverbRoomId;
              const nextAmount = room !== 'off' && effects.reverbAmount <= 0 ? 30 : effects.reverbAmount;
              onUpdateEffects({
                ...effects,
                enabled: room !== 'off' ? true : effects.enabled,
                scene: 'none',
                reverbRoom: room,
                reverbAmount: nextAmount,
              });
            }}
          >
            <SelectTrigger className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {REVERB_ROOMS.map((room) => (
                <SelectItem key={room.id} value={room.id}>
                  {room.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex w-32 items-center gap-2">
            <Slider
              min={0}
              max={100}
              step={5}
              value={[effects.reverbAmount]}
              onValueChange={([v]) =>
                onUpdateEffects(
                  {
                    ...effects,
                    enabled: true,
                    scene: 'none',
                    reverbRoom: v > 0 && effects.reverbRoom === 'off' ? 'livehouse' : effects.reverbRoom,
                    reverbAmount: v,
                  },
                  undefined,
                  true,
                )
              }
            />
            <span className="w-9 text-right text-xs text-white/70 tabular-nums">
              {effects.reverbAmount}%
            </span>
          </div>
        </div>
      </SettingRow>

      <SettingRow label="胆机暖声饱和" description="模拟电子管温润泛音，削弱数码干冷刺耳感">
        <div className="flex w-40 items-center gap-2.5">
          <Slider
            min={0}
            max={100}
            step={5}
            value={[effects.tubeWarmth]}
            onValueChange={([v]) =>
              onUpdateEffects({ ...effects, enabled: true, scene: 'none', tubeWarmth: v }, undefined, true)
            }
          />
          <span className="w-9 text-right text-xs text-white/70 tabular-nums">
            {effects.tubeWarmth}%
          </span>
        </div>
      </SettingRow>

      <SettingRow label="3D 脑内环绕" description="声像随时间在左右耳之间缓慢流动，戴耳机体验最佳">
        <Switch
          checked={effects.surround3d}
          onCheckedChange={(checked) =>
            onUpdateEffects({
              ...effects,
              enabled: checked ? true : effects.enabled,
              scene: 'none',
              surround3d: checked,
            })
          }
        />
      </SettingRow>

      <SettingRow label="K 歌伴奏（一键消人声）" description="反相削弱中置原唱人声并保留立体声伴奏">
        <Switch
          checked={effects.vocalRemover}
          onCheckedChange={(checked) =>
            onUpdateEffects({
              ...effects,
              enabled: checked ? true : effects.enabled,
              scene: 'none',
              vocalRemover: checked,
            })
          }
        />
      </SettingRow>
    </SettingCard>
  );
}
