import { useCallback, useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Check,
  Copy,
  Files,
  Ellipsis,
  Scissors,
  ChevronLeft,
  ChevronRight,
  Download,
  File,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  Folder as FolderIcon,
  FolderPlus,
  Folders,
  HardDrive,
  Menu,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Star,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { api, ApiError, message } from "../http";
import { Dialog, Form, field } from "../dialog";
import { WorkspaceNav } from "./WorkspaceNav";
import { Brand, Profile } from "./Identity";
import { TheoryImport } from "./TheoryImport";
import { Theory } from "./Theory";
import { Preview } from "./Preview";
import { useFileCommands, FileCommandBar } from "./file-commands";
import {
  bytes,
  contentUrl,
  fileKind,
  folderPath,
  type Catalog,
  type Entry,
  type Folder,
  type User,
  type View,
} from "./model";

function Login({ enter }: { enter: (u: User) => void }) {
  const [register, setRegister] = useState(false);
  return (
    <main className="login">
      <div className="login-aside">
        <Brand />
        <div className="shelf" aria-hidden="true">
          {[0, 1, 2, 3, 4].map((i) => (
            <i key={i} className={"spine s" + i} />
          ))}
        </div>
        <div className="login-copy">
          <h1>Библиотека репетитора</h1>
          <p>
            Храните свои объяснения, примеры и задания по темам. Открывайте
            готовый конспект во время занятия.
          </p>
        </div>
      </div>
      <section className="login-panel">
        <div>
          <h2>{register ? "Создать аккаунт" : "Вход в библиотеку"}</h2>
          <Form
            key={String(register)}
            label={register ? "Зарегистрироваться" : "Войти"}
            action={async (data) => {
              const u = await api<User>(
                "/auth/" + (register ? "register" : "login"),
                "POST",
                {
                  email: field(data, "email"),
                  password: field(data, "password"),
                  name: field(data, "name"),
                },
              );
              enter(u);
            }}
          >
            {register && (
              <label>
                Имя
                <input name="name" autoComplete="name" maxLength={100} />
              </label>
            )}
            <label>
              Почта
              <input
                name="email"
                type="email"
                required
                autoComplete="email"
                placeholder="name@example.ru"
              />
            </label>
            <label>
              Пароль
              <input
                name="password"
                type="password"
                required
                minLength={register ? 10 : 1}
                autoComplete={register ? "new-password" : "current-password"}
              />
            </label>
            {register && <small className="muted">От 10 символов</small>}
          </Form>
          <button className="switch" onClick={() => setRegister(!register)}>
            {register ? "У меня уже есть аккаунт" : "Создать аккаунт"}
          </button>
        </div>
      </section>
    </main>
  );
}

type Route = { view: View; folder: string };
function locationRoute(): Route {
  const hash = window.location.hash.slice(1);
  if (hash.startsWith("folder/") && /^[a-f0-9-]{36}$/.test(hash.slice(7)))
    return { view: "all", folder: hash.slice(7) };
  return {
    view: hash === "favorites" || hash === "trash" ? hash : "all",
    folder: "",
  };
}
type Overlay =
  | { kind: "folder" }
  | { kind: "importTheory"; files: Entry[] }
  | { kind: "renameFolder" }
  | { kind: "deleteFolder" }
  | { kind: "preview" | "edit" | "remove" | "actions"; file: Entry };
const titles = { all: "Все файлы", favorites: "Избранное", trash: "Корзина" };
function FileBadge({ file }: { file: Entry }) {
  const type = file.content_type;
  const Icon = type.startsWith("image/")
    ? FileImage
    : type.startsWith("audio/")
      ? FileAudio
      : type.startsWith("video/")
        ? FileVideo
        : type === "application/octet-stream"
          ? File
          : FileText;
  const tone =
    type === "application/pdf"
      ? "clay"
      : type.startsWith("image/")
        ? "sage"
        : type === "text/plain"
          ? "ochre"
          : "slate";
  return (
    <span className={"file-badge " + tone}>
      <Icon size={20} />
    </span>
  );
}
function folderOptions(folders: Folder[]) {
  return folders
    .map((f) => ({
      id: f.id,
      path: folderPath(f.id, folders)
        .map((p) => p.name)
        .join(" / "),
    }))
    .sort((a, b) => a.path.localeCompare(b.path, "ru"));
}
function Library({ user, exit }: { user: User; exit: () => void }) {
  const [route, setRoute] = useState(locationRoute),
    [catalog, setCatalog] = useState<Catalog>({
      folders: [],
      count: 0,
      bytes: 0,
    });
  const [files, setFiles] = useState<Entry[]>([]),
    [total, setTotal] = useState(0),
    [q, setQ] = useState(""),
    [filter, setFilter] = useState(""),
    [sort, setSort] = useState("date"),
    [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0),
    [loading, setLoading] = useState(true),
    [issue, setIssue] = useState(""),
    [toast, setToast] = useState(""),
    [overlay, setOverlay] = useState<Overlay | null>(null);
  const [upload, setUpload] = useState(""),
    [drag, setDrag] = useState(false),
    [mobile, setMobile] = useState(false);
  const picker = useRef<HTMLInputElement>(null),
    search = useRef<HTMLInputElement>(null),
    uploading = useRef(false);
  const refresh = () => setRevision((n) => n + 1);
  const report = useCallback(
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
      setRoute(locationRoute());
      setPage(0);
      setQ("");
      setFilter("");
      setOverlay(null);
      setMobile(false);
    };
    window.addEventListener("library-navigate", change);
    return () => window.removeEventListener("library-navigate", change);
  }, []);
  useEffect(() => {
    const t = setTimeout(() => {
      setFilter(q.trim());
      setPage(0);
    }, 200);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    const c = new AbortController();
    api<Catalog>("/library/folders", "GET", undefined, c.signal)
      .then(setCatalog)
      .catch((e) => {
        if (!c.signal.aborted) report(e);
      });
    return () => c.abort();
  }, [revision, report]);
  useEffect(() => {
    const c = new AbortController();
    setLoading(true);
    const params = new URLSearchParams({
      view: route.view,
      folder: route.folder,
      q: filter,
      sort,
      page: String(page),
    });
    api<{ items: Entry[]; total: number }>(
      "/library/files?" + params,
      "GET",
      undefined,
      c.signal,
    )
      .then((data) => {
        if (c.signal.aborted) return;
        if (page && page * 50 >= data.total) {
          setPage(Math.max(0, Math.ceil(data.total / 50) - 1));
          return;
        }
        setFiles(data.items);
        setTotal(data.total);
        setLoading(false);
      })
      .catch((e) => {
        if (!c.signal.aborted) {
          setLoading(false);
          setFiles([]);
          setTotal(0);
          report(e);
        }
      });
    return () => c.abort();
  }, [route, filter, page, sort, revision, report]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 4400);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === "k" &&
        !document.querySelector("dialog[open]")
      ) {
        e.preventDefault();
        search.current?.focus();
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  const navigate = (hash: string) => {
    setMobile(false);
    window.location.hash = hash;
  };
  const folder = catalog.folders.find((f) => f.id === route.folder);
  const path = folderPath(route.folder, catalog.folders);
  const personal = route.view !== "trash";
  const currentTitle = folder?.name ?? titles[route.view];
  const children = catalog.folders.filter(
    (f) => f.parent_id === (route.folder || null),
  );
  const options = folderOptions(catalog.folders);
  async function uploadFiles(input: FileList | File[], target?: string) {
    const list = Array.from(input);
    if (
      !list.length ||
      uploading.current ||
      (!personal && target === undefined)
    )
      return;
    uploading.current = true;
    setIssue("");
    let successes = 0;
    const errors: string[] = [];
    try {
      for (const [index, item] of list.entries()) {
        setUpload("Загрузка " + (index + 1) + " из " + list.length);
        try {
          if (item.size > 80 * 1024 ** 2) throw Error("файл больше 80 МБ");
          const data = new FormData();
          data.append("file", item);
          data.append("folder", target ?? route.folder);
          await api("/library/files", "POST", data);
          successes++;
        } catch (e) {
          if (e instanceof ApiError && e.status === 401) {
            exit();
            return;
          }
          errors.push(item.name + " — " + message(e));
        }
      }
      if (errors.length) setIssue(errors.join(" · "));
      if (successes) {
        setToast("Загружено файлов: " + successes);
        refresh();
      }
    } finally {
      uploading.current = false;
      setUpload("");
      if (picker.current) picker.current.value = "";
    }
  }
  const commands = useFileCommands({
    files,
    scope: JSON.stringify([route.view, route.folder, filter, sort, page]),
    view: route.view,
    folder: route.folder,
    loading,
    refresh,
    notify: setToast,
    report,
    uploadFiles,
  });
  async function action(work: () => Promise<unknown>, notice: string) {
    setIssue("");
    try {
      await work();
      refresh();
      setToast(notice);
    } catch (e) {
      report(e);
    }
  }
  function folderTree(parent: string | null, level = 0): React.ReactNode {
    return catalog.folders
      .filter((f) => f.parent_id === parent)
      .map((f) => (
        <div key={f.id}>
          <button
            className={
              "folder-nav " + (f.id === route.folder ? "selected" : "")
            }
            style={{ paddingLeft: 12 + Math.min(level, 6) * 12 }}
            {...commands.folderDrop(f.id)}
            onClick={() => navigate("folder/" + f.id)}
          >
            <FolderIcon size={16} />
            <span>{f.name}</span>
          </button>
          {folderTree(f.id, level + 1)}
        </div>
      ));
  }
  return (
    <div className="app-shell">
      {mobile && (
        <button
          className="scrim"
          aria-label="Скрыть меню"
          onClick={() => setMobile(false)}
        />
      )}
      <aside className={"sidebar " + (mobile ? "open" : "")}>
        <Brand />
        <WorkspaceNav
          active={route.folder ? null : route.view}
          count={catalog.count}
          open={navigate}
          rootDrop={commands.folderDrop("")}
        />
        <div className="folder-heading">
          <span>Папки</span>
          <button
            aria-label="Создать папку"
            title="Создать папку"
            onClick={() => setOverlay({ kind: "folder" })}
          >
            <Plus size={17} />
          </button>
        </div>
        <div className="tree">
          {folderTree(null)}
          {!catalog.folders.length && (
            <button
              className="first-folder"
              onClick={() => setOverlay({ kind: "folder" })}
            >
              Добавить первую папку
            </button>
          )}
        </div>
        <div className="sidebar-bottom">
          <div className="disk">
            <HardDrive size={17} />
            <span>Занято {bytes(catalog.bytes)}</span>
          </div>
          <Profile
            user={user}
            signOut={() =>
              void api("/auth/logout", "POST").then(exit).catch(report)
            }
          />
        </div>
      </aside>
      <main
        className="workspace"
        onDragOver={(e) => {
          if (e.defaultPrevented) {
            setDrag(false);
            return;
          }
          if (personal && e.dataTransfer.types.includes("Files")) {
            e.preventDefault();
            setDrag(true);
          }
        }}
        onDragLeave={(e) => {
          if (
            !(e.relatedTarget instanceof Node) ||
            !e.currentTarget.contains(e.relatedTarget)
          )
            setDrag(false);
        }}
        onDropCapture={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          void uploadFiles(e.dataTransfer.files);
        }}
      >
        <header className="topbar">
          <button
            className="mobile-menu"
            title="Открыть меню"
            onClick={() => setMobile(true)}
          >
            <Menu />
          </button>
          <div className="crumbs">
            <BookOpen size={16} />
            <button
              {...commands.folderDrop("")}
              onClick={() => navigate("all")}
            >
              Моя библиотека
            </button>
            {path.map((f) => (
              <span key={f.id}>
                <ChevronRight size={14} />
                <button
                  {...commands.folderDrop(f.id)}
                  onClick={() => navigate("folder/" + f.id)}
                >
                  {f.name}
                </button>
              </span>
            ))}
          </div>
        </header>
        <div className="content">
          <div className="title-row">
            <div>
              <h1>{currentTitle}</h1>
              <p>
                {route.view === "trash"
                  ? "Удалённые файлы можно восстановить."
                  : route.view === "favorites"
                    ? "Материалы, отмеченные звездой."
                    : folder
                      ? "Материалы этой папки."
                      : "Документы и материалы вашей базы знаний."}
              </p>
            </div>
            {personal && (
              <button
                className="button primary"
                disabled={!!upload}
                onClick={() => picker.current?.click()}
              >
                <Upload size={17} />
                {upload || "Загрузить файлы"}
              </button>
            )}
          </div>
          <input
            ref={picker}
            className="visually-hidden"
            type="file"
            multiple
            aria-label="Выбрать файлы для загрузки"
            onChange={(e) => e.target.files && void uploadFiles(e.target.files)}
          />
          {issue && (
            <div className="error-bar" role="alert">
              <span>{issue}</span>
              <button
                onClick={() => {
                  setIssue("");
                  refresh();
                }}
                aria-label="Закрыть сообщение"
              >
                <X size={16} />
              </button>
            </div>
          )}
          {route.view === "all" && (
            <section className="folder-strip">
              <div className="section-bar">
                <h2>{folder ? "Вложенные папки" : "Папки"}</h2>
                <button
                  className="text-button"
                  onClick={() => setOverlay({ kind: "folder" })}
                >
                  <FolderPlus size={15} />
                  Новая папка
                </button>
              </div>
              {children.length > 0 && (
                <div className="folder-grid">
                  {children.map((f) => (
                    <button
                      key={f.id}
                      {...commands.folderDrop(f.id)}
                      onClick={() => navigate("folder/" + f.id)}
                    >
                      <FolderIcon size={21} />
                      <strong>{f.name}</strong>
                      <ChevronRight size={15} />
                    </button>
                  ))}
                </div>
              )}
              {folder && (
                <div className="folder-tools">
                  <button onClick={() => setOverlay({ kind: "renameFolder" })}>
                    <Pencil size={14} />
                    Переименовать папку
                  </button>
                  <button onClick={() => setOverlay({ kind: "deleteFolder" })}>
                    <Trash2 size={14} />
                    Удалить папку
                  </button>
                </div>
              )}
            </section>
          )}
          <div className="filters">
            <div className="search-box">
              <Search size={17} />
              <input
                ref={search}
                aria-label="Поиск файлов"
                placeholder="Поиск по файлам, тегам и тексту"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
              {q ? (
                <button aria-label="Очистить поиск" onClick={() => setQ("")}>
                  <X size={15} />
                </button>
              ) : (
                <kbd>Ctrl K</kbd>
              )}
            </div>
            <label className="sort">
              <SlidersHorizontal size={16} />
              <select
                aria-label="Сортировка"
                value={sort}
                onChange={(e) => {
                  setSort(e.target.value);
                  setPage(0);
                }}
              >
                <option value="date">Сначала новые</option>
                <option value="name">По названию</option>
              </select>
            </label>
          </div>
          <FileCommandBar
            importTheory={() =>
              setOverlay({
                kind: "importTheory",
                files: files.filter((f) => commands.selection.includes(f.id)),
              })
            }
            commands={commands}
            view={route.view}
            folder={route.folder}
            options={options}
            report={report}
          />
          <div className="file-list" aria-busy={loading}>
            <div className="list-head">
              <label className="select-column">
                <input
                  type="checkbox"
                  aria-label="Выбрать все файлы на странице"
                  disabled={loading || !files.length}
                  checked={
                    !!files.length && commands.selection.length === files.length
                  }
                  ref={(el) => {
                    if (el)
                      el.indeterminate =
                        commands.selection.length > 0 &&
                        commands.selection.length < files.length;
                  }}
                  onChange={(e) =>
                    e.target.checked ? commands.selectAll() : commands.clear()
                  }
                />
                Название
              </label>
              <span>Размер</span>
              <span>Добавлено</span>
              <span />
            </div>
            {loading ? (
              <div className="empty">
                <p>Загрузка файлов…</p>
              </div>
            ) : files.length === 0 ? (
              <div className="empty">
                <span className="empty-symbol">
                  {filter ? (
                    <Search />
                  ) : route.view === "favorites" ? (
                    <Star />
                  ) : route.view === "trash" ? (
                    <Trash2 />
                  ) : (
                    <Folders />
                  )}
                </span>
                <h3>
                  {filter
                    ? "Ничего не найдено"
                    : route.view === "trash"
                      ? "Корзина пуста"
                      : route.view === "favorites"
                        ? "В избранном пока пусто"
                        : "Пока нет файлов"}
                </h3>
                <p>
                  {filter
                    ? "Попробуйте другое слово."
                    : route.view === "trash"
                      ? "Здесь появятся удалённые файлы."
                      : route.view === "favorites"
                        ? "Нажмите звезду рядом с нужным файлом."
                        : "Перетащите материалы сюда или выберите файлы на устройстве."}
                </p>
                {!filter && route.view === "all" && (
                  <button
                    className="text-button"
                    onClick={() => picker.current?.click()}
                  >
                    <Plus size={16} />
                    Выбрать файлы
                  </button>
                )}
              </div>
            ) : (
              files.map((f) => (
                <div
                  className={
                    "file-row" +
                    (commands.selection.includes(f.id) ? " is-selected" : "") +
                    (commands.clipboard?.mode === "move" &&
                    commands.clipboard.ids.includes(f.id)
                      ? " cut-file"
                      : "")
                  }
                  key={f.id}
                  onContextMenu={(e) => {
                    if (personal) {
                      e.preventDefault();
                      setOverlay({ kind: "actions", file: f });
                    }
                  }}
                >
                  <div className="file-name">
                    <input
                      className="file-select"
                      type="checkbox"
                      aria-label={"Выбрать файл " + f.name}
                      checked={commands.selection.includes(f.id)}
                      onChange={(e) =>
                        commands.toggle(
                          f.id,
                          (e.nativeEvent as MouseEvent).shiftKey,
                        )
                      }
                    />
                    <FileBadge file={f} />
                    <div>
                      {personal ? (
                        <button
                          className="filename"
                          {...commands.dragSource(f.id)}
                          onClick={() =>
                            setOverlay({ kind: "preview", file: f })
                          }
                        >
                          {f.name}
                        </button>
                      ) : (
                        <strong>{f.name}</strong>
                      )}
                      <div className="subline">
                        <span>{fileKind(f)}</span>
                        {f.folder_id && !folder && (
                          <span>
                            {
                              catalog.folders.find((v) => v.id === f.folder_id)
                                ?.name
                            }
                          </span>
                        )}
                        {f.tags.slice(0, 3).map((t) => (
                          <button key={t} onClick={() => setQ(t)}>
                            #{t}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <span className="size">{bytes(f.size)}</span>
                  <time dateTime={f.created_at}>
                    {new Date(f.created_at).toLocaleDateString("ru", {
                      day: "numeric",
                      month: "short",
                    })}
                  </time>
                  <div className="row-actions">
                    {personal ? (
                      <>
                        <button
                          title={
                            f.favorite ? "Убрать из избранного" : "В избранное"
                          }
                          aria-pressed={f.favorite}
                          onClick={() =>
                            void action(
                              () =>
                                api("/library/files/" + f.id, "PATCH", {
                                  favorite: !f.favorite,
                                }),
                              f.favorite
                                ? "Убрано из избранного"
                                : "Добавлено в избранное",
                            )
                          }
                        >
                          <Star
                            size={16}
                            fill={f.favorite ? "currentColor" : "none"}
                          />
                        </button>
                        <a
                          title="Скачать"
                          href={contentUrl(f.id, true)}
                          download
                        >
                          <Download size={16} />
                        </a>
                      </>
                    ) : (
                      <button
                        title="Восстановить"
                        onClick={() =>
                          void action(
                            () =>
                              api(
                                "/library/files/" + f.id + "/restore",
                                "POST",
                              ),
                            "Файл восстановлен",
                          )
                        }
                      >
                        <RotateCcw size={16} />
                      </button>
                    )}
                    {personal ? (
                      <button
                        title="Действия с файлом"
                        aria-label={"Действия с файлом " + f.name}
                        aria-haspopup="dialog"
                        onClick={() => setOverlay({ kind: "actions", file: f })}
                      >
                        <Ellipsis size={18} />
                      </button>
                    ) : (
                      <button
                        title="Удалить навсегда"
                        onClick={() => setOverlay({ kind: "remove", file: f })}
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
          {!loading && total > 0 && (
            <footer className="list-footer">
              <span>
                {page * 50 + 1}–{Math.min(page * 50 + 50, total)} из {total}
              </span>
              {total > 50 && (
                <div className="pager">
                  <button
                    aria-label="Назад"
                    disabled={!page}
                    onClick={() => setPage(page - 1)}
                  >
                    <ChevronLeft />
                  </button>
                  <button
                    aria-label="Далее"
                    disabled={(page + 1) * 50 >= total}
                    onClick={() => setPage(page + 1)}
                  >
                    <ChevronRight />
                  </button>
                </div>
              )}
            </footer>
          )}
        </div>
        {drag && (
          <div className="dropzone">
            <Upload size={30} />
            Отпустите файлы для загрузки
          </div>
        )}
      </main>
      {toast && (
        <div className="toast" role="status">
          <Check size={16} />
          {toast}
        </div>
      )}
      {overlay?.kind === "importTheory" && (
        <TheoryImport
          initial={overlay.files}
          close={() => setOverlay(null)}
          saved={(ids) =>
            navigate(ids.length === 1 ? "theory/" + ids[0] : "theory")
          }
        />
      )}
      {overlay?.kind === "actions" && (
        <Dialog title={overlay.file.name} close={() => setOverlay(null)}>
          <div className="file-actions">
            <button onClick={() => navigate("theory/from/" + overlay.file.id)}>
              <BookOpen />
              Составить конспект из файла
            </button>
            <button
              onClick={() => {
                commands.prepare("copy", [overlay.file.id]);
                setOverlay(null);
              }}
            >
              <Copy />
              Копировать
            </button>
            <button
              onClick={() => {
                commands.prepare("move", [overlay.file.id]);
                setOverlay(null);
              }}
            >
              <Scissors />
              Вырезать
            </button>
            <button
              disabled={commands.busy}
              onClick={() => {
                const file = overlay.file;
                setOverlay(null);
                void commands.duplicate(file).catch(report);
              }}
            >
              <Files />
              Создать копию рядом
            </button>
            <button
              title="Редактировать"
              onClick={() => setOverlay({ kind: "edit", file: overlay.file })}
            >
              <Pencil />
              Редактировать
            </button>
            <button
              title="В корзину"
              onClick={() => setOverlay({ kind: "remove", file: overlay.file })}
            >
              <Trash2 />В корзину
            </button>
          </div>
        </Dialog>
      )}
      {overlay?.kind === "preview" && (
        <Preview file={overlay.file} close={() => setOverlay(null)} />
      )}
      {(overlay?.kind === "folder" || overlay?.kind === "renameFolder") && (
        <Dialog
          title={
            overlay.kind === "folder" ? "Новая папка" : "Переименовать папку"
          }
          close={() => setOverlay(null)}
          focusEntry="folder-name"
        >
          <Form
            cancel={() => setOverlay(null)}
            action={async (d) => {
              const create = overlay.kind === "folder";
              await api(
                "/library/folders" + (create ? "" : "/" + route.folder),
                create ? "POST" : "PATCH",
                { name: field(d, "name"), parent: field(d, "parent") },
              );
              setOverlay(null);
              refresh();
              setToast(create ? "Папка создана" : "Название сохранено");
            }}
          >
            <label>
              Название папки
              <input
                name="name"
                data-dialog-entry="folder-name"
                required
                maxLength={180}
                defaultValue={
                  overlay.kind === "renameFolder" ? folder?.name : ""
                }
              />
            </label>
            {overlay.kind === "folder" && (
              <label>
                Расположение
                <select name="parent" defaultValue={route.folder}>
                  <option value="">Моя библиотека</option>
                  {options.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.path}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </Form>
        </Dialog>
      )}
      {overlay?.kind === "edit" && (
        <Dialog title="Редактировать файл" close={() => setOverlay(null)}>
          <Form
            cancel={() => setOverlay(null)}
            action={async (d) => {
              await api("/library/files/" + overlay.file.id, "PATCH", {
                name: field(d, "name"),
                folder: field(d, "folder"),
                description: field(d, "description"),
                tags: field(d, "tags")
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean),
              });
              setOverlay(null);
              refresh();
              setToast("Изменения сохранены");
            }}
          >
            <label>
              Название
              <input
                name="name"
                required
                maxLength={240}
                defaultValue={overlay.file.name}
              />
            </label>
            <label>
              Папка
              <select name="folder" defaultValue={overlay.file.folder_id ?? ""}>
                <option value="">Без папки</option>
                {options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.path}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Заметка
              <textarea
                name="description"
                rows={4}
                maxLength={4000}
                defaultValue={overlay.file.description}
              />
            </label>
            <label>
              Теги через запятую
              <input name="tags" defaultValue={overlay.file.tags.join(", ")} />
            </label>
          </Form>
        </Dialog>
      )}
      {(overlay?.kind === "remove" || overlay?.kind === "deleteFolder") && (
        <Dialog
          title={
            overlay.kind === "deleteFolder"
              ? "Удалить папку?"
              : personal
                ? "Переместить в корзину?"
                : "Удалить файл навсегда?"
          }
          close={() => setOverlay(null)}
        >
          <Form
            label={
              overlay.kind === "remove" && personal ? "Переместить" : "Удалить"
            }
            cancel={() => setOverlay(null)}
            action={async () => {
              if (overlay.kind === "deleteFolder") {
                await api("/library/folders/" + route.folder, "DELETE");
                navigate(
                  folder?.parent_id ? "folder/" + folder.parent_id : "all",
                );
              } else {
                await api(
                  "/library/files/" +
                    overlay.file.id +
                    (personal ? "" : "?permanent=1"),
                  "DELETE",
                );
              }
              refresh();
              setOverlay(null);
              setToast("Готово");
            }}
          >
            <p className="notes">
              {overlay.kind === "deleteFolder"
                ? "Удалить можно только пустую папку."
                : overlay.file.name +
                  " — " +
                  (personal
                    ? "файл можно будет восстановить."
                    : "восстановление будет невозможно.")}
            </p>
            {overlay.kind === "remove" && !!overlay.file.theory_count && (
              <p className="notes">
                Конспектов с этим файлом: {overlay.file.theory_count}.{" "}
                {personal
                  ? "Материал будет недоступен в них до восстановления."
                  : "При удалении вложение исчезнет из этих конспектов."}
              </p>
            )}
          </Form>
        </Dialog>
      )}
    </div>
  );
}
const isFilesPage = () =>
  /^#(all$|favorites$|trash$|folder\/)/.test(location.hash);
export function App() {
  const [filesPage, setFilesPage] = useState(isFilesPage);
  useEffect(() => {
    const update = () => setFilesPage(isFilesPage());
    window.addEventListener("library-navigate", update);
    return () => window.removeEventListener("library-navigate", update);
  }, []);
  const [user, setUser] = useState<User | null>(),
    [issue, setIssue] = useState(""),
    [attempt, setAttempt] = useState(0);
  const exit = useCallback(() => {
    history.replaceState(null, "", location.pathname);
    setFilesPage(false);
    setUser(null);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    api<User | null>("/auth/me", "GET", undefined, controller.signal)
      .then((u) => setUser(u?.id ? u : null))
      .catch((e) => {
        if (!controller.signal.aborted) setIssue(message(e));
      });
    return () => controller.abort();
  }, [attempt]);
  if (user === undefined)
    return (
      <main className="opening">
        <Brand />
        {issue ? (
          <>
            <p role="alert">{issue}</p>
            <button
              className="button primary"
              onClick={() => {
                setIssue("");
                setAttempt((n) => n + 1);
              }}
            >
              Повторить
            </button>
          </>
        ) : (
          <p>Открываем библиотеку…</p>
        )}
      </main>
    );
  return user ? (
    filesPage ? (
      <Library user={user} exit={exit} />
    ) : (
      <Theory user={user} exit={exit} />
    )
  ) : (
    <Login enter={setUser} />
  );
}
