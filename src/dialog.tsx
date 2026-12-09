import {
  useId,
  useLayoutEffect,
  useRef,
  type ReactNode,
  type FormEvent,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { message } from "./http";

export function focusDialogEntry(
  dialog: HTMLDialogElement | null,
  name: string,
) {
  const entry = dialog?.querySelector<HTMLElement>(
    `[data-dialog-entry="${CSS.escape(name)}"]`,
  );
  // Native focus delegation sends the first keystroke directly into a shadow-DOM editor.
  if (entry) HTMLElement.prototype.focus.call(entry, { preventScroll: true });
}

export function Dialog({
  title,
  subtitle,
  children,
  close,
  wide = false,
  full = false,
  focusEntry,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  close: () => void;
  wide?: boolean;
  full?: boolean;
  focusEntry?: string;
}) {
  const titleId = useId();
  const ref = useRef<HTMLDialogElement>(null),
    callback = useRef(close);
  callback.current = close;
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    const cancel = (e: Event) => {
      e.preventDefault();
      callback.current();
    };
    el.addEventListener("cancel", cancel);
    return () => {
      el.removeEventListener("cancel", cancel);
      if (el.open) el.close();
    };
  }, []);
  useLayoutEffect(() => {
    if (focusEntry) focusDialogEntry(ref.current, focusEntry);
  }, [focusEntry]);
  return createPortal(
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={`dialog ${wide ? "wide" : ""} ${full ? "fullscreen" : ""}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          const b = e.currentTarget.getBoundingClientRect();
          if (
            e.clientX < b.left ||
            e.clientX > b.right ||
            e.clientY < b.top ||
            e.clientY > b.bottom
          )
            close();
        }
      }}
    >
      <header className="dialog-head">
        <div>
          <h2 id={titleId}>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <button
          className="icon-button"
          title="Закрыть"
          aria-label="Закрыть"
          onClick={close}
        >
          <X size={19} />
        </button>
      </header>
      <div className="dialog-body">{children}</div>
    </dialog>,
    document.body,
  );
}
export function Form({
  children,
  action,
  label = "Сохранить",
  disabled = false,
  cancel,
}: {
  children: ReactNode;
  action: (values: FormData) => Promise<void> | void;
  label?: string;
  disabled?: boolean;
  cancel?: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || disabled) return;
    const data = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      await action(data);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="form" onSubmit={submit}>
      {children}
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      <footer className="form-footer">
        {cancel && (
          <button className="button secondary" type="button" onClick={cancel}>
            Отмена
          </button>
        )}
        <button className="button primary" disabled={busy || disabled}>
          {busy ? "Подождите…" : label}
        </button>
      </footer>
    </form>
  );
}
export const field = (data: FormData, key: string) =>
  String(data.get(key) ?? "");
