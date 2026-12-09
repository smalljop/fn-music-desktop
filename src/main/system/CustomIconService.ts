import { existsSync, mkdirSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { app, type BrowserWindow, dialog, nativeImage } from 'electron';
import type { CustomIconTarget, PickCustomIconResult } from '../../shared/types';
import type { ConfigStore } from '../config/ConfigStore';
import { resolveResourcePath } from '../windows/windowUtils';

const MAX_DOCK_ICON_PX = 512;
const MAX_TRAY_ICON_PX = 64;
const PREVIEW_DOCK_PX = 128;
const PREVIEW_TRAY_PX = 64;
const ICON_FILE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'icns'];

/**
 * 解析默认 Dock 图标路径（未打包开发态优先使用带 DEV 徽章的图标）
 */
export function resolveDefaultDockIconPath(): string {
  if (!app.isPackaged) {
    const devIconPath = join(app.getAppPath(), 'resources', 'icon-dev.png');
    if (existsSync(devIconPath)) {
      return devIconPath;
    }
  }
  return resolveResourcePath('icon.png');
}

/**
 * 解析默认托盘图标路径
 */
export function resolveDefaultTrayIconPath(): string {
  return resolveResourcePath('tray-icon.png');
}

function resizeWithin(image: Electron.NativeImage, maxPx: number): Electron.NativeImage {
  const { width, height } = image.getSize();
  if (width <= 0 || height <= 0 || (width <= maxPx && height <= maxPx)) {
    return image;
  }
  if (width >= height) {
    return image.resize({ width: maxPx, quality: 'best' });
  }
  return image.resize({ height: maxPx, quality: 'best' });
}

/**
 * 自定义 Dock / 托盘图标管理服务：
 * 负责系统文件选择、图片有效性校验、规范化缩放落盘（userData/custom-icons）及历史文件清理
 */
export class CustomIconService {
  private readonly iconsDir: string;

  constructor(private readonly configStore: ConfigStore) {
    this.iconsDir = join(app.getPath('userData'), 'custom-icons');
  }

  async pickAndSaveIcon(
    target: CustomIconTarget,
    parentWindow?: BrowserWindow | null,
  ): Promise<PickCustomIconResult> {
    const title = target === 'dock' ? '选择自定义 Dock 图标' : '选择自定义菜单栏图标';
    const openOptions: Electron.OpenDialogOptions = {
      title,
      properties: ['openFile'],
      filters: [{ name: '图片文件', extensions: ICON_FILE_EXTENSIONS }],
    };

    const dialogResult =
      parentWindow && !parentWindow.isDestroyed()
        ? await dialog.showOpenDialog(parentWindow, openOptions)
        : await dialog.showOpenDialog(openOptions);

    if (dialogResult.canceled || dialogResult.filePaths.length === 0) {
      return { cancelled: true };
    }

    const sourcePath = dialogResult.filePaths[0];
    const loaded = nativeImage.createFromPath(sourcePath);
    if (loaded.isEmpty()) {
      return {
        cancelled: false,
        error: '无法解析所选图片，请选择有效的 PNG / JPG / WEBP / ICNS 文件',
      };
    }

    const maxPx = target === 'dock' ? MAX_DOCK_ICON_PX : MAX_TRAY_ICON_PX;
    const normalized = resizeWithin(loaded, maxPx);
    const pngBuffer = normalized.toPNG();
    if (pngBuffer.length === 0) {
      return { cancelled: false, error: '图片转换失败，请尝试其他 PNG 或 JPG 图片' };
    }

    mkdirSync(this.iconsDir, { recursive: true });
    const destPath = join(this.iconsDir, `${target}-${Date.now()}.png`);
    writeFileSync(destPath, pngBuffer);

    if (target === 'dock') {
      this.configStore.save({ customDockIconPath: destPath });
    } else {
      this.configStore.save({ customTrayIconPath: destPath });
    }

    this.cleanupUnusedIcons(target, destPath);

    const previewPx = target === 'dock' ? PREVIEW_DOCK_PX : PREVIEW_TRAY_PX;
    return {
      cancelled: false,
      path: destPath,
      previewDataUrl: resizeWithin(normalized, previewPx).toDataURL(),
    };
  }

  getIconPreviewDataUrl(target: CustomIconTarget): string {
    const cfg = this.configStore.get();
    const customPath = target === 'dock' ? cfg.customDockIconPath : cfg.customTrayIconPath;
    const fallbackPath =
      target === 'dock' ? resolveDefaultDockIconPath() : resolveDefaultTrayIconPath();

    const candidatePath = customPath && existsSync(customPath) ? customPath : fallbackPath;
    if (!candidatePath || !existsSync(candidatePath)) {
      return '';
    }

    const loaded = nativeImage.createFromPath(candidatePath);
    if (loaded.isEmpty()) {
      return '';
    }

    const previewPx = target === 'dock' ? PREVIEW_DOCK_PX : PREVIEW_TRAY_PX;
    return resizeWithin(loaded, previewPx).toDataURL();
  }

  cleanupUnusedIcons(target: CustomIconTarget, keepPath: string): void {
    if (!existsSync(this.iconsDir)) return;
    const prefix = `${target}-`;
    try {
      for (const name of readdirSync(this.iconsDir)) {
        if (!name.startsWith(prefix)) continue;
        const fullPath = join(this.iconsDir, name);
        if (fullPath === keepPath) continue;
        try {
          unlinkSync(fullPath);
        } catch {
          // 忽略单个旧文件删除失败
        }
      }
    } catch {
      // 忽略目录扫描异常
    }
  }
}
