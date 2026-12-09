import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, File } from "lucide-react";
import { Dialog } from "../dialog";
import { bytes, contentUrl, fileKind, type Entry } from "./model";

export function Pdf({ url }: { url: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [pdf, setPdf] = useState<import("pdfjs-dist").PDFDocumentProxy>();
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    let task: import("pdfjs-dist").PDFDocumentLoadingTask | undefined;
    void (async () => {
      const [lib, worker] = await Promise.all([
        import("pdfjs-dist/legacy/build/pdf.mjs"),
        import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"),
      ]);
      if (!alive) return;
      lib.GlobalWorkerOptions.workerSrc = worker.default;
      const base = import.meta.env.DEV
        ? "/node_modules/pdfjs-dist/"
        : "/pdf-support/";
      task = lib.getDocument({
        url,
        cMapUrl: base + "cmaps/",
        cMapPacked: true,
        standardFontDataUrl: base + "standard_fonts/",
        wasmUrl: base + "wasm/",
        iccUrl: base + "iccs/",
      });
      const doc = await task.promise;
      if (alive) setPdf(doc);
    })().catch(() => {
      if (alive)
        setError("Не удалось открыть PDF. Скачайте файл для просмотра.");
    });
    return () => {
      alive = false;
      if (task) void task.destroy();
    };
  }, [url]);
  useEffect(() => {
    if (!pdf) return;
    let active = true;
    let task: import("pdfjs-dist").RenderTask | undefined;
    void pdf
      .getPage(page)
      .then(async (p) => {
        const el = canvas.current;
        if (!active || !el) return;
        const natural = p.getViewport({ scale: 1 });
        const view = p.getViewport({
          scale: Math.min(2, 1600 / natural.width, 2200 / natural.height),
        });
        el.width = view.width;
        el.height = view.height;
        task = p.render({ canvas: el, viewport: view });
        await task.promise;
      })
      .catch(() => {
        if (active) setError("Не удалось отобразить страницу");
      });
    return () => {
      active = false;
      task?.cancel();
    };
  }, [pdf, page]);
  if (error) return <p role="alert">{error}</p>;
  return (
    <div className="pdf-view">
      <div className="pager">
        <button
          aria-label="Предыдущая страница"
          disabled={page === 1}
          onClick={() => setPage(page - 1)}
        >
          <ChevronLeft />
        </button>
        <span>{pdf ? page + " / " + pdf.numPages : "Открываем PDF…"}</span>
        <button
          aria-label="Следующая страница"
          disabled={!pdf || page >= pdf.numPages}
          onClick={() => setPage(page + 1)}
        >
          <ChevronRight />
        </button>
      </div>
      <canvas ref={canvas} aria-label={"Страница " + page} />
    </div>
  );
}

function TextPreview({ url, size }: { url: string; size: number }) {
  const [body, setBody] = useState("Загрузка…");
  useEffect(() => {
    const stop = new AbortController();
    if (size === 0) {
      setBody("Пустой текстовый файл");
      return;
    }
    void fetch(url, {
      signal: stop.signal,
      headers: { Range: "bytes=0-65535" },
    })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.text();
      })
      .then((t) => setBody(t))
      .catch(() => {
        if (!stop.signal.aborted) setBody("Не удалось открыть текст");
      });
    return () => stop.abort();
  }, [url, size]);
  return (
    <>
      <pre>{body}</pre>
      {size > 65536 && <p className="muted">Показаны первые 64 КБ текста.</p>}
    </>
  );
}

export function MaterialContent({
  file,
}: {
  file: Pick<Entry, "id" | "name" | "size" | "content_type">;
}) {
  const url = contentUrl(file.id),
    type = file.content_type;
  return (
    <div className="preview">
      {type === "application/pdf" ? (
        <Pdf url={url} />
      ) : type.startsWith("image/") ? (
        <img src={url} alt={file.name} />
      ) : type.startsWith("audio/") ? (
        <audio controls src={url} />
      ) : type.startsWith("video/") ? (
        <video controls src={url} />
      ) : type === "text/plain" ? (
        <TextPreview url={url} size={file.size} />
      ) : (
        <div className="no-preview">
          <File size={32} />
          <p>Этот формат открывается в приложении на устройстве.</p>
          <a className="text-button" href={contentUrl(file.id, true)} download>
            Скачать {file.name}
          </a>
        </div>
      )}
    </div>
  );
}

export function Preview({
  file,
  close,
}: {
  file: Pick<
    Entry,
    "name" | "id" | "size" | "content_type" | "tags" | "description"
  >;
  close: () => void;
}) {
  return (
    <Dialog
      title={file.name}
      subtitle={fileKind(file) + " · " + bytes(file.size)}
      close={close}
      wide
    >
      <MaterialContent file={file} />
      {file.description && <p className="notes">{file.description}</p>}
      {file.tags.length > 0 && (
        <div className="chips">
          {file.tags.map((t) => (
            <span key={t}>#{t}</span>
          ))}
        </div>
      )}
      <footer className="form-footer">
        <a className="button primary" href={contentUrl(file.id, true)} download>
          <Download size={16} />
          Скачать файл
        </a>
      </footer>
    </Dialog>
  );
}
