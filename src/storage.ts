import { newUUID } from './uuid';
import { openDB, type DBSchema } from 'idb';
import type { Board, BoardInfo, Operation, User } from './types';

export const offlineLifetime = 24 * 60 * 60 * 1000;
export type Conflict = { operation: Operation; reason: string };
export type QueuedOperation = Operation & { queuedAt: number };
type BoardMutation = {
  add?: QueuedOperation[];
  settled?: string[];
  conflicts?: Conflict[];
  resolved?: string[];
  forget?: boolean;
  suspend?: boolean;
};
type Cached<T> = { expires: number; value: T };

interface OfflineDB extends DBSchema {
  records: { key: string; value: unknown };
  media: { key: string; value: Cached<Blob> | Blob };
  outbox: { key: [string, string]; value: QueuedOperation };
  conflicts: { key: [string, string]; value: Conflict };
}
const database = openDB<OfflineDB>('doska-offline', 2, {
  upgrade(db, previous) {
    if (previous < 1) {
      db.createObjectStore('records');
      db.createObjectStore('media');
    }
    if (previous < 2) {
      db.createObjectStore('outbox');
      db.createObjectStore('conflicts');
    }
  },
  blocking: () => {
    void database.then((db) => db.close());
  },
});
export function offlineExpiry(value: unknown, max = offlineLifetime) {
  if (typeof value !== 'string') return 0;
  const expires = Date.parse(value);
  return Number.isFinite(expires) ? Math.min(expires, Date.now() + max) : 0;
}
function cachedValue<T>(data: Cached<T> | undefined) {
  return data && data.expires > Date.now() ? data.value : undefined;
}
export async function read<T>(key: string) {
  return (await (await database).get('records', key)) as T | undefined;
}
export async function readIdentity() {
  return cachedValue(await read<Cached<User>>('identity'));
}
export async function writeIdentity(user: User) {
  const expires =
    offlineExpiry(user.session_expires_at, 30 * offlineLifetime) || Date.now() + offlineLifetime;
  await (await database).put('records', { value: user, expires }, 'identity');
}
const accountOf = (data: unknown) => cachedValue(data as Cached<User> | undefined)?.id;
export async function writeScoped<T>(key: string, value: T, account: string, expires: number) {
  if (expires <= Date.now()) return;
  const conn = await database,
    tx = conn.transaction('records', 'readwrite');
  if (accountOf(await tx.store.get('identity')) === account) await tx.store.put({ value, expires }, key);
  await tx.done;
}
export async function readScoped<T>(key: string) {
  return cachedValue(await read<Cached<T>>(key));
}
export async function erase(key: string) {
  await (await database).delete('records', key);
}
export async function clearPrivate() {
  const conn = await database,
    tx = conn.transaction(['records', 'media', 'outbox', 'conflicts'], 'readwrite');
  await Promise.all([
    tx.objectStore('records').clear(),
    tx.objectStore('media').clear(),
    tx.objectStore('outbox').clear(),
    tx.objectStore('conflicts').clear(),
    tx.done,
  ]);
}
function boardRange(key: string) {
  return IDBKeyRange.bound([key, ''], [key, '\uffff']);
}
export async function readBoardState(key: string) {
  const conn = await database,
    tx = conn.transaction(['records', 'outbox', 'conflicts'], 'readwrite');
  const records = tx.objectStore('records'),
    pending = tx.objectStore('outbox'),
    conflicts = tx.objectStore('conflicts');
  const local = (await records.get(key)) as
    { board?: Board; trashed_at?: string; queue?: Operation[]; conflicts?: Conflict[] } | undefined;
  // Import the previous storage schema without dropping unacknowledged edits.
  if (local?.queue) {
    for (const [i, op] of local.queue.entries()) await pending.put({ ...op, queuedAt: i }, [key, op.id]);
    for (const c of local.conflicts ?? []) await conflicts.put(c, [key, c.operation.id]);
    await records.put({ board: local.board }, key);
  }
  const [queue, issues] = await Promise.all([
    pending.getAll(boardRange(key)),
    conflicts.getAll(boardRange(key)),
  ]);
  await tx.done;
  return {
    board: local?.trashed_at ? undefined : local?.board,
    queue: queue.sort((a, b) => a.queuedAt - b.queuedAt),
    conflicts: issues,
  };
}
export async function persistBoard(
  key: string,
  account: string | undefined,
  board: Board | undefined,
  change: BoardMutation = {},
) {
  const conn = await database,
    tx = conn.transaction(['records', 'outbox', 'conflicts'], 'readwrite');
  const records = tx.objectStore('records'),
    pending = tx.objectStore('outbox'),
    conflicts = tx.objectStore('conflicts');
  if (account && accountOf(await records.get('identity')) !== account) {
    await tx.done;
    return;
  }
  if (change.suspend) {
    await records.delete(key);
    await tx.done;
    return;
  }
  if (change.forget) {
    await Promise.all([
      records.delete(key),
      pending.delete(boardRange(key)),
      conflicts.delete(boardRange(key)),
    ]);
    await tx.done;
    return;
  }
  if (board) {
    const stored = (await records.get(key)) as { board?: Board; trashed_at?: string } | undefined;
    if (!stored?.board || board.revision >= stored.board.revision)
      await records.put({ board, trashed_at: stored?.trashed_at }, key);
  }
  for (const op of change.add ?? []) await pending.put(op, [key, op.id]);
  for (const id of change.settled ?? []) await pending.delete([key, id]);
  for (const c of change.conflicts ?? []) await conflicts.put(c, [key, c.operation.id]);
  for (const id of change.resolved ?? []) await conflicts.delete([key, id]);
  await tx.done;
}
async function getBlob(url: string, ns: string) {
  const store = await database;
  const key = ns + ':' + url,
    record = await store.get('media', key);
  if (record instanceof Blob || !record || record.expires <= Date.now()) {
    if (record) await store.delete('media', key);
    return undefined;
  }
  return record.value;
}
export async function cachedBlob(url: string, ns?: string) {
  const getCached = async () => {
    if (!ns) return;
    const exact = await getBlob(url, ns);
    if (exact) return exact;
    if (url.includes('?board=')) return await getBlob(url.split('?')[0], ns);
  };
  if (!navigator.onLine) {
    const blob = await getCached();
    if (blob) return blob;
  }
  let res: Response;
  try {
    res = await fetch(url, { cache: 'no-store' });
  } catch (e) {
    const blob = await getCached();
    if (blob) return blob;
    throw e;
  }
  const key = ns ? ns + ':' + url : undefined;
  if (!res.ok) {
    if (key && [401, 403, 404].includes(res.status))
      await (await database).delete('media', key).catch(() => {});
    throw Error('Файл недоступен');
  }
  const blob = await res.blob();
  const publicFile = url.startsWith('/examples/'),
    expires = publicFile
      ? Date.now() + offlineLifetime
      : offlineExpiry(res.headers.get('X-Doska-Offline-Until'));
  if (key && blob.size <= 32 * 1024 * 1024 && expires > Date.now()) {
    try {
      const conn = await database,
        tx = conn.transaction(['records', 'media'], 'readwrite');
      if (publicFile || accountOf(await tx.objectStore('records').get('identity')) === ns)
        await tx.objectStore('media').put({ value: blob, expires }, key);
      await tx.done;
    } catch {
      /* Playback can continue without a local copy. */
    }
  }
  return blob;
}

export const draftNamespace = 'device-draft';
export const draftKey = (id: string) => draftNamespace + ':sync:' + id;
export async function localDrafts(trashed = false) {
  const conn = await database,
    prefix = draftNamespace + ':sync:';
  const entries = await conn.getAll('records', IDBKeyRange.bound(prefix, prefix + '\uffff'));
  return (entries as { board?: Board; trashed_at?: string }[])
    .flatMap((row) =>
      row.board && Boolean(row.trashed_at) === trashed
        ? [
            {
              id: row.board.id,
              name: row.board.name,
              created_at: row.board.created_at,
              trashed_at: row.trashed_at,
            },
          ]
        : [],
    )
    .sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''));
}
export async function setDraftTrash(id: string, restore: boolean, name?: string) {
  const tx = (await database).transaction('records', 'readwrite'),
    key = draftKey(id);
  const row = (await tx.store.get(key)) as { board?: Board; trashed_at?: string } | undefined;
  if (!row?.board) throw Error('Черновик больше не доступен на этом устройстве');
  if (!restore && row.board.name !== name)
    throw Error('Название доски изменилось. Откройте её ещё раз.');
  await tx.store.put(
    { ...row, trashed_at: restore ? undefined : (row.trashed_at ?? new Date().toISOString()) },
    key,
  );
  await tx.done;
  try {
    localStorage.setItem('doska-drafts-changed', id + ':' + newUUID());
  } catch {
    /* Local change already saved. */
  }
}
export async function newDraft() {
  const id = newUUID();
  const board: Board = {
    id,
    name: 'Без названия',
    created_at: new Date().toISOString(),
    course_id: '',
    course_name: '',
    lesson_id: '',
    lesson_name: '',
    permission: 'manage',
    discipline: 'other',
    revision: 0,
    objects: [],
  };
  await persistBoard(draftKey(id), undefined, board);
  return id;
}
export async function finishDraft(id: string, revision: number) {
  const tx = (await database).transaction('records', 'readwrite'),
    key = draftKey(id),
    row = (await tx.store.get(key)) as { board?: Board; trashed_at?: string } | undefined;
  if (!row?.trashed_at && row?.board?.revision === revision) await tx.store.delete(key);
  await tx.done;
}

export async function invalidateTrashedCache(ns: string, kind: 'boards' | 'folders', id: string) {
  const tx = (await database).transaction('records', 'readwrite');
  const prefix = ns + ':';
  let cursor = await tx.store.openCursor(IDBKeyRange.bound(prefix, prefix + '\uffff'));
  while (cursor) {
    const path = cursor.key.slice(prefix.length),
      row = cursor.value as {
        board?: Board;
        value?: { course_id?: string; id?: string; boards?: BoardInfo[] };
      };
    if (
      path.startsWith('sync:') &&
      row.board &&
      (kind === 'boards' ? row.board.id === id : row.board.course_id === id)
    ) {
      await cursor.update({ ...row, board: { ...row.board, offline_until: '1970-01-01T00:00:00Z' } });
    } else if (
      path.startsWith('get:') &&
      (path === 'get:/workspace' ||
        (kind === 'folders' && (row.value?.id === id || row.value?.course_id === id)) ||
        row.value?.boards?.some((b) => b.id === id || b.folder_id === id))
    ) {
      await cursor.delete();
    }
    cursor = await cursor.continue();
  }
  await tx.done;
}
