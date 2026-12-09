# 飞牛音乐 macOS 桌面增强版（Electron）全项目重构方案

> 适用仓库：`fn-music-desktop`
> 前置必读：根目录 [AGENTS.md](../AGENTS.md)

---

## 一、现状诊断（为什么要重构）

经过多轮快速功能迭代后，当前代码（~11,000 行）存在以下结构性问题，需系统性梳理与重构：

1. **核心文件严重膨胀（违反单一职责）**：
   - `src/bridge/pageBridge.ts`（**987 行**）：同时承担 `MediaSession` Hook、`HTMLMediaElement` Hook、`fetch/XHR` 拦截、主动 `authx` 拉歌词、收藏按钮匹配、macOS 样式注入、指令路由。
   - `src/bridge/audioEngine.ts`（**507 行**）：将 `AudioContext` 劫持、10 段 EQ 管线、响度压缩、淡入淡出、实时频谱采集耦合在一起。
   - `src/bridge/inPageControls.ts`（**417 行**）+ `inPageControls.css`（**294 行**）：页面内注入的按钮栏、EQ 弹窗、定时弹窗全部拼字符串写在一个类里。
   - `src/main/index.ts`（**338 行**）：启动命令行参数、PAC 代理、Cookie 持久化、权限拦截、证书校验、全部服务与窗口装配混在一起。
2. **渲染层重复造轮子且维护成本高**：
   - `src/renderer/` 5 个窗口（`launcher` / `lyrics` / `mini` / `popover` / `settings`）共手写 **2,400+ 行**原生 DOM 与 CSS，交互细节（弹窗定位、焦点框、滑块、开关）反复踩坑；
   - 过渡期残留 `src/renderer/assets/icons/*.svg`（17 个文件）与 `src/renderer/shared/icons.ts`。
3. **状态源不统一与测试脱节**：
   - 桌面歌词颜色存在 `localStorage` 与 `AppConfig.desktopLyricsTheme` 两套状态源，需收口为单一数据源（`AppConfig`）；
   - `tests/bridge.test.ts` 与新增的 `InPageControlsOverlay` 存在 DOM mock 不兼容导致失败；
   - `src/main/windows/` 下 5 个窗口存在重复的 `bounds` 防抖保存、显隐与广播模板代码。

---

## 二、全项目重构架构目标

### 1. 主进程分层重构（`src/main/`）
- **拆出 `src/main/bootstrap/`**：
  - `setupCommandLine.ts`：单实例锁、纯 ASCII UA、`--unsafely-treat-insecure-origin-as-secure`、`--autoplay-policy`、`--use-mock-keychain`。
  - `setupSession.ts`：会话级 PAC 局域网直连热更新、飞牛会话 Cookie 30 天持久化与 `flushStore`、权限放行（`media`/`speaker-selection`）、私有网段与 NAS 主机自签证书校验。
  - `AppRuntime.ts`：统一装配 Stores / Services / Windows / System Controllers 与事件订阅，确保 `src/main/index.ts` 保持 **< 60 行**。
- **抽取公共窗口工具**：将 `MainWindow` / `LyricsWindow` / `MiniPlayerWindow` 中重复的窗口几何防抖持久化逻辑统一收敛到 `windowUtils.ts`。
- **IPC 按领域拆分**（若 `registerIpc.ts` 超过 250 行）：按配置、网络、播放/音频、窗口与歌词清晰分组，消除冗余转发。

### 2. 桥接层模块化重构（`src/bridge/`）
- **拆分 `pageBridge.ts`（目标单文件 <= 200 行）**：
  - `src/bridge/pageBridge.ts`：仅作为组装入口（< 120 行）。
  - `src/bridge/hooks/mediaSessionHook.ts`：`navigator.mediaSession` 元数据/进度锚点/控制回调拦截。
  - `src/bridge/hooks/mediaElementHook.ts`：`HTMLMediaElement` 播放进度与静音 stub 过滤。
  - `src/bridge/hooks/networkHook.ts`：`fetch` + `XMLHttpRequest` 双拦截、`trackGUID` 提取与主动 `authx` 拉歌词。
  - `src/bridge/features/lyricCoordinator.ts`：歌词时间推进（兼容普通 `<audio>` 与 FFmpeg WASM）、偏移量应用、在线歌词兜底触发、前奏清空。
  - `src/bridge/features/macosAppearance.ts`：沉浸式 `macos.css` 注入与顶部透明拖拽条。
  - `src/bridge/features/favoriteAction.ts`：收藏按钮启发式点击。
- **拆分 `audioEngine.ts`**：拆出 `audioGraph.ts`（10 段 EQ + 响度压缩 + 淡入淡出）与 `spectrumAnalyzer.ts`（频谱采集与节流上报）。
- **梳理 `inPageControls.ts`**：拆出独立 `icons.ts`（极简线性 SVG 字符串集中管理，禁止内联散落）与子面板渲染模块，并做好非 DOM/沙箱环境安全兜底。

### 3. 渲染层全栈重构（React 19 + Tailwind CSS v4 + shadcn/ui + `lucide-react`）
- **依赖安装**：
  - `react`、`react-dom`、`@types/react`、`@types/react-dom`、`@vitejs/plugin-react`
  - `tailwindcss`、`@tailwindcss/vite`、`clsx`、`tailwind-merge`、`class-variance-authority`
  - `@radix-ui/react-switch`、`@radix-ui/react-slider`、`@radix-ui/react-select`、`@radix-ui/react-popover`、`@radix-ui/react-tabs`、`@radix-ui/react-tooltip`
  - `lucide-react`
- **基础建设 (`src/renderer/`)**：
  - `styles/globals.css`：Tailwind v4 入口 + macOS 暗黑毛玻璃 Design Tokens + 滚动条 + 禁用丑陋默认焦点框。
  - `lib/cn.ts` & `lib/hooks.ts`：`useAppConfig`、`usePlaybackState`、`useSleepTimer`、`useSpectrum`（自动管理订阅与清理）。
  - `components/ui/`：`Button`、`Switch`、`Slider`、`Select`、`Popover`、`Tabs`、`Input`、`Tooltip`、`Badge`（全部基于 Radix UI + Tailwind，统一 macOS 暗黑毛玻璃美学）。
- **5 个窗口全部重写为 React 组件（单文件 <= 300 行）**：
  - `launcher/`：启动探测进度与一键直连兜底。
  - `lyrics/`：平时完全无框纯透明，悬停显示毛玻璃底板与胶囊工具栏（`lucide-react` 图标）；色板改用 Radix `Popover`（支持 6 预设色点 + 自定义取色，统一存入 `AppConfig`，彻底根治 drag 冲突与误收起）；保持随字号自动调节窗口高度。
  - `popover/`：菜单栏悬停毛玻璃控制卡片（封面、歌词、Radix `Slider` 可拖拽进度条、频谱条、播放控制、状态胶囊、极简底栏）。
  - `mini/`：迷你悬浮播放器卡片。
  - `settings/`：macOS 系统设置双栏毛玻璃布局，拆分为 `LyricsTab`、`NetworkTab`、`AudioEqTab`（含 10 段 EQ 竖向滑块与预设）、`AppearanceTab`、`ShortcutsTab`（快捷键录入），所有开关/滑块/下拉项即时生效并自动保存。
- **彻底清理旧文件**：删除 `src/renderer/assets/icons/`、`src/renderer/shared/icons.ts` 以及所有迁移后废弃的旧 `.ts`/`.css` 文件。

---

## 三、全量逻辑核对清单（重构后必须 100% 保持且更稳）

1. **飞牛官方「液态玻璃」原生点亮**：纯 ASCII 标准 Chrome UA（绝不含中文 `飞牛音乐/`），不触发飞牛服务端 `500 Internal Server Error`。
2. **局域网直连 + 免重复登录**：PAC 会话级内网直连绕过 `127.0.0.1:7897`；`--use-mock-keychain` + 会话 Cookie 30 天持久化 + 退出前 `flushStore`。
3. **音频输出设备（`setSinkId`）与 10 段 EQ 音效**：局域网 HTTP 源具备 `SecureContext`，同时兼容 `<audio>` 与 FFmpeg WASM / `AudioWorklet`。
4. **全场景歌词同步**：首页/歌单/后台切歌主动 `authx` 拉取 `/lyric/list`；桌面歌词覆盖全屏应用与多桌面、随字号自适应高度、悬停工具栏不裁剪、色板不误关。
5. **macOS 原生外观**：主窗口沉浸式透明顶栏（38px），红绿灯不压左侧卡片也不压全屏播放页左上角收起按钮。
6. **严禁硬编码任何用户账号密码或 Token**。

---

## 四、验收标准

1. **代码健康度**：无 >350 行的渲染组件或 >300 行的主进程/桥接单文件；零内联业务 `<svg>`、零 emoji 控件图标；零未使用死代码。
2. **自动化测试**：`pnpm test` 全部测试文件 **100% 通过**（修复 `tests/bridge.test.ts` 并补充关键重构模块单测）。
3. **构建与严格签名**：`pnpm run build` 零错误、`pnpm run pack:mac` 通过 `plutil -lint` 与 `codesign --verify --deep --strict`。
4. **真机冷启动验证**：启动 `release/mac-arm64/飞牛音乐.app` 验证存活且零报错，加载 `http://192.168.1.100:5666/music/` 标题正常渲染为 `飞牛音乐`。
