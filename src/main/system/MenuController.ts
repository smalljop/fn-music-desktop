import { Menu, type MenuItemConstructorOptions } from 'electron';
import { APP_DISPLAY_NAME } from '../../shared/constants';
import type { PlayerCommand } from '../../shared/types';

export interface AppMenuCallbacks {
  onOpenSettings: () => void;
  onProbeAndConnect: () => void;
  onPlayerCommand: (cmd: PlayerCommand) => void;
  onToggleDesktopLyrics: () => void;
  onToggleMiniPlayer: () => void;
  onQuit: () => void;
}

/**
 * 配置 macOS 原生应用菜单栏（确保 Cmd+Q / Cmd+W / Cmd+, / 复制粘贴 / 刷新 等系统快捷键原生可用）
 */
export function setupApplicationMenu(
  callbacks: AppMenuCallbacks,
  appDisplayName: string = APP_DISPLAY_NAME,
): void {
  const displayName = appDisplayName.trim() || APP_DISPLAY_NAME;
  const template: MenuItemConstructorOptions[] = [
    {
      label: displayName,
      submenu: [
        { role: 'about', label: `关于${displayName}` },
        { type: 'separator' },
        {
          label: '偏好设置...',
          accelerator: 'CommandOrControl+,',
          click: () => callbacks.onOpenSettings(),
        },
        {
          label: '重新探测 NAS 线路',
          accelerator: 'CommandOrControl+Shift+R',
          click: () => callbacks.onProbeAndConnect(),
        },
        { type: 'separator' },
        { role: 'services', label: '服务' },
        { type: 'separator' },
        { role: 'hide', label: `隐藏${displayName}` },
        { role: 'hideOthers', label: '隐藏其他' },
        { role: 'unhide', label: '全部显示' },
        { type: 'separator' },
        {
          label: `退出${displayName}`,
          accelerator: 'CommandOrControl+Q',
          click: () => callbacks.onQuit(),
        },
      ],
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '拷贝' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' },
      ],
    },
    {
      label: '播放控制',
      submenu: [
        {
          label: '播放 / 暂停',
          click: () => callbacks.onPlayerCommand('toggle'),
        },
        {
          label: '上一首',
          click: () => callbacks.onPlayerCommand('previous'),
        },
        {
          label: '下一首',
          click: () => callbacks.onPlayerCommand('next'),
        },
        {
          label: '收藏 / 取消收藏',
          click: () => callbacks.onPlayerCommand('favorite'),
        },
        { type: 'separator' },
        {
          label: '开关桌面歌词',
          click: () => callbacks.onToggleDesktopLyrics(),
        },
        {
          label: '切换迷你播放器',
          click: () => callbacks.onToggleMiniPlayer(),
        },
      ],
    },
    {
      label: '视图',
      submenu: [
        { role: 'reload', label: '重新加载' },
        { role: 'forceReload', label: '强制重新加载' },
        { role: 'toggleDevTools', label: '开发者工具' },
        { type: 'separator' },
        { role: 'resetZoom', label: '实际大小' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '切换全屏' },
      ],
    },
    {
      label: '窗口',
      submenu: [
        { role: 'minimize', label: '最小化' },
        { role: 'zoom', label: '缩放' },
        { role: 'close', label: '关闭窗口' },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
