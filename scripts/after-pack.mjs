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
  // 跳过 Universal 合并前的临时子架构目录（如 mac-universal-arm64-temp / mac-universal-x64-temp），仅对最终 .app 签名
  if (context.appOutDir.endsWith('-temp') || context.appOutDir.includes('--')) {
    return;
  }
  const appName = `${context.packager.appInfo.productFilename}.app`;
  const appBundlePath = join(context.appOutDir, appName);
  signMacAppBundle(appBundlePath);
}
