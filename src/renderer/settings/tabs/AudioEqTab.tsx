import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, RotateCcw } from 'lucide-react';
import {
  EQ_BAND_LABELS,
  EQ_MAX_GAIN_DB,
  EQ_MIN_GAIN_DB,
  EQ_PRESETS,
  createDefaultAudioEffectsConfig,
  getPresetBands,
  type AudioEffectsConfig,
  type EqPresetId,
} from '../../../shared/audioEffects';
import type { AppConfig, AudioOutputDevice } from '../../../shared/types';
import { Button } from '../../components/ui/Button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/Select';
import { Slider } from '../../components/ui/Slider';
import { Switch } from '../../components/ui/Switch';
import { cn } from '../../lib/cn';
import { SettingCard, SettingRow } from '../components/SettingRow';
import { QuickSoundScenesCard } from './QuickSoundScenesCard';

interface AudioEqTabProps {
  config: AppConfig;
  patchConfig: (partial: Partial<AppConfig>, toast?: string) => Promise<void>;
  showToast: (msg: string, isError?: boolean) => void;
}

const DEFAULT_DEVICE_VALUE = '__default__';

export function AudioEqTab({ config, patchConfig, showToast }: AudioEqTabProps) {
  const [devices, setDevices] = useState<AudioOutputDevice[]>([]);
  const [draftEffects, setDraftEffects] = useState<AudioEffectsConfig | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingEffectsRef = useRef<AudioEffectsConfig | null>(null);
  const effects = draftEffects ?? config.audioEffects;

  // 外部配置刷新且当前无待提交的拖动防抖时，同步清理本地草稿态
  useEffect(() => {
    if (!saveTimerRef.current) {
      setDraftEffects(null);
    }
  }, [config.audioEffects]);

  // 切换标签页或关闭设置窗口时立即冲刷尚未落盘的防抖调参，防止最后 80ms 内的滑动被丢弃
  useEffect(() => {
    const flushPending = () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (pendingEffectsRef.current) {
        const pending = pendingEffectsRef.current;
        pendingEffectsRef.current = null;
        void window.fnMusic.setAudioEffects(pending);
      }
    };
    window.addEventListener('pagehide', flushPending);
    return () => {
      window.removeEventListener('pagehide', flushPending);
      flushPending();
    };
  }, []);

  const loadDevices = useCallback(async (notify = false) => {
    const list = await window.fnMusic.listAudioOutputDevices();
    setDevices(list.filter((d) => d.deviceId && d.deviceId !== 'default'));
    if (notify) showToast('设备列表已刷新');
  }, [showToast]);

  useEffect(() => {
    void loadDevices(false);
  }, [loadDevices]);

  /**
   * 离散操作（开关/预设/重置）立即提交 IPC；高频滑块拖动先更新本地草稿态并防抖 80ms 落盘，
   * 兼顾 60fps 跟手体验与低磁盘 IO。
   */
  const updateEffects = (next: AudioEffectsConfig, toast?: string, debounced = false) => {
    setDraftEffects(next);
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (debounced) {
      pendingEffectsRef.current = next;
      saveTimerRef.current = setTimeout(() => {
        saveTimerRef.current = null;
        pendingEffectsRef.current = null;
        void window.fnMusic.setAudioEffects(next);
      }, 80);
      return;
    }
    pendingEffectsRef.current = null;
    void window.fnMusic.setAudioEffects(next).then(() => {
      if (toast) showToast(toast);
    });
  };

  const handleSelectPreset = (presetId: EqPresetId) => {
    updateEffects(
      {
        ...effects,
        enabled: true,
        scene: 'none',
        preset: presetId,
        bands: presetId === 'custom' ? effects.bands : getPresetBands(presetId),
      },
      '音效预设已应用',
    );
  };

  const handleBandChange = (index: number, gain: number) => {
    const bands = [...effects.bands];
    bands[index] = gain;
    updateEffects(
      { ...effects, enabled: true, scene: 'none', preset: 'custom', bands },
      undefined,
      true,
    );
  };

  return (
    <div className="space-y-4">
      <SettingCard title="音频输出与设备保护">
        <SettingRow label="指定音频输出设备" description="支持通过 setSinkId 独立切换耳机或外接 DAC">
          <div className="flex items-center gap-1.5">
            <Select
              value={config.audioOutputDeviceId || DEFAULT_DEVICE_VALUE}
              onValueChange={(val) => {
                const target = val === DEFAULT_DEVICE_VALUE ? '' : val;
                void window.fnMusic.setAudioOutputDevice(target).then(() => showToast('音频输出已切换'));
              }}
            >
              <SelectTrigger className="w-44">
                <SelectValue placeholder="跟随系统默认输出" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={DEFAULT_DEVICE_VALUE}>跟随系统默认输出</SelectItem>
                {config.audioOutputDeviceId &&
                  !devices.some((d) => d.deviceId === config.audioOutputDeviceId) && (
                    <SelectItem value={config.audioOutputDeviceId}>
                      已配置设备（当前未连接）
                    </SelectItem>
                  )}
                {devices.map((d) => (
                  <SelectItem key={d.deviceId} value={d.deviceId}>
                    {d.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button variant="glass" size="icon" title="刷新设备列表" onClick={() => void loadDevices(true)}>
              <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.9} />
            </Button>
          </div>
        </SettingRow>

        <SettingRow label="耳机 / 蓝牙设备断开时自动暂停" description="拔出耳机时避免外放社死">
          <Switch
            checked={config.pauseOnDeviceDisconnect}
            onCheckedChange={(checked) => void patchConfig({ pauseOnDeviceDisconnect: checked })}
          />
        </SettingRow>
      </SettingCard>

      <QuickSoundScenesCard effects={effects} onUpdateEffects={updateEffects} />

      <SettingCard title="专业 10 段参量均衡器（EQ）与声场">
        <SettingRow label="启用专业音效引擎" description="实时作用于标准音频与 FFmpeg WASM 高解析流">
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="xs"
              onClick={() => updateEffects(createDefaultAudioEffectsConfig(), '音效已重置')}
            >
              <RotateCcw className="h-3 w-3" strokeWidth={1.9} />
              重置
            </Button>
            <Switch
              checked={effects.enabled}
              onCheckedChange={(checked) =>
                updateEffects({ ...effects, enabled: checked }, checked ? '专业音效已开启' : '专业音效已关闭')
              }
            />
          </div>
        </SettingRow>

        <div className={cn('space-y-3 py-3 transition-opacity', !effects.enabled && 'opacity-50')}>
          <div className="flex flex-wrap gap-1.5">
            {EQ_PRESETS.map((preset) => (
              <Button
                key={preset.id}
                variant={effects.preset === preset.id ? 'active' : 'glass'}
                size="xs"
                onClick={() => handleSelectPreset(preset.id)}
              >
                {preset.name}
              </Button>
            ))}
          </div>

          <div className="grid grid-cols-10 gap-1 rounded-xl border border-white/[0.08] bg-black/25 px-2 py-3">
            {EQ_BAND_LABELS.map((label, idx) => {
              const gain = effects.bands[idx] ?? 0;
              return (
                <div key={label} className="flex flex-col items-center gap-1.5">
                  <span className="text-[10px] text-white/60 tabular-nums">
                    {gain > 0 ? `+${gain}` : gain}
                  </span>
                  <div className="flex h-24 items-center justify-center">
                    <Slider
                      orientation="vertical"
                      min={EQ_MIN_GAIN_DB}
                      max={EQ_MAX_GAIN_DB}
                      step={0.5}
                      value={[gain]}
                      onValueChange={([v]) => handleBandChange(idx, v)}
                      thumbClassName="h-3 w-3"
                    />
                  </div>
                  <span className="text-[10px] text-white/45 tabular-nums">{label}</span>
                </div>
              );
            })}
          </div>
        </div>

        <SettingRow label="响度均衡（动态压缩）" description="缩小不同专辑之间的音量落差">
          <Switch
            checked={effects.loudnessNormalization}
            onCheckedChange={(checked) => updateEffects({ ...effects, loudnessNormalization: checked })}
          />
        </SettingRow>

        <SettingRow label="播放 / 暂停平滑淡入淡出" description="180ms 柔和过渡，避免启停爆音">
          <Switch
            checked={effects.smoothFade}
            onCheckedChange={(checked) => updateEffects({ ...effects, smoothFade: checked })}
          />
        </SettingRow>

        <SettingRow label="人声增强" description="提升 2.8kHz 人声清晰度">
          <div className="flex w-40 items-center gap-2.5">
            <Slider
              min={0}
              max={100}
              step={5}
              value={[effects.vocalEnhancement]}
              onValueChange={([v]) =>
                updateEffects({ ...effects, enabled: true, scene: 'none', vocalEnhancement: v }, undefined, true)
              }
            />
            <span className="w-9 text-right text-xs text-white/70 tabular-nums">
              {effects.vocalEnhancement}%
            </span>
          </div>
        </SettingRow>

        <SettingRow label="立体声场宽度" description="50% 为原声，100% 为宽阔声场">
          <div className="flex w-40 items-center gap-2.5">
            <Slider
              min={0}
              max={100}
              step={5}
              value={[effects.stereoWidth]}
              onValueChange={([v]) =>
                updateEffects({ ...effects, enabled: true, scene: 'none', stereoWidth: v }, undefined, true)
              }
            />
            <span className="w-9 text-right text-xs text-white/70 tabular-nums">
              {effects.stereoWidth}%
            </span>
          </div>
        </SettingRow>
      </SettingCard>
    </div>
  );
}
