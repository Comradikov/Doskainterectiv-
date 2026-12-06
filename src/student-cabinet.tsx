import { useState } from 'react';
import { BookOpen, Folder, Link2, RefreshCw } from 'lucide-react';
import { Assignments, MaterialList } from './material-ui';
import { Dialog, Form, field } from './dialog';
import type { User, Workspace } from './types';

const tabs = [
  { path: '/student', name: 'Занятия' },
  { path: '/student/materials', name: 'Материалы' },
  { path: '/student/assignments', name: 'Задания' },
] as const;

export function StudentCabinet({
  workspace,
  user,
  path,
  navigate,
  refresh,
  loading,
  error,
  notify,
}: {
  workspace: Workspace;
  user: User;
  path: string;
  navigate: (path: string) => void;
  refresh: () => void;
  loading: boolean;
  error: string;
  notify: (msg: string) => void;
}) {
  const [invite, setInvite] = useState(false);
  const active = tabs.find((t) => t.path === path) ?? tabs[0];
  const materials = workspace.materials ?? [],
    assignments = workspace.assignments ?? [];
  const boards = workspace.boards.filter((b) => !b.archived && !b.is_template);
  const folders = workspace.folders ?? [],
    courses = workspace.courses,
    lessons = workspace.lessons.filter((l) => !l.archived);
  const collections = [
    ...folders.map((f) => ({ id: f.id, name: f.name, kind: 'Папка', path: '/folders/' + f.id })),
    ...courses.map((c) => ({ id: c.id, name: c.name, kind: 'Курс', path: '/courses/' + c.id })),
  ];
  const lessonIDs = new Set(lessons.map((l) => l.id));
  const lessonBoards = new Map<string, typeof boards>();
  for (const b of boards) {
    const group = lessonBoards.get(b.lesson_id);
    if (group) group.push(b);
    else lessonBoards.set(b.lesson_id, [b]);
  }
  const sections = [
    {
      label: 'Мои занятия',
      icon: BookOpen,
      entries: [
        ...lessons.map((l) => {
          const items = lessonBoards.get(l.id) ?? [];
          return {
            id: l.id,
            name: l.name,
            path: items.length === 1 ? '/boards/' + items[0].id : '/lessons/' + l.id,
            detail: items.length > 1 ? l.course_name + ' · Досок: ' + items.length : l.course_name,
          };
        }),
        ...boards
          .filter((b) => !lessonIDs.has(b.lesson_id))
          .map((b) => ({ id: b.id, name: b.name, path: '/boards/' + b.id, detail: 'Доска по ссылке' })),
      ],
    },
    {
      label: 'Папки и курсы',
      icon: Folder,
      entries: collections.map((c) => ({ ...c, detail: c.kind })),
    },
  ];
  return (
    <main className="dashboard library student-cabinet">
      <div className="library-inner">
        <header className="library-heading">
          <div>
            <h1>Кабинет ученика</h1>
            <p>{user.name}</p>
          </div>
          <div className="folder-actions">
            <button className="button secondary" onClick={() => setInvite(true)}>
              <Link2 size={16} />
              Открыть приглашение
            </button>
            <button
              className="icon-button outlined"
              aria-label="Обновить кабинет"
              title="Обновить кабинет"
              disabled={loading}
              onClick={refresh}
            >
              <RefreshCw size={16} />
            </button>
          </div>
        </header>
        <nav className="folder-tabs" aria-label="Разделы кабинета">
          {tabs.map((t, i) => (
            <button
              key={t.path}
              aria-current={t === active ? 'page' : undefined}
              onClick={() => navigate(t.path)}
            >
              {t.name}
              {i > 0 && <span>{i === 1 ? materials.length : assignments.length}</span>}
            </button>
          ))}
        </nav>
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
        {loading &&
        !materials.length &&
        !assignments.length &&
        !sections.some((s) => s.entries.length) ? (
          <p role="status">Открываем кабинет…</p>
        ) : active === tabs[1] ? (
          <MaterialList
            materials={materials}
            manage={false}
            searchable
            ns={user.id}
            refresh={refresh}
            notify={notify}
          />
        ) : active === tabs[2] ? (
          <Assignments
            items={assignments}
            manage={false}
            user={user}
            refresh={refresh}
            notify={notify}
          />
        ) : sections.some((s) => s.entries.length) ? (
          sections
            .filter((s) => s.entries.length)
            .map(({ label, icon: Icon, entries }) => (
              <section key={label} className="cabinet-section">
                <h2>{label}</h2>
                {entries.map((item) => (
                  <button className="library-row" key={item.id} onClick={() => navigate(item.path)}>
                    <span className="library-board-icon">
                      <Icon size={17} />
                    </span>
                    <span>
                      <strong>{item.name}</strong>
                      <small>{item.detail}</small>
                    </span>
                  </button>
                ))}
              </section>
            ))
        ) : (
          <div className="folder-empty">
            <BookOpen size={22} />
            <p>
              Пока нет занятий. Сообщите преподавателю email своего аккаунта или откройте его
              приглашение.
            </p>
          </div>
        )}
      </div>
      {invite && (
        <Dialog title="Открыть приглашение" close={() => setInvite(false)}>
          <Form
            label="Открыть"
            cancel={() => setInvite(false)}
            action={(d) => {
              const value = field(d, 'link').trim();
              let dest: URL;
              try {
                dest = new URL(value, location.origin);
              } catch {
                throw Error('Вставьте ссылку на занятие целиком.');
              }
              if (dest.origin !== location.origin || !/^\/share\/[a-f0-9]{64}\/?$/.test(dest.pathname))
                throw Error('Вставьте ссылку-приглашение с этого сервера Доски.');
              setInvite(false);
              navigate(dest.pathname.replace(/\/$/, ''));
            }}
          >
            <label>
              Ссылка от преподавателя
              <input
                name="link"
                type="text"
                inputMode="url"
                autoFocus
                required
                placeholder={location.origin + '/share/…'}
              />
            </label>
          </Form>
        </Dialog>
      )}
    </main>
  );
}
