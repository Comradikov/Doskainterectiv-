import { cachedBlob } from './storage';

export function materialURL(id: string, board?: string) {
  return id === 'sample-pdf'
    ? '/examples/quadratic.pdf'
    : '/api/materials/' + id + '/file' + (board ? '?board=' + board : '');
}
const documents = new Map<string, Promise<import('pdfjs-dist').PDFDocumentLoadingTask>>();
export async function pdfDocument(id: string, board?: string, ns?: string) {
  const url = materialURL(id, board),
    key = (ns ?? '') + url;
  if (!documents.has(key)) {
    const load = Promise.all([
      import('pdfjs-dist/legacy/build/pdf.mjs'),
      import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
      cachedBlob(url, ns),
    ]).then(([pdfjs, worker, blob]) => {
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      const root = import.meta.env.DEV ? '/node_modules/pdfjs-dist/' : '/pdf-support/';
      const asset = (name: string) => new URL(root + name + '/', location.href).toString();
      return blob.arrayBuffer().then((data) =>
        pdfjs.getDocument({
          data,
          stopAtErrors: false,
          cMapPacked: true,
          cMapUrl: asset('cmaps'),
          iccUrl: asset('iccs'),
          standardFontDataUrl: asset('standard_fonts'),
          wasmUrl: asset('wasm'),
        }),
      );
    });
    documents.set(key, load);
    void load
      .then((task) => task.promise)
      .catch(() => {
        if (documents.get(key) === load) documents.delete(key);
      });
    if (documents.size > 12) {
      const oldest = documents.keys().next().value;
      if (oldest && oldest !== key) {
        const former = documents.get(oldest);
        documents.delete(oldest);
        void former?.then((p) => p.destroy()).catch(() => {});
      }
    }
  }
  return (await documents.get(key)!).promise;
}
export async function pdfCanvas(id: string, n: number, board?: string, ns?: string, resolution = 1.65) {
  const pdf = await pdfDocument(id, board, ns),
    page = await pdf.getPage(n);
  const natural = page.getViewport({ scale: 1 });
  const scale = Math.min(
    resolution,
    4096 / Math.max(natural.width, natural.height),
    Math.sqrt(15000000 / (natural.width * natural.height)),
  );
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  await page.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport }).promise;
  return canvas;
}
export async function imageBitmap(id: string, board?: string, ns?: string) {
  return createImageBitmap(await cachedBlob(materialURL(id, board), ns));
}
export function clearMedia() {
  for (const d of documents.values()) void d.then((p) => p.destroy()).catch(() => {});
  documents.clear();
}
