import type { Background, Paper } from './types';
export const papers: Record<Background, string> = {
  grid: 'Клетка',
  dots: 'Точки',
  lines: 'Линейка',
  plain: 'Чистый лист',
  isometric: 'Изометрическая сетка',
};
export function defaultPaper(background: Background = 'grid', dark = false): Paper {
  return {
    background,
    step: 24,
    major: 0,
    color: dark ? '#1b2031' : '#ffffff',
    ink: dark ? '#a6b5d3' : '#7385a3',
    opacity: 0.25,
    snap: false,
    axes: false,
    unit: 1,
    origin: [0, 0],
  };
}
export function snapPoint(p: { x: number; y: number }, sheet?: Paper) {
  if (!sheet?.snap || sheet.background === 'plain') return p;
  const [ox, oy] = sheet.origin,
    step = sheet.step;
  const row = Math.round(
    (p.y - oy) / (sheet.background === 'isometric' ? (step * Math.sqrt(3)) / 2 : step),
  );
  const offset = sheet.background === 'isometric' && row % 2 !== 0 ? step / 2 : 0;
  return {
    x: sheet.background === 'lines' ? p.x : ox + offset + Math.round((p.x - ox - offset) / step) * step,
    y: oy + row * (sheet.background === 'isometric' ? (step * Math.sqrt(3)) / 2 : step),
  };
}
