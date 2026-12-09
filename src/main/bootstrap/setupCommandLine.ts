import { app } from 'electron';
import { APP_DISPLAY_NAME } from '../../shared/constants';
import type { AppConfig } from '../../shared/types';
import { buildProxyBypassList, extractHostname, extractInsecureOrigins } from '../../shared/url';
import { buildCleanChromeUserAgent } from '../windows/windowUtils';

/**
 * 在 Electron 网络栈与窗口初始化之前，配置应用名、纯 ASCII Chrome UA 及命令行开关：
 * - 纯 ASCII Chrome UA：避免触发飞牛服务端 500 并点亮官方「液态玻璃」开关
 * - proxy-bypass-list：局域网 NAS 主机绕过本地代理
 * - unsafely-treat-insecure-origin-as-secure：让局域网 HTTP 源支持 setSinkId 与音频设备枚举
 * - autoplay-policy：保障后台切歌与媒体键自动播放
 * - use-mock-keychain：避免自签重打包后 macOS Keychain 拒绝解密 Cookie 导致掉登录
 */
export function setupCommandLine(initialConfig: AppConfig): void {
  app.setName(APP_DISPLAY_NAME);
  app.userAgentFallback = buildCleanChromeUserAgent(app.userAgentFallback);

  const lanHost = extractHostname(initialConfig.lanUrl);
  app.commandLine.appendSwitch('proxy-bypass-list', buildProxyBypassList(lanHost ? [lanHost] : []));

  const insecureOrigins = extractInsecureOrigins([initialConfig.lanUrl, initialConfig.wanUrl]);
  if (insecureOrigins.length > 0) {
    app.commandLine.appendSwitch('unsafely-treat-insecure-origin-as-secure', insecureOrigins.join(','));
  }

  app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
  app.commandLine.appendSwitch('use-mock-keychain');
}
