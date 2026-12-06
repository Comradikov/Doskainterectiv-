import { readScoped, writeScoped, erase, offlineExpiry } from './storage';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly data: unknown,
    message: string,
  ) {
    super(message);
  }
}
export async function api<T>(
  path: string,
  method = 'GET',
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const multipart = body instanceof FormData;
  const res = await fetch('/api' + path, {
    method,
    signal,
    headers: body && !multipart ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? (multipart ? body : JSON.stringify(body)) : undefined,
    cache: 'no-store',
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data, data?.error || 'Не удалось выполнить запрос');
  return data as T;
}
export async function stored<T>(path: string, ns?: string, signal?: AbortSignal) {
  const key = ns ? ns + ':get:' + path : '';
  try {
    const result = await api<T>(path, 'GET', undefined, signal);
    if (key && ns) {
      try {
        await writeScoped(
          key,
          result,
          ns,
          offlineExpiry((result as { offline_until?: string })?.offline_until),
        );
      } catch {
        /* Read remains available without offline storage. */
      }
    }
    return result;
  } catch (e) {
    if (key && !signal?.aborted) {
      if (e instanceof ApiError && [401, 403, 404].includes(e.status)) {
        await erase(key).catch(() => {});
        throw e;
      }
      if (!(e instanceof ApiError)) {
        const cached = await readScoped<T>(key);
        if (cached !== undefined) return cached;
      }
    }
    throw e;
  }
}
export const message = (e: unknown) =>
  e instanceof Error ? e.message : 'Не удалось выполнить действие';
