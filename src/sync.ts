import { newUUID } from './uuid';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { api, ApiError, message } from './api';
import {
  offlineExpiry,
  persistBoard,
  readBoardState,
  type Conflict,
  type QueuedOperation,
} from './storage';
import type { Board, BoardItem, Item } from './types';
type Versioned = Item & { revision: number };
export type SyncStatus = 'loading' | 'saved' | 'syncing' | 'offline' | 'conflict' | 'error';
type Snapshot = {
  board?: Board;
  items: Item[];
  status: SyncStatus;
  conflicts: Conflict[];
  error?: string;
};
class BoardSync {
  private board?: Board;
  private objects = new Map<string, Item>();
  private queue: QueuedOperation[] = [];
  private conflicts: Conflict[] = [];
  private listeners = new Set<() => void>();
  private state: Snapshot = { items: [], status: 'loading', conflicts: [] };
  private stopped = true;
  private busy = false;
  private requested = false;
  private socket?: WebSocket;
  private timer = 0;
  private persistChain = Promise.resolve();
  private localWrites = 0;
  private expiryTimer = 0;
  private generation = 0;
  private undoStack: { undo: [string, BoardItem | null][]; redo: [string, BoardItem | null][] }[] = [];
  private redoStack: typeof this.undoStack = [];
  constructor(
    private id: string,
    private ns?: string,
    private initial?: Board,
  ) {}
  private get key() {
    return this.ns && this.ns + ':sync:' + this.id;
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  get = () => this.state;
  private update(status: SyncStatus, error?: string) {
    const merged = new Map(this.objects);
    for (const o of this.queue)
      merged.set(o.objectId, { id: o.objectId, version: o.base + 1, value: o.value });
    this.state = {
      board: this.board,
      items: [...merged.values()].filter((o) => o.value !== null),
      status: this.conflicts.length && status === 'saved' ? 'conflict' : status,
      conflicts: [...this.conflicts],
      error,
    };
    this.listeners.forEach((fn) => fn());
  }
  private persist(change: Parameters<typeof persistBoard>[3] = {}) {
    const key = this.key;
    if (!key) return Promise.resolve(true);
    const board = this.board && { ...this.board, delta: false, objects: [...this.objects.values()] };
    this.persistChain = this.persistChain
      .catch(() => {})
      .then(() => persistBoard(key, this.initial ? undefined : this.ns, board, change));
    return this.persistChain.then(
      () => true,
      () => {
        if (!this.stopped)
          this.update('error', 'Не удалось записать автономные данные. Проверьте свободное место.');
        return false;
      },
    );
  }
  private setBoard(b: Board) {
    this.board = b;
    if (!b.delta) this.objects.clear();
    for (const o of b.objects) {
      if ((this.objects.get(o.id)?.version ?? 0) <= o.version) this.objects.set(o.id, o);
    }
    clearTimeout(this.expiryTimer);
    const expires = offlineExpiry(b.offline_until);
    if (!this.initial && expires > 0) {
      this.expiryTimer = window.setTimeout(
        () => {
          if (this.stopped || this.board !== b) return;
          if (navigator.onLine) void this.refresh();
          else this.hideExpired();
        },
        Math.max(0, expires - Date.now()),
      );
    }
  }
  private hideExpired() {
    if (!this.initial && this.board && offlineExpiry(this.board.offline_until) <= Date.now()) {
      this.board = undefined;
      this.objects.clear();
      this.update('offline', 'Срок автономного доступа истёк. Подключитесь к интернету.');
      return true;
    }
    return false;
  }
  start = () => {
    this.stopped = false;
    const generation = ++this.generation;
    const onNetwork = () => {
      if (navigator.onLine) {
        this.refresh();
        this.connect();
      } else {
        this.socket?.close();
        if (this.board && !this.hideExpired()) this.update('offline');
      }
    };
    addEventListener('online', onNetwork);
    addEventListener('offline', onNetwork);
    const wake = () => {
      if (document.visibilityState === 'visible') onNetwork();
    };
    addEventListener('visibilitychange', wake);
    const guard = (event: BeforeUnloadEvent) => {
      if (this.localWrites > 0) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    addEventListener('beforeunload', guard);
    void (async () => {
      const cached = this.key ? await readBoardState(this.key).catch(() => undefined) : undefined;
      if (this.stopped || generation !== this.generation) return;
      if (cached) {
        this.queue = cached.queue;
        this.conflicts = cached.conflicts;
      }
      if (cached?.board && (this.initial || offlineExpiry(cached.board.offline_until) > Date.now()))
        this.setBoard(cached.board);
      else if (this.initial) this.setBoard(this.initial);
      if (this.initial) {
        this.update('saved');
        return;
      }
      if (this.board && !navigator.onLine) this.update('offline');
      await this.refresh();
      if (generation === this.generation) this.connect();
    })();
    return () => {
      this.stopped = true;
      this.generation++;
      this.socket?.close();
      this.socket = undefined;
      clearTimeout(this.timer);
      clearTimeout(this.expiryTimer);
      removeEventListener('online', onNetwork);
      removeEventListener('offline', onNetwork);
      removeEventListener('visibilitychange', wake);
      removeEventListener('beforeunload', guard);
    };
  };
  private connect() {
    if (
      this.stopped ||
      this.initial ||
      !navigator.onLine ||
      this.socket ||
      (!this.board && this.state.status === 'error')
    )
      return;
    const url = new URL('/api/boards/' + this.id + '/socket', location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(url);
    this.socket = ws;
    ws.onmessage = (e) => {
      try {
        const data = JSON.parse(e.data);
        if (
          data.revision > (this.board?.revision ?? -1) ||
          data.permission !== this.board?.permission ||
          (data.name && data.name !== this.board?.name)
        )
          void this.refresh();
      } catch {
        /* Ignore malformed notifications. */
      }
    };
    ws.onclose = (e) => {
      if (this.socket !== ws) return;
      this.socket = undefined;
      if (this.stopped) return;
      if (e.code === 1008) void this.refresh();
      if (navigator.onLine)
        this.timer = window.setTimeout(() => {
          void this.refresh().then(() => this.connect());
        }, 2200);
    };
  }
  private fetchBoard = () =>
    api<Board>('/boards/' + this.id + (this.board ? '?after=' + this.board.revision : ''));
  refresh = async () => {
    if (this.initial || this.stopped) return;
    if (this.busy) {
      this.requested = true;
      return;
    }
    if (!navigator.onLine) {
      if (!this.hideExpired())
        this.update('offline', this.board ? undefined : 'Доска ещё не сохранена на этом устройстве');
      return;
    }
    this.busy = true;
    const g = this.generation;
    const active = () => !this.stopped && g === this.generation;
    try {
      if (this.queue.length) this.update('syncing');
      const snapshot = await this.fetchBoard();
      if (!active()) return;
      this.setBoard(snapshot);
      if (snapshot.permission === 'view' && this.queue.length) {
        const settled = this.queue;
        const conflicts = settled.map((operation) => ({
          operation,
          reason: 'Разрешение на редактирование изменилось',
        }));
        this.conflicts.push(...conflicts);
        this.queue = [];
        await this.persist({ settled: settled.map((o) => o.id), conflicts });
      }
      let applied = false;
      while (this.queue.length && active()) {
        const op = this.queue[0];
        try {
          const next = await api<Versioned>('/boards/' + this.id + '/operations', 'POST', op);
          if (!active()) return;
          if ((this.objects.get(next.id)?.version ?? 0) <= next.version) this.objects.set(next.id, next);
          this.queue.shift();
          applied = true;
          await this.persist({ settled: [op.id] });
        } catch (e) {
          if (!active()) return;
          if (!(e instanceof ApiError) || e.status >= 500 || e.status === 429) throw e;
          const remote = e.data as Versioned;
          if (e.status === 409 && remote.id) this.objects.set(remote.id, remote);
          const affected = this.queue.filter((a) => a.objectId === op.objectId);
          this.queue = this.queue.filter((a) => a.objectId !== op.objectId);
          const issue = {
            operation: affected.at(-1)!,
            reason: e.status === 409 ? 'Объект изменился в другой сессии' : message(e),
          };
          this.conflicts.push(issue);
          await this.persist({ settled: affected.map((o) => o.id), conflicts: [issue] });
        }
      }
      if (applied) {
        const latest = await this.fetchBoard();
        if (!active()) return;
        this.setBoard(latest);
      }
      await this.persist();
      if (active()) this.update('saved');
    } catch (e) {
      if (!active()) return;
      if (e instanceof ApiError && e.status === 410) {
        this.board = undefined;
        this.objects.clear();
        await this.persist({ suspend: true });
        this.update('error', message(e));
      } else if (e instanceof ApiError && [401, 403, 404].includes(e.status)) {
        this.board = undefined;
        this.objects.clear();
        this.queue = [];
        this.conflicts = [];
        await this.persist({ forget: true });
        this.update('error', message(e));
      } else {
        if (!this.hideExpired())
          this.update(this.board ? (e instanceof ApiError ? 'error' : 'offline') : 'error', message(e));
        clearTimeout(this.timer);
        if (navigator.onLine && active())
          this.timer = window.setTimeout(() => void this.refresh(), 4000);
      }
    } finally {
      this.busy = false;
      if (this.requested && !this.stopped) {
        this.requested = false;
        queueMicrotask(() => void this.refresh());
      }
    }
  };
  edit = (values: [string, BoardItem | null][], record = true, resolved?: string) => {
    if (!this.board || this.board.permission === 'view' || !values.length) return Promise.resolve(false);
    if (this.initial && this.board) this.board = { ...this.board, revision: this.board.revision + 1 };
    if (record) {
      const visible = new Map(this.state.items.map((o) => [o.id, o.value]));
      this.undoStack.push({ undo: values.map(([id]) => [id, visible.get(id) ?? null]), redo: values });
      if (this.undoStack.length > 150) this.undoStack.shift();
      this.redoStack = [];
    }
    const additions: QueuedOperation[] = [];
    for (const [id, value] of values) {
      const base = this.queue.findLast((o) => o.objectId === id)?.base;
      const version = base !== undefined ? base + 1 : (this.objects.get(id)?.version ?? 0);
      if (this.initial) this.objects.set(id, { id, version: version + 1, value });
      else {
        const op = {
          id: newUUID(),
          objectId: id,
          base: version,
          value,
          queuedAt: performance.timeOrigin + performance.now() + additions.length / 1000,
        };
        this.queue.push(op);
        additions.push(op);
      }
    }
    this.update('syncing');
    this.localWrites++;
    return this.persist({ add: additions, resolved: resolved ? [resolved] : undefined }).then((ok) => {
      this.localWrites--;
      if (this.stopped) return ok;
      if (this.initial || !navigator.onLine) {
        if (ok && this.localWrites === 0) this.update(this.initial ? 'saved' : 'offline');
      } else void this.refresh();
      return ok;
    });
  };
  renameLocal = async (name: string) => {
    if (!this.initial || !this.board) return;
    this.board = { ...this.board, name, revision: this.board.revision + 1 };
    this.update('syncing');
    if (await this.persist()) this.update('saved');
  };
  undo = () => {
    const e = this.undoStack.pop();
    if (e) {
      this.redoStack.push(e);
      this.edit(e.undo, false);
    }
  };
  redo = () => {
    const e = this.redoStack.pop();
    if (e) {
      this.undoStack.push(e);
      this.edit(e.redo, false);
    }
  };
  canUndo = () => this.undoStack.length > 0;
  canRedo = () => this.redoStack.length > 0;
  resolve = (i: number, apply: boolean) => {
    const conflict = this.conflicts[i];
    if (!conflict) return;
    if (apply && this.board?.permission === 'view') return;
    this.conflicts.splice(i, 1);
    if (apply) {
      const o = conflict.operation;
      this.edit([[o.objectId, o.value]], true, o.id);
    } else {
      this.update(navigator.onLine ? 'saved' : 'offline');
      void this.persist({ resolved: [conflict.operation.id] });
    }
  };
}
export function useBoard(id: string, ns?: string, initial?: Board) {
  const sync = useMemo(() => new BoardSync(id, ns, initial), [id, ns, initial]);
  useEffect(sync.start, [sync]);
  return { sync, state: useSyncExternalStore(sync.subscribe, sync.get) };
}
