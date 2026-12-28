/**
 * 全局常量与 IPC 通道定义（避免散落的魔法字符串与魔法数字）
 */

export const APP_DISPLAY_NAME = '飞牛音乐';
export const APP_DEV_DISPLAY_NAME = '飞牛音乐 Dev';
export const MAX_CUSTOM_APP_NAME_LENGTH = 32;
export const APP_VERSION = 'v0.3.0';
export const APP_DEVELOPER = 'wang';
export const APP_DEVELOPER_EMAIL = '250543222@qq.com';
export const APP_REPO_OWNER = 'smalljop';
export const APP_REPO_NAME = 'fn-music-desktop';
export const APP_REPO_URL = `https://github.com/${APP_REPO_OWNER}/${APP_REPO_NAME}`;
export const APP_RELEASES_URL = `${APP_REPO_URL}/releases`;

export const UPDATE_CHECK_TIMEOUT_MS = 5000;

/**
 * 国内常用的 GitHub Release 下载加速镜像前缀（按优先级排列）
 */
export const GITHUB_MIRROR_PREFIXES = [
  'https://gh-proxy.com/',
  'https://ghfast.top/',
  'https://ghproxy.net/',
] as const;

export const DEFAULT_LAN_URL = '';
export const DEFAULT_PROBE_TIMEOUT_MS = 2000;
export const MIN_PROBE_TIMEOUT_MS = 500;
export const MAX_PROBE_TIMEOUT_MS = 10_000;

export const DEFAULT_LYRICS_FONT_SIZE = 24;
export const MIN_LYRICS_FONT_SIZE = 16;
export const MAX_LYRICS_FONT_SIZE = 48;

export const MIN_LYRICS_OFFSET_MS = -5000;
export const MAX_LYRICS_OFFSET_MS = 5000;
export const LYRICS_OFFSET_STEP_MS = 500;

export const LYRIC_THEME_PRESETS = [
  { id: 'theme-white', label: '纯白', color: '#ffffff' },
  { id: 'theme-gold', label: '琥珀金', color: '#ffe394' },
  { id: 'theme-rose', label: '绯红粉', color: '#ff9bb0' },
  { id: 'theme-ice', label: '冰川蓝', color: '#9be8ff' },
  { id: 'theme-emerald', label: '翡翠绿', color: '#7ef0b8' },
  { id: 'theme-violet', label: '丁香紫', color: '#c9a8ff' },
] as const;

export const LYRIC_THEME_COLOR_MAP: Record<string, string> = Object.fromEntries(
  LYRIC_THEME_PRESETS.map((item) => [item.id, item.color]),
);

export const SPECTRUM_BAR_COUNT = 24;
export const SPECTRUM_REPORT_INTERVAL_MS = 45;
export const SMOOTH_FADE_MS = 180;

export const DEFAULT_MAIN_WINDOW_SIZE = {
  width: 1220,
  height: 800,
  minWidth: 960,
  minHeight: 640,
} as const;

export const DEFAULT_LYRICS_WINDOW_SIZE = {
  width: 680,
  height: 126,
  minWidth: 360,
  minHeight: 88,
} as const;

export const DEFAULT_SETTINGS_WINDOW_SIZE = {
  width: 680,
  height: 540,
  minWidth: 620,
  minHeight: 480,
} as const;

export const DEFAULT_POPOVER_WINDOW_SIZE = {
  width: 320,
  height: 354,
} as const;

/** 托盘弹窗因失焦关闭后，忽略紧随其后的托盘点击事件的时间窗口（防止再次点击托盘时闪开） */
export const TRAY_POPOVER_BLUR_TOGGLE_GUARD_MS = 220;

export const DEFAULT_MINI_PLAYER_SIZE = {
  width: 328,
  height: 100,
} as const;

export const DEFAULT_MINI_VINYL_SIZE = {
  width: 344,
  height: 136,
} as const;

export const DEFAULT_NOTCH_WINDOW_SIZE = {
  width: 420,
  height: 152,
} as const;

export const DEFAULT_HUD_WINDOW_SIZE = {
  width: 304,
  height: 76,
} as const;

export const HUD_DISPLAY_DURATION_MS = 2600;
export const MIC_MONITOR_POLL_INTERVAL_MS = 1800;
export const STATS_FLUSH_INTERVAL_MS = 120_000;
export const DEFAULT_LOCAL_API_PORT = 25666;
export const MIN_LOCAL_API_PORT = 1024;
export const MAX_LOCAL_API_PORT = 65535;

export const BRIDGE_EVENT_COMMAND = 'fn-music:command';

/**
 * 局域网与私有地址代理绕过规则（避免本地代理如 127.0.0.1:7897 劫持内网 NAS 流量）
 */
export const DEFAULT_PROXY_BYPASS_RULES = [
  'localhost',
  '127.0.0.1',
  '[::1]',
  '*.local',
  '10.0.0.0/8',
  '172.16.0.0/12',
  '192.168.0.0/16',
  '169.254.0.0/16',
  '<local>',
] as const;

export const IPC_CHANNELS = {
  // 配置相关
  CONFIG_GET: 'config:get',
  CONFIG_SAVE: 'config:save',
  CONFIG_UPDATED: 'config:updated',
  CONFIG_GET_BRIDGE_OPTIONS: 'config:get-bridge-options',
  SHORTCUTS_GET_STATUS: 'shortcuts:get-status',
  BRIDGE_SIGN_AUTHX: 'bridge:sign-authx',
  THEME_REPORT: 'theme:report',

  // 网络探测与导航
  NETWORK_PROBE_AND_CONNECT: 'network:probe-and-connect',
  NETWORK_NAVIGATE: 'network:navigate',
  SESSION_CLEAR_DATA: 'session:clear-data',

  // 播放状态与控制
  PLAYBACK_GET_STATE: 'playback:get-state',
  PLAYBACK_REPORT_STATE: 'playback:report-state',
  PLAYBACK_STATE_CHANGED: 'playback:state-changed',
  PLAYBACK_COMMAND: 'playback:command',

  // 专业音效 / 频谱
  AUDIO_SET_EFFECTS: 'audio:set-effects',
  AUDIO_SPECTRUM_REPORT: 'audio:spectrum-report',
  AUDIO_SPECTRUM_UPDATED: 'audio:spectrum-updated',

  // 睡眠定时关闭
  SLEEP_TIMER_GET: 'sleep-timer:get',
  SLEEP_TIMER_SET: 'sleep-timer:set',
  SLEEP_TIMER_UPDATED: 'sleep-timer:updated',

  // 窗口、迷你播放器与桌面歌词控制
  WINDOW_SHOW_MAIN: 'window:show-main',
  WINDOW_OPEN_SETTINGS: 'window:open-settings',
  WINDOW_TOGGLE_MAXIMIZE: 'window:toggle-maximize',
  MINI_PLAYER_TOGGLE: 'mini-player:toggle',
  MINI_PLAYER_SET_VISIBLE: 'mini-player:set-visible',
  MINI_PLAYER_GET_VISIBLE: 'mini-player:get-visible',
  MINI_PLAYER_VISIBILITY_CHANGED: 'mini-player:visibility-changed',
  NOTCH_SET_HOVER: 'notch:set-hover',
  HUD_TRACK_CHANGED: 'hud:track-changed',
  POSTER_OPEN: 'poster:open',
  POSTER_FETCH_IMAGE_DATA_URL: 'poster:fetch-image-data-url',
  POSTER_COPY_IMAGE: 'poster:copy-image',
  POSTER_SAVE_IMAGE: 'poster:save-image',
  STATS_GET_SUMMARY: 'stats:get-summary',
  STATS_CLEAR: 'stats:clear',
  APP_QUIT: 'app:quit',
  APP_OPEN_EXTERNAL: 'app:open-external',
  APP_PICK_CUSTOM_ICON: 'app:pick-custom-icon',
  APP_GET_CUSTOM_ICON_PREVIEW: 'app:get-custom-icon-preview',
  UPDATE_CHECK: 'update:check',
  LYRICS_SET_VISIBLE: 'lyrics:set-visible',
  LYRICS_FETCH_ONLINE: 'lyrics:fetch-online',
} as const;
