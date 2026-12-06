import { useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ExternalLink,
  File,
  FileImage,
  FileText,
  ImagePlus,
  Link2,
  MoreHorizontal,
  Plus,
  Search,
  Upload,
} from 'lucide-react';
import { api, message } from './api';
import { MaterialPublisher } from './material-publisher';
import { Dialog, Form, field } from './dialog';
import { materialURL, pdfCanvas, pdfDocument } from './media';
import { cachedBlob } from './storage';
import type { Assignment, BoardItem, Material, User } from './types';

export function MaterialList({
  materials,
  manage,
  scope,
  refresh,
  destinationLabel,
  insert,
  ns,
  notify,
  search = '',
  searchable = false,
}: {
  materials: Material[];
  manage: boolean;
  scope?: string;
  destinationLabel?: string;
  refresh: () => void;
  insert?: (m: Material, page: number, w: number, h: number, pick: boolean) => void;
  ns?: string;
  notify: (msg: string) => void;
  search?: string;
  searchable?: boolean;
}) {
  const [dialog, setDialog] = useState<'upload' | 'link' | null>(null),
    [previewID, setPreviewID] = useState<string | null>(null),
    [edit, setEdit] = useState<Material | null>(null),
    [remove, setRemove] = useState<Material | null>(null),
    [sort, setSort] = useState('category'),
    [filter, setFilter] = useState(search),
    [menu, setMenu] = useState<string | null>(null);
  useEffect(() => {
    setFilter(search);
  }, [search]);
  const preview = materials.find((m) => m.id === previewID);
  const visible = materials
    .filter((m) =>
      [m.name, m.category, m.scope_name, m.lesson_name]
        .join(' ')
        .toLowerCase()
        .includes(filter.toLowerCase()),
    )
    .sort((a, b) =>
      sort === 'date'
        ? b.created_at.localeCompare(a.created_at)
        : sort === 'name'
          ? a.name.localeCompare(b.name, 'ru')
          : (a.category || 'Я').localeCompare(b.category || 'Я', 'ru') ||
            a.name.localeCompare(b.name, 'ru'),
    );
  const groups = visible.reduce<Record<string, Material[]>>((o, m) => {
    const key = sort === 'category' ? m.category || 'Без группы' : 'Материалы';
    (o[key] ??= []).push(m);
    return o;
  }, Object.create(null));
  const open = (m: Material) => {
    if (m.external_url) {
      window.open(m.external_url, '_blank', 'noopener,noreferrer');
    } else setPreviewID(m.id);
  };
  return (
    <>
      {manage && scope && (
        <div className="material-actions">
          <button className="button secondary" onClick={() => setDialog('upload')}>
            <Upload size={16} /> Загрузить файл
          </button>
          <button
            className="button secondary"
            title="Добавить ссылку"
            aria-label="Добавить ссылку"
            onClick={() => setDialog('link')}
          >
            <Link2 size={17} /> Ссылка
          </button>
        </div>
      )}
      {searchable && (
        <div className="material-search">
          <Search size={15} />
          <input
            aria-label="Поиск материалов"
            placeholder="Поиск материалов…"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </div>
      )}
      {!!materials.length && (
        <div className="material-sort">
          <span>
            {visible.length}{' '}
            {visible.length === 1
              ? 'файл'
              : visible.length > 1 && visible.length < 5
                ? 'файла'
                : 'файлов'}
          </span>
          <select
            aria-label="Сортировка материалов"
            value={sort}
            onChange={(e) => setSort(e.target.value)}
          >
            <option value="category">По группам</option>
            <option value="date">По дате</option>
            <option value="name">По имени</option>
          </select>
        </div>
      )}
      {!visible.length && (
        <div className="empty-compact">
          <FileText size={23} />
          <p>{filter ? 'Материалы не найдены' : 'Материалов пока нет'}</p>
        </div>
      )}
      {Object.entries(groups).map(([group, items]) => (
        <section className="material-group" key={group}>
          {sort === 'category' && <h3>{group}</h3>}
          {items.map((m) => (
            <article className="material-row" key={m.id}>
              <button className="material-open" onClick={() => open(m)}>
                <MaterialIcon item={m} />
                <span>
                  <strong>{m.name}</strong>
                  <small>
                    {[m.external_url ? 'Ссылка' : formatFile(m), m.scope_name || m.lesson_name]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </span>
              </button>
              <button
                className="icon-button material-more"
                title="Действия с материалом"
                aria-label={'Действия · ' + m.name}
                onClick={() => setMenu(menu === m.id ? null : m.id)}
              >
                <MoreHorizontal size={17} />
              </button>
              {menu === m.id && (
                <div className="popover material-menu">
                  {m.external_url ? (
                    <a href={m.external_url} target="_blank" rel="noreferrer">
                      <ExternalLink size={15} /> Открыть ссылку
                    </a>
                  ) : (
                    <>
                      <button
                        onClick={() => {
                          setMenu(null);
                          setPreviewID(m.id);
                        }}
                      >
                        <FileText size={15} /> Предпросмотр
                      </button>
                      <a
                        href={materialURL(m.id) + (m.id === 'sample-pdf' ? '' : '?download=1')}
                        download={m.name}
                      >
                        <ArrowDownToLine size={15} /> Скачать
                      </a>
                    </>
                  )}
                  {insert &&
                    (m.content_type === 'application/pdf' || m.content_type.startsWith('image/')) && (
                      <button
                        onClick={() => {
                          setMenu(null);
                          setPreviewID(m.id);
                        }}
                      >
                        <ImagePlus size={15} /> Добавить на доску
                      </button>
                    )}
                  {manage && (
                    <>
                      <button
                        onClick={() => {
                          setMenu(null);
                          setEdit(m);
                        }}
                      >
                        Переименовать или сгруппировать
                      </button>
                      <button
                        className="danger"
                        onClick={() => {
                          setMenu(null);
                          setRemove(m);
                        }}
                      >
                        Удалить материал
                      </button>
                    </>
                  )}
                </div>
              )}
            </article>
          ))}
        </section>
      ))}
      {dialog && scope && (
        <MaterialPublisher
          initial={{ mode: dialog }}
          destinations={[{ scope, label: destinationLabel ?? 'Материалы урока' }]}
          categories={materials.map((m) => m.category)}
          close={() => setDialog(null)}
          refresh={refresh}
          notify={notify}
        />
      )}
      {preview && (
        <MaterialPreview
          material={preview}
          ns={ns}
          close={() => setPreviewID(null)}
          insert={
            insert &&
            ((m, pick) => {
              insert(preview, m.page, m.w, m.h, pick);
              setPreviewID(null);
              if (!pick) notify('Материал добавлен на доску');
            })
          }
        />
      )}
      {edit && (
        <Dialog title="Изменить материал" close={() => setEdit(null)}>
          <Form
            cancel={() => setEdit(null)}
            action={async (d) => {
              await api('/materials/' + edit.id, 'PATCH', {
                name: field(d, 'name'),
                category: field(d, 'category'),
              });
              setEdit(null);
              refresh();
            }}
          >
            <label>
              Название
              <input name="name" required defaultValue={edit.name} />
            </label>
            <label>
              Группа
              <input name="category" defaultValue={edit.category} />
            </label>
          </Form>
        </Dialog>
      )}
      {remove && (
        <Dialog title="Удалить материал" close={() => setRemove(null)}>
          <Form
            label="Удалить"
            cancel={() => setRemove(null)}
            action={async () => {
              await api('/materials/' + remove.id, 'DELETE');
              setRemove(null);
              refresh();
              notify('Материал удалён');
            }}
          >
            <p>Удалить «{remove.name}» из материалов?</p>
          </Form>
        </Dialog>
      )}
    </>
  );
}
function formatFile(m: Material) {
  const ext = m.name.split('.').at(-1)?.toUpperCase();
  const size =
    m.size >= 1048576
      ? (m.size / 1048576).toFixed(1) + ' МБ'
      : Math.max(1, Math.round(m.size / 1024)) + ' КБ';
  return (ext || 'Файл') + ' · ' + size;
}
function MaterialIcon({ item: m }: { item: Material }) {
  const image = m.content_type.startsWith('image/'),
    pdf = m.content_type === 'application/pdf';
  return (
    <span
      className={
        'file-icon ' +
        (pdf ? 'file-pdf' : image ? 'file-image' : m.external_url ? 'file-link' : 'file-doc')
      }
    >
      {pdf ? (
        <FileText size={18} />
      ) : image ? (
        <FileImage size={18} />
      ) : m.external_url ? (
        <Link2 size={17} />
      ) : (
        <File size={17} />
      )}
    </span>
  );
}
function MaterialPreview({
  material: m,
  ns,
  close,
  insert,
}: {
  material: Material;
  ns?: string;
  close: () => void;
  insert?: (v: { page: number; w: number; h: number }, pick: boolean) => void;
}) {
  const [page, setPage] = useState(1),
    [count, setCount] = useState(0),
    [src, setSrc] = useState(''),
    [body, setBody] = useState(''),
    [error, setError] = useState(''),
    [ready, setReady] = useState(false);
  const dims = useRef({ w: 600, h: 800 }),
    pdfHost = useRef<HTMLDivElement>(null);
  const pdf = m.content_type === 'application/pdf',
    image = m.content_type.startsWith('image/'),
    plain = m.content_type.startsWith('text/'),
    office = m.content_type.includes('officedocument'),
    media = /^(audio|video)\//.test(m.content_type);
  useEffect(() => {
    let stopped = false,
      local = '';
    setError('');
    setReady(false);
    void (async () => {
      try {
        if (pdf) {
          const doc = await pdfDocument(m.id, undefined, ns),
            canvas = await pdfCanvas(m.id, page, undefined, ns);
          if (stopped) return;
          canvas.setAttribute('role', 'img');
          canvas.setAttribute('aria-label', 'Страница PDF ' + page);
          pdfHost.current?.replaceChildren(canvas);
          dims.current = { w: canvas.width, h: canvas.height };
          setCount(doc.numPages);
          setReady(true);
        } else if (image || plain || office || media) {
          const blob = await cachedBlob(materialURL(m.id), ns);
          if (stopped) return;
          if (plain) {
            setBody(await blob.slice(0, 131072).text());
            setReady(true);
          } else if (office) {
            const data = await officeText(blob, m.content_type);
            if (!stopped) {
              setBody(data);
              setReady(true);
            }
          } else {
            local = URL.createObjectURL(blob);
            setSrc(local);
            if (!image) setReady(true);
          }
        }
      } catch (e) {
        if (!stopped) setError(message(e));
      }
    })();
    return () => {
      stopped = true;
      if (local) URL.revokeObjectURL(local);
    };
  }, [m.id, page, ns, pdf, image, plain, office, media, m.content_type]);
  return (
    <Dialog title={m.name} subtitle={formatFile(m)} close={close} wide>
      {error && (
        <p role="alert" className="inline-error">
          {error}
        </p>
      )}
      {!error && !ready && (
        <p role="status" className="muted">
          Открываем материал…
        </p>
      )}
      <div className="preview-area">
        {pdf && <div ref={pdfHost} className="pdf-preview" />}
        {image && src && (
          <img
            src={src}
            alt={m.name}
            onLoad={(e) => {
              dims.current = { w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight };
              setReady(true);
            }}
          />
        )}
        {(plain || office) && ready && (
          <pre className="text-preview">{body || 'Документ не содержит текста'}</pre>
        )}
        {media &&
          src &&
          (m.content_type.startsWith('audio/') ? (
            <audio controls src={src} />
          ) : (
            <video controls src={src} />
          ))}
      </div>
      <footer className="form-footer preview-footer">
        {pdf && count > 0 && (
          <div className="pager">
            <button
              className="button secondary small"
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
            >
              Назад
            </button>
            <span>
              {page} / {count}
            </span>
            <button
              className="button secondary small"
              disabled={page >= count}
              onClick={() => setPage(page + 1)}
            >
              Далее
            </button>
          </div>
        )}
        <a
          className="button secondary"
          href={materialURL(m.id) + (m.id === 'sample-pdf' ? '' : '?download=1')}
          download={m.name}
        >
          <ArrowDownToLine size={16} /> Скачать
        </a>
        {(pdf || image) && insert && (
          <>
            <button
              className="button secondary"
              disabled={!ready}
              onClick={() => insert({ page, ...dims.current }, true)}
            >
              Указать место
            </button>
            <button
              className="button primary"
              disabled={!ready}
              onClick={() => insert({ page, ...dims.current }, false)}
            >
              <ImagePlus size={16} /> На доску
            </button>
          </>
        )}
      </footer>
    </Dialog>
  );
}
async function officeText(blob: Blob, kind: string) {
  if (blob.size > 20 << 20)
    throw Error('Для предварительного просмотра документ должен быть меньше 20 МБ');
  const { unzipSync } = await import('fflate');
  const word = kind.includes('wordprocessingml');
  let total = 0;
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()), {
    filter: (f) => {
      const allowed = word
        ? f.name === 'word/document.xml'
        : /^ppt\/slides\/slide\d+\.xml$/.test(f.name);
      if (!allowed || f.originalSize > 1024 * 1024 || total + f.originalSize > 4 * 1024 * 1024)
        return false;
      total += f.originalSize;
      return true;
    },
  });
  const decoder = new TextDecoder(),
    parser = new DOMParser();
  return Object.keys(files)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .map((key, i) => {
      const doc = parser.parseFromString(decoder.decode(files[key]), 'application/xml');
      const paragraphs = Array.from(doc.getElementsByTagNameNS('*', 'p')).map((p) =>
        Array.from(p.getElementsByTagNameNS('*', 't'))
          .map((t) => t.textContent)
          .join(''),
      );
      return (word ? '' : 'Слайд ' + (i + 1) + '\n') + paragraphs.filter(Boolean).join('\n');
    })
    .join('\n\n');
}
export function Assignments({
  items,
  scope,
  manage,
  user,
  refresh,
  notify,
}: {
  items: Assignment[];
  scope?: string;
  manage: boolean;
  user?: User;
  refresh: () => void;
  notify: (s: string) => void;
}) {
  const [add, setAdd] = useState(false),
    [selectedID, setSelectedID] = useState<string | null>(null),
    [answers, setAnswers] = useState<
      { name: string; email: string; body: string; updated_at: string }[] | null
    >(null);
  const selected = items.find((a) => a.id === selectedID);
  return (
    <>
      {!items.length && (
        <div className="empty-compact">
          <FileText size={22} />
          <p>Заданий пока нет</p>
        </div>
      )}
      <div className="assignments">
        {items.map((a) => (
          <button
            className="assignment-card"
            key={a.id}
            onClick={() => {
              setSelectedID(a.id);
              setAnswers(null);
            }}
          >
            <strong>{a.name}</strong>
            {a.scope_name && <span>{a.scope_name}</span>}
            <span>
              {a.due_date
                ? 'До ' + new Date(a.due_date + 'T12:00:00').toLocaleDateString('ru-RU')
                : 'Без срока'}
              {a.submission ? ' · Ответ отправлен' : user?.role === 'student' ? ' · К выполнению' : ''}
            </span>
          </button>
        ))}
      </div>
      {manage && (
        <button className="button secondary" onClick={() => setAdd(true)}>
          <Plus size={16} /> Новое задание
        </button>
      )}
      {add && (
        <Dialog title="Новое задание" close={() => setAdd(false)}>
          <Form
            label="Создать"
            cancel={() => setAdd(false)}
            action={async (d) => {
              await api(scope + '/assignments', 'POST', {
                name: field(d, 'name'),
                body: field(d, 'body'),
                date: field(d, 'date'),
              });
              setAdd(false);
              refresh();
              notify('Задание создано');
            }}
          >
            <label>
              Название
              <input name="name" required />
            </label>
            <label>
              Условие
              <textarea name="body" rows={5} required />
            </label>
            <label>
              Срок сдачи
              <input name="date" type="date" />
            </label>
          </Form>
        </Dialog>
      )}
      {selected && (
        <Dialog title={selected.name} close={() => setSelectedID(null)}>
          <p className="long-text">{selected.body}</p>
          {manage && (
            <button
              className="button secondary"
              onClick={() =>
                void api<typeof answers>('/assignments/' + selected.id + '/submissions')
                  .then(setAnswers)
                  .catch((e) => notify(message(e)))
              }
            >
              Посмотреть ответы
            </button>
          )}
          {answers &&
            (answers.length ? (
              <div className="assignments">
                {answers.map((a) => (
                  <article className="assignment-card" key={a.email}>
                    <strong>{a.name}</strong>
                    <span>{a.email}</span>
                    <p className="long-text">{a.body}</p>
                  </article>
                ))}
              </div>
            ) : (
              <p className="muted">Ответов пока нет</p>
            ))}
          {!manage && user && (
            <Form
              label="Отправить ответ"
              action={async (d) => {
                await api('/assignments/' + selected.id + '/submission', 'PUT', {
                  body: field(d, 'body'),
                });
                setSelectedID(null);
                refresh();
                notify('Ответ сохранён');
              }}
            >
              <label>
                Ваш ответ
                <textarea name="body" rows={4} required defaultValue={selected.submission ?? ''} />
              </label>
            </Form>
          )}
        </Dialog>
      )}
    </>
  );
}
export function materialObject(
  m: Material,
  page: number,
  w: number,
  h: number,
  x: number,
  y: number,
  boardPage: string,
): BoardItem {
  const width = Math.min(540, w),
    height = (h * width) / w;
  return {
    kind: m.content_type === 'application/pdf' ? 'pdf' : 'image',
    material: m.id,
    pdfPage: page,
    page: boardPage,
    x,
    y,
    w: width,
    h: height,
    order: Date.now(),
  };
}
