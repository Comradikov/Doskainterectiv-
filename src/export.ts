import { compareItems } from './board-order';
import { drawGrid, drawItem, prepareImages } from './draw';
import type { Background, Paper, Item } from './types';
export type ExportPage = { name: string; items: Item[]; background: Background; paper?: Paper };
async function pageCanvas(page: ExportPage, board?: string, ns?: string) {
  const all = [...page.items]
      .sort(compareItems)
      .flatMap((o) => (o.value ? [[o.id, o.value] as const] : [])),
    values = all.map((o) => o[1]);
  const x = Math.min(0, ...values.map((v) => v.x)) - 32,
    y = Math.min(0, ...values.map((v) => v.y)) - 32;
  const w = Math.max(560, Math.max(0, ...values.map((v) => v.x + v.w)) - x + 32),
    h = Math.max(360, Math.max(0, ...values.map((v) => v.y + v.h)) - y + 32);
  const canvas = document.createElement('canvas'),
    scale = Math.min(2.2, 7300 / w, 7300 / h, Math.sqrt(20480000 / (w * h)));
  canvas.width = Math.ceil(w * scale);
  canvas.height = Math.ceil(h * scale);
  const ctx = canvas.getContext('2d')!,
    options = { board, ns, export: true };
  const failures = await prepareImages(page.items, options);
  ctx.scale(scale, scale);
  drawGrid(ctx, w, h, { x: -x, y: -y, zoom: 1 }, page.background, false, page.paper);
  ctx.translate(-x, -y);
  const map = new Map(all);
  for (const [, value] of all) drawItem(ctx, value, options, map);
  return { canvas, w, h, failures };
}
function pngDownload(canvas: HTMLCanvasElement, name: string) {
  return new Promise<void>((resolve, reject) =>
    canvas.toBlob((v) => {
      if (!v) {
        reject(Error('Не удалось создать изображение'));
        return;
      }
      const url = URL.createObjectURL(v),
        link = document.createElement('a');
      link.href = url;
      link.download = name + '.png';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      resolve();
    }, 'image/png'),
  );
}
export async function exportPages(
  kind: 'png' | 'pdf',
  pages: ExportPage[],
  name: string,
  board?: string,
  ns?: string,
) {
  if (kind === 'png') {
    const { canvas, failures } = await pageCanvas(pages[0], board, ns);
    await pngDownload(canvas, name);
    return failures;
  }
  const { jsPDF } = await import('jspdf');
  let doc: InstanceType<typeof jsPDF> | undefined,
    errors = 0;
  for (const page of pages) {
    const { canvas, w, h, failures } = await pageCanvas(page, board, ns);
    errors += failures;
    const factor = Math.min(1, 14000 / w, 14000 / h),
      format = [w * factor, h * factor],
      orientation = w > h ? 'landscape' : 'portrait';
    if (!doc) doc = new jsPDF({ orientation, unit: 'pt', format, compress: true });
    else doc.addPage(format, orientation);
    doc.addImage(canvas, 'PNG', 0, 0, format[0], format[1], undefined, 'FAST');
  }
  doc?.save(name + '.pdf');
  return errors;
}
