import { newUUID } from './uuid';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Box,
  Circle,
  Cone,
  Cuboid,
  Cylinder,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Plus,
  Pyramid,
  RotateCcw,
  Scissors,
  Settings2,
  Triangle,
  Trash2,
} from 'lucide-react';
import {
  calculatePlot,
  coefficientNames,
  exactDerivative,
  newPlot,
  plotColors,
  type Plot,
  type PlotItem,
  type PlotResult,
  type Point,
} from './math';
import {
  constructions,
  geometryShapes,
  refsCount,
  triangle,
  type Construction,
  type GeoNode,
  type Geometry,
} from './geometry';
import {
  anchorPoint,
  newSolid,
  pickSolidAnchor,
  presetBodies,
  solidView,
  solids,
  supportsSection,
  type Solid,
  type SolidAnchor,
  type SolidKind,
} from './solid';
import {
  drawGeometry,
  drawPlot,
  drawSolid,
  geometryScale,
  solidMesh,
  solidStats,
  storePlot,
} from './draw';
import { Dialog } from './dialog';
import { MathPad, useTextPad } from './math-pad';
import type { BoardItem } from './types';

export function MathEditor({
  value,
  save,
  close,
  readOnly,
  saving,
}: {
  value: BoardItem;
  save: (v: BoardItem) => Promise<void>;
  close: () => void;
  readOnly: boolean;
  saving: boolean;
}) {
  const [draft, setDraft] = useState(value),
    [full, setFull] = useState(false);
  const type = value.kind;
  const titles: Record<string, string> = {
    formula: 'Формула',
    plot: 'Графический калькулятор',
    geometry: value.data?.geometry?.mode === 'vectors' ? 'Векторы' : 'Динамическая планиметрия',
    solid: 'Стереометрия',
  };
  return (
    <Dialog title={titles[type]} close={close} wide full={full}>
      {type !== 'solid' && (
        <div className="math-top">
          {readOnly && <span>Режим просмотра</span>}
          <button className="button secondary small" onClick={() => setFull(!full)}>
            {full ? <Minimize2 size={15} /> : <Maximize2 size={15} />}{' '}
            {full ? 'Свернуть' : 'На весь экран'}
          </button>
        </div>
      )}
      {type === 'plot' && (
        <PlotEditor
          model={draft.data?.plot ?? newPlot()}
          onChange={(plot) => setDraft((d) => ({ ...d, data: { ...d.data, plot } }))}
        />
      )}
      {type === 'geometry' && (
        <GeometryEditor
          model={draft.data?.geometry ?? triangle()}
          onChange={(geometry) => setDraft((d) => ({ ...d, data: { ...d.data, geometry } }))}
        />
      )}
      {type === 'solid' && (
        <SolidEditor
          model={draft.data?.solid ?? newSolid()}
          onChange={(solid) => setDraft((d) => ({ ...d, data: { ...d.data, solid } }))}
          full={full}
          toggleFull={() => setFull(!full)}
        />
      )}
      <footer className="form-footer">
        <button className="button secondary" onClick={close}>
          {readOnly ? 'Закрыть' : 'Отмена'}
        </button>
        {!readOnly && (
          <button className="button primary" disabled={saving} onClick={() => void save(draft)}>
            {saving ? 'Сохраняем…' : 'Сохранить на доске'}
          </button>
        )}
      </footer>
    </Dialog>
  );
}
function MiniCanvas({
  render,
  label,
  children,
  canvasRef,
}: {
  render: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  label: string;
  children?: ReactNode;
  canvasRef?: React.RefObject<HTMLCanvasElement | null>;
}) {
  const fallback = useRef<HTMLCanvasElement>(null),
    ref = canvasRef ?? fallback,
    latest = useRef(render);
  latest.current = render;
  const redraw = () => {
    const c = ref.current,
      ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    const w = c.clientWidth,
      h = c.clientHeight,
      r = Math.min(devicePixelRatio, 2);
    if (c.width !== Math.round(w * r)) c.width = Math.round(w * r);
    if (c.height !== Math.round(h * r)) c.height = Math.round(h * r);
    ctx.setTransform(r, 0, 0, r, 0, 0);
    latest.current(ctx, w, h);
  };
  useEffect(redraw);
  useEffect(() => {
    const ro = new ResizeObserver(redraw);
    if (ref.current) ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return (
    <div className="math-visual">
      <canvas ref={ref} role="img" aria-label={label} />
      {children}
    </div>
  );
}
const modeNames: Record<PlotItem['mode'], string> = {
  function: 'Функция y = f(x)',
  piecewise: 'Кусочная функция',
  parametric: 'Параметрическая',
  polar: 'Полярная',
  implicit: 'Уравнение / неравенство',
  table: 'Таблица значений',
};
const presets: Record<PlotItem['mode'], [string, string?]> = {
  function: ['ax²+bx+c'],
  piecewise: ['x², x < 0\nx + 1, x ≥ 0'],
  parametric: ['3*cos(t)', '2*sin(t)'],
  polar: ['2*cos(3*theta)'],
  implicit: ['x^2+y^2=9'],
  table: ['-3, 2; 0, 1; 3, 4'],
};
function NumericField({
  label,
  value,
  change,
}: {
  label: string;
  value: number;
  change: (value: number) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (input.current && input.current !== document.activeElement) input.current.value = String(value);
  }, [value]);
  return (
    <label>
      {label}
      <input
        ref={input}
        aria-label={label}
        type="number"
        step="any"
        defaultValue={value}
        onChange={(e) => {
          if (Number.isFinite(e.target.valueAsNumber)) change(e.target.valueAsNumber);
        }}
        onBlur={(e) => (e.target.value = String(value))}
      />
    </label>
  );
}
const numeric = (label: string, value: number, change: (v: number) => void) => (
  <NumericField key={label} label={label} value={value} change={change} />
);
const toggle = (label: string, checked: boolean, change: (v: boolean) => void) => (
  <label className="check" key={label}>
    <input type="checkbox" checked={checked} onChange={(e) => change(e.target.checked)} />
    {label}
  </label>
);
function usePlotResult(model: Plot) {
  const [result, setResult] = useState<PlotResult>(() =>
    calculatePlot({ ...model, items: model.items.filter((i) => i.mode !== 'implicit') }, 0.7),
  );
  const worker = useRef<Worker | undefined>(undefined),
    current = useRef({ id: 0, model });
  useEffect(() => {
    try {
      const w = new Worker(new URL('./plot.worker.ts', import.meta.url), { type: 'module' });
      worker.current = w;
      w.onmessage = (e) => {
        if (e.data?.id === current.current.id) {
          const result = e.data.result as PlotResult;
          storePlot(current.current.model, result);
          setResult(result);
        }
      };
      w.onerror = () => {
        worker.current = undefined;
        setResult(calculatePlot(current.current.model));
        w.terminate();
      };
      return () => {
        worker.current = undefined;
        w.terminate();
      };
    } catch {
      /* A platform without workers uses the same evaluator on the main thread. */
    }
  }, []);
  useEffect(() => {
    const id = current.current.id + 1;
    current.current = { id, model };
    const timer = setTimeout(() => {
      if (worker.current) worker.current.postMessage({ id, model });
      else setResult(calculatePlot(model));
    }, 36);
    return () => clearTimeout(timer);
  }, [model]);
  return result;
}
function PlotEditor({ model, onChange }: { model: Plot; onChange: (p: Plot) => void }) {
  const [animated, setAnimated] = useState<string | null>(null),
    last = useRef({ model, onChange });
  last.current = { model, onChange };
  const [padId, setPadId] = useState<string | null>(null),
    plotFields = useRef(new Map<string, HTMLInputElement>());
  const activeField = useRef<{ id: string; prop: 'expression' | 'second' } | null>(null);
  const { insert } = useTextPad();
  const result = usePlotResult(model),
    canvas = useRef<HTMLCanvasElement>(null);
  const patch = (change: Partial<Plot>) => onChange({ ...model, ...change });
  const paramKeys = [
    ...new Set([
      ...Object.keys(model.params),
      ...model.items.flatMap((item) => coefficientNames(item.expression + ' ' + (item.second ?? ''))),
    ]),
  ].slice(0, 10);
  useEffect(() => {
    if (!animated) return;
    const start = performance.now();
    const timer = setInterval(() => {
      const { model, onChange } = last.current;
      onChange({
        ...model,
        params: {
          ...model.params,
          [animated]: Math.round(Math.sin((performance.now() - start) / 1000) * 300) / 100,
        },
      });
    }, 100);
    return () => clearInterval(timer);
  }, [animated]);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const click = (e: MouseEvent) => {
      const { left, width } = element.getBoundingClientRect();
      const { model, onChange } = last.current;
      const x = model.xMin + ((e.clientX - left) * (model.xMax - model.xMin)) / width;
      onChange({ ...model, probe: Number(x.toFixed(4)) });
    };
    element.addEventListener('click', click);
    return () => element.removeEventListener('click', click);
  }, []);
  const patchItem = (id: string, change: Partial<PlotItem>) =>
    patch({ items: model.items.map((item) => (item.id === id ? { ...item, ...change } : item)) });
  const setExpression = (id: string, prop: 'expression' | 'second', text: string) => {
    const params = { ...model.params };
    for (const k of coefficientNames(text)) if (!(k in params)) params[k] = k === 'a' ? 1 : 0;
    onChange({
      ...model,
      params,
      items: model.items.map((i) => (i.id === id ? { ...i, [prop]: text } : i)),
    });
  };
  const linkField = (id: string, prop: 'expression' | 'second') => ({
    ref: (el: HTMLInputElement | null) => {
      const key = id + prop;
      if (el) plotFields.current.set(key, el);
      else plotFields.current.delete(key);
    },
    onFocus: () => {
      activeField.current = { id, prop };
    },
    inputMode: padId === id ? ('none' as const) : ('text' as const),
  });
  let derivativeLabel = '';
  if (model.derivative && model.items[0]?.mode === 'function') {
    try {
      derivativeLabel = exactDerivative(model.items[0].expression);
    } catch {
      /* The graph can still show the numerical derivative. */
    }
  }
  return (
    <div className="math-layout">
      <div className="math-controls">
        {model.items.map((item, index) => (
          <section className="math-control-group" key={item.id}>
            <div className="row">
              <input
                type="color"
                title="Цвет графика"
                value={item.color}
                onChange={(e) => patchItem(item.id, { color: e.target.value })}
              />
              <select
                aria-label={'Тип графика ' + (index + 1)}
                value={item.mode}
                onChange={(e) => {
                  const mode = e.target.value as PlotItem['mode'];
                  patchItem(item.id, {
                    mode,
                    expression: presets[mode][0],
                    second: presets[mode][1],
                    min: '',
                    max: '',
                  });
                }}
              >
                {Object.entries(modeNames).map(([key, label]) => (
                  <option value={key} key={key}>
                    {label}
                  </option>
                ))}
              </select>
              <button
                className="icon-button"
                aria-label={'Удалить график ' + (index + 1)}
                onClick={() => patch({ items: model.items.filter((i) => i.id !== item.id) })}
              >
                <Trash2 size={16} />
              </button>
            </div>
            {item.mode === 'table' || item.mode === 'piecewise' ? (
              <label>
                {item.mode === 'table' ? 'Координаты x, y' : 'Выражение, условие'}
                <textarea
                  aria-label={'Выражение ' + (index + 1)}
                  value={item.expression}
                  maxLength={item.mode === 'table' ? 8000 : 2400}
                  rows={4}
                  onChange={(e) => patchItem(item.id, { expression: e.target.value })}
                />
              </label>
            ) : (
              <label>
                {item.mode === 'parametric' ? 'x(t)' : 'Выражение'}
                <input
                  aria-label={'Выражение ' + (index + 1)}
                  value={item.expression}
                  maxLength={600}
                  {...linkField(item.id, 'expression')}
                  onChange={(e) => setExpression(item.id, 'expression', e.target.value)}
                />
              </label>
            )}
            {item.mode === 'parametric' && (
              <label>
                y(t)
                <input
                  aria-label="y(t)"
                  maxLength={600}
                  {...linkField(item.id, 'second')}
                  value={item.second ?? ''}
                  onChange={(e) => setExpression(item.id, 'second', e.target.value)}
                />
              </label>
            )}
            {item.mode !== 'piecewise' && item.mode !== 'table' && (
              <MathPad
                mode="plot"
                open={padId === item.id}
                setOpen={(open) => setPadId(open ? item.id : null)}
                onKey={(k) => {
                  const prop =
                    activeField.current?.id === item.id && item.mode === 'parametric'
                      ? activeField.current.prop
                      : 'expression';
                  insert(plotFields.current.get(item.id + prop) ?? null, k, (val) =>
                    setExpression(item.id, prop, val),
                  );
                }}
              />
            )}
            {['function', 'piecewise', 'parametric', 'polar'].includes(item.mode) && (
              <div className="two-fields">
                <label>
                  Область от
                  <input
                    value={item.min ?? ''}
                    onChange={(e) => patchItem(item.id, { min: e.target.value })}
                  />
                </label>
                <label>
                  До
                  <input
                    value={item.max ?? ''}
                    onChange={(e) => patchItem(item.id, { max: e.target.value })}
                  />
                </label>
              </div>
            )}
          </section>
        ))}
        <button
          className="button secondary small"
          disabled={model.items.length >= 12}
          onClick={() =>
            patch({
              items: [
                ...model.items,
                {
                  id: newUUID(),
                  mode: 'function',
                  expression: 'x-1',
                  color: plotColors[model.items.length % plotColors.length],
                },
              ],
            })
          }
        >
          <Plus size={16} /> Добавить график
        </button>
        {!!paramKeys.length && (
          <section className="math-control-group">
            <h3>Коэффициенты</h3>
            {paramKeys.map((key) => (
              <label className="range-row" key={key}>
                <span>
                  {key} = {model.params[key] ?? (key === 'a' ? 1 : 0)}
                </span>
                <input
                  aria-label={'Коэффициент ' + key}
                  type="range"
                  min="-8"
                  max="8"
                  step=".1"
                  value={model.params[key] ?? (key === 'a' ? 1 : 0)}
                  onChange={(e) => patch({ params: { ...model.params, [key]: Number(e.target.value) } })}
                />
                <button
                  type="button"
                  className="icon-button"
                  aria-label={'Анимация ' + key}
                  onClick={() => setAnimated(animated === key ? null : key)}
                >
                  {animated === key ? <Pause size={15} /> : <Play size={15} />}
                </button>
              </label>
            ))}
          </section>
        )}
        <details className="math-control-group" open>
          <summary>Исследование</summary>
          {toggle('Нули, пересечения и экстремумы', !!model.features, (v) => patch({ features: v }))}
          {toggle('Горизонтальные и наклонные асимптоты', !!model.asymptotes, (v) =>
            patch({ asymptotes: v }),
          )}
          {toggle('Производная', !!model.derivative, (v) => patch({ derivative: v }))}
          {toggle('Первообразная', !!model.primitive, (v) => patch({ primitive: v }))}
          {toggle('Определённый интеграл', !!model.integral, (v) =>
            patch({ integral: v ? [0, 2] : undefined }),
          )}
          {model.integral && (
            <div className="two-fields">
              {numeric('Интеграл от', model.integral[0], (v) =>
                patch({ integral: [v, model.integral![1]] }),
              )}
              {numeric('Интеграл до', model.integral[1], (v) =>
                patch({ integral: [model.integral![0], v] }),
              )}
            </div>
          )}
          {toggle('Касательная / нормаль', model.tangent !== undefined, (v) =>
            patch({ tangent: v ? 0 : undefined }),
          )}
          {model.tangent !== undefined && (
            <>
              {numeric('Точка касания x', model.tangent, (v) => patch({ tangent: v }))}
              {toggle('Нормаль', !!model.normal, (v) => patch({ normal: v }))}
            </>
          )}
          {toggle('Координаты точки', model.probe !== undefined, (v) =>
            patch({ probe: v ? 0 : undefined }),
          )}
          {model.probe !== undefined && numeric('Координата x', model.probe, (v) => patch({ probe: v }))}
        </details>
        <details className="math-control-group">
          <summary>Координатная плоскость</summary>
          <div className="two-fields">
            {(['xMin', 'xMax', 'yMin', 'yMax'] as const).map((k) =>
              numeric(k, model[k], (v) => patch({ [k]: v })),
            )}
          </div>
          {toggle('Оси', model.axes, (v) => patch({ axes: v }))}
          {toggle('Сетка', model.grid, (v) => patch({ grid: v }))}
        </details>
      </div>
      <div className="math-right">
        <MiniCanvas
          label="Графики функций"
          canvasRef={canvas}
          render={(ctx, w, h) => drawPlot(ctx, model, w, h, true, result)}
        />
        <div className="math-result" aria-live="polite">
          {result.errors.map((e) => (
            <span className="inline-error" key={e}>
              {e}
            </span>
          ))}
          {model.integral && (
            <span data-testid="integral-result">
              Интеграл ∫ ≈{' '}
              {Number.isFinite(result.area) ? Number(result.area!.toFixed(5)) : 'не определён'}
            </span>
          )}
          {derivativeLabel && (
            <span>
              Производная <code>{derivativeLabel}</code>
            </span>
          )}
          {result.probe?.every(Number.isFinite) && (
            <span>
              Точка ≈ ({+result.probe[0].toFixed(4)}; {+result.probe[1].toFixed(4)})
            </span>
          )}
          {model.features && (
            <>
              <span>
                Пересечения <b>{result.intersections.length}</b>
                {!!result.intersections.length &&
                  ' · ' +
                    result.intersections
                      .slice(0, 5)
                      .map(([x, y]) => `(${+x.toFixed(3)}; ${+y.toFixed(3)})`)
                      .join(' ')}
              </span>
              <span>
                Нули <b>{result.zeros.length}</b>
              </span>
              <span>
                Экстремумы <b>{result.extrema.length}</b>
              </span>
            </>
          )}
          {!!result.breaks.length && (
            <span>Возможные разрывы x ≈ {result.breaks.map((x) => +x.toFixed(2)).join(', ')}</span>
          )}
          {result.asymptotes.map(({ slope, intercept }, i) => (
            <span key={i}>
              Асимптота y ≈{' '}
              {Math.abs(slope) > 0.0005
                ? `${+slope.toFixed(3)}x ${intercept >= 0 ? '+' : '−'} ` +
                  +Math.abs(intercept).toFixed(3)
                : +intercept.toFixed(3)}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
function GeometryEditor({ model, onChange }: { model: Geometry; onChange: (g: Geometry) => void }) {
  const vectors = model.mode === 'vectors';
  const initialRefs = (kind: Construction) => {
    if (!vectors || kind === 'point') return [];
    const points = model.nodes.filter((n) => n.kind === 'point'),
      arrows = model.nodes.filter((n) => n.kind === 'vector');
    const chosen =
      kind === 'vector'
        ? points.slice(0, 2)
        : kind === 'vectorCopy'
          ? [arrows[0], points[0]]
          : arrows.slice(0, 2);
    return chosen.map((n) => n?.id ?? '');
  };
  const [kind, setKind] = useState<Construction>(vectors ? 'vectorSum' : 'point'),
    [refs, setRefs] = useState<string[]>(() => initialRefs(kind)),
    [parameter, setParameter] = useState(5),
    [count, setCount] = useState(3),
    [error, setError] = useState('');
  const canvas = useRef<HTMLCanvasElement>(null),
    drag = useRef<string | null>(null);
  const patch = (p: Partial<Geometry>) => onChange({ ...model, ...p });
  const add = (node: GeoNode) => patch({ nodes: [...model.nodes, node] });
  const addPoint = (point: Point) => {
    const ordinal = model.nodes.filter((node) => node.kind === 'point').length;
    add({
      id: newUUID(),
      kind: 'point',
      refs: [],
      name: ordinal < 26 ? String.fromCharCode(65 + ordinal) : 'A' + (ordinal - 25),
      point,
    });
  };
  const need = kind === 'polygon' ? count : refsCount[kind];
  const shapes = geometryShapes(model);
  useEffect(() => {
    const c = canvas.current!;
    const coordinate = (e: PointerEvent): Point => {
      const r = c.getBoundingClientRect(),
        k = geometryScale(model, r.width, r.height);
      return [(e.clientX - r.left - r.width / 2) / k, -(e.clientY - r.top - r.height / 2) / k];
    };
    const down = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const p = coordinate(e),
        k = geometryScale(model, c.clientWidth, c.clientHeight);
      const found = model.nodes.find(
        (n) =>
          n.kind === 'point' && n.point && Math.hypot(n.point[0] - p[0], n.point[1] - p[1]) < 13 / k,
      );
      if (found) {
        drag.current = found.id;
        c.setPointerCapture(e.pointerId);
      } else if (kind === 'point' && model.nodes.length < 150) addPoint(p);
    };
    const move = (e: PointerEvent) => {
      if (!drag.current) return;
      const p = coordinate(e);
      patch({ nodes: model.nodes.map((n) => (n.id === drag.current ? { ...n, point: p } : n)) });
    };
    const up = () => {
      drag.current = null;
    };
    c.addEventListener('pointerdown', down);
    c.addEventListener('pointermove', move);
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    return () => {
      c.removeEventListener('pointerdown', down);
      c.removeEventListener('pointermove', move);
      c.removeEventListener('pointerup', up);
      c.removeEventListener('pointercancel', up);
    };
  }, [model, kind]);
  return (
    <div className="math-layout">
      <div className="math-controls">
        <section className="math-control-group">
          <label>
            Построение
            <select
              aria-label="Построение"
              value={kind}
              onChange={(e) => {
                const next = e.target.value as Construction;
                setKind(next);
                setRefs(initialRefs(next));
                setError('');
                setParameter(
                  next === 'rotation' ? 45 : next === 'dilation' ? 2 : next === 'regular' ? 5 : 1,
                );
              }}
            >
              {Object.entries(constructions)
                .filter(([key]) => !vectors || key.startsWith('vector') || key === 'point')
                .map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
            </select>
          </label>
          {kind === 'point' ? (
            <p className="muted">
              Нажмите на чертёж, чтобы поставить точку. Перетаскивайте вершины для изменения построения.
            </p>
          ) : (
            <>
              {kind === 'polygon' &&
                numeric('Число вершин', count, (v) =>
                  setCount(Math.max(3, Math.min(20, Math.round(v)))),
                )}
              {Array.from({ length: need }, (_, i) => (
                <label key={i}>
                  Объект {i + 1}
                  <select
                    aria-label={'Объект ' + (i + 1)}
                    value={refs[i] ?? ''}
                    onChange={(e) =>
                      setRefs((old) => {
                        const v = [...old];
                        v[i] = e.target.value;
                        return v;
                      })
                    }
                  >
                    <option value="">Выберите объект</option>
                    {shapes
                      .filter(({ shape }) =>
                        kind.startsWith('vector')
                          ? kind === 'vector' || (kind === 'vectorCopy' && i === 1)
                            ? !!shape?.point
                            : shape?.type === 'vector'
                          : !!shape,
                      )
                      .map(({ node }, j) => (
                        <option key={node.id} value={node.id}>
                          {node.name || constructions[node.kind] + ' ' + (j + 1)}
                        </option>
                      ))}
                  </select>
                </label>
              ))}
              {['regular', 'rotation', 'dilation', 'intersection', 'tangent'].includes(kind) &&
                numeric(
                  kind === 'rotation'
                    ? 'Угол, °'
                    : kind === 'dilation'
                      ? 'Коэффициент'
                      : kind === 'regular'
                        ? 'Число сторон'
                        : 'Номер решения',
                  parameter,
                  setParameter,
                )}
              <button
                className="button primary small"
                disabled={model.nodes.length >= 150}
                onClick={() => {
                  const selected = refs.slice(0, need);
                  if (
                    selected.filter(Boolean).length !== need ||
                    (!kind.startsWith('vector') && new Set(selected).size !== need)
                  ) {
                    setError('Выберите разные объекты');
                    return;
                  }
                  const n = { kind, refs: selected, parameter, id: newUUID() };
                  if (!geometryShapes({ ...model, nodes: [...model.nodes, n] }).at(-1)?.shape) {
                    setError('Построение невозможно с выбранными объектами');
                    return;
                  }
                  add(n);
                  setError('');
                }}
              >
                <Plus size={15} /> Построить
              </button>
            </>
          )}
          {error && (
            <p className="inline-error" role="alert">
              {error}
            </p>
          )}
        </section>
        {!vectors && (
          <>
            <button
              className="button secondary small"
              onClick={() => {
                setKind('point');
                onChange(triangle());
              }}
            >
              Треугольник с построениями
            </button>
            <button
              className="button secondary small"
              onClick={() => {
                setKind('point');
                patch({ nodes: [] });
              }}
            >
              Пустой чертёж
            </button>
          </>
        )}
        <details className="math-control-group">
          <summary>Вид чертежа</summary>
          {toggle('Сетка', model.grid, (v) => patch({ grid: v }))}
          {toggle('Измерения', model.measurements, (v) => patch({ measurements: v }))}
          {toggle('Геометрические отметки', model.marks, (v) => patch({ marks: v }))}
          <label>
            Масштаб
            <input
              aria-label="Масштаб геометрии"
              type="range"
              min="15"
              max="100"
              value={model.scale}
              onChange={(e) => patch({ scale: Number(e.target.value) })}
            />
          </label>
        </details>
        {model.nodes.some((n) => n.kind === 'vector') && (
          <details className="math-control-group">
            <summary>Координаты точек</summary>
            {model.nodes
              .filter((n) => n.kind === 'point' && n.point)
              .map((n) => (
                <div className="two-fields" key={n.id}>
                  {(['x', 'y'] as const).map((axis, i) => (
                    <label key={axis}>
                      {n.name} · {axis}
                      <input
                        aria-label={n.name + ' · ' + axis}
                        type="number"
                        step="any"
                        min="-10000"
                        max="10000"
                        value={Number(n.point![i].toFixed(5))}
                        onChange={(e) => {
                          const v = e.currentTarget.valueAsNumber;
                          if (!Number.isFinite(v) || Math.abs(v) > 10000) return;
                          const point: Point = [...n.point!];
                          point[i] = v;
                          patch({
                            nodes: model.nodes.map((old) => (old.id === n.id ? { ...n, point } : old)),
                          });
                        }}
                      />
                    </label>
                  ))}
                </div>
              ))}
          </details>
        )}
        <details className="math-control-group">
          <summary>Объекты ({model.nodes.length})</summary>
          {shapes.map(({ node, shape }, i) => (
            <div className="geo-row" key={node.id}>
              <span>
                {node.name || constructions[node.kind] + ' ' + (i + 1)}{' '}
                {node.point && `(${+node.point[0].toFixed(2)}; ${+node.point[1].toFixed(2)})`}{' '}
                {node.hidden ? '· скрыто' : !shape ? '· нет решения' : ''}
              </span>
              <button
                className="icon-button"
                aria-label={'Удалить ' + (node.name || i + 1)}
                onClick={() => {
                  const removed = new Set([node.id]);
                  for (let n = 0; n < model.nodes.length; n++)
                    for (const item of model.nodes)
                      if (item.refs.some((id) => removed.has(id))) removed.add(item.id);
                  patch({ nodes: model.nodes.filter((n) => !removed.has(n.id)) });
                }}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </details>
      </div>
      <div className="math-right">
        <MiniCanvas
          label="Геометрический чертёж"
          canvasRef={canvas}
          render={(ctx, w, h) => drawGeometry(ctx, model, w, h)}
        />
        <div className="math-result">
          <span>
            Построено <b>{shapes.filter((o) => o.shape).length}</b> объектов
          </span>
          {model.measurements &&
            shapes
              .filter(
                (o) =>
                  !o.node.hidden &&
                  (o.node.kind === 'polygon' || o.node.kind.startsWith('vector')) &&
                  o.shape?.measurement,
              )
              .map((o) => (
                <span key={o.node.id} data-testid="geometry-measurement">
                  {o.node.kind.startsWith('vector')
                    ? (o.node.name || constructions[o.node.kind]) + '  '
                    : ''}
                  {o.shape!.measurement}
                </span>
              ))}
        </div>
      </div>
    </div>
  );
}
const bodyIcons = {
  cube: Box,
  box: Cuboid,
  prism: Triangle,
  pyramid: Pyramid,
  cylinder: Cylinder,
  cone: Cone,
  sphere: Circle,
};
const extraBodies = ['surface', 'parametric', 'plane', 'line', 'vector'] as const;
const pointNames = ['A', 'B', 'C'];

function SolidEditor({
  model,
  onChange,
  full,
  toggleFull,
}: {
  model: Solid;
  onChange: (s: Solid) => void;
  full: boolean;
  toggleFull: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [picking, setPicking] = useState<number | null>(null);
  const [hover, setHover] = useState<SolidAnchor>();
  const [error, setError] = useState('');
  const [options, setOptions] = useState(false);
  const drag = useRef<{ x: number; y: number; yaw: number; pitch: number; point?: number } | null>(null);
  const anchors = model.anchors ?? [];
  const mesh = solidMesh(model);
  const stats = solidStats(model);
  const surface = model.kind === 'surface' || model.kind === 'parametric';
  const canSection = supportsSection(model.kind);
  const patch = (p: Partial<Solid>) => onChange({ ...model, ...p });
  const choose = (kind: SolidKind) => {
    if (kind === model.kind) return;
    onChange({ ...newSolid(kind), axes: model.axes });
    setPicking(null);
    setHover(undefined);
    setError('');
  };
  const applyPoint = (index: number, anchor: SolidAnchor, advance: boolean) => {
    const point = anchorPoint(mesh, anchor);
    if (
      !point ||
      anchors.some(
        (other, i) => i !== index && (anchorPoint(mesh, other)?.distanceTo(point) ?? 1) < 0.00001,
      )
    ) {
      if (advance) setError('Выберите другую точку');
      return;
    }
    const next = [...anchors];
    next[index] = anchor;
    patch({ anchors: next, section: next.length === 3 });
    if (advance) setPicking(next.length < 3 ? next.length : null);
    setError('');
  };
  useEffect(() => {
    const c = canvas.current!;
    const coordinate = (e: PointerEvent): Point => {
      const box = c.getBoundingClientRect();
      return [e.clientX - box.left, e.clientY - box.top];
    };
    const pick = (e: PointerEvent) =>
      pickSolidAnchor(
        model,
        mesh,
        c.clientWidth,
        c.clientHeight,
        coordinate(e),
        e.pointerType === 'touch' ? 16 : 11,
      );
    const down = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const [x, y] = coordinate(e);
      const view = solidView(model, mesh, c.clientWidth, c.clientHeight);
      const hit = anchors.findIndex((a) => {
        const point = anchorPoint(mesh, a);
        if (!point) return false;
        const [px, py] = view.project(view.transform(point));
        return Math.hypot(px - x, py - y) < (e.pointerType === 'touch' ? 17 : 11);
      });
      drag.current = { x, y, yaw: model.yaw, pitch: model.pitch, point: hit === -1 ? undefined : hit };
      c.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      const [x, y] = coordinate(e),
        start = drag.current;
      if (!start) {
        if (picking !== null && e.pointerType !== 'touch') setHover(pick(e));
        return;
      }
      const [dx, dy] = [x - start.x, y - start.y];
      if (Math.hypot(dx, dy) < 5) return;
      if (start.point !== undefined) {
        const point = pick(e);
        if (point) applyPoint(start.point, point, false);
      } else {
        patch({
          yaw: start.yaw + dx * 0.012,
          pitch: Math.max(-1.45, Math.min(1.45, start.pitch + dy * 0.01)),
        });
      }
    };
    const up = (e: PointerEvent) => {
      const start = drag.current;
      drag.current = null;
      if (!start || picking === null) return;
      const [x, y] = coordinate(e);
      if (Math.hypot(x - start.x, y - start.y) >= 5) return;
      const point = pick(e);
      if (!point) setError('Нажмите на вершину, ребро или грань фигуры');
      else applyPoint(picking, point, true);
    };
    const cancel = () => {
      drag.current = null;
      setHover(undefined);
    };
    const leave = () => setHover(undefined);
    c.addEventListener('pointerdown', down);
    c.addEventListener('pointermove', move);
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', cancel);
    c.addEventListener('pointerleave', leave);
    return () => {
      c.removeEventListener('pointerdown', down);
      c.removeEventListener('pointermove', move);
      c.removeEventListener('pointerup', up);
      c.removeEventListener('pointercancel', cancel);
      c.removeEventListener('pointerleave', leave);
    };
  }, [model, mesh, picking]);
  const dimensions =
    model.kind === 'cube'
      ? ['Ребро']
      : model.kind === 'prism' || model.kind === 'pyramid'
        ? ['Диаметр основания', 'Сторон основания', 'Высота']
        : model.kind === 'sphere'
          ? ['Диаметр']
          : model.kind === 'cylinder' || model.kind === 'cone'
            ? ['Диаметр', '', 'Высота']
            : model.kind === 'plane'
              ? ['Длина', 'Ширина']
              : model.kind === 'line' || model.kind === 'vector'
                ? ['Компонента X', 'Компонента Y', 'Компонента Z']
                : ['Длина', 'Ширина', 'Высота'];
  return (
    <div className="solid-editor">
      <div className="solid-presets" aria-label="Готовые фигуры">
        {presetBodies.map((kind) => {
          const Icon = bodyIcons[kind];
          return (
            <button
              type="button"
              key={kind}
              className={'solid-preset ' + (model.kind === kind ? 'active' : '')}
              aria-pressed={model.kind === kind}
              onClick={() => choose(kind)}
            >
              <Icon size={19} />
              <span>{solids[kind]}</span>
            </button>
          );
        })}
      </div>
      <div className="solid-actions">
        {canSection && (
          <button
            className={'button ' + (picking !== null ? 'primary' : 'secondary')}
            aria-pressed={picking !== null}
            onClick={() => {
              if (picking === null && anchors.length === 3) patch({ anchors: [], section: false });
              setPicking(picking !== null ? null : anchors.length < 3 ? anchors.length : 0);
              setError('');
              setHover(undefined);
            }}
          >
            <Scissors size={17} />{' '}
            {anchors.length === 3 && picking === null ? 'Новое сечение' : 'Сечение по точкам'}
          </button>
        )}
        <button
          className="button secondary"
          aria-expanded={options}
          onClick={() => setOptions(!options)}
        >
          <Settings2 size={17} /> Параметры
        </button>
        <button
          className="icon-button outlined solid-expand"
          aria-label={full ? 'Свернуть' : 'На весь экран'}
          title={full ? 'Свернуть' : 'На весь экран'}
          onClick={toggleFull}
        >
          {full ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
        </button>
      </div>
      <div className={'solid-preview ' + (picking !== null ? 'picking' : '')}>
        <MiniCanvas
          label="Трёхмерная модель"
          canvasRef={canvas}
          render={(ctx, w, h) =>
            drawSolid(ctx, model, w, h, {
              hover: picking !== null ? hover : undefined,
              showTargets: picking !== null,
            })
          }
        />
      </div>
      {(picking !== null || anchors.length > 0 || stats.section !== undefined) && (
        <div className="solid-section-bar">
          <span
            role="status"
            className={error ? 'inline-error' : 'muted'}
            data-testid="section-instruction"
          >
            {error ||
              (picking !== null
                ? 'Выберите точку ' + pointNames[picking]
                : anchors.length === 3 && stats.section === undefined
                  ? 'Точки лежат на одной прямой. Переместите одну из них.'
                  : 'Перетащите точку, чтобы изменить сечение.')}
          </span>
          <div className="solid-points">
            {anchors.map((_, index) => (
              <button
                className="button secondary small"
                aria-pressed={picking === index}
                key={index}
                onClick={() => {
                  setPicking(index);
                  setError('');
                }}
                aria-label={'Выбрать заново точку ' + pointNames[index]}
              >
                {pointNames[index]}
              </button>
            ))}
            {(anchors.length > 0 || model.section) && (
              <button
                className="icon-button outlined"
                aria-label="Сбросить точки"
                title="Сбросить точки"
                onClick={() => {
                  patch({ anchors: [], section: false });
                  setPicking(0);
                  setHover(undefined);
                  setError('');
                }}
              >
                <RotateCcw size={16} />
              </button>
            )}
          </div>
        </div>
      )}
      <div className="solid-measures">
        {stats.error && <span className="inline-error">{stats.error}</span>}
        {stats.section !== undefined && (
          <span data-testid="section-area">
            Площадь сечения ≈ <b>{+stats.section.toFixed(4)}</b>
          </span>
        )}
        {options && stats.volume !== undefined && (
          <span>
            Объём <b>{+stats.volume.toFixed(4)}</b>
          </span>
        )}
        {options && stats.area !== undefined && (
          <span>
            Площадь поверхности <b>{+stats.area.toFixed(4)}</b>
          </span>
        )}
      </div>
      {options && (
        <section className="solid-options">
          <div className="math-control-group">
            <label>
              Трёхмерный объект
              <select
                aria-label="Трёхмерный объект"
                value={model.kind}
                onChange={(e) => choose(e.target.value as SolidKind)}
              >
                {[...presetBodies, ...extraBodies].map((kind) => (
                  <option value={kind} key={kind}>
                    {solids[kind]}
                  </option>
                ))}
              </select>
            </label>
            {surface ? (
              <>
                <label>
                  {model.kind === 'surface' ? 'z = f(x,y)' : 'x(u,v)'}
                  <input
                    aria-label="Выражение поверхности"
                    value={model.expression}
                    onChange={(e) => patch({ expression: e.target.value })}
                  />
                </label>
                {model.kind === 'parametric' && (
                  <>
                    <label>
                      y(u,v)
                      <input
                        value={model.yExpression}
                        onChange={(e) => patch({ yExpression: e.target.value })}
                      />
                    </label>
                    <label>
                      z(u,v)
                      <input
                        value={model.zExpression}
                        onChange={(e) => patch({ zExpression: e.target.value })}
                      />
                    </label>
                  </>
                )}
                <div className="two-fields">
                  {['u / x от', 'u / x до', 'v / y от', 'v / y до'].map((name, i) =>
                    numeric(name, model.domain[i], (v) => {
                      const domain = [...model.domain] as Solid['domain'];
                      domain[i] = v;
                      patch({ domain });
                    }),
                  )}
                </div>
              </>
            ) : (
              <div className="two-fields">
                {dimensions.map(
                  (name, i) =>
                    name &&
                    numeric(name, model.dimensions[i], (v) => {
                      const dimensions = [...model.dimensions] as Solid['dimensions'];
                      dimensions[i] = v;
                      if (i === 1 && (model.kind === 'pyramid' || model.kind === 'prism')) {
                        patch({ dimensions, anchors: [], section: false });
                        setPicking(null);
                      } else patch({ dimensions });
                    }),
                )}
              </div>
            )}
          </div>
          <div className="math-control-group">
            {toggle('Координатные оси', !!model.axes, (v) => patch({ axes: v }))}
            {toggle('Невидимые рёбра пунктиром', model.hidden, (v) => patch({ hidden: v }))}
            <label>
              Непрозрачность граней
              <input
                aria-label="Непрозрачность граней"
                type="range"
                min="0"
                max="1"
                step=".02"
                value={model.opacity}
                onChange={(e) => patch({ opacity: Number(e.target.value) })}
              />
            </label>
            <label>
              Перспектива
              <input
                aria-label="Перспектива"
                type="range"
                min="0"
                max="18"
                step=".25"
                value={model.perspective}
                onChange={(e) => patch({ perspective: Number(e.target.value) })}
              />
            </label>
          </div>
        </section>
      )}
    </div>
  );
}
