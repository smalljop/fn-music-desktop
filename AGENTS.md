# 飞牛音乐 macOS 桌面增强版（Electron）项目开发规范

> 本文档为本项目（`fn-music-desktop`）的统一工程规范与 AI 协作开发提示词。所有新增功能、重构与修复必须严格遵循以下约束。

---

## 1. 架构与目录职责边界

项目采用 **Electron + TypeScript + Vite + React 19 + Tailwind CSS + shadcn/ui (Radix UI) + lucide-react + tsup + Vitest**，严禁跨层混写逻辑：

```text
src/
├── shared/                 # 跨进程纯逻辑（零 Electron/DOM 依赖）：类型、常量、URL/PAC、LRC 解析、音效/快捷键定义
├── main/                   # Electron 主进程
│   ├── index.ts            # 应用入口、生命周期与依赖装配（不含大段业务逻辑）
│   ├── config/             # ConfigStore 配置持久化与校验
│   ├── state/              # PlaybackStore 播放状态管理
│   ├── network/            # NAS 内外网探测与自签证书校验
│   ├── ipc/                # IPC 通道注册（仅做参数校验与转发，不堆砌业务）
│   ├── windows/            # 各窗口独立控制器（MainWindow / LyricsWindow / SettingsWindow / TrayPopoverWindow / MiniPlayerWindow）
│   └── system/             # macOS 系统集成（TrayController / DockController / MenuController / ShortcutManager）
├── preload/                # 隔离预加载脚本（严格区分本地窗口 API 与远程受限桥接 API）
├── bridge/                 # 注入飞牛音乐远程页面的桥接脚本（pageBridge.ts）与 macOS 外观融合样式（macos.css）
└── renderer/               # 本地独立渲染页面（React + Tailwind + shadcn/ui）
    ├── styles/             # 全局 Tailwind 入口与 macOS 暗黑毛玻璃 Design Tokens（globals.css）
    ├── lib/                # 工具函数（如 cn.ts）与 Electron Hooks（useAppConfig / usePlaybackState）
    ├── components/ui/      # shadcn/ui 原子组件（Button / Switch / Slider / Select / Popover / Tabs / Input / Tooltip 等）
    └── pages/              # 各窗口独立入口（launcher / lyrics / popover / settings / mini）
```

---

## 2. UI 组件与图标规范（强制）

1. **统一使用 shadcn/ui 原子组件 + Tailwind CSS**：
   - 所有开关、滑块、下拉框、悬浮弹窗、标签页、输入框、按钮必须复用 `src/renderer/components/ui/` 下的原子组件，禁止手写原生 `<input type="checkbox">` 或重复造轮子；
   - 统一样式风格遵循 **macOS 暗黑液态毛玻璃美学**（半透明深底、`backdrop-blur`、细腻 `1px` 玻璃边框、品牌主色 `#ff3b5c`、`tabular-nums` 时间数字）。
2. **统一使用 `lucide-react` 图标库**：
   - 所有本地窗口图标必须从 `lucide-react` 按需引入（如 `Play`, `Pause`, `SkipBack`, `SkipForward`, `Heart`, `Lock`, `Unlock`, `Settings`, `Sliders` 等），统一 `strokeWidth={1.9}`；
   - **严禁**在 TSX/HTML 中手写内联 `<svg><path .../></svg>`，**严禁**使用系统彩色 Emoji 或单汉字充当 UI 控件图标；
   - 仅 `src/bridge/`（注入到远程飞牛音乐页面的独立 IIFE 脚本，不依赖 React）如需图标，必须保持统一极简线性风格且集中维护在 `src/bridge/icons.ts`。
3. **高频 Canvas 可视化与启动屏美学**：
   - 高频频谱/波形组件（如 `AudioVisualizer`）须直连 IPC 写入 `ref` 驱动 60fps Canvas，严禁通过父组件 React `useState` 引发整树重渲染；渲染循环内禁止每帧调用 `getComputedStyle` 或循环内使用高耗 `ctx.shadowBlur`，物理步进优先原地复用缓冲区（零 GC 分配）；
   - 启动页（`LauncherApp`）正常连接态保持无框沉浸式舞台，仅在探测失败/未配置时渐进展开诊断卡片。

---

## 3. 代码封装、可读性与类型规范

1. **单一职责与文件规模**：单个模块/页面脚本原则上控制在 300 行以内，超出 500 行必须按功能拆分为独立子模块（例如将音效管线、页面按钮注入、歌词同步各自独立封装）。
2. **禁止魔法字符串与魔法数字**：所有 IPC 通道名、默认窗口尺寸、超时阈值、快捷键默认值统一收敛到 `src/shared/constants.ts`。
3. **集中类型管理**：所有跨进程 DTO、配置项与枚举统一定义在 `src/shared/types.ts` 或 `src/shared/*` 中，禁止在控制器或页面脚本里内联大段重复接口。
4. **中文注释与清晰命名**：所有对话、代码注释、提交信息与文档均使用中文；注释解释「为什么」，不写废话注释。
5. **严禁泄露敏感信息**：绝对禁止将任何用户的 NAS 账号、密码、Token、Cookie 硬编码进源码、测试或日志输出中。

---

## 4. Electron 安全与 macOS 原生体验规范

1. **最小权限隔离**：
   - 所有窗口必须开启 `contextIsolation: true`、`nodeIntegration: false`；
   - 远程飞牛音乐页面仅通过 `remotePreload.ts` 暴露最小受限桥接对象，绝不可直接暴露 `saveConfig`、`quitApp` 等特权能力；
   - 本地窗口共享 `createAppApi()`，严禁在多个 preload 文件中复制粘贴同一套 API。
2. **macOS 原生细节**：
   - **纯 ASCII 标准 Chrome UA**：必须剔除 `Electron/` 与中文应用名（如 `飞牛音乐/x.y.z`），避免飞牛服务端返回 `500 Internal Server Error`，同时保证官方「液态玻璃」开关原生可用；
   - **局域网直连与自签证书**：对私网/本机及配置的 `lanUrl` 通过会话级 PAC 脚本强制 `DIRECT` 绕过本地代理，且仅对私网/已配置 NAS 主机放行自签证书；
   - **跨重启免重复登录**：启用 `--use-mock-keychain` 固定本地 Cookie 存储密钥，并将飞牛会话 Cookie 延长持久化，退出前调用 `cookies.flushStore()`；
   - **沉浸式顶栏避让**：主窗口顶部保持透明拖拽安全区，严禁红绿灯遮挡侧边栏卡片或全屏播放页角标按钮；
   - **偏好设置即时生效**：所有开关、滑块、下拉选择器必须遵循 macOS 系统设置直觉，操作即刻生效并自动保存，使用苹果风胶囊 Toggle Switch，严禁保留原生浏览器丑陋 checkbox；
   - **桌面歌词悬停交互**：外层容器不得常驻 `-webkit-app-region: drag`（会拦截 macOS `:hover` 事件），平时完全无框纯透明，鼠标移入再浮现毛玻璃底板与工具栏；
   - **透明浮窗渲染与自愈**：无边框透明浮窗（托盘弹窗 / 迷你窗）严禁同时开启 `transparent: true` 与 macOS `vibrancy`（避免 `NSVisualEffectView` 合成错位导致浅灰空白空壳），应使用纯 `transparent: true` + `backgroundColor: '#00000000'`，等待 `did-finish-load` 后再展示，并监听 `render-process-gone` / `did-fail-load` 自动重载；
   - **隐藏态零空转与配置增量同步**：关闭 `backgroundThrottling` 的常驻浮窗隐藏时应跳过高频广播并在 `show` 时补发快照，渲染端 `requestAnimationFrame` 须监听 `document.visibilitychange` / `document.hidden` 主动停表；`ConfigStore` 订阅者须按变更字段 Diff 增量同步，避免改外观时误触 PAC/全局快捷键/登录项检查；防抖落盘（滑块/取色器）须在组件卸载与 `pagehide` 冲刷 `pending` 载荷。

---

## 5. 远程页面桥接规范（`src/bridge/`）

1. **双音频通路兼容**：飞牛音乐同时使用普通 `<audio>` 与 FFmpeg WASM / `AudioWorklet`，桥接层必须同时兼容两者（过滤静音循环 stub `<audio>`，基于 `setPositionState` 时间锚点平滑外推歌词进度）。
2. **双网络栈拦截**：同时 Hook `window.fetch` 与 `XMLHttpRequest`（`load` 事件使用 `{ once: true }`），捕获歌词、元数据与收藏状态；首页播歌未打开全屏页时主动按 `trackGUID` 拉取歌词。
3. **页面注入控件保活与布局规范**：
   - 向飞牛音乐页面注入原生风格按钮或浮层时，样式需复刻飞牛暗色毛玻璃质感，使用独立前缀 ID/类名隔离样式污染，图标与文案须避免与飞牛原生按钮撞脸（例如桌面端设置入口采用独立圆形「显示器+小齿轮」按钮并排于右上角原生胶囊左侧）；
   - `DomInjector` 同容器挂载多个 `append`/`prepend` 槽位时，只要仍在目标父容器内即视为已就位（严禁以 `lastElementChild` 判重导致多槽位反复 `appendChild` 打断点击与拖拽），且 `sync()` 结束前须调用 `observer.takeRecords()` 清除自身引发的变更记录；
   - 注入垂直旋转 `<input type="range">` 到 CSS Grid 时必须使用 `minmax(0, 1fr)` 并在固定宽高容器内绝对定位居中，防止旋转前固有宽度撑爆容器。

---

## 6. 开发验证与打包清单

每次提交或打包前必须全部通过：

1. `pnpm test` — Vitest 单元测试 100% 通过（新增纯逻辑必须配单测）；
2. `pnpm run build` — `tsc --noEmit`、`tsup`、`vite build` 零错误通过；
3. `pnpm run pack:mac` — 生成 arm64 `.app` 并通过 `plutil -lint` 与 `codesign --verify --deep --strict`（确保 `Info.plist` 已正式绑定签名）；
4. 优雅重启应用验证：`osascript -e 'tell application "飞牛音乐" to quit' 2>/dev/null; sleep 1; open "release/mac-arm64/飞牛音乐.app"`。
