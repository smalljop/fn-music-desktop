import { resolveAppDisplayName } from '../../../shared/branding';
import type { AppConfig, VibrancyMode, VisualizerStyleId } from '../../../shared/types';
import { VISUALIZER_STYLE_PRESETS } from '../../../shared/visualizer';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/Select';
import { Switch } from '../../components/ui/Switch';
import { AppBrandingCard } from '../components/AppBrandingCard';
import { SettingCard, SettingRow } from '../components/SettingRow';

interface AppearanceTabProps {
  config: AppConfig;
  patchConfig: (partial: Partial<AppConfig>, toast?: string | null) => Promise<void>;
  showToast: (msg: string, isError?: boolean) => void;
}

export function AppearanceTab({ config, patchConfig, showToast }: AppearanceTabProps) {
  const displayName = resolveAppDisplayName(config.customAppName);

  return (
    <div className="space-y-4">
      <AppBrandingCard config={config} patchConfig={patchConfig} showToast={showToast} />

      <SettingCard title="macOS 原生融合与系统集成">
        <SettingRow label={`开机自动启动${displayName}`} description="登录 macOS 时自动在后台启动">
          <Switch
            checked={config.autostart}
            onCheckedChange={(checked) => void patchConfig({ autostart: checked })}
          />
        </SettingRow>

        <SettingRow
          label="注入 macOS 沉浸式外观样式"
          description="美化滚动条与禁用橡皮筋回弹（38px 顶栏拖拽与安全区始终启用）"
        >
          <Switch
            checked={config.injectMacosCss}
            onCheckedChange={(checked) => void patchConfig({ injectMacosCss: checked })}
          />
        </SettingRow>

        <SettingRow label="主窗口毛玻璃材质（Vibrancy）" description="切换原生 macOS 窗口透叠材质">
          <Select
            value={config.vibrancyMode}
            onValueChange={(val) => void patchConfig({ vibrancyMode: val as VibrancyMode })}
          >
            <SelectTrigger className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">深色不透明（默认推荐）</SelectItem>
              <SelectItem value="under-window">Under Window 毛玻璃</SelectItem>
              <SelectItem value="sidebar">Sidebar 侧边栏材质</SelectItem>
            </SelectContent>
          </Select>
        </SettingRow>

        <SettingRow
          label="频谱律动效果"
          description="同步应用于菜单栏控制面板与迷你悬浮窗（也可在面板中点击频谱直接切换）"
        >
          <Select
            value={config.visualizerStyle}
            onValueChange={(val) => void patchConfig({ visualizerStyle: val as VisualizerStyleId })}
          >
            <SelectTrigger className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {VISUALIZER_STYLE_PRESETS.map((preset) => (
                <SelectItem key={preset.id} value={preset.id}>
                  {preset.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingRow>
      </SettingCard>
    </div>
  );
}
