import { mathjax } from 'mathjax-full/js/mathjax.js';
import { TeX } from 'mathjax-full/js/input/tex.js';
import { SVG } from 'mathjax-full/js/output/svg.js';
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js';
import 'mathjax-full/js/input/tex/ams/AmsConfiguration.js';

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const doc = mathjax.document('', {
  InputJax: new TeX({ packages: ['base', 'ams'], maxBuffer: 6000, maxMacros: 500 }),
  OutputJax: new SVG({ fontCache: 'none' }),
});
export function formulaImage(latex: string, color: string): Promise<HTMLImageElement> {
  const converted = doc.convert(latex.slice(0, 6000), { display: true }),
    svg = adaptor.firstChild(converted) as Parameters<typeof adaptor.setAttribute>[0];
  if (!svg) throw Error('Некорректная формула');
  adaptor.setAttribute(svg, 'color', color);
  adaptor.setAttribute(svg, 'xmlns', 'http://www.w3.org/2000/svg');
  const dimensions = (adaptor.getAttribute(svg, 'viewBox') ?? '').split(' ').map(Number);
  if (dimensions.length !== 4 || !dimensions.every(Number.isFinite)) throw Error('Некорректная формула');
  adaptor.setAttribute(svg, 'width', String(Math.max(1, Math.min(2500, dimensions[2] / 5))));
  adaptor.setAttribute(svg, 'height', String(Math.max(1, Math.min(1000, dimensions[3] / 5))));
  const url = URL.createObjectURL(new Blob([adaptor.outerHTML(svg)], { type: 'image/svg+xml' }));
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(Error('Не удалось отобразить формулу'));
    };
    img.src = url;
  });
}
