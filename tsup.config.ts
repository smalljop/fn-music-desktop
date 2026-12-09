import { defineConfig } from 'tsup';

export default defineConfig([
  // 1. Electron 主进程（CJS，外部化 electron）
  {
    entry: {
      index: 'src/main/index.ts',
    },
    outDir: 'dist/main',
    format: ['cjs'],
    platform: 'node',
    target: 'node22',
    sourcemap: false,
    clean: true,
    external: ['electron'],
    outExtension: () => ({ js: '.cjs' }),
  },
  // 2. Preload 脚本（CJS，Electron 沙盒/预加载标准格式）
  {
    entry: {
      appPreload: 'src/preload/appPreload.ts',
      remotePreload: 'src/preload/remotePreload.ts',
    },
    outDir: 'dist/preload',
    format: ['cjs'],
    platform: 'node',
    target: 'node22',
    sourcemap: false,
    clean: true,
    external: ['electron'],
    loader: {
      '.css': 'text',
    },
    outExtension: () => ({ js: '.cjs' }),
  },
  // 3. 远程页面主世界桥接脚本（自包含 IIFE，注入至飞牛音乐 Web 页面）
  {
    entry: {
      pageBridge: 'src/bridge/pageBridge.ts',
    },
    outDir: 'dist/bridge',
    format: ['iife'],
    platform: 'browser',
    target: 'chrome130',
    sourcemap: false,
    clean: true,
    loader: {
      '.css': 'text',
    },
    outExtension: () => ({ js: '.js' }),
  },
]);
