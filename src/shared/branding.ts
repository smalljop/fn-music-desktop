import { APP_DISPLAY_NAME, MAX_CUSTOM_APP_NAME_LENGTH } from './constants';

/**
 * 规范化自定义应用显示名称：去除控制字符、折叠多余空白并限制最大长度
 */
export function sanitizeCustomAppName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  return Array.from(cleaned).slice(0, MAX_CUSTOM_APP_NAME_LENGTH).join('');
}

/**
 * 解析当前生效的应用显示名称（为空时回退默认名称）
 */
export function resolveAppDisplayName(customAppName?: string | null): string {
  return sanitizeCustomAppName(customAppName) || APP_DISPLAY_NAME;
}

/**
 * 规范化自定义图标本地文件路径（过滤控制字符与异常超长字符串）
 */
export function sanitizeCustomIconPath(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1024 || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    return '';
  }
  return trimmed;
}
