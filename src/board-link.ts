import type { BoardItem } from './types';

export function linkAddress(input: string): URL | undefined {
  const raw = input.trim();
  if (!raw || raw.length > 4000 || /[\s\\]/u.test(raw)) return;
  const implicit = /^(?:[\p{L}\p{N}-]+\.)+[\p{L}]{2,}(?::\d+)?(?:[/?#]|$)/u.test(raw);
  if (!implicit && !/^https?:\/\//i.test(raw)) return;
  try {
    const url = new URL(implicit ? 'https://' + raw : raw);
    if (url.hostname && !url.username && !url.password && url.href.length <= 4000) return url;
  } catch {
    /* The typed address is incomplete. */
  }
}

export function linkItem(page: string, at: { x: number; y: number }, url = '', text = ''): BoardItem {
  return {
    kind: 'link',
    page,
    x: at.x - 150,
    y: at.y - 37,
    w: 300,
    h: 74,
    url,
    text,
    order: Date.now(),
  };
}
