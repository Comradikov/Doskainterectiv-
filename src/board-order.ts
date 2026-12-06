import type { Item } from './types';

export function compareItems(a: Item, b: Item) {
  const first = a.value?.order ?? 0,
    second = b.value?.order ?? 0;
  return first - second || (first !== 0 ? a.id.localeCompare(b.id) : 0);
}
