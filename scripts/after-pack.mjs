import { join } from 'node:path';
import { signMacAppBundle } from './sign-mac-app.mjs';

/**
 * electron-builder afterPack 钩子：
 * 在生成 .dmg 之前对 .app 执行 ad-hoc 深度签名与 Info.plist 绑定校验，
 * 确保 .dmg 内的应用包与 .app 目录包同样具备完整签名。
 */
export default async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') {
    return;
  }
  const appName = `${context.packager.appInfo.productFilename}.app`;
  const appBundlePath = join(context.appOutDir, appName);
  signMacAppBundle(appBundlePath);
}
