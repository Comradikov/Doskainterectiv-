import { useEffect, useState } from 'react';
import { Folder, Layers3, RotateCcw, Trash2 } from 'lucide-react';
import { api, message } from './api';
import { Dialog, Form } from './dialog';
import { localDrafts, setDraftTrash } from './storage';

export type TrashTarget = {
  kind: 'folders' | 'boards' | 'drafts';
  id: string;
  name: string;
  parent?: string;
};
type TrashEntry = TrashTarget & { trashed_at: string };
export function TrashButton({ target, open }: { target: TrashTarget; open: (t: TrashTarget) => void }) {
  const label = (target.kind === 'folders' ? 'Удалить папку «' : 'Удалить доску «') + target.name + '»';
  return (
    <button
      type="button"
      className="icon-button trash-row-action"
      title={label}
      aria-label={label}
      onClick={() => open(target)}
    >
      <Trash2 size={16} />
    </button>
  );
}
export function TrashConfirm({
  target,
  close,
  remove,
}: {
  target: TrashTarget;
  close: () => void;
  remove: () => Promise<void>;
}) {
  const [name, setName] = useState('');
  const folder = target.kind === 'folders';
  return (
    <Dialog title={folder ? 'Удалить папку?' : 'Удалить доску?'} close={close}>
      <Form
        label="Переместить в корзину"
        cancel={close}
        disabled={folder && name.trim() !== target.name.trim()}
        action={remove}
      >
        <p className="trash-object">
          <strong>{target.name}</strong>
          {target.parent && <small>{target.parent}</small>}
        </p>
        <p>
          {folder
            ? 'В корзину переместится папка со всеми занятиями, материалами и заданиями. Её можно восстановить целиком.'
            : target.kind === 'drafts'
              ? 'Черновик можно будет восстановить из корзины в этом браузере.'
              : 'В корзину переместится доска со всеми страницами и историей. Её можно восстановить.'}
        </p>
        {target.kind !== 'drafts' && (
          <p className="muted">
            Доступ по ссылкам возобновится после восстановления, если ссылки ещё действуют.
          </p>
        )}
        {folder && (
          <label>
            Введите название папки для подтверждения
            <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
          </label>
        )}
      </Form>
    </Dialog>
  );
}
export function TrashPage({
  signed,
  refresh,
  notify,
}: {
  signed: boolean;
  refresh: () => void;
  notify: (s: string) => void;
}) {
  const [cloud, setCloud] = useState<TrashEntry[]>([]),
    [drafts, setDrafts] = useState<TrashEntry[]>([]);
  const [version, update] = useState(0),
    [busy, setBusy] = useState(''),
    [loading, setLoading] = useState(true),
    [error, setError] = useState('');
  useEffect(() => {
    const abort = new AbortController();
    setLoading(true);
    setError('');
    const local = localDrafts(true).then((rows) => {
      if (!abort.signal.aborted)
        setDrafts(
          rows.map((d) => ({
            ...d,
            kind: 'drafts',
            parent: 'На этом устройстве',
            trashed_at: d.trashed_at!,
          })),
        );
    });
    const remote = signed
      ? api<TrashEntry[]>('/trash', 'GET', undefined, abort.signal).then((rows) => {
          if (!abort.signal.aborted) setCloud(rows);
        })
      : Promise.resolve();
    Promise.allSettled([local, remote]).then((results) => {
      if (!abort.signal.aborted) {
        const failed = results.find((r) => r.status === 'rejected');
        setError(failed ? 'Не удалось загрузить корзину. Проверьте соединение.' : '');
        setLoading(false);
      }
    });
    return () => abort.abort();
  }, [signed, version]);
  useEffect(() => {
    const reload = () => update((v) => v + 1);
    const external = (e: StorageEvent) => {
      if (e.key === 'doska-drafts-changed') reload();
    };
    window.addEventListener('online', reload);
    window.addEventListener('focus', reload);
    window.addEventListener('storage', external);
    return () => {
      window.removeEventListener('online', reload);
      window.removeEventListener('focus', reload);
      window.removeEventListener('storage', external);
    };
  }, []);
  async function restore(t: TrashEntry) {
    setBusy(t.id);
    try {
      if (t.kind === 'drafts') await setDraftTrash(t.id, true);
      else await api('/trash/' + t.kind + '/' + t.id + '/restore', 'POST', {});
      update((v) => v + 1);
      refresh();
      notify('Восстановлено: ' + t.name);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy('');
    }
  }
  const entries = [...(signed ? cloud : []), ...drafts].sort(
    (a, b) => Date.parse(b.trashed_at) - Date.parse(a.trashed_at),
  );
  return (
    <main className="dashboard library">
      <div className="library-inner">
        <header className="library-heading">
          <div>
            <h1>Корзина</h1>
            <p>Восстановите папку или доску на прежнее место.</p>
          </div>
        </header>
        {error && (
          <div role="alert" className="inline-error">
            {error}{' '}
            <button className="button secondary small" onClick={() => update((v) => v + 1)}>
              Повторить
            </button>
          </div>
        )}
        {entries.map((t) => (
          <div key={t.kind + t.id} className="trash-entry">
            {t.kind === 'folders' ? <Folder size={20} /> : <Layers3 size={20} />}
            <div>
              <strong>{t.name}</strong>
              <small>
                {t.kind === 'folders' ? 'Папка ученика' : t.parent || 'Доска'} ·{' '}
                {new Date(t.trashed_at).toLocaleDateString('ru-RU')}
              </small>
            </div>
            <button
              className="button secondary small"
              disabled={!!busy}
              aria-label={'Восстановить «' + t.name + '»'}
              onClick={() => void restore(t)}
            >
              <RotateCcw size={15} />
              Восстановить
            </button>
          </div>
        ))}
        {!entries.length && !error && (
          <p className="folder-empty" role="status">
            {loading ? 'Загружаем корзину…' : 'Корзина пуста'}
          </p>
        )}
      </div>
    </main>
  );
}
