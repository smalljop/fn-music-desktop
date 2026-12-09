import { join } from 'node:path';
import { app } from 'electron';
import { APP_DISPLAY_NAME } from '../shared/constants';
import { AppRuntime } from './bootstrap/AppRuntime';
import { setupCommandLine } from './bootstrap/setupCommandLine';
import { ConfigStore } from './config/ConfigStore';

// 必须在首次调用 app.getPath('userData') 之前设置应用名，否则 userData 会退回 package.json 的 fn-music-desktop 导致旧配置与登录态丢失
app.setName(APP_DISPLAY_NAME);

// 在初始化网络栈前读取配置，完成 UA 净化、代理绕过、安全上下文与 Cookie 密钥开关配置
const configFilePath = join(app.getPath('userData'), 'config.json');
const configStore = new ConfigStore(configFilePath);
setupCommandLine(configStore.get());

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  const runtime = new AppRuntime(configStore);
  runtime.start();
}
