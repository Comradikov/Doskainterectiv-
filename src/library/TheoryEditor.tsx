import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  FileText,
  FolderOpen,
  Paperclip,
  Plus,
  Search,
  Upload,
  X,
} from "lucide-react";
import { Dialog } from "../dialog";
import { api, ApiError, message } from "../http";
import { bytes, type Entry } from "./model";
import { fileTitle, type Material, type NoteDraft } from "./theory-model";

export function LibraryPicker({
  chosen,
  attach,
}: {
  chosen: Material[];
  attach: (f: Material) => void;
}) {
  const [q, query] = useState(""),
    [page, turn] = useState(0),
    [items, setItems] = useState<Entry[]>([]),
    [total, count] = useState(0),
    [issue, setIssue] = useState(""),
    [loading, setLoading] = useState(true);
  useEffect(() => {
    const stop = new AbortController();
    setLoading(true);
    setIssue("");
    const t = setTimeout(() => {
      api<{ items: Entry[]; total: number }>(
        "/library/files?" + new URLSearchParams({ q, page: String(page) }),
        "GET",
        undefined,
        stop.signal,
      )
        .then((data) => {
          if (!stop.signal.aborted) {
            setItems(data.items);
            count(data.total);
            setLoading(false);
          }
        })
        .catch((e) => {
          if (!stop.signal.aborted) {
            setIssue(message(e));
            setLoading(false);
          }
        });
    }, 150);
    return () => {
      clearTimeout(t);
      stop.abort();
    };
  }, [q, page]);
  return (
    <section className="attachment-picker" aria-label="Выбор из библиотеки">
      <div className="search-box">
        <Search size={16} />
        <input
          aria-label="Найти файл в библиотеке"
          placeholder="Найти свой файл…"
          value={q}
          onChange={(e) => {
            query(e.target.value);
            turn(0);
          }}
        />
      </div>
      {issue ? (
        <p role="alert">{issue}</p>
      ) : loading ? (
        <p>Ищем файлы…</p>
      ) : !items.length ? (
        <p>
          {q
            ? "Файлы не найдены"
            : "В библиотеке пока нет файлов. Загрузите материал с устройства."}
        </p>
      ) : (
        <div className="picker-results">
          {items.map((f) => {
            const added = chosen.some((v) => v.id === f.id);
            return (
              <button
                type="button"
                key={f.id}
                disabled={added}
                onClick={() => attach(f)}
              >
                <FileText size={16} />
                <span>{f.name}</span>
                <small>{bytes(f.size)}</small>
                {added ? <Check size={16} /> : <Plus size={16} />}
              </button>
            );
          })}
        </div>
      )}
      {total > 50 && !loading && (
        <div className="pager">
          <button
            type="button"
            disabled={!page}
            aria-label="Предыдущие файлы"
            onClick={() => turn(page - 1)}
          >
            <ChevronLeft />
          </button>
          {page + 1} / {Math.ceil(total / 50)}
          <button
            type="button"
            disabled={(page + 1) * 50 >= total}
            aria-label="Следующие файлы"
            onClick={() => turn(page + 1)}
          >
            <ChevronRight />
          </button>
        </div>
      )}
    </section>
  );
}

export type EditorState = {
  initial: NoteDraft;
  id?: string;
  version?: number;
  importing?: boolean;
};
export function TheoryEditor({
  editor,
  subjects,
  close,
  saved,
}: {
  editor: EditorState;
  subjects: string[];
  close: () => void;
  saved: (id: string) => void;
}) {
  const [draft, setDraft] = useState(editor.initial),
    [showExample, exampleOpen] = useState(!!draft.example),
    [showTask, taskOpen] = useState(!!draft.exercise || !!draft.answer);
  const [picker, showPicker] = useState(false),
    [busy, setBusy] = useState(""),
    [issue, setIssue] = useState(""),
    [conflict, setConflict] = useState(false),
    [discard, askDiscard] = useState(false);
  const input = useRef<HTMLInputElement>(null),
    working = useRef(false);
  const leaveFor = useRef<string | null>(null);
  const leaving = useRef(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(editor.initial);
  useEffect(() => {
    if (!dirty && !busy) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const change = (e: Event) => {
      if (leaving.current) return;
      e.preventDefault();
      if (!working.current) {
        leaveFor.current = new URL((e as CustomEvent<string>).detail).hash;
        askDiscard(true);
      }
    };
    window.addEventListener("library-before-navigate", change);
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("library-before-navigate", change);
      window.removeEventListener("beforeunload", warn);
    };
  }, [dirty, busy]);
  function discardDraft() {
    leaving.current = true;
    const target = leaveFor.current;
    close();
    if (target !== null) location.hash = target;
  }
  function cancel() {
    leaveFor.current = null;
    if (working.current) return;
    if (dirty) askDiscard(true);
    else close();
  }
  function field(key: keyof Omit<NoteDraft, "files">, value: string) {
    setDraft((prev) => ({ ...prev, [key]: value }));
  }
  function attach(file: Material) {
    setDraft((prev) =>
      prev.files.some((f) => f.id === file.id)
        ? prev
        : {
            ...prev,
            title: prev.title.trim() ? prev.title : fileTitle(file.name),
            files: [...prev.files, file],
          },
    );
  }
  async function upload(list: File[]) {
    if (!list.length || working.current) return;
    if (list.length + draft.files.length > 30) {
      setIssue("Можно добавить до 30 файлов");
      return;
    }
    working.current = true;
    setIssue("");
    const failures: string[] = [];
    for (const [i, file] of list.entries()) {
      setBusy("Загрузка " + (i + 1) + " из " + list.length);
      try {
        if (file.size > 80 * 1024 ** 2) throw Error("файл больше 80 МБ");
        const form = new FormData();
        form.append("file", file);
        const { id } = await api<{ id: string }>(
          "/library/files",
          "POST",
          form,
        );
        attach(await api<Entry>("/library/files/" + id));
      } catch (e) {
        failures.push(file.name + " — " + message(e));
      }
    }
    if (failures.length) setIssue(failures.join(" · "));
    working.current = false;
    setBusy("");
    if (input.current) input.current.value = "";
  }
  async function save(asCopy: boolean) {
    if (working.current) return;
    working.current = true;
    setIssue("");
    setBusy("Сохранение…");
    try {
      const key = asCopy ? undefined : editor.id;
      const { id } = await api<{ id: string }>(
        key ? "/theory/" + key : "/theory",
        key ? "PUT" : "POST",
        {
          ...draft,
          files: draft.files
            .filter((f) => !asCopy || !f.trashed_at)
            .map((f) => f.id),
          version: editor.version,
        },
      );
      leaving.current = true;
      saved(id);
    } catch (e) {
      setIssue(message(e));
      if (e instanceof ApiError && e.status === 409) setConflict(true);
    } finally {
      working.current = false;
      setBusy("");
    }
  }
  const materials = (
    <section className="editor-materials">
      <h3>
        <Paperclip size={17} />
        Материалы к конспекту
      </h3>
      {draft.files.length > 0 && (
        <ul className="attached-list">
          {draft.files.map((f) => (
            <li key={f.id}>
              <FileText size={17} />
              <span>
                {f.name}
                {f.trashed_at ? " · в корзине" : ""}
              </span>
              <button
                disabled={!!busy}
                type="button"
                aria-label={"Открепить " + f.name}
                onClick={() =>
                  setDraft((prev) => ({
                    ...prev,
                    files: prev.files.filter((v) => v.id !== f.id),
                  }))
                }
              >
                <X size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="editor-tools">
        <button
          type="button"
          disabled={!!busy || draft.files.length >= 30}
          onClick={() => input.current?.click()}
        >
          <Upload size={16} />С устройства
        </button>
        <button
          type="button"
          disabled={!!busy || draft.files.length >= 30}
          aria-expanded={picker}
          onClick={() => showPicker(!picker)}
        >
          <FolderOpen size={16} />
          Из библиотеки
        </button>
      </div>
      <input
        className="visually-hidden"
        type="file"
        multiple
        ref={input}
        aria-label="Загрузить файлы к конспекту"
        onChange={(e) => {
          if (e.target.files) void upload(Array.from(e.target.files));
        }}
      />
      {picker && (
        <LibraryPicker
          chosen={draft.files}
          attach={(f) => {
            if (draft.files.length >= 30) {
              setIssue("Можно добавить до 30 файлов");
              return;
            }
            attach(f);
            showPicker(false);
          }}
        />
      )}
    </section>
  );
  return (
    <Dialog
      wide
      title={
        editor.id
          ? "Редактировать конспект"
          : editor.importing
            ? "Конспект из файла"
            : "Новый конспект"
      }
      close={cancel}
      focusEntry="note-title"
    >
      <form
        className="note-form form"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void save(false);
        }}
      >
        {editor.importing && materials}
        <label>
          Название
          <input
            required
            data-dialog-entry="note-title"
            autoComplete="off"
            placeholder="Например, Квадратные уравнения"
            maxLength={200}
            value={draft.title}
            onChange={(e) => field("title", e.target.value)}
          />
        </label>
        <div className="note-meta-fields">
          <label>
            Предмет
            <input
              placeholder="Алгебра"
              list="note-subjects"
              maxLength={80}
              value={draft.subject}
              onChange={(e) => field("subject", e.target.value)}
            />
          </label>
          <datalist id="note-subjects">
            {subjects.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
          <label>
            Класс или уровень
            <input
              placeholder="8 класс"
              maxLength={80}
              value={draft.level}
              onChange={(e) => field("level", e.target.value)}
            />
          </label>
        </div>
        <label>
          Объяснение
          <textarea
            rows={5}
            maxLength={60000}
            placeholder="Как вы объясняете эту тему ученику?"
            value={draft.body}
            onChange={(e) => field("body", e.target.value)}
          />
        </label>
        {showExample && (
          <label>
            Пример
            <textarea
              rows={3}
              maxLength={20000}
              placeholder="Разберите один пример по шагам"
              value={draft.example}
              onChange={(e) => field("example", e.target.value)}
            />
          </label>
        )}
        {showTask && (
          <>
            <label>
              Задание
              <textarea
                rows={3}
                maxLength={20000}
                placeholder="Что ученик решит самостоятельно?"
                value={draft.exercise}
                onChange={(e) => field("exercise", e.target.value)}
              />
            </label>
            <label>
              Решение
              <textarea
                rows={2}
                maxLength={20000}
                placeholder="Открывается по кнопке во время занятия"
                value={draft.answer}
                onChange={(e) => field("answer", e.target.value)}
              />
            </label>
          </>
        )}
        {(!showExample || !showTask) && (
          <div className="editor-tools">
            {!showExample && (
              <button type="button" onClick={() => exampleOpen(true)}>
                <Plus size={15} />
                Добавить пример
              </button>
            )}
            {!showTask && (
              <button type="button" onClick={() => taskOpen(true)}>
                <Plus size={15} />
                Добавить задание
              </button>
            )}
          </div>
        )}
        {!editor.importing && materials}
        {issue && (
          <p role="alert" className="inline-error">
            {issue}
          </p>
        )}
        {discard ? (
          <div className="discard">
            <strong>Закрыть без сохранения?</strong>
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                leaveFor.current = null;
                askDiscard(false);
              }}
            >
              Продолжить писать
            </button>
            <button
              type="button"
              className="text-button"
              onClick={discardDraft}
            >
              Закрыть без сохранения
            </button>
          </div>
        ) : (
          <footer className="form-footer">
            <button
              type="button"
              disabled={!!busy}
              className="button secondary"
              onClick={cancel}
            >
              Отмена
            </button>
            {conflict && (
              <button
                type="button"
                className="button secondary"
                disabled={!!busy}
                onClick={() => void save(true)}
              >
                Сохранить отдельный вариант
              </button>
            )}
            <button className="button primary" disabled={!!busy}>
              <BookOpen size={16} />
              {busy || "Сохранить конспект"}
            </button>
          </footer>
        )}
      </form>
    </Dialog>
  );
}
