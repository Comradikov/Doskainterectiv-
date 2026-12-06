import { Grid2X2, Grip, AlignJustify, Square, Triangle, SlidersHorizontal } from 'lucide-react';
import { papers } from './paper';
import type { Background, Paper } from './types';

const backgrounds = {
  grid: Grid2X2,
  dots: Grip,
  lines: AlignJustify,
  plain: Square,
  isometric: Triangle,
};
const shortNames = {
  grid: 'Клетка',
  dots: 'Точки',
  lines: 'Линии',
  plain: 'Чистый',
  isometric: 'Изометрия',
};
export function CanvasPanel({
  paper,
  change,
  centerOrigin,
  originVisible,
  more,
}: {
  paper: Paper;
  change: (p: Partial<Paper>) => void;
  centerOrigin: () => Paper['origin'];
  originVisible: boolean;
  more: () => void;
}) {
  return (
    <section className="popover canvas-panel" aria-label="Настройки холста">
      <strong>Холст</strong>
      <div className="paper-options" role="group" aria-label="Разметка">
        {(Object.keys(backgrounds) as Background[]).map((kind) => {
          const Icon = backgrounds[kind];
          return (
            <button
              key={kind}
              type="button"
              aria-label={papers[kind]}
              aria-pressed={paper.background === kind}
              onClick={() => change({ background: kind })}
            >
              <Icon size={17} />
              <span>{shortNames[kind]}</span>
            </button>
          );
        })}
      </div>
      {(paper.background !== 'plain' || paper.axes) && (
        <label className="sheet-row">
          Шаг сетки
          <select
            aria-label="Шаг сетки"
            value={paper.step}
            onChange={(e) => change({ step: Number(e.target.value) })}
          >
            {[...new Set([12, 16, 24, 32, 48, paper.step])]
              .sort((a, b) => a - b)
              .map((step) => (
                <option key={step} value={step}>
                  {step} px
                </option>
              ))}
          </select>
        </label>
      )}
      <label className="sheet-row">
        Координатная плоскость
        <input
          type="checkbox"
          checked={paper.axes}
          onChange={(e) =>
            change({
              axes: e.target.checked,
              ...(!paper.axes && !originVisible ? { origin: centerOrigin() } : {}),
            })
          }
        />
      </label>
      {paper.axes && (
        <button type="button" onClick={() => change({ origin: centerOrigin() })}>
          Начало координат в центр
        </button>
      )}
      {paper.background !== 'plain' && (
        <label className="sheet-row">
          Привязка к сетке
          <input
            type="checkbox"
            checked={paper.snap}
            onChange={(e) => change({ snap: e.target.checked })}
          />
        </label>
      )}
      <button type="button" className="sheet-more" onClick={more}>
        <SlidersHorizontal size={15} />
        Все настройки листа
      </button>
    </section>
  );
}
