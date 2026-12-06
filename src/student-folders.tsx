import { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Copy,
  Folder,
  FolderPlus,
  Layers3,
  Link2,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  Search,
  Upload,
  UserRound,
  Trash2,
} from 'lucide-react';
import { api, message, stored } from './api';
import { Dialog, Form, field } from './dialog';
import { MaterialPublisher, type Publication } from './material-publisher';
import { MaterialList, Assignments } from './material-ui';
import { TrashButton, type TrashTarget } from './trash';
import { ShareDialog } from './share-ui';
import { subjects } from './subjects';
import type { BoardInfo, Course, FolderStudent, StudentFolder, User, Workspace } from './types';

export function FolderList({
  folders,
  navigate,
  askTrash,
}: {
  folders: Course[];
  navigate: (p: string) => void;
  askTrash: (t: TrashTarget) => void;
}) {
  return (
    <div className="student-folders">
      {folders.map((f) => (
        <div key={f.id} className="managed-row">
          <button className="student-folder" onClick={() => navigate('/folders/' + f.id)}>
            <Folder size={23} />
            <span>
              <strong>{f.name}</strong>
              {(f.subject || (f.student_name && f.student_name !== f.name)) && (
                <small>
                  {[f.student_name !== f.name && f.student_name, f.subject].filter(Boolean).join(' · ')}
                </small>
              )}
            </span>
          </button>
          {f.managed && (
            <TrashButton open={askTrash} target={{ kind: 'folders', id: f.id, name: f.name }} />
          )}
        </div>
      ))}
    </div>
  );
}

export function FolderDirectory({
  folders,
  askTrash,
  create,
  navigate,
  error,
}: {
  folders: Course[];
  askTrash: (t: TrashTarget) => void;
  create?: () => void;
  navigate: (p: string) => void;
  error: string;
}) {
  const [search, setSearch] = useState('');
  const matches = folders.filter((f) =>
    [f.name, f.subject, f.student_name]
      .join(' ')
      .toLocaleLowerCase()
      .includes(search.trim().toLocaleLowerCase()),
  );
  return (
    <main className="dashboard library">
      <div className="library-inner">
        <header className="library-heading">
          <div>
            <h1>Папки учеников</h1>
            <p>Занятия и материалы каждого ученика в одном месте.</p>
          </div>
          {create && (
            <button className="button primary" onClick={create}>
              <FolderPlus size={17} />
              Новая папка
            </button>
          )}
        </header>
        {error && (
          <p role="alert" className="inline-error">
            {error}
          </p>
        )}
        {folders.length > 0 && (
          <label className="library-search folder-search">
            <Search size={16} />
            <input
              type="search"
              aria-label="Найти ученика"
              placeholder="Название, имя или класс"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
        )}
        {matches.length ? (
          <FolderList askTrash={askTrash} folders={matches} navigate={navigate} />
        ) : (
          <p className="folder-empty">{search ? 'Ученик не найден' : 'Папок пока нет'}</p>
        )}
      </div>
    </main>
  );
}

function StudentPicker({ choose }: { choose: (s: FolderStudent) => void }) {
  const [search, setSearch] = useState('');
  const query = search.trim();
  const [result, setResult] = useState<{ query: string; students: FolderStudent[]; error?: string }>();
  useEffect(() => {
    const abort = new AbortController();
    const timer = window.setTimeout(
      async () => {
        try {
          const students = await api<FolderStudent[]>(
            '/folder-students?q=' + encodeURIComponent(query),
            'GET',
            undefined,
            abort.signal,
          );
          if (!abort.signal.aborted) setResult({ query, students });
        } catch (e) {
          if (!abort.signal.aborted) setResult({ query, students: [], error: message(e) });
        }
      },
      query ? 200 : 0,
    );
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [query]);
  const current = result?.query === query ? result : undefined;
  return (
    <div className="student-picker">
      <label>
        Выберите ученика
        <input
          data-dialog-entry="folder-student"
          type="search"
          value={search}
          maxLength={254}
          placeholder="Имя вашего ученика или полный email"
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (current?.students.length === 1) choose(current.students[0]);
            }
          }}
        />
      </label>
      {!current ? (
        <small role="status">Ищем учеников…</small>
      ) : current.error ? (
        <p role="alert" className="inline-error">
          {current.error}
        </p>
      ) : current.students.length ? (
        <ul aria-label="Ученики">
          {current.students.map((s) => (
            <li key={s.id}>
              <button type="button" onClick={() => choose(s)}>
                <UserRound size={17} />
                <span>
                  <strong>{s.name}</strong>
                  <small>{s.email}</small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <small role="status">
          {query
            ? 'Ученик не найден. Проверьте email, указанный при регистрации.'
            : 'Чтобы добавить нового ученика, введите email его аккаунта.'}
        </small>
      )}
    </div>
  );
}
export function FolderForm({
  existing,
  close,
  done,
}: {
  existing?: StudentFolder;
  close: () => void;
  done: (folder: Course) => void;
}) {
  const original = useRef({
    student: existing?.student ?? null,
    permission: existing?.student_permission ?? 'view',
  }).current;
  const [student, setStudent] = useState<FolderStudent | null>(original.student);
  const [mode, setMode] = useState<'pick' | 'chosen' | 'later'>(original.student ? 'chosen' : 'pick');
  const [permission, setPermission] = useState<'view' | 'edit'>(original.permission);
  const [name, setName] = useState(existing?.name ?? '');
  const choose = (next: FolderStudent) => {
    if (!name.trim() || name === student?.name) setName(next.name);
    if (student?.id !== next.id) setPermission('view');
    setStudent(next);
    setMode('chosen');
  };
  const defer = () => {
    setStudent(null);
    setPermission('view');
    setMode('later');
  };
  const changedStudent = student?.id !== original.student?.id || permission !== original.permission;
  return (
    <Dialog
      title={existing ? 'Настройки папки' : 'Новая папка ученика'}
      close={close}
      focusEntry={mode === 'pick' ? 'folder-student' : 'folder-name'}
    >
      <Form
        label={existing ? 'Сохранить' : 'Создать папку'}
        cancel={close}
        disabled={mode === 'pick'}
        action={async (data) => {
          const assignment =
            !existing || changedStudent
              ? {
                  student_id: student?.id ?? '',
                  student_permission: permission,
                  previous_student_id: existing ? (original.student?.id ?? '') : undefined,
                }
              : {};
          done(
            await api<Course>(
              existing ? '/folders/' + existing.id : '/folders',
              existing ? 'PATCH' : 'POST',
              {
                name: name.trim(),
                subject: field(data, 'subject').trim(),
                discipline: field(data, 'discipline'),
                description: existing?.description ?? '',
                ...assignment,
              },
            ),
          );
        }}
      >
        <section className="folder-account" aria-label="Аккаунт ученика">
          {mode === 'pick' ? (
            <>
              <StudentPicker choose={choose} />
              <div className="student-picker-actions">
                {student && (
                  <button
                    type="button"
                    className="button secondary small"
                    onClick={() => setMode('chosen')}
                  >
                    Оставить текущего
                  </button>
                )}
                <button type="button" className="button secondary small" onClick={defer}>
                  {original.student ? 'Снять назначение' : 'Выбрать позже'}
                </button>
              </div>
            </>
          ) : mode === 'chosen' && student ? (
            <>
              <div className="chosen-student">
                <UserRound size={18} />
                <div>
                  <strong>{student.name}</strong>
                  <small>{student.email}</small>
                </div>
                <button type="button" className="button secondary small" onClick={() => setMode('pick')}>
                  Сменить
                </button>
              </div>
              <label>
                Доступ к доскам
                <select
                  value={permission}
                  onChange={(e) => setPermission(e.target.value as 'view' | 'edit')}
                >
                  <option value="view">Только просмотр</option>
                  <option value="edit">Совместное редактирование</option>
                </select>
              </label>
              <small>После сохранения ученик увидит папку, материалы и задания в своём кабинете.</small>
            </>
          ) : (
            <div className="chosen-student">
              <div>Ученик не назначен</div>
              <button type="button" className="button secondary small" onClick={() => setMode('pick')}>
                Выбрать ученика
              </button>
            </div>
          )}
          {original.student && original.student.id !== student?.id && (
            <small>
              После сохранения назначение для {original.student.name} будет снято. Выданные ссылки
              управляются в разделе «Поделиться».
            </small>
          )}
        </section>
        <label>
          Название папки
          <input
            data-dialog-entry="folder-name"
            name="name"
            required
            value={name}
            maxLength={130}
            placeholder="Например, подготовка к ОГЭ"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          Класс или группа
          <input
            name="subject"
            maxLength={90}
            defaultValue={existing?.subject}
            placeholder="Например, 9 класс · ОГЭ"
          />
        </label>
        <label>
          Основной предмет
          <select name="discipline" defaultValue={existing?.discipline ?? 'other'}>
            <option value="other">Без привязки к предмету</option>
            <option value="algebra">Алгебра</option>
            <option value="geometry">Геометрия</option>
          </select>
        </label>
      </Form>
    </Dialog>
  );
}

function today() {
  const d = new Date();
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
}
const lessonDate = (date: string) =>
  new Date(date + 'T12:00:00').toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
export function FolderPage({
  id,
  askTrash,
  trashVersion,
  ns,
  user,
  workspace,
  navigate,
  refresh,
  notify,
}: {
  id: string;
  askTrash: (t: TrashTarget) => void;
  trashVersion: number;
  ns?: string;
  user?: User;
  workspace: Workspace;
  navigate: (s: string) => void;
  refresh: () => void;
  notify: (s: string) => void;
}) {
  const [folder, setFolder] = useState<StudentFolder>(),
    [error, setError] = useState(''),
    [version, reload] = useState(0);
  const [tab, setTab] = useState<'boards' | 'files' | 'tasks'>('boards');
  const [dialog, setDialog] = useState<'new' | 'copy' | 'edit' | 'share' | null>(null),
    [more, setMore] = useState(false);
  const [date, setDate] = useState(today),
    [name, setName] = useState(''),
    [search, setSearch] = useState('');
  const [publication, setPublication] = useState<Publication | null>(null),
    [drag, setDrag] = useState(false),
    depth = useRef(0);
  useEffect(() => {
    const abort = new AbortController();
    stored<StudentFolder>('/folders/' + id, ns, abort.signal)
      .then((v) => {
        if (!abort.signal.aborted) {
          setFolder(v);
          setError('');
        }
      })
      .catch((e) => {
        if (!abort.signal.aborted) {
          setFolder(undefined);
          setError(message(e));
        }
      });
    return () => abort.abort();
  }, [id, ns, version, trashVersion]);
  useEffect(() => {
    const online = () => reload((v) => v + 1);
    window.addEventListener('online', online);
    window.addEventListener('focus', online);
    return () => {
      window.removeEventListener('online', online);
      window.removeEventListener('focus', online);
    };
  }, []);
  const changed = () => {
    reload((v) => v + 1);
    refresh();
  };
  if (!folder)
    return (
      <main className="dashboard library">
        <p role="status">{error || 'Открываем папку…'}</p>
        {error && (
          <button
            className="button secondary"
            onClick={() => navigate(user?.role === 'student' ? '/student' : '/folders')}
          >
            {user?.role === 'student' ? 'В мой кабинет' : 'К списку учеников'}
          </button>
        )}
      </main>
    );
  const manage = folder.permission === 'manage',
    current = folder.boards.filter((b) => !b.archived),
    last = current[0],
    templates = workspace.boards.filter((b) => b.is_template && b.owned);
  const copies = workspace.boards.filter((b) => b.owned && !b.is_template);
  const openNew = (mode: 'new' | 'copy') => {
    setMore(false);
    setName('');
    setDate(today());
    setDialog(mode);
  };
  const startLesson = async (data: FormData) => {
    const board = await api<BoardInfo>('/folders/' + id + '/boards', 'POST', {
      name: field(data, 'name').trim() || folder.name + ' · ' + lessonDate(date),
      date,
      discipline: field(data, 'discipline'),
      source: field(data, 'source'),
    });
    changed();
    setDialog(null);
    navigate('/boards/' + board.id);
  };
  const destinations = [
    { scope: '/courses/' + id, label: 'Вся папка · ' + folder.name },
    ...[
      ...new Map([
        ...current.map((b) => [b.lesson_id, b.lesson_name ?? b.name] as const),
        ...workspace.lessons
          .filter((l) => l.course_id === id && !l.archived)
          .map((l) => [l.id, l.name] as const),
      ]).entries(),
    ].map(([key, title]) => ({ scope: '/lessons/' + key, label: 'Занятие · ' + title })),
  ];
  const openPublisher = (files?: File[]) => {
    setTab('files');
    setPublication({ mode: 'upload', files });
  };
  return (
    <main
      className="dashboard library cloud-folder"
      onDragEnter={(e) => {
        if (manage && !publication && e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          depth.current++;
          setDrag(true);
        }
      }}
      onDragOver={(e) => {
        if (manage && !publication && e.dataTransfer.types.includes('Files')) e.preventDefault();
      }}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1);
        if (!depth.current) setDrag(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        depth.current = 0;
        setDrag(false);
        if (manage && !publication && e.dataTransfer.files.length) {
          openPublisher(Array.from(e.dataTransfer.files));
        }
      }}
    >
      <div className="library-inner">
        <button
          className="folder-crumb"
          onClick={() => navigate(user?.role === 'student' ? '/student' : '/folders')}
        >
          <Folder size={15} />
          {user?.role === 'student' ? 'Мой кабинет' : 'Папки учеников'}
        </button>
        <header className="library-heading">
          <div>
            <h1>{folder.name}</h1>
            {folder.subject && <p>{folder.subject}</p>}
            {manage && (
              <button className="folder-assignee" onClick={() => setDialog('edit')}>
                <UserRound size={15} />
                {folder.student ? 'Ученик · ' + folder.student.name : 'Выбрать ученика'}
              </button>
            )}
          </div>
          {manage && (
            <div className="folder-actions">
              <button className="button primary" onClick={() => openNew('new')}>
                <Plus size={17} />
                Новое занятие
              </button>
              <button className="button secondary" onClick={() => openPublisher()}>
                <Upload size={16} /> Разместить материал
              </button>
              <button className="button secondary" onClick={() => setDialog('share')}>
                <Link2 size={16} />
                Поделиться
              </button>
              <div className="folder-menu">
                <button
                  className="icon-button"
                  aria-label="Действия с папкой"
                  aria-expanded={more}
                  onClick={() => setMore(!more)}
                >
                  <MoreHorizontal size={19} />
                </button>
                {more && (
                  <div className="popover">
                    <button
                      onClick={() => {
                        setMore(false);
                        setDialog('edit');
                      }}
                    >
                      <Pencil size={15} />
                      Настройки папки
                    </button>
                    <button
                      className="danger"
                      onClick={() => {
                        setMore(false);
                        askTrash({ kind: 'folders', id, name: folder.name });
                      }}
                    >
                      <Trash2 size={15} />
                      Удалить папку
                    </button>
                    {copies.length > 0 && (
                      <button onClick={() => openNew('copy')}>
                        <Copy size={15} />
                        Скопировать доску в папку
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </header>
        <nav className="folder-tabs" aria-label="Содержимое папки">
          {(
            [
              ['boards', 'Занятия', current.length],
              ['files', 'Материалы', folder.materials.length],
              ['tasks', 'Домашние задания', folder.assignments.length],
            ] as const
          ).map(([key, label, n]) => (
            <button
              key={key}
              aria-current={tab === key ? 'page' : undefined}
              onClick={() => setTab(key)}
            >
              {label}
              <span>{n}</span>
            </button>
          ))}
        </nav>

        {tab === 'boards' && (
          <>
            {last && !search && (
              <div className="resume-lesson">
                <div>
                  <small>Последнее занятие</small>
                  <strong>{last.name}</strong>
                </div>
                <button className="button secondary" onClick={() => navigate('/boards/' + last.id)}>
                  <Play size={15} />
                  Продолжить
                </button>
                {manage && (
                  <TrashButton
                    open={askTrash}
                    target={{ kind: 'boards', id: last.id, name: last.name, parent: folder.name }}
                  />
                )}
              </div>
            )}
            {current.length > 1 && (
              <label className="library-search folder-search">
                <Search size={16} />
                <input
                  aria-label="Найти занятие"
                  placeholder="Найти занятие"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </label>
            )}
            {current
              .filter(
                (b) =>
                  (search || b.id !== last?.id) && b.name.toLowerCase().includes(search.toLowerCase()),
              )
              .map((b) => (
                <div key={b.id} className="managed-row">
                  <button className="library-row" onClick={() => navigate('/boards/' + b.id)}>
                    <span className="library-board-icon">
                      <Layers3 size={18} />
                    </span>
                    <span>
                      <strong>{b.name}</strong>
                      <small>
                        {b.discipline && b.discipline !== 'other'
                          ? subjects[b.discipline].title
                          : 'Доска занятия'}
                      </small>
                    </span>
                    {b.lesson_date && <time>{lessonDate(b.lesson_date)}</time>}
                  </button>
                  {manage && (
                    <TrashButton
                      open={askTrash}
                      target={{ kind: 'boards', id: b.id, name: b.name, parent: folder.name }}
                    />
                  )}
                </div>
              ))}
            {!current.length && (
              <div className="folder-empty">
                <BookOpen size={23} />
                <p>{manage ? 'Создайте первое занятие для этого ученика.' : 'Занятий пока нет.'}</p>
              </div>
            )}
            {current.length > 0 &&
              !current.some((b) => b.name.toLowerCase().includes(search.toLowerCase())) && (
                <p className="muted">Занятие не найдено</p>
              )}
          </>
        )}
        {tab === 'files' && (
          <MaterialList
            materials={folder.materials}
            searchable
            manage={manage}
            ns={ns}
            notify={notify}
            refresh={changed}
          />
        )}
        {tab === 'tasks' && (
          <Assignments
            items={folder.assignments}
            manage={manage}
            scope={'/lessons/' + folder.homework_lesson_id}
            user={user}
            notify={notify}
            refresh={changed}
          />
        )}
        {drag && (
          <div className="folder-drop">
            <Upload size={26} />
            Добавить файлы в папку «{folder.name}»
          </div>
        )}
      </div>
      {publication && manage && (
        <MaterialPublisher
          initial={publication}
          destinations={destinations}
          categories={folder.materials.map((m) => m.category)}
          close={() => setPublication(null)}
          refresh={changed}
          notify={notify}
        />
      )}
      {(dialog === 'new' || dialog === 'copy') && (
        <Dialog
          title={dialog === 'copy' ? 'Скопировать доску в папку' : 'Новое занятие'}
          close={() => setDialog(null)}
        >
          <Form label="Открыть доску" action={startLesson} cancel={() => setDialog(null)}>
            <label>
              Название занятия
              <input
                autoFocus
                name="name"
                maxLength={96}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={folder.name + ' · ' + lessonDate(date)}
              />
            </label>
            <label>
              Дата занятия
              <input required type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
            <label>
              Предмет
              <select name="discipline" defaultValue={folder.discipline}>
                <option value="other">Другой предмет</option>
                <option value="algebra">Алгебра</option>
                <option value="geometry">Геометрия</option>
              </select>
            </label>
            {(dialog === 'copy' || templates.length > 0) && (
              <label>
                {dialog === 'copy' ? 'Исходная доска' : 'Начать с'}
                <select name="source" required={dialog === 'copy'}>
                  <option value="">{dialog === 'copy' ? 'Выберите доску' : 'Чистая доска'}</option>
                  {(dialog === 'copy' ? copies : templates).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </Form>
        </Dialog>
      )}
      {dialog === 'edit' && (
        <FolderForm
          existing={folder}
          close={() => setDialog(null)}
          done={() => {
            setDialog(null);
            changed();
          }}
        />
      )}
      {dialog === 'share' && (
        <ShareDialog
          scope={'/courses/' + id}
          close={() => setDialog(null)}
          notify={notify}
          explanation="Ссылка открывает все занятия, материалы и задания этой папки. Для доступа к одному занятию используйте «Поделиться» на его доске."
        />
      )}
    </main>
  );
}
