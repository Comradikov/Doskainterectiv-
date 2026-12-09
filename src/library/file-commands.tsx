import { useEffect, useRef, useState, type DragEvent } from "react";
import {
  ClipboardPaste,
  Copy,
  FolderInput,
  RotateCcw,
  Scissors,
  Trash2,
  X,
} from "lucide-react";
import { api, ApiError } from "../http";
import { Dialog, Form, field } from "../dialog";
import type { Entry, View } from "./model";

type Transfer = "copy" | "move";
type Operation = Transfer | "trash" | "restore";
type Clipboard = { mode: Transfer; ids: string[] };
const dragType = "application/x-secoderz-library-files";

function requestID() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}
const done = {
  copy: "Скопировано",
  move: "Перемещено",
  trash: "Отправлено в корзину",
  restore: "Восстановлено",
};
function handlesFiles(target: EventTarget | null) {
  return (
    !document.querySelector("dialog[open]") &&
    !(
      target instanceof Element &&
      target.closest(
        "input:not([type=checkbox]),textarea,select,[contenteditable=true]",
      )
    )
  );
}

type CommandOptions = {
  files: Entry[];
  scope: string;
  view: View;
  folder: string;
  loading: boolean;
  refresh: () => void;
  notify: (text: string) => void;
  report: (e: unknown) => void;
  uploadFiles: (files: FileList, folder?: string) => Promise<void>;
};
export function useFileCommands({
  files,
  scope,
  view,
  folder,
  loading,
  refresh,
  notify,
  report,
  uploadFiles,
}: CommandOptions) {
  const [selected, setSelected] = useState<string[]>([]);
  const [clipboard, setClipboard] = useState<Clipboard | null>(null);
  const [trash, setTrash] = useState<string[] | null>(null);
  const [destination, setDestination] = useState(false);
  const [busy, setBusy] = useState(false);
  const anchor = useRef<string | null>(null);
  const inFlight = useRef(false);
  const dragged = useRef<string[]>([]);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const retry = useRef<{ key: string; id: string } | null>(null);
  useEffect(() => {
    setSelected([]);
    setTrash(null);
    setDestination(false);
    anchor.current = null;
  }, [scope]);
  const selection = loading
    ? []
    : files.filter((f) => selected.includes(f.id)).map((f) => f.id);

  function toggle(id: string, range: boolean) {
    const from = files.findIndex((f) => f.id === anchor.current),
      to = files.findIndex((f) => f.id === id);
    if (range && from >= 0 && to >= 0) {
      const group = files
        .slice(Math.min(from, to), Math.max(from, to) + 1)
        .map((f) => f.id);
      setSelected((old) => Array.from(new Set([...old, ...group])));
    } else {
      setSelected((old) =>
        old.includes(id) ? old.filter((key) => key !== id) : [...old, id],
      );
      anchor.current = id;
    }
  }
  function selectAll() {
    setSelected(files.map((f) => f.id));
  }
  function prepare(mode: Transfer, ids = selection) {
    if (ids.length && !inFlight.current) {
      setClipboard({ mode, ids: [...ids] });
      setSelected([]);
    }
  }
  async function perform(operation: Operation, ids: string[], target = "") {
    if (inFlight.current || !ids.length) return false;
    inFlight.current = true;
    setBusy(true);
    const key = JSON.stringify([operation, [...ids].sort(), target]);
    if (retry.current?.key !== key) retry.current = { key, id: requestID() };
    try {
      await api("/library/operations", "POST", {
        operation,
        ids,
        folder: target,
        request_id: retry.current.id,
      });
      retry.current = null;
      setSelected([]);
      refresh();
      notify(done[operation] + " файлов: " + ids.length);
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.status < 500) retry.current = null;
      throw e;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  async function paste(target: string) {
    if (!clipboard) return;
    if (await perform(clipboard.mode, clipboard.ids, target)) {
      if (clipboard.mode === "move") setClipboard(null);
      setDestination(false);
    }
  }
  async function confirmTrash() {
    if (trash && (await perform("trash", trash))) {
      setTrash(null);
      setClipboard((old) => {
        if (!old) return null;
        const ids = old.ids.filter((id) => !trash.includes(id));
        return ids.length ? { ...old, ids } : null;
      });
    }
  }
  function endDrag() {
    dragged.current = [];
    setDropTarget(null);
  }
  function dragSource(id: string) {
    return {
      draggable: !busy,
      onDragStart(e: DragEvent) {
        dragged.current = selection.includes(id) ? selection : [id];
        e.dataTransfer.effectAllowed = "copyMove";
        e.dataTransfer.setData(dragType, "1");
      },
      onDragEnd: endDrag,
    };
  }
  function folderDrop(target: string) {
    return {
      "data-drop-active": dropTarget === target || undefined,
      onDragOver(e: DragEvent) {
        const internal =
          dragged.current.length > 0 && e.dataTransfer.types.includes(dragType);
        if (busy || (!internal && !e.dataTransfer.types.includes("Files")))
          return;
        e.preventDefault();
        e.dataTransfer.dropEffect =
          internal && !e.ctrlKey && !e.altKey ? "move" : "copy";
        setDropTarget(target);
      },
      onDragLeave(e: DragEvent) {
        if (
          !(e.relatedTarget instanceof Node) ||
          !e.currentTarget.contains(e.relatedTarget)
        )
          setDropTarget((old) => (old === target ? null : old));
      },
      onDrop(e: DragEvent) {
        e.preventDefault();
        e.stopPropagation();
        const ids = dragged.current;
        endDrag();
        if (e.dataTransfer.files.length) {
          void uploadFiles(e.dataTransfer.files, target).catch(report);
        } else if (ids.length && e.dataTransfer.types.includes(dragType)) {
          void perform(
            e.ctrlKey || e.altKey ? "copy" : "move",
            ids,
            target,
          ).catch(report);
        }
      },
    };
  }
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (!handlesFiles(e.target) || e.altKey || inFlight.current) return;
      if (e.key === "Escape") {
        setSelected([]);
        setClipboard(null);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey) {
        if (e.code === "KeyV" && view === "all" && clipboard) {
          e.preventDefault();
          if (!e.repeat) void paste(folder).catch(report);
          return;
        }
        if (e.code === "KeyA" && files.length && !loading) {
          e.preventDefault();
          selectAll();
        }
        if (
          view !== "trash" &&
          selection.length &&
          (e.code === "KeyC" || e.code === "KeyX") &&
          !window.getSelection()?.toString()
        ) {
          e.preventDefault();
          prepare(e.code === "KeyC" ? "copy" : "move");
        }
      } else if (e.key === "Delete" && view !== "trash" && selection.length) {
        e.preventDefault();
        setTrash(selection);
      }
    };
    const onPaste = (e: ClipboardEvent) => {
      if (!handlesFiles(e.target) || inFlight.current || view === "trash")
        return;
      if (e.clipboardData?.files.length) {
        e.preventDefault();
        void uploadFiles(e.clipboardData.files).catch(report);
        return;
      }
      if (view === "all" && clipboard) {
        e.preventDefault();
        void paste(folder).catch(report);
      }
    };
    window.addEventListener("keydown", keys);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("keydown", keys);
      window.removeEventListener("paste", onPaste);
    };
  });
  return {
    selection,
    toggle,
    selectAll,
    dragSource,
    folderDrop,
    clear: () => setSelected([]),
    prepare,
    duplicate: (file: Entry) =>
      perform("copy", [file.id], file.folder_id ?? ""),
    clipboard,
    clearClipboard: () => setClipboard(null),
    trash,
    setTrash,
    confirmTrash,
    destination,
    setDestination,
    paste,
    restore: () => perform("restore", selection),
    busy,
  };
}

type Commands = ReturnType<typeof useFileCommands>;
export function FileCommandBar({
  commands: c,
  view,
  folder,
  options,
  report,
}: {
  commands: Commands;
  view: View;
  folder: string;
  options: { id: string; path: string }[];
  report: (e: unknown) => void;
}) {
  const target = options.find((o) => o.id === folder)?.path || "Без папки";
  return (
    <>
      {c.selection.length > 0 && (
        <div role="group" aria-label="Выбранные файлы" className="command-bar">
          <strong>Выбрано: {c.selection.length}</strong>
          {view === "trash" ? (
            <button
              disabled={c.busy}
              onClick={() => void c.restore().catch(report)}
            >
              <RotateCcw />
              Восстановить
            </button>
          ) : (
            <>
              <button disabled={c.busy} onClick={() => c.prepare("copy")}>
                <Copy />
                Копировать
              </button>
              <button disabled={c.busy} onClick={() => c.prepare("move")}>
                <Scissors />
                Вырезать
              </button>
              <button disabled={c.busy} onClick={() => c.setTrash(c.selection)}>
                <Trash2 />В корзину
              </button>
            </>
          )}
          <button
            aria-label="Снять выделение"
            title="Снять выделение"
            onClick={c.clear}
          >
            <X />
          </button>
        </div>
      )}
      {c.clipboard && (
        <div
          role="group"
          aria-label="Буфер файлов"
          className="command-bar clipboard-bar"
        >
          <strong>
            {c.clipboard.mode === "copy"
              ? "Для копирования"
              : "Для перемещения"}
            : {c.clipboard.ids.length}
          </strong>
          {view === "all" && (
            <button
              className="paste-button"
              title={"Вставить в «" + target + "»"}
              disabled={c.busy}
              onClick={() => void c.paste(folder).catch(report)}
            >
              <ClipboardPaste />
              {folder ? "Вставить сюда" : "Вставить в корень"}
            </button>
          )}
          <button disabled={c.busy} onClick={() => c.setDestination(true)}>
            <FolderInput />
            Выбрать папку…
          </button>
          <button
            disabled={c.busy}
            aria-label="Очистить буфер файлов"
            title="Очистить буфер файлов"
            onClick={c.clearClipboard}
          >
            <X />
          </button>
        </div>
      )}
      {c.destination && c.clipboard && (
        <Dialog
          title={
            c.clipboard.mode === "copy"
              ? "Скопировать в папку"
              : "Переместить в папку"
          }
          close={() => c.setDestination(false)}
        >
          <Form
            label={c.clipboard.mode === "copy" ? "Скопировать" : "Переместить"}
            cancel={() => c.setDestination(false)}
            action={(d) => c.paste(field(d, "folder"))}
          >
            <label>
              Папка назначения
              <select
                name="folder"
                aria-label="Папка назначения"
                defaultValue={folder}
              >
                <option value="">Без папки</option>
                {options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.path}
                  </option>
                ))}
              </select>
            </label>
          </Form>
        </Dialog>
      )}
      {c.trash && (
        <Dialog
          title="Переместить файлы в корзину?"
          close={() => c.setTrash(null)}
        >
          <Form
            label="Переместить"
            cancel={() => c.setTrash(null)}
            action={c.confirmTrash}
          >
            <p>
              Выбрано файлов: {c.trash.length}. Их можно будет восстановить.
            </p>
          </Form>
        </Dialog>
      )}
    </>
  );
}
