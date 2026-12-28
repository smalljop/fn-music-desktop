import { useCallback, useRef, useState } from 'react';
import { BarChart3, Captions, Globe, Info, Keyboard, Sliders, Sparkles } from 'lucide-react';
import { APP_DEVELOPER, APP_VERSION } from '../../shared/constants';
import type { AppConfig } from '../../shared/types';
import { Badge } from '../components/ui/Badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/Tabs';
import { cn } from '../lib/cn';
import { useAppConfig } from '../lib/hooks';
import { AboutTab } from './tabs/AboutTab';
import { AppearanceTab } from './tabs/AppearanceTab';
import { AudioEqTab } from './tabs/AudioEqTab';
import { LyricsTab } from './tabs/LyricsTab';
import { NetworkTab } from './tabs/NetworkTab';
import { ShortcutsTab } from './tabs/ShortcutsTab';
import { StatsTab } from './tabs/StatsTab';

type SettingsTabKey =
  | 'lyrics'
  | 'network'
  | 'audio'
  | 'appearance'
  | 'shortcuts'
  | 'stats'
  | 'about';

const NAV_ITEMS: Array<{ key: SettingsTabKey; label: string; icon: typeof Captions }> = [
  { key: 'lyrics', label: '歌词与菜单栏', icon: Captions },
  { key: 'network', label: '网络与线路', icon: Globe },
  { key: 'audio', label: '音频与音效', icon: Sliders },
  { key: 'appearance', label: '外观与系统', icon: Sparkles },
  { key: 'shortcuts', label: '快捷键与自动化', icon: Keyboard },
  { key: 'stats', label: '听歌统计', icon: BarChart3 },
  { key: 'about', label: '关于', icon: Info },
];

export function SettingsApp() {
  const { config, setConfig } = useAppConfig();
  const [activeTab, setActiveTab] = useState<SettingsTabKey>('lyrics');
  const [toast, setToast] = useState<{ text: string; isError: boolean } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((text: string, isError = false) => {
    setToast({ text, isError });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2000);
  }, []);

  const patchConfig = useCallback(
    async (partial: Partial<AppConfig>, toastText: string | null = '已立即生效') => {
      const saved = await window.fnMusic.saveConfig(partial);
      setConfig(saved);
      if (toastText) {
        showToast(toastText);
      }
    },
    [setConfig, showToast],
  );

  const activeNav = NAV_ITEMS.find((item) => item.key === activeTab) ?? NAV_ITEMS[0];

  return (
    <Tabs
      value={activeTab}
      onValueChange={(v) => setActiveTab(v as SettingsTabKey)}
      orientation="vertical"
      className="flex h-full w-full overflow-hidden bg-[#171520]/86 text-white backdrop-blur-2xl"
    >
      {/* 左侧 macOS 风格侧边栏 */}
      <aside className="flex w-44 shrink-0 flex-col border-r border-white/[0.08] bg-black/22 pt-11 pb-4">
        <div className="app-drag fixed top-0 left-0 h-11 w-44" />
        <div className="mb-2 px-4 text-[11px] font-medium tracking-wider text-white/40">
          偏好设置
        </div>
        <TabsList className="flex flex-col gap-1 px-2.5">
          {NAV_ITEMS.map(({ key, label, icon: Icon }) => (
            <TabsTrigger
              key={key}
              value={key}
              className={cn(
                'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors cursor-pointer',
                'text-white/70 hover:bg-white/[0.07] hover:text-white',
                'data-[state=active]:bg-brand/20 data-[state=active]:text-white data-[state=active]:shadow-[inset_0_0_0_1px_rgba(var(--color-brand-rgb,249,61,99),0.35)]',
              )}
            >
              <Icon className="h-4 w-4 shrink-0" strokeWidth={1.9} />
              <span>{label}</span>
            </TabsTrigger>
          ))}
        </TabsList>

        <div className="mt-auto px-4 pt-3 text-[11px] text-white/35">
          {APP_VERSION} · by {APP_DEVELOPER}
        </div>
      </aside>

      {/* 右侧内容区 */}
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="app-drag flex h-12 shrink-0 items-center justify-between border-b border-white/[0.07] px-6">
          <h1 className="text-sm font-semibold text-white/95">{activeNav.label}</h1>
          {toast && (
            <Badge variant={toast.isError ? 'danger' : 'brand'} className="app-no-drag">
              {toast.text}
            </Badge>
          )}
        </header>

        <div className="flex-1 overflow-y-auto px-6 py-4">
          {!config ? (
            <div className="py-12 text-center text-xs text-white/45">正在加载配置...</div>
          ) : (
            <>
              <TabsContent value="lyrics">
                <LyricsTab config={config} patchConfig={patchConfig} showToast={showToast} />
              </TabsContent>
              <TabsContent value="network">
                <NetworkTab config={config} patchConfig={patchConfig} showToast={showToast} />
              </TabsContent>
              <TabsContent value="audio">
                <AudioEqTab config={config} patchConfig={patchConfig} showToast={showToast} />
              </TabsContent>
              <TabsContent value="appearance">
                <AppearanceTab config={config} patchConfig={patchConfig} showToast={showToast} />
              </TabsContent>
              <TabsContent value="shortcuts">
                <ShortcutsTab config={config} patchConfig={patchConfig} />
              </TabsContent>
              <TabsContent value="stats">
                <StatsTab config={config} patchConfig={patchConfig} showToast={showToast} />
              </TabsContent>
              <TabsContent value="about">
                <AboutTab config={config} showToast={showToast} />
              </TabsContent>
            </>
          )}
        </div>
      </main>
    </Tabs>
  );
}
