import { useRef, useState } from "react";
import { FileText, FolderOpen, Upload, X } from "lucide-react";
import { Dialog } from "../dialog";
import { api, message, requestID } from "../http";
import { LibraryPicker } from "./TheoryEditor";
import type { Material } from "./theory-model";

export function TheoryImport({
  initial = [],
  subject: defaultSubject = "",
  subjects = [],
  close,
  saved,
}: {
  initial?: Material[];
  subject?: string;
  subjects?: string[];
  close: () => void;
  saved: (ids: string[]) => void;
}) {
  const [library, setLibrary] = useState(initial),
    [local, setLocal] = useState<File[]>([]),
    [subject, setSubject] = useState(defaultSubject),
    [level, setLevel] = useState(""),
    [picker, choose] = useState(false),
    [progress, status] = useState(""),
    [issue, report] = useState("");
  const input = useRef<HTMLInputElement>(null),
    uploaded = useRef(new Map<File, string>()),
    retry = useRef({ key: "", id: "" }),
    pending = useRef(false);
  const count = local.length + library.length;
  function add(list: FileList | null) {
    if (!list) return;
    const next = [...local];
    let warning = "";
    for (const f of Array.from(list)) {
      if (f.size > 80 * 1024 ** 2) {
        warning = "Файл больше 80 МБ: " + f.name;
        continue;
      }
      if (
        next.some(
          (v) =>
            v.size === f.size &&
            v.name === f.name &&
            v.lastModified === f.lastModified,
        )
      )
        continue;
      if (next.length + library.length >= 30) {
        warning = "За один раз можно добавить до 30 файлов";
        break;
      }
      next.push(f);
    }
    setLocal(next);
    report(warning);
    if (input.current) input.current.value = "";
  }
  async function submit() {
    if (!count || pending.current) return;
    pending.current = true;
    report("");
    try {
      const files = library.map((f) => f.id);
      for (const [i, f] of local.entries()) {
        status("Загрузка " + (i + 1) + " из " + local.length);
        let id = uploaded.current.get(f);
        if (!id) {
          const form = new FormData();
          form.append("file", f);
          const res = await api<{ id: string }>("/library/files", "POST", form);
          id = res.id;
          uploaded.current.set(f, id);
        }
        files.push(id);
      }
      status("Сохраняем конспекты…");
      const payload = { files, subject, level };
      const key = JSON.stringify(payload);
      if (retry.current.key !== key) retry.current = { key, id: requestID() };
      const res = await api<{ ids: string[] }>("/theory/import", "POST", {
        ...payload,
        request_id: retry.current.id,
      });
      saved(res.ids);
    } catch (e) {
      report(message(e));
    } finally {
      pending.current = false;
      status("");
    }
  }
  return (
    <Dialog
      title="Добавить готовую теорию"
      close={() => {
        if (!pending.current) close();
      }}
    >
      <form
        className="form note-form"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <p className="muted">
          Каждый файл станет отдельным конспектом. Название возьмём из имени
          файла.
        </p>
        <fieldset disabled={!!progress} className="import-fields">
          <div className="editor-tools">
            <button type="button" onClick={() => input.current?.click()}>
              <Upload size={16} />С устройства
            </button>
            <button
              type="button"
              aria-expanded={picker}
              onClick={() => choose(!picker)}
            >
              <FolderOpen size={16} />
              Из библиотеки
            </button>
          </div>
          <input
            type="file"
            multiple
            className="visually-hidden"
            ref={input}
            aria-label="Выбрать готовую теорию"
            onChange={(e) => add(e.target.files)}
          />
          {picker && (
            <LibraryPicker
              chosen={library}
              attach={(f) => {
                if (count >= 30) {
                  report("За один раз можно добавить до 30 файлов");
                  return;
                }
                setLibrary((v) => [...v, f]);
              }}
            />
          )}
          {!!count && (
            <ul className="attached-list">
              {[
                ...library.map((f) => ({
                  key: f.id,
                  name: f.name,
                  remove: () =>
                    setLibrary((v) => v.filter((i) => i.id !== f.id)),
                })),
                ...local.map((f, i) => ({
                  key: "local" + i,
                  name: f.name,
                  remove: () => setLocal((v) => v.filter((k) => k !== f)),
                })),
              ].map((f) => (
                <li key={f.key}>
                  <FileText size={16} />
                  <span>{f.name}</span>
                  <button
                    type="button"
                    aria-label={"Убрать " + f.name}
                    onClick={f.remove}
                  >
                    <X size={16} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <label>
            Предмет
            <input
              list="import-subjects"
              maxLength={80}
              placeholder="Например, физика"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
            />
          </label>
          <datalist id="import-subjects">
            {subjects.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
          <label>
            Класс или уровень
            <input
              maxLength={80}
              placeholder="Например, 9 класс"
              value={level}
              onChange={(e) => setLevel(e.target.value)}
            />
          </label>
        </fieldset>
        {issue && (
          <p role="alert" className="inline-error">
            {issue}
          </p>
        )}
        <footer className="form-footer">
          <button
            type="button"
            className="button secondary"
            disabled={!!progress}
            onClick={close}
          >
            Отмена
          </button>
          <button className="button primary" disabled={!count || !!progress}>
            {progress || "Добавить в мою теорию"}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}
