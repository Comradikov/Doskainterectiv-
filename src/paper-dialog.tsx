import { useEffect, useRef, useState } from 'react';
import { Dialog, Form, field } from './dialog';
import { drawGrid } from './draw';
import { papers } from './paper';
import type { Background, Paper } from './types';
export function PaperDialog({
  value,
  folder,
  at,
  save,
  close,
}: {
  value: Paper;
  folder?: string;
  at: [number, number];
  save: (s: Paper, all: boolean, defaults: boolean) => Promise<void>;
  close: () => void;
}) {
  const [s, set] = useState(value),
    ref = useRef<HTMLCanvasElement>(null);
  const patch = (v: Partial<Paper>) => set((old) => ({ ...old, ...v }));
  useEffect(() => {
    const c = ref.current,
      ctx = c?.getContext('2d');
    if (c && ctx)
      drawGrid(
        ctx,
        c.width,
        c.height,
        { x: c.width / 2 - s.origin[0], y: c.height / 2 - s.origin[1], zoom: 1 },
        s.background,
        false,
        s,
      );
  }, [s]);
  return (
    <Dialog title="Настроить лист" close={close}>
      <Form
        label="Применить"
        cancel={close}
        action={(d) => save(s, field(d, 'scope') === 'all', d.has('defaults'))}
      >
        <canvas className="paper-preview" width={420} height={92} aria-label="Образец листа" ref={ref} />
        <div className="two-fields">
          <label>
            Бумага
            <select
              value={s.background}
              onChange={(e) => patch({ background: e.target.value as Background })}
            >
              {Object.entries(papers).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Шаг сетки
            <input
              type="number"
              min="8"
              max="100"
              required
              value={s.step || ''}
              onChange={(e) => patch({ step: Number(e.target.value) })}
            />
          </label>
        </div>
        <div className="two-fields">
          <label>
            Цвет листа
            <input type="color" value={s.color} onChange={(e) => patch({ color: e.target.value })} />
          </label>
          <label>
            Цвет линий
            <input type="color" value={s.ink} onChange={(e) => patch({ ink: e.target.value })} />
          </label>
        </div>
        <div className="two-fields">
          <label>
            Контраст линий
            <input
              aria-label="Контраст линий"
              type="range"
              min=".05"
              max="1"
              step=".05"
              value={s.opacity}
              onChange={(e) => patch({ opacity: +e.target.value })}
            />
          </label>
          <label>
            Усиленные линии
            <select value={s.major} onChange={(e) => patch({ major: +e.target.value })}>
              <option value="0">Обычная сетка</option>
              <option value="5">Через 5 клеток</option>
              <option value="10">Через 10 клеток</option>
            </select>
          </label>
        </div>
        <label className="check">
          <input type="checkbox" checked={s.snap} onChange={(e) => patch({ snap: e.target.checked })} />
          Привязывать фигуры к сетке
        </label>
        <label className="check">
          <input type="checkbox" checked={s.axes} onChange={(e) => patch({ axes: e.target.checked })} />
          Координатные оси
        </label>
        {s.axes && (
          <div className="two-fields">
            <label>
              Единиц в клетке
              <input
                type="number"
                required
                min=".01"
                max="100"
                step="any"
                value={s.unit || ''}
                onChange={(e) => patch({ unit: +e.target.value })}
              />
            </label>
            <button className="button secondary" type="button" onClick={() => patch({ origin: at })}>
              Начало в центре экрана
            </button>
          </div>
        )}
        <label>
          Применить к
          <select name="scope">
            <option value="page">Текущей странице</option>
            <option value="all">Всем страницам доски</option>
          </select>
        </label>
        {folder && (
          <label className="check">
            <input type="checkbox" name="defaults" />
            Использовать для новых занятий в папке «{folder}»
          </label>
        )}
      </Form>
    </Dialog>
  );
}
