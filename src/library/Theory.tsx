import { useCallback, useEffect, useRef, useState } from "react";
import {
  Archive,
  ArrowLeft,
  ArrowRight,
  BookMarked,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Copy,
  FolderOpen,
  Layers,
  Menu,
  Monitor,
  Paperclip,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Search,
  SquarePen,
  Upload,
  X,
} from "lucide-react";
import { api, ApiError, message } from "../http";
import { Dialog, Form } from "../dialog";
import { TheoryImport } from "./TheoryImport";
import { Brand, Profile } from "./Identity";
import { WorkspaceNav } from "./WorkspaceNav";
import { MaterialContent, Preview } from "./Preview";
import { contentUrl, fileKind, type User } from "./model";
import {
  blank,
  fileTitle,
  type Material,
  type Note,
  type NoteList,
} from "./theory-model";
import { TheoryEditor, type EditorState } from "./TheoryEditor";
import "./theory.css";

const uuid = "[a-f0-9-]{36}";
function routeInfo() {
  const hash = location.hash.slice(1);
  const from = hash.match(new RegExp("^theory/from/(" + uuid + ")$"));
  const note = hash.match(new RegExp("^theory/(" + uuid + ")$"));
  return {
    archive: hash === "theory-archive",
    id: note?.[1] ?? "",
    from: from?.[1] ?? "",
  };
}
const dateLabel = (s: string) =>
  new Date(s).toLocaleDateString("ru", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
const emptyList: NoteList = { items: [], subjects: [], total: 0, all_count: 0 };
const go = (target: string) => {
  location.hash = target;
};

function Reading({ note, present }: { note: Note; present: boolean }) {
  const [answer, reveal] = useState(false),
    [preview, open] = useState<Material | null>(null);
  const inline =
    !note.body && !note.example && !note.exercise
      ? note.files.find((f) => !f.trashed_at)
      : undefined;
  return (
    <article className="lesson-paper">
      <div className="note-kicker">
        {[note.subject, note.level].filter(Boolean).join(" · ")}
      </div>
      <h1>{note.title}</h1>
      {!note.body && !note.example && !note.exercise && !note.files.length && (
        <p className="muted">
          {present
            ? "К конспекту пока нет материалов."
            : "Вложение удалено. Откройте редактор, чтобы прикрепить файл или добавить объяснение."}
        </p>
      )}
      {note.body && <div className="lesson-body">{note.body}</div>}
      {note.example && (
        <section className="lesson-block example">
          <h2>Разбор примера</h2>
          <p>{note.example}</p>
        </section>
      )}
      {note.exercise && (
        <section className="lesson-block task">
          <h2>Попробуйте решить</h2>
          <p>{note.exercise}</p>
          {note.answer && (
            <>
              <button
                className="answer-toggle"
                aria-expanded={answer}
                onClick={() => reveal(!answer)}
              >
                {answer ? "Скрыть решение" : "Показать решение"}
              </button>
              {answer && (
                <div className="answer">
                  <h3>Решение</h3>
                  <p>{note.answer}</p>
                </div>
              )}
            </>
          )}
        </section>
      )}
      {inline && (
        <section className="inline-material">
          <h2>{inline.name}</h2>
          <MaterialContent file={inline} />
        </section>
      )}
      {note.files.length > 0 && (
        <section className="reading-files">
          <h2>Материалы к занятию</h2>
          {note.files.map((f) => (
            <div key={f.id}>
              <Paperclip size={17} />
              <button disabled={!!f.trashed_at} onClick={() => open(f)}>
                {f.name}
              </button>
              <small>{f.trashed_at ? "В корзине" : fileKind(f)}</small>
              {!f.trashed_at && (
                <a href={contentUrl(f.id, true)} download>
                  Скачать
                </a>
              )}
            </div>
          ))}
        </section>
      )}
      {preview && <Preview file={preview} close={() => open(null)} />}
    </article>
  );
}

export function Theory({ user, exit }: { user: User; exit: () => void }) {
  const [route, setRoute] = useState(routeInfo),
    [data, setData] = useState<NoteList>(emptyList),
    [note, setNote] = useState<Note | null>(null);
  const [subject, choose] = useState(""),
    [query, setQuery] = useState(""),
    [q, filter] = useState(""),
    [page, setPage] = useState(0),
    [revision, refresh] = useState(0);
  const [importing, setImporting] = useState(false);
  const [editor, edit] = useState<EditorState | null>(null),
    [mobile, menu] = useState(false),
    [present, presenting] = useState(false),
    [archive, askArchive] = useState(false);
  const [loading, setLoading] = useState(true),
    [issue, setIssue] = useState(""),
    [notice, notify] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const fail = useCallback(
    (e: unknown) => {
      if (e instanceof ApiError && e.status === 401) {
        exit();
        return;
      }
      setIssue(message(e));
    },
    [exit],
  );
  useEffect(() => {
    const change = () => {
      setRoute(routeInfo());
      menu(false);
      setImporting(false);
      edit(null);
      askArchive(false);
      presenting(false);
      setIssue("");
      window.scrollTo(0, 0);
    };
    window.addEventListener("library-navigate", change);
    return () => window.removeEventListener("library-navigate", change);
  }, []);
  useEffect(() => {
    choose("");
    setPage(0);
    setQuery("");
    filter("");
  }, [route.archive]);
  useEffect(() => {
    const t = setTimeout(() => {
      filter(query.trim());
      setPage(0);
    }, 180);
    return () => clearTimeout(t);
  }, [query]);
  useEffect(() => {
    if (route.id || route.from) return;
    setNote(null);
    const stop = new AbortController();
    setLoading(true);
    setIssue("");
    api<NoteList>(
      "/theory?" +
        new URLSearchParams({
          q,
          subject,
          page: String(page),
          archived: route.archive ? "1" : "0",
        }),
      "GET",
      undefined,
      stop.signal,
    )
      .then((list) => {
        if (stop.signal.aborted) return;
        if (page && page * 24 >= list.total) {
          setPage(Math.max(0, Math.ceil(list.total / 24) - 1));
          return;
        }
        setData(list);
        setLoading(false);
      })
      .catch((e) => {
        if (!stop.signal.aborted) {
          fail(e);
          setLoading(false);
        }
      });
    return () => stop.abort();
  }, [route, revision, q, subject, page, fail]);
  useEffect(() => {
    if (!route.id && !route.from) return;
    const stop = new AbortController();
    setLoading(true);
    setNote(null);
    setIssue("");
    if (route.id) {
      api<Note>("/theory/" + route.id, "GET", undefined, stop.signal)
        .then((n) => {
          if (!stop.signal.aborted) {
            setNote(n);
            setLoading(false);
          }
        })
        .catch((e) => {
          if (!stop.signal.aborted) {
            fail(e);
            setLoading(false);
          }
        });
    } else {
      api<Material>(
        "/library/files/" + route.from,
        "GET",
        undefined,
        stop.signal,
      )
        .then((f) => {
          if (!stop.signal.aborted) {
            edit({
              initial: { ...blank(), title: fileTitle(f.name), files: [f] },
              importing: true,
            });
            setLoading(false);
          }
        })
        .catch((e) => {
          if (!stop.signal.aborted) {
            fail(e);
            setLoading(false);
          }
        });
    }
    return () => stop.abort();
  }, [route.id, route.from, revision, fail]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => notify(""), 3200);
    return () => clearTimeout(t);
  }, [notice]);
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      if (e.key === "Escape") {
        presenting(false);
        menu(false);
      }
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyK" && search.current) {
        e.preventDefault();
        search.current.focus();
      }
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, []);
  const detail = !!(route.id || route.from);
  const back = () =>
    go(note?.archived_at || route.archive ? "theory-archive" : "theory");
  function navigate(target: string) {
    menu(false);
    if (target === "theory") {
      choose("");
      setQuery("");
      filter("");
      setPage(0);
    }
    go(target);
  }
  function create(importing: boolean) {
    if (importing) setImporting(true);
    else edit({ initial: blank(subject) });
  }
  function saved(id: string) {
    edit(null);
    notify("Конспект сохранён");
    if (route.id === id) refresh((r) => r + 1);
    else go("theory/" + id);
  }
  function startVariant() {
    if (!note) return;
    edit({
      initial: {
        ...note,
        title: note.title.slice(0, 185) + " — вариант",
        files: note.files.filter((f) => !f.trashed_at),
      },
    });
  }
  const first =
    !loading && !issue && !data.all_count && !route.archive && !detail;
  return (
    <div className={"app-shell theory-shell" + (present ? " presenting" : "")}>
      {mobile && (
        <button
          className="scrim"
          aria-label="Скрыть меню"
          onClick={() => menu(false)}
        />
      )}
      <aside className={"sidebar " + (mobile ? "open" : "")}>
        <Brand />
        <WorkspaceNav
          active={
            route.archive || (route.id && note?.archived_at) ? null : "theory"
          }
          open={navigate}
        />
        <div className="tree theory-sidebar-links">
          <button
            className={
              "folder-nav " +
              (route.archive || (route.id && note?.archived_at)
                ? "selected"
                : "")
            }
            onClick={() => navigate("theory-archive")}
          >
            <Archive size={16} />
            Архив конспектов
          </button>
        </div>
        <div className="sidebar-bottom">
          <Profile
            user={user}
            signOut={() =>
              void api("/auth/logout", "POST").then(exit).catch(fail)
            }
          />
        </div>
      </aside>
      <main className="workspace theory-workspace">
        <header className="topbar">
          <button
            className="mobile-menu"
            aria-label="Открыть меню"
            onClick={() => menu(true)}
          >
            <Menu />
          </button>
          <div className="crumbs">
            <BookMarked size={17} />
            <button onClick={() => navigate("theory")}>
              {detail || route.archive ? "Моя теория" : "Библиотека репетитора"}
            </button>
            {(detail || route.archive) && (
              <>
                <ChevronRight size={14} />
                <span>{detail ? "Конспект" : "Архив"}</span>
              </>
            )}
          </div>
        </header>
        <div className="theory-content">
          {issue && (
            <div className="error-bar" role="alert">
              <span>{issue}</span>
              <button onClick={() => refresh((r) => r + 1)}>Повторить</button>
            </div>
          )}
          {detail ? (
            <>
              <div className="reader-tools">
                {present ? (
                  <button
                    className="button secondary"
                    onClick={() => presenting(false)}
                  >
                    <ArrowLeft size={16} />
                    Выйти из показа
                  </button>
                ) : (
                  <button className="text-button" onClick={back}>
                    <ArrowLeft size={16} />К конспектам
                  </button>
                )}
                {note && (
                  <div>
                    {present ? (
                      <button
                        className="button secondary"
                        onClick={() => window.print()}
                      >
                        <Printer size={16} />
                        Печать
                      </button>
                    ) : note.archived_at ? (
                      <button
                        className="button secondary"
                        onClick={() => askArchive(true)}
                      >
                        <RotateCcw size={16} />
                        Восстановить
                      </button>
                    ) : (
                      <>
                        <button
                          className="button secondary"
                          onClick={() =>
                            edit({
                              initial: note,
                              id: note.id,
                              version: note.version,
                            })
                          }
                        >
                          <Pencil size={16} />
                          Редактировать
                        </button>
                        <button
                          className="button primary"
                          onClick={() => {
                            presenting(true);
                            window.scrollTo(0, 0);
                          }}
                        >
                          <Monitor size={16} />
                          Показать на уроке
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
              {loading ? (
                <p role="status">Открываем конспект…</p>
              ) : note ? (
                <>
                  <Reading
                    key={note.id + ":" + note.version + ":" + present}
                    note={note}
                    present={present}
                  />
                  {!present && !note.archived_at && (
                    <footer className="reader-footer">
                      <span>Изменён {dateLabel(note.updated_at)}</span>
                      <button onClick={startVariant}>
                        <Copy size={15} />
                        Создать вариант
                      </button>
                      <button onClick={() => askArchive(true)}>
                        <Archive size={15} />В архив
                      </button>
                    </footer>
                  )}
                </>
              ) : null}
            </>
          ) : (
            <>
              <div className="theory-heading">
                <div>
                  <h1>{route.archive ? "Архив конспектов" : "Моя теория"}</h1>
                  <p>
                    {route.archive
                      ? "Конспекты, которые вы отложили. Их можно вернуть к занятиям."
                      : "Ваши объяснения, разборы и задания для занятий."}
                  </p>
                </div>
                {!route.archive && !first && (
                  <div className="heading-actions">
                    <button
                      className="button secondary"
                      onClick={() => create(true)}
                    >
                      <Upload size={16} />
                      Из готовых файлов
                    </button>
                    <button
                      className="button primary"
                      onClick={() => create(false)}
                    >
                      <Plus size={17} />
                      Новый конспект
                    </button>
                  </div>
                )}
              </div>
              {first ? (
                <section className="theory-start">
                  <h2>Добавьте первый конспект</h2>
                  <div className="start-choices">
                    <button onClick={() => create(true)}>
                      <span className="start-icon">
                        <FolderOpen />
                      </span>
                      <strong>Из готовых файлов</strong>
                      <span>
                        Возьмите свой PDF, презентацию или фото записей.
                      </span>
                      <ArrowRight size={18} />
                    </button>
                    <button onClick={() => create(false)}>
                      <span className="start-icon write">
                        <SquarePen />
                      </span>
                      <strong>Написать конспект</strong>
                      <span>
                        Запишите объяснение и добавьте пример для ученика.
                      </span>
                      <ArrowRight size={18} />
                    </button>
                  </div>
                </section>
              ) : (
                <>
                  <div className="theory-filters">
                    <div className="search-box">
                      <Search size={17} />
                      <input
                        aria-label="Поиск по теории"
                        ref={search}
                        placeholder="Найти тему, фразу или материал"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                      />
                      {query && (
                        <button
                          aria-label="Очистить поиск"
                          onClick={() => setQuery("")}
                        >
                          <X size={15} />
                        </button>
                      )}
                    </div>
                    <label className="subject-filter">
                      <Layers size={16} />
                      <select
                        aria-label="Фильтр по предмету"
                        value={subject}
                        onChange={(e) => {
                          choose(e.target.value);
                          setPage(0);
                        }}
                      >
                        <option value="">Все предметы</option>
                        {data.subjects.map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                  {loading ? (
                    <p className="theory-status" role="status">
                      Открываем конспекты…
                    </p>
                  ) : !issue && !data.items.length ? (
                    <div className="theory-status">
                      <BookOpen size={25} />
                      <h2>
                        {route.archive && !data.all_count
                          ? "Архив пуст"
                          : "Конспекты не найдены"}
                      </h2>
                      {(subject || q) && (
                        <button
                          className="text-button"
                          onClick={() => {
                            choose("");
                            setQuery("");
                            filter("");
                          }}
                        >
                          Сбросить поиск и фильтр
                        </button>
                      )}
                    </div>
                  ) : (
                    <section
                      className="theory-index"
                      aria-label="Список конспектов"
                    >
                      {data.items.map((n) => (
                        <a
                          className="note-row"
                          href={"#theory/" + n.id}
                          key={n.id}
                        >
                          <span className="note-icon">
                            <BookOpen size={23} />
                          </span>
                          <div>
                            <div className="note-kicker">
                              {[n.subject, n.level].filter(Boolean).join(" · ")}
                            </div>
                            <h2>{n.title}</h2>
                            {n.excerpt && <p>{n.excerpt}</p>}
                          </div>
                          <div className="note-date">
                            <time>{dateLabel(n.updated_at)}</time>
                            {n.file_count > 0 && (
                              <span>
                                <Paperclip size={13} />
                                {n.file_count}
                              </span>
                            )}
                          </div>
                          <ChevronRight className="note-arrow" size={17} />
                        </a>
                      ))}
                    </section>
                  )}
                  {data.total > 24 && (
                    <div className="pager">
                      <button
                        aria-label="Предыдущие конспекты"
                        disabled={!page}
                        onClick={() => setPage(page - 1)}
                      >
                        <ChevronLeft />
                      </button>
                      {page + 1} / {Math.ceil(data.total / 24)}
                      <button
                        aria-label="Следующие конспекты"
                        disabled={(page + 1) * 24 >= data.total}
                        onClick={() => setPage(page + 1)}
                      >
                        <ChevronRight />
                      </button>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </main>
      {importing && (
        <TheoryImport
          subject={subject}
          subjects={data.subjects}
          close={() => setImporting(false)}
          saved={(ids) => {
            setImporting(false);
            choose("");
            setQuery("");
            filter("");
            setPage(0);
            notify("Добавлено конспектов: " + ids.length);
            if (ids.length === 1) go("theory/" + ids[0]);
            else refresh((r) => r + 1);
          }}
        />
      )}
      {editor && (
        <TheoryEditor
          editor={editor}
          subjects={data.subjects}
          close={() => {
            edit(null);
            if (route.from) go("all");
          }}
          saved={saved}
        />
      )}
      {archive && note && (
        <Dialog
          title={
            note.archived_at ? "Вернуть конспект?" : "Переместить в архив?"
          }
          close={() => askArchive(false)}
        >
          <Form
            label={note.archived_at ? "Восстановить" : "В архив"}
            cancel={() => askArchive(false)}
            action={async () => {
              await api("/theory/" + note.id + "/archive", "PATCH", {
                archived: !note.archived_at,
                version: note.version,
              });
              askArchive(false);
              notify(
                note.archived_at
                  ? "Конспект восстановлен"
                  : "Конспект в архиве",
              );
              go(note.archived_at ? "theory" : "theory-archive");
            }}
          >
            <p>«{note.title}»</p>
          </Form>
        </Dialog>
      )}
      {notice && !present && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </div>
  );
}
