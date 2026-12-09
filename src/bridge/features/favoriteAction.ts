const INJECTED_CONTAINER_SELECTOR =
  '#fn-music-injected-controls, #fn-music-eq-panel, #fn-music-sleep-menu, #fn-music-top-settings-btn';
const PLAYER_BAR_SELECTOR = '.music-player-glass';
const FAVORITE_KEYWORD_RE = /取消收藏|收藏|取消喜欢|喜欢|favorite|unfavorite|heart|like/;
const NAV_MENU_EXCLUDE_RE = /我的收藏|我喜欢的音乐|喜欢的音乐|收藏夹|收藏歌单|收藏专辑|收藏歌手/;

/**
 * 匹配并点击飞牛音乐页面中的收藏/喜欢按钮（优先底栏 .music-player-glass，排除侧边栏导航项与插件自注入控件）
 */
export function findFavoriteButton(): HTMLElement | null {
  if (typeof document === 'undefined') return null;

  const candidates = Array.from(document.querySelectorAll<HTMLElement>('button, [role="button"]'));
  const viewportHeight = window.innerHeight || 800;

  const scored = candidates
    .map((el) => {
      if (el.closest(INJECTED_CONTAINER_SELECTOR)) return null;
      const inPlayerBar = Boolean(el.closest(PLAYER_BAR_SELECTOR));
      const text = (el.textContent || '').trim();
      if (!inPlayerBar && (NAV_MENU_EXCLUDE_RE.test(text) || text.length > 6)) return null;

      const label = [
        el.getAttribute('aria-label') || '',
        el.getAttribute('title') || '',
        text,
        typeof el.className === 'string' ? el.className : '',
      ]
        .join(' ')
        .toLowerCase();
      if (!FAVORITE_KEYWORD_RE.test(label)) return null;

      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return null;

      const barBonus = inPlayerBar ? 25 : 0;
      const bottomBonus = rect.top >= viewportHeight * 0.72 ? 10 : 0;
      const keywordBonus = /favorite|收藏/.test(label) ? 5 : 2;
      return { el, score: barBonus + bottomBonus + keywordBonus };
    })
    .filter((item): item is { el: HTMLElement; score: number } => item !== null)
    .sort((a, b) => b.score - a.score);

  return scored.length > 0 ? scored[0].el : null;
}

/**
 * 点击飞牛音乐页面中的收藏/喜欢按钮，成功定位并触发返回 true
 */
export function triggerFavoriteButton(): boolean {
  const button = findFavoriteButton();
  if (!button) return false;
  button.click();
  return true;
}
