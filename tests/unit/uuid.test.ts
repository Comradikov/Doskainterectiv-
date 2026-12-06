import { expect, it, vi } from 'vitest';
import { newUUID } from '../../src/uuid';

it('создаёт уникальные UUID v4 для правок при работе по HTTP', () => {
  vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
  try {
    const ids = Array.from({ length: 256 }, () => newUUID());
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    }
  } finally {
    vi.unstubAllGlobals();
  }
});
