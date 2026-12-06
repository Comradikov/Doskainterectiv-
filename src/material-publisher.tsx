import { newUUID } from './uuid';
import { useId, useRef, useState, type FormEvent } from 'react';
import { Check, FilePlus2, Link2, Upload, X } from 'lucide-react';
import { api, message } from './api';
import { Dialog } from './dialog';

export type Destination = { scope: string; label: string };
export type Publication = { mode: 'upload' | 'link'; files?: File[] };
const accepted =
  '.pdf,.docx,.pptx,.png,.jpg,.jpeg,.webp,.gif,.bmp,.txt,.md,.csv,.mp3,.wav,.ogg,.m4a,.aac,.flac,.mp4,.webm,.mov,.mkv';
type Entry = {
  file: File;
  key: string;
  state: 'pending' | 'sending' | 'done' | 'error';
  error?: string;
};
function entry(file: File): Entry {
  return { file, key: newUUID(), state: 'pending' };
}

export function MaterialPublisher({
  initial,
  destinations,
  categories,
  close,
  refresh,
  notify,
}: {
  initial: Publication;
  destinations: Destination[];
  categories: string[];
  close: () => void;
  refresh: () => void;
  notify: (s: string) => void;
}) {
  const [mode, setMode] = useState(initial.mode),
    [scope, setScope] = useState(destinations[0].scope),
    [category, setCategory] = useState(''),
    [name, setName] = useState(''),
    [url, setUrl] = useState(''),
    [files, setFiles] = useState<Entry[]>(() => (initial.files ?? []).map(entry)),
    [busy, setBusy] = useState(false),
    [drag, setDrag] = useState(false),
    [error, setError] = useState('');
  const running = useRef(false),
    linkRequest = useRef<{ signature: string; id: string } | null>(null),
    listID = useId();
  const done = files.filter((f) => f.state === 'done').length;
  const locked = busy || done > 0;
  const addFiles = (incoming: File[]) => {
    if (running.current) return;
    setFiles((previous) => {
      const keys = new Set(
        previous.map((f) => JSON.stringify([f.file.name, f.file.size, f.file.lastModified])),
      );
      const added = incoming.filter((f) => {
        const key = JSON.stringify([f.name, f.size, f.lastModified]);
        if (keys.has(key)) return false;
        keys.add(key);
        return true;
      });
      return [...previous, ...added.map(entry)];
    });
  };
  const dismiss = () => {
    if (!running.current) close();
  };
  async function publish(e: FormEvent) {
    e.preventDefault();
    if (running.current) return;
    const pending = files.filter((f) => f.state !== 'done');
    if (mode === 'upload' && !pending.length) return;
    running.current = true;
    setBusy(true);
    setError('');
    const endpoint = scope + '/materials';
    const update = (key: string, state: Entry['state'], error?: string) =>
      setFiles((items) => items.map((item) => (item.key === key ? { ...item, state, error } : item)));
    try {
      if (mode === 'link') {
        const address = new URL(url);
        if (!['http:', 'https:'].includes(address.protocol) || address.username || address.password)
          throw Error('Укажите адрес http или https.');
        const payload = {
          name: name.trim() || address.hostname,
          url: address.href,
          category: category.trim(),
        };
        const signature = JSON.stringify([endpoint, payload]);
        if (linkRequest.current?.signature !== signature)
          linkRequest.current = { signature, id: newUUID() };
        await api(endpoint, 'POST', { ...payload, request_id: linkRequest.current.id });
      } else {
        let failed = false,
          added = false;
        for (const { key, file } of pending) {
          update(key, 'sending');
          try {
            if (file.size === 0) throw Error('Файл пуст.');
            if (file.size > 80 * 1024 * 1024) throw Error('Файл больше 80 МБ.');
            const data = new FormData();
            data.set('file', file);
            data.set('category', category.trim());
            data.set('request_id', key);
            await api(endpoint, 'POST', data);
            update(key, 'done');
            added = true;
          } catch (e) {
            failed = true;
            update(key, 'error', message(e));
          }
        }
        if (added) refresh();
        if (failed) {
          setError('Проверьте отмеченные файлы. Можно повторить загрузку или убрать их из списка.');
          return;
        }
      }
      if (mode === 'link') refresh();
      notify(mode === 'link' ? 'Ссылка размещена' : 'Размещено файлов: ' + files.length);
      close();
    } catch (e) {
      setError(message(e));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return (
    <Dialog title="Разместить материал" close={dismiss}>
      <form className="form publisher" onSubmit={publish}>
        {destinations.length > 1 ? (
          <label>
            Куда разместить
            <select value={scope} disabled={locked} onChange={(e) => setScope(e.target.value)}>
              {destinations.map((d) => (
                <option key={d.scope} value={d.scope}>
                  {d.label}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p className="publisher-destination">{destinations[0].label}</p>
        )}
        <div className="publisher-modes" aria-label="Вид материала">
          <button
            type="button"
            aria-pressed={mode === 'upload'}
            disabled={locked}
            onClick={() => {
              setMode('upload');
              setError('');
            }}
          >
            <FilePlus2 size={16} /> Файлы
          </button>
          <button
            type="button"
            aria-pressed={mode === 'link'}
            disabled={locked}
            onClick={() => {
              setMode('link');
              setError('');
            }}
          >
            <Link2 size={16} /> Ссылка
          </button>
        </div>
        {mode === 'upload' ? (
          <>
            <label
              className={'publisher-drop' + (drag ? ' dragging' : '')}
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (!busy) setDrag(true);
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setDrag(false);
                addFiles(Array.from(e.dataTransfer.files));
              }}
            >
              <Upload size={20} />
              <strong>Выберите или перетащите файлы</strong>
              <small>До 80 МБ каждый</small>
              <input
                type="file"
                aria-label="Файл"
                accept={accepted}
                multiple
                disabled={busy}
                onChange={(e) => {
                  addFiles(Array.from(e.currentTarget.files ?? []));
                  e.currentTarget.value = '';
                }}
              />
            </label>
            {!!files.length && (
              <ul className="publisher-queue" aria-live="polite">
                {files.map(({ key, file, state, error }) => (
                  <li key={key}>
                    <div>
                      <strong>{file.name}</strong>
                      <small className={error ? 'inline-error' : undefined}>
                        {error ??
                          (state === 'done'
                            ? 'Размещён'
                            : state === 'sending'
                              ? 'Загружается…'
                              : file.size < 1024 * 1024
                                ? Math.max(1, Math.round(file.size / 1024)) + ' КБ'
                                : (file.size / 1024 / 1024).toFixed(1) + ' МБ')}
                      </small>
                    </div>
                    {state === 'done' ? (
                      <Check size={16} aria-label="Размещён" />
                    ) : (
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={'Убрать ' + file.name}
                        disabled={busy}
                        onClick={() => {
                          setFiles((items) => items.filter((f) => f.key !== key));
                          setError('');
                        }}
                      >
                        <X size={15} />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <>
            <label>
              Адрес
              <input
                type="url"
                required
                maxLength={4000}
                value={url}
                disabled={busy}
                placeholder="https://"
                onChange={(e) => setUrl(e.target.value)}
              />
            </label>
            <label>
              Название
              <input
                maxLength={130}
                value={name}
                disabled={busy}
                placeholder="По умолчанию — название сайта"
                onChange={(e) => setName(e.target.value)}
              />
            </label>
          </>
        )}
        <label>
          Группа
          <input
            maxLength={130}
            list={listID}
            value={category}
            disabled={locked}
            placeholder="Без группы"
            onChange={(e) => setCategory(e.target.value)}
          />
          <datalist id={listID}>
            {[...new Set(categories.filter(Boolean))].map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>
        {error && (
          <p role="alert" className="inline-error">
            {error}
          </p>
        )}
        <footer className="form-footer">
          <button type="button" className="button secondary" disabled={busy} onClick={dismiss}>
            {done ? 'Закрыть' : 'Отмена'}
          </button>
          <button
            className="button primary"
            disabled={busy || (mode === 'upload' && files.length === done)}
          >
            {busy
              ? 'Размещаем…'
              : mode === 'link'
                ? 'Добавить ссылку'
                : files.some((f) => f.state === 'error')
                  ? 'Повторить загрузку'
                  : 'Загрузить'}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}
