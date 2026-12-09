import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 对 electron-builder 产出的 macOS .app 执行深度 ad-hoc 签名并校验 Info.plist 绑定，
 * 确保 macOS 本地网络权限描述 (NSLocalNetworkUsageDescription) 与 ATS 策略生效。
 */
export function signMacAppBundle(appBundlePath) {
  const infoPlistPath = join(appBundlePath, 'Contents', 'Info.plist');

  if (!existsSync(appBundlePath)) {
    throw new Error(`[sign-mac-app] 未找到应用包: ${appBundlePath}`);
  }

  console.log(`[sign-mac-app] 校验 Info.plist: ${infoPlistPath}`);
  execFileSync('plutil', ['-lint', infoPlistPath], { stdio: 'inherit' });

  console.log(`[sign-mac-app] 正在执行 ad-hoc 深度签名: ${appBundlePath}`);
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', appBundlePath], {
    stdio: 'inherit',
  });

  console.log('[sign-mac-app] 正在验证签名完整性...');
  execFileSync('codesign', ['--verify', '--deep', '--strict', '--verbose=2', appBundlePath], {
    stdio: 'inherit',
  });

  console.log(`[sign-mac-app] 签名与校验完成: ${appBundlePath}`);
}

const isDirectRun =
  process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  const rootDir = resolve(import.meta.dirname, '..');
  const defaultAppBundlePath = join(rootDir, 'release', 'mac-arm64', '飞牛音乐.app');
  try {
    signMacAppBundle(defaultAppBundlePath);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
