import { useEffect, useState } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import {
  DEFAULT_SHORTCUTS,
  SHORTCUT_ACTION_KEYS,
  SHORTCUT_LABELS,
  formatAcceleratorForDisplay,
  getSystemShortcutConflictHint,
  keyEventToAccelerator,
  normalizeAccelerator,
  type ShortcutActionKey,
  type ShortcutRegistrationStatus,
} from '../../../shared/shortcuts';
import type { AppConfig } from '../../../shared/types';
import { Button } from '../../components/ui/Button';
import { AutomationCard } from '../components/AutomationCard';
import { SettingCard, SettingRow } from '../components/SettingRow';

interface ShortcutsTabProps {
  config: AppConfig;
  patchConfig: (partial: Partial<AppConfig>, toast?: string) => Promise<void>;
}

export function ShortcutsTab({ config, patchConfig }: ShortcutsTabProps) {
  const [recordingKey, setRecordingKey] = useState<ShortcutActionKey | null>(null);
  const [registrationStatus, setRegistrationStatus] = useState<
    Partial<ShortcutRegistrationStatus>
  >({});

  useEffect(() => {
    let active = true;
    const refreshStatus = async () => {
      try {
        const status = await window.fnMusic?.getShortcutStatus?.();
        if (active && status) {
          setRegistrationStatus(status);
        }
      } catch {
        // 忽略离线或窗口卸载时的 IPC 异常
      }
    };
    void refreshStatus();
    return () => {
      active = false;
    };
  }, [config.shortcuts]);

  useEffect(() => {
    if (!recordingKey) return;

    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();

      if (event.key === 'Escape') {
        setRecordingKey(null);
        return;
      }

      if (
        (event.key === 'Backspace' || event.key === 'Delete') &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.shiftKey
      ) {
        const target = recordingKey;
        setRecordingKey(null);
        void patchConfig(
          { shortcuts: { ...config.shortcuts, [target]: '' } },
          '已清空该快捷键',
        );
        return;
      }

      const accelerator = keyEventToAccelerator(event);
      if (!accelerator) return;

      const target = recordingKey;
      setRecordingKey(null);
      const nextShortcuts = { ...config.shortcuts };
      const normalizedTarget = normalizeAccelerator(accelerator);
      let conflictLabel = '';
      for (const key of SHORTCUT_ACTION_KEYS) {
        if (key !== target && normalizeAccelerator(nextShortcuts[key]) === normalizedTarget) {
          nextShortcuts[key] = '';
          conflictLabel = SHORTCUT_LABELS[key];
        }
      }
      nextShortcuts[target] = accelerator;

      const toast = conflictLabel
        ? `已更新为 ${formatAcceleratorForDisplay(accelerator)}（已清空冲突项：${conflictLabel}）`
        : `已更新快捷键：${formatAcceleratorForDisplay(accelerator)}`;
      void patchConfig({ shortcuts: nextShortcuts }, toast);
    };

    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [recordingKey, config.shortcuts, patchConfig]);

  return (
    <div className="space-y-4">
      <SettingCard title="点击右侧按钮录入组合键，按 Backspace 清空，Esc 取消">
        {SHORTCUT_ACTION_KEYS.map((key) => {
          const isRecording = recordingKey === key;
          const accelerator = config.shortcuts?.[key] ?? '';
          const isRegistered = registrationStatus[key] !== false;
          const systemHint = accelerator ? getSystemShortcutConflictHint(accelerator) : null;

          const conflictNode = !isRegistered ? (
            <span className="inline-flex items-center gap-1 text-rose-400">
              <AlertTriangle className="h-3 w-3 shrink-0" strokeWidth={1.9} />
              已被系统或其他应用占用，当前未生效
            </span>
          ) : systemHint ? (
            <span className="inline-flex items-center gap-1 text-amber-300/90">
              <AlertTriangle className="h-3 w-3 shrink-0" strokeWidth={1.9} />
              可能与系统或常用应用冲突（{systemHint}）
            </span>
          ) : undefined;

          return (
            <SettingRow key={key} label={SHORTCUT_LABELS[key]} description={conflictNode}>
              <Button
                variant={isRecording ? 'primary' : 'glass'}
                size="sm"
                className="min-w-[144px] font-mono text-xs"
                onClick={() => setRecordingKey(isRecording ? null : key)}
              >
                {isRecording
                  ? '请按下组合键...'
                  : formatAcceleratorForDisplay(accelerator)}
              </Button>
            </SettingRow>
          );
        })}
      </SettingCard>

      <div className="flex justify-end px-1">
        <Button
          variant="glass"
          size="sm"
          onClick={() => {
            setRecordingKey(null);
            void patchConfig({ shortcuts: { ...DEFAULT_SHORTCUTS } }, '已恢复默认快捷键');
          }}
        >
          <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.9} />
          恢复默认快捷键
        </Button>
      </div>

      <AutomationCard config={config} patchConfig={patchConfig} />
    </div>
  );
}
