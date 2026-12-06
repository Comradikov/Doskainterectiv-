import { useEffect, useRef, useState } from 'react';
import { TrashButton, type TrashTarget } from './trash';
import { FolderList } from './student-folders';
import { Layers3, Plus, Search, FolderPlus } from 'lucide-react';
import { localDrafts } from './storage';
import { demoBoard } from './demo';
import { drawGeometry, drawPlot } from './draw';
import { examplePath, subjects, type Subject } from './subjects';
import type { Workspace } from './types';

function Example({ subject, open }: { subject: Subject; open: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const draw = () => {
      const w = canvas.clientWidth,
        h = canvas.clientHeight,
        dpr = Math.min(window.devicePixelRatio, 2);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const ctx = canvas.getContext('2d');
      if (!ctx || !w || !h) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (subject === 'algebra') {
        const plot = demoBoard.objects.find((o) => o.value?.kind === 'plot')!.value!.data!.plot!;
        drawPlot(ctx, plot, w, h);
      } else {
        const geometry = demoBoard.objects.find((o) => o.value?.kind === 'geometry')!.value!.data!
          .geometry!;
        drawGeometry(ctx, { ...geometry, scale: geometry.scale * 1.32, measurements: false }, w, h);
      }
    };
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    draw();
    return () => observer.disconnect();
  }, [subject]);
  return (
    <button className="library-example" onClick={open}>
      <canvas ref={ref} aria-hidden="true" />
      <span>
        <small>{subjects[subject].title}</small>
        <strong>{subjects[subject].example}</strong>
      </span>
    </button>
  );
}

export function BoardLibrary({
  workspace,
  askTrash,
  trashVersion,
  admin,
  signed,
  canCreate,
  busy,
  error,
  create,
  newFolder,
  navigate,
}: {
  workspace: Workspace;
  askTrash: (t: TrashTarget) => void;
  trashVersion: number;
  admin: boolean;
  signed: boolean;
  canCreate: boolean;
  busy: boolean;
  error: string;
  create: () => void;
  newFolder: () => void;
  navigate: (path: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [drafts, setDrafts] = useState<Awaited<ReturnType<typeof localDrafts>>>([]);
  useEffect(() => {
    let live = true;
    const reload = () =>
      void localDrafts()
        .then((v) => {
          if (live) setDrafts(v);
        })
        .catch(() => {});
    const external = (e: StorageEvent) => {
      if (e.key === 'doska-drafts-changed') reload();
    };
    reload();
    window.addEventListener('storage', external);
    return () => {
      live = false;
      window.removeEventListener('storage', external);
    };
  }, [trashVersion]);
  const lessons = new Map(workspace.lessons.map((l) => [l.id, l]));
  const active = workspace.boards.filter(
    (b) => !b.is_template && !b.archived && !lessons.get(b.lesson_id)?.archived,
  );
  const entries = active
    .map((board) => {
      const lesson = lessons.get(board.lesson_id);
      const title = board.name === 'Основная доска' && lesson ? lesson.name : board.name;
      return {
        board,
        title,
        context:
          (workspace.folders ?? []).find((f) => f.id === board.folder_id)?.name ??
          (board.personal && board.owned ? 'Личная доска' : lesson?.course_name || 'По приглашению'),
      };
    })
    .filter(({ title, context }) =>
      (title + ' ' + context).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
    );
  const examples = (
    <div className="library-examples">
      {(['algebra', 'geometry'] as const).map((s) => (
        <Example key={s} subject={s} open={() => navigate(examplePath(s))} />
      ))}
    </div>
  );
  return (
    <main className="dashboard library">
      <div className="library-inner">
        <header className="library-heading">
          <div>
            <h1>Доски</h1>
            <p>
              {!signed
                ? 'Создайте свою доску или откройте пример урока.'
                : active.length
                  ? 'Ваши доски и доски, которыми с вами поделились.'
                  : canCreate
                    ? 'Начните урок с чистой доски.'
                    : 'Здесь появятся доски, которыми с вами поделились.'}
            </p>
          </div>
          {canCreate && (
            <button className="button primary create-board" disabled={busy} onClick={create}>
              <Plus size={19} />
              {busy ? 'Создаём…' : 'Создать доску'}
            </button>
          )}
        </header>
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
        {drafts.length > 0 && (
          <section className="cloud-home">
            <h2>На этом устройстве</h2>
            {drafts.map((d) => (
              <div key={d.id} className="managed-row">
                <button className="library-row" onClick={() => navigate('/drafts/' + d.id)}>
                  <Layers3 size={18} />
                  <strong>{d.name}</strong>
                </button>
                <TrashButton open={askTrash} target={{ kind: 'drafts', id: d.id, name: d.name }} />
              </div>
            ))}
          </section>
        )}
        {(canCreate || !!workspace.folders?.length) && (
          <section className="cloud-home">
            <div className="library-section-head">
              <h2>Папки учеников</h2>
              {canCreate && (
                <button className="button secondary small" onClick={newFolder}>
                  <FolderPlus size={16} />
                  Новая папка
                </button>
              )}
            </div>
            {workspace.folders?.length ? (
              <>
                <FolderList
                  askTrash={askTrash}
                  folders={workspace.folders.slice(0, 6)}
                  navigate={navigate}
                />
                {workspace.folders.length > 6 && (
                  <button className="button secondary small" onClick={() => navigate('/folders')}>
                    Все папки ({workspace.folders.length})
                  </button>
                )}
              </>
            ) : (
              <p className="muted">
                В папке ученика хранятся его занятия, материалы и домашние задания.
              </p>
            )}
          </section>
        )}
        {active.length > 0 && (
          <section className="library-recent">
            <div className="library-section-head">
              <h2>Недавние доски</h2>
              <label className="library-search">
                <Search size={16} />
                <input
                  aria-label="Найти доску"
                  type="search"
                  placeholder="Найти доску"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
            </div>
            <div className="library-list">
              {entries.map(({ board, title, context }) => (
                <div key={board.id} className="managed-row">
                  <button className="library-row" onClick={() => navigate('/boards/' + board.id)}>
                    <span className="library-board-icon">
                      <Layers3 size={20} />
                    </span>
                    <span>
                      <strong>{title}</strong>
                      <small>{context}</small>
                    </span>
                    {board.touched_at && (
                      <time dateTime={board.touched_at}>
                        {new Date(board.touched_at).toLocaleDateString('ru-RU', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </time>
                    )}
                  </button>
                  {(board.owned || admin) && (
                    <TrashButton
                      open={askTrash}
                      target={{
                        kind: 'boards',
                        id: board.id,
                        name: board.name,
                        parent: title === board.name ? context : context + ' · ' + title,
                      }}
                    />
                  )}
                </div>
              ))}
              {!entries.length && <p className="muted">Досок с таким названием нет.</p>}
            </div>
          </section>
        )}
        {active.length ? (
          <details className="library-samples">
            <summary>Примеры уроков</summary>
            {examples}
          </details>
        ) : (
          <section className="library-samples">
            <h2>Примеры уроков</h2>
            {examples}
          </section>
        )}
      </div>
    </main>
  );
}
