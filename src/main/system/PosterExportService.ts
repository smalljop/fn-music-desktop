import { writeFile } from 'node:fs/promises';
import { type BrowserWindow, ClipboardItem, clipboard, dialog, session } from 'electron';

/**
 * 歌词分享海报跨源封面转换与系统剪贴板/文件导出服务
 */
export class PosterExportService {
  /**
   * 携带飞牛音乐会话 Cookie 拉取远程 NAS 封面并转为 DataURL，避免本地 Canvas 跨域污染
   */
  async fetchImageAsDataUrl(rawUrl: string): Promise<string> {
    if (typeof rawUrl !== 'string') return '';
    const url = rawUrl.trim();
    if (!url) return '';
    if (url.startsWith('data:image/')) return url;
    if (!/^https?:\/\//i.test(url)) return '';

    try {
      const resp = await session.defaultSession.fetch(url, {
        credentials: 'include',
      });
      if (!resp.ok) return '';
      const contentType = resp.headers.get('content-type') || 'image/jpeg';
      const buf = Buffer.from(await resp.arrayBuffer());
      if (buf.byteLength === 0 || buf.byteLength > 10 * 1024 * 1024) return '';
      return `data:${contentType};base64,${buf.toString('base64')}`;
    } catch {
      return '';
    }
  }

  async copyImageDataUrl(dataUrl: string): Promise<boolean> {
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/png;base64,')) {
      return false;
    }
    try {
      const base64 = dataUrl.slice('data:image/png;base64,'.length);
      const buf = Buffer.from(base64, 'base64');
      if (buf.byteLength === 0) return false;
      const blob = new Blob([buf], { type: 'image/png' });
      await clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      return true;
    } catch {
      return false;
    }
  }

  async saveImageDataUrl(
    dataUrl: string,
    defaultName: string,
    parentWindow?: BrowserWindow | null,
  ): Promise<boolean> {
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/png;base64,')) {
      return false;
    }
    try {
      const options: Electron.SaveDialogOptions = {
        title: '保存歌词分享海报',
        defaultPath: defaultName || '飞牛音乐-歌词卡片.png',
        filters: [{ name: 'PNG 图片', extensions: ['png'] }],
      };
      const result = parentWindow
        ? await dialog.showSaveDialog(parentWindow, options)
        : await dialog.showSaveDialog(options);
      if (result.canceled || !result.filePath) {
        return false;
      }
      const base64 = dataUrl.slice('data:image/png;base64,'.length);
      await writeFile(result.filePath, Buffer.from(base64, 'base64'));
      return true;
    } catch {
      return false;
    }
  }
}
