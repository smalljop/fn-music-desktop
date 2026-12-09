import { useCallback, useEffect, useRef, useState } from 'react';
import { ImagePlus, Info, Music2, RotateCcw } from 'lucide-react';
import { sanitizeCustomAppName } from '../../../shared/branding';
import { APP_DISPLAY_NAME, MAX_CUSTOM_APP_NAME_LENGTH } from '../../../shared/constants';
import type { AppConfig, CustomIconTarget } from '../../../shared/types';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Switch } from '../../components/ui/Switch';
import { SettingCard, SettingRow } from './SettingRow';

interface AppBrandingCardProps {
  config: AppConfig;
  patchConfig: (partial: Partial<AppConfig>, toast?: string | null) => Promise<void>;
  showToast: (msg: string, isError?: boolean) => void;
}

export function AppBrandingCard({ config, patchConfig, showToast }: AppBrandingCardProps) {
  const [nameDraft, setNameDraft] = useState(config.customAppName);
  const [dockPreview, setDockPreview] = useState('');
  const [trayPreview, setTrayPreview] = useState('');
  const [pickingTarget, setPickingTarget] = useState<CustomIconTarget | null>(null);

  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingNameRef = useRef<string | null>(null);
  const committedNameRef = useRef(config.customAppName);

  useEffect(() => {
    committedNameRef.current = config.customAppName;
    if (pendingNameRef.current === null) {
      setNameDraft(config.customAppName);
    }
  }, [config.customAppName]);

  const flushPendingName = useCallback(
    (showSavedToast = false) => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      const nextRaw = pendingNameRef.current;
      if (nextRaw === null) return;
      pendingNameRef.current = null;
      const sanitized = sanitizeCustomAppName(nextRaw);
      if (sanitized === committedNameRef.current) {
        setNameDraft(sanitized);
        return;
      }
      committedNameRef.current = sanitized;
      setNameDraft(sanitized);
      void patchConfig(
        { customAppName: sanitized },
        showSavedToast ? (sanitized ? '已更新应用名称' : '已恢复默认应用名称') : null,
      );
    },
    [patchConfig],
  );

  // 组件卸载或窗口关闭前冲刷未落盘的名称输入，避免丢失最后一次编辑
  useEffect(() => {
    const onPageHide = () => flushPendingName(false);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      flushPendingName(false);
    };
  }, [flushPendingName]);

  // 加载 Dock 与托盘当前图标预览
  useEffect(() => {
    let active = true;
    void window.fnMusic.getCustomIconPreview('dock').then((url) => {
      if (active) setDockPreview(url);
    });
    return () => {
      active = false;
    };
  }, [config.customDockIconPath]);

  useEffect(() => {
    let active = true;
    void window.fnMusic.getCustomIconPreview('tray').then((url) => {
      if (active) setTrayPreview(url);
    });
    return () => {
      active = false;
    };
  }, [config.customTrayIconPath]);

  const handleNameChange = (value: string) => {
    setNameDraft(value);
    pendingNameRef.current = value;
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = setTimeout(() => {
      flushPendingName(true);
    }, 500);
  };

  const handleResetName = () => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    pendingNameRef.current = null;
    committedNameRef.current = '';
    setNameDraft('');
    void patchConfig({ customAppName: '' }, '已恢复默认应用名称');
  };

  const handlePickIcon = async (target: CustomIconTarget) => {
    setPickingTarget(target);
    try {
      const result = await window.fnMusic.pickCustomIcon(target);
      if (result.cancelled) return;
      if (result.error) {
        showToast(result.error, true);
        return;
      }
      if (result.previewDataUrl) {
        if (target === 'dock') {
          setDockPreview(result.previewDataUrl);
        } else {
          setTrayPreview(result.previewDataUrl);
        }
      }
      showToast(target === 'dock' ? '已更新 Dock 图标' : '已更新菜单栏图标');
    } catch {
      showToast('读取自定义图标失败', true);
    } finally {
      setPickingTarget(null);
    }
  };

  const handleResetIcon = (target: CustomIconTarget) => {
    if (target === 'dock') {
      void patchConfig({ customDockIconPath: '' }, '已恢复默认 Dock 图标');
    } else {
      void patchConfig(
        { customTrayIconPath: '', customTrayIconTemplate: false },
        '已恢复默认菜单栏图标',
      );
    }
  };

  return (
    <SettingCard title="应用名称与图标">
      <SettingRow
        label="应用显示名称"
        description="实时应用于窗口标题、顶部菜单项、托盘提示、启动页与关于页（留空恢复默认）"
      >
        <div className="flex items-center gap-1.5">
          <Input
            value={nameDraft}
            maxLength={MAX_CUSTOM_APP_NAME_LENGTH}
            placeholder={APP_DISPLAY_NAME}
            onChange={(e) => handleNameChange(e.target.value)}
            onBlur={() => flushPendingName(true)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.currentTarget.blur();
              }
            }}
            className="h-8 w-40 text-xs"
          />
          {config.customAppName && (
            <Button
              variant="ghost"
              size="iconSm"
              title="恢复默认名称"
              onClick={handleResetName}
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.9} />
            </Button>
          )}
        </div>
      </SettingRow>

      <SettingRow
        label="Dock 应用图标"
        description="支持 PNG / JPG / WEBP / ICNS（建议使用透明背景正方形图标）"
      >
        <div className="flex items-center gap-2">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/[0.12] bg-white/[0.06]">
            {dockPreview ? (
              <img src={dockPreview} alt="Dock 图标预览" className="h-full w-full object-cover" />
            ) : (
              <Music2 className="h-4 w-4 text-white/50" strokeWidth={1.9} />
            )}
          </div>
          <Button
            variant="glass"
            size="xs"
            disabled={pickingTarget !== null}
            onClick={() => void handlePickIcon('dock')}
          >
            <ImagePlus className="h-3.5 w-3.5" strokeWidth={1.9} />
            {pickingTarget === 'dock' ? '选择中...' : '选择图片'}
          </Button>
          {config.customDockIconPath && (
            <Button
              variant="ghost"
              size="iconSm"
              title="恢复默认 Dock 图标"
              onClick={() => handleResetIcon('dock')}
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.9} />
            </Button>
          )}
        </div>
      </SettingRow>

      <SettingRow
        label="菜单栏（托盘）图标"
        description="自动缩放至 18×18pt 适配 macOS 菜单栏"
      >
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-white/[0.12] bg-white/[0.08] p-1">
            {trayPreview ? (
              <img
                src={trayPreview}
                alt="菜单栏图标预览"
                className="h-full w-full object-contain"
              />
            ) : (
              <Music2 className="h-3.5 w-3.5 text-white/60" strokeWidth={1.9} />
            )}
          </div>
          <Button
            variant="glass"
            size="xs"
            disabled={pickingTarget !== null}
            onClick={() => void handlePickIcon('tray')}
          >
            <ImagePlus className="h-3.5 w-3.5" strokeWidth={1.9} />
            {pickingTarget === 'tray' ? '选择中...' : '选择图片'}
          </Button>
          {config.customTrayIconPath && (
            <Button
              variant="ghost"
              size="iconSm"
              title="恢复默认菜单栏图标"
              onClick={() => handleResetIcon('tray')}
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.9} />
            </Button>
          )}
        </div>
      </SettingRow>

      {config.customTrayIconPath && (
        <SettingRow
          label="菜单栏图标使用单色模板模式"
          description="开启后按 macOS Template 图标自动适配深浅色菜单栏；彩色图标请保持关闭"
        >
          <Switch
            checked={config.customTrayIconTemplate}
            onCheckedChange={(checked) =>
              void patchConfig({ customTrayIconTemplate: checked })
            }
          />
        </SettingRow>
      )}

      <div className="flex items-start gap-2 py-2.5 text-[11px] leading-relaxed text-white/45">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-white/40" strokeWidth={1.9} />
        <span>
          运行期自定义立即生效且不影响登录状态；受 macOS 应用签名机制限制，Finder / Spotlight 以及应用退出后固定在 Dock 的静态图标仍以安装包本身为准。
        </span>
      </div>
    </SettingCard>
  );
}
