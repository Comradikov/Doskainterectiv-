import { newUUID } from './uuid';
import { parse, derivative, type MathNode } from 'mathjs';

export type Point = [number, number];
export type PlotItem = {
  id: string;
  mode: 'function' | 'piecewise' | 'parametric' | 'polar' | 'implicit' | 'table';
  expression: string;
  second?: string;
  min?: string;
  max?: string;
  color: string;
};
export type Plot = {
  items: PlotItem[];
  params: Record<string, number>;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  grid: boolean;
  axes: boolean;
  integral?: [number, number];
  tangent?: number;
  normal?: boolean;
  derivative?: boolean;
  primitive?: boolean;
  features?: boolean;
  asymptotes?: boolean;
  probe?: number;
};
export const plotColors = ['#6548db', '#0b9f8d', '#cd4f73', '#db8b12', '#3266ce'];
export const newPlot = (): Plot => ({
  items: [
    { id: newUUID(), mode: 'function', expression: 'a*x^2 + b*x + c', color: plotColors[0] },
  ],
  params: { a: 1, b: -2, c: -3 },
  xMin: -5,
  xMax: 7,
  yMin: -6,
  yMax: 10,
  grid: true,
  axes: true,
  features: true,
});

function latexGroups(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i++) {
    if (input[i] !== '{') {
      out += input[i];
      continue;
    }
    let depth = 1,
      j = i + 1;
    for (; j < input.length && depth; j++) {
      if (input[j] === '{') depth++;
      if (input[j] === '}') depth--;
    }
    if (depth) throw Error('Проверьте скобки');
    out += '(' + latexGroups(input.slice(i + 1, j - 1)) + ')';
    i = j - 1;
  }
  return out;
}
function replaceGrouped(
  input: string,
  command: string,
  count: number,
  render: (a: string[]) => string,
): string {
  let at = input.lastIndexOf(command);
  while (at >= 0) {
    const values: string[] = [];
    let end = at + command.length;
    for (let k = 0; k < count; k++) {
      if (input[end] !== '{') throw Error('Проверьте запись формулы');
      let i = end + 1,
        depth = 1;
      for (; i < input.length && depth; i++) {
        if (input[i] === '{') depth++;
        if (input[i] === '}') depth--;
      }
      if (depth) throw Error('Проверьте скобки');
      values.push(input.slice(end + 1, i - 1));
      end = i;
    }
    input = input.slice(0, at) + render(values) + input.slice(end);
    at = input.lastIndexOf(command);
  }
  return input;
}
export function normalize(input: string) {
  if (input.length > 600) throw Error('Выражение слишком длинное');
  let expression = input
    .trim()
    .replace(/−/g, '-')
    .replace(/[·×]/g, '*')
    .replace(/÷/g, '/')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/π/g, 'pi')
    .replace(/θ/g, 'theta')
    .replace(/°/g, ' deg ')
    .replace(/√\(/g, 'sqrt(')
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
    .replace(/\\(?:left|right)\b/g, '')
    .replace(/\\(?:cdot|times)\b/g, '*')
    .replace(/\\geq?/g, '>=')
    .replace(/\\leq?/g, '<=')
    .replace(/\\(?:,|;|!| )/g, '')
    .replace(/\\pi\b/g, ' pi ')
    .replace(/\\theta\b/g, 'theta');
  expression = replaceGrouped(expression, '\\frac', 2, ([a, b]) => '(' + a + ')/(' + b + ')');
  expression = expression.replace(/\\sqrt(?=\{)/g, 'sqrt');
  expression = latexGroups(expression)
    .replace(/\\(sin|cos|tan|arcsin|arccos|arctan|log|ln|exp|abs)\b/g, '$1')
    .replace(/\bln\b/g, 'log')
    .replace(/\barc(sin|cos|tan)\b/g, 'a$1');
  return expression.replace(/\b[xyztuvabcdkmnpqrs]{2,}\b/g, (symbol) =>
    funcs.has(symbol) ? symbol : symbol.split('').join('*'),
  );
}
export function coefficientNames(input: string) {
  const pieces = input.split(/[;\n]+/);
  return [
    ...new Set(
      pieces.flatMap((piece) => {
        try {
          return normalize(piece).match(/\b[abcdkmnpqrs]\b/g) ?? [];
        } catch {
          return [];
        }
      }),
    ),
  ];
}
const funcs = new Set([
  'sin',
  'cos',
  'tan',
  'sec',
  'csc',
  'cot',
  'asin',
  'acos',
  'atan',
  'atan2',
  'sinh',
  'cosh',
  'tanh',
  'sqrt',
  'cbrt',
  'log',
  'log10',
  'exp',
  'abs',
  'floor',
  'ceil',
  'round',
  'sign',
  'min',
  'max',
  'mod',
  'pow',
]);
const names = new Set([
  'x',
  'y',
  'z',
  't',
  'u',
  'v',
  'theta',
  'deg',
  'pi',
  'e',
  'a',
  'b',
  'c',
  'd',
  'k',
  'm',
  'n',
  'p',
  'q',
  'r',
  's',
]);
const operators = new Set([
  '+',
  '-',
  '*',
  '/',
  '%',
  '^',
  '<',
  '>',
  '<=',
  '>=',
  '==',
  '!=',
  'and',
  'or',
  'not',
]);
export function expression(input: string): MathNode {
  const node = parse(normalize(input));
  let count = 0;
  node.traverse((n) => {
    if (++count > 180) throw Error('Выражение слишком сложное');
    const item = n as MathNode & { name?: string; fn?: { name?: string }; op?: string; value?: unknown };
    switch (n.type) {
      case 'ConstantNode':
        if (typeof item.value !== 'number' || !Number.isFinite(item.value))
          throw Error('Разрешены числовые выражения');
        break;
      case 'SymbolNode':
        if (!names.has(item.name ?? '') && !funcs.has(item.name ?? ''))
          throw Error('Неизвестный символ: ' + item.name);
        break;
      case 'FunctionNode':
        if (!funcs.has(item.fn?.name ?? '')) throw Error('Функция не поддерживается');
        break;
      case 'OperatorNode':
        if (!operators.has(item.op ?? '')) throw Error('Операция не поддерживается');
        break;
      case 'ParenthesisNode':
      case 'ConditionalNode':
      case 'RelationalNode':
        break;
      default:
        throw Error('Введите математическое выражение');
    }
  });
  return node;
}
type Fn = (x: number) => number;
export function compile(input: string, params: Record<string, number> = {}, variable = 'x') {
  const compiled = expression(input).compile();
  const scope = { a: 1, b: 0, c: 0, d: 0, k: 0, m: 0, n: 0, p: 0, q: 0, r: 0, s: 0, ...params };
  return (x = 0, extra: Record<string, number> = {}) => {
    try {
      const v = compiled.evaluate({ ...scope, ...extra, [variable]: x });
      return typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'boolean' ? Number(v) : NaN;
    } catch {
      return NaN;
    }
  };
}
export function relation(item: PlotItem) {
  return normalize(item.expression).match(/^(.+?)(<=|>=|==|=|<|>)(.+)$/);
}
export function functionFor(item: PlotItem, params: Plot['params']): Fn {
  const bound = (input: string | undefined, otherwise: number) =>
    input?.trim() ? compile(input, params)() : otherwise;
  const lo = bound(item.min, -Infinity),
    hi = bound(item.max, Infinity);
  if (!(lo <= hi)) throw Error('Проверьте область определения');
  const compileValue = (input: string) =>
    compile(normalize(input).replace(/^(?:y|f\(x\))\s*=\s*/, ''), params);
  let value: Fn;
  if (item.mode === 'piecewise') {
    const lines = item.expression
      .split(/[;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!lines.length || lines.length > 16) throw Error('Введите от 1 до 16 ветвей');
    const cases = lines.map((line) => {
      const fields = line.match(/^(.+?)(?:,\s*(?:при\s+)?|\s+при\s+)(.+)$/);
      if (!fields) throw Error('В каждой строке укажите выражение и условие, например x², x < 0');
      const condition = compile(fields[2].replace(/(?<![<>=!])=(?!=)/g, '=='), params);
      return { value: compileValue(fields[1]), condition };
    });
    value = (x) => cases.find((c) => c.condition(x) === 1)?.value(x) ?? NaN;
  } else value = compileValue(item.expression);
  return (x) => (x >= lo && x <= hi ? value(x) : NaN);
}
export function exactDerivative(input: string) {
  return derivative(expression(normalize(input).replace(/^(?:y|f\(x\))\s*=\s*/, '')), 'x').toString();
}
export function plotRangeValid({ xMin, xMax, yMin, yMax }: Plot) {
  return (
    [xMin, xMax, yMin, yMax].every((n) => Number.isFinite(n) && Math.abs(n) <= 1e6) &&
    xMax - xMin >= 0.001 &&
    xMax - xMin <= 1e6 &&
    yMax - yMin >= 0.001 &&
    yMax - yMin <= 1e6
  );
}
export function integral(f: Fn, a: number, b: number, segments = 256): number {
  if (a === b) return 0;
  if (a > b) return -integral(f, b, a, segments);
  const n = Math.max(2, Math.ceil(segments / 2) * 2),
    h = (b - a) / n;
  let sum = f(a) + f(b);
  for (let i = 1; i < n; i++) sum += (i % 2 === 0 ? 2 : 4) * f(a + i * h);
  return (sum * h) / 3;
}
export function slope(f: Fn, x: number) {
  const h = 1e-4 * Math.max(1, Math.abs(x));
  return (f(x + h) - f(x - h)) / (2 * h);
}
export function roots(f: Fn, lo: number, hi: number, count = 360): number[] {
  const found: number[] = [];
  const step = (hi - lo) / count;
  const add = (x: number) => {
    if (Number.isFinite(x) && !found.some((v) => Math.abs(v - x) < step / 8)) found.push(x);
  };
  let left = lo,
    fl = f(lo),
    previous = NaN;
  for (let i = 1; i <= count; i++) {
    const right = lo + i * step,
      fr = f(right);
    if (Math.abs(fl) < 1e-8 && Math.abs(fr) > 1e-8) add(left);
    if (Number.isFinite(fl) && Number.isFinite(fr) && fl * fr < 0) {
      let a = left,
        b = right,
        fa = fl;
      for (let k = 0; k < 38; k++) {
        const mid = (a + b) / 2,
          fm = f(mid);
        if (!Number.isFinite(fm)) break;
        if (fa * fm <= 0) b = mid;
        else {
          a = mid;
          fa = fm;
        }
      }
      const candidate = (a + b) / 2;
      if (Math.abs(f(candidate)) < 1e-5) add(candidate);
    }
    if (
      Number.isFinite(previous) &&
      Math.abs(fl) < Math.min(Math.abs(previous), Math.abs(fr)) &&
      previous * fr > 0
    ) {
      let a = left - step,
        b = right;
      for (let k = 0; k < 28; k++) {
        const p = a + (b - a) / 3,
          q = b - (b - a) / 3;
        if (Math.abs(f(p)) < Math.abs(f(q))) b = q;
        else a = p;
      }
      const candidate = (a + b) / 2;
      if (Math.abs(f(candidate)) < 1e-7) add(candidate);
    }
    previous = fl;
    left = right;
    fl = fr;
  }
  if (Math.abs(fl) < 1e-8 && Math.abs(previous) > 1e-8) add(hi);
  return found.sort((a, b) => a - b).slice(0, 60);
}
export type PlotSeries = { color: string; paths: Point[][]; shaded?: Point[][]; dashed?: boolean };
export type PlotResult = {
  series: PlotSeries[];
  zeros: Point[];
  intersections: Point[];
  extrema: Point[];
  breaks: number[];
  asymptotes: { slope: number; intercept: number }[];
  area?: number;
  probe?: Point;
  errors: string[];
};
type Field = (x: number, y: number) => number;
function endAsymptotes(f: Fn, xMin: number, xMax: number, yMin: number, yMax: number) {
  const span = xMax - xMin,
    rise = yMax - yMin,
    scale = Math.max(10, Math.abs(xMin), Math.abs(xMax), span);
  return [-1, 1].flatMap((side) => {
    const xs = [128, 256, 512, 1024, 2048].map((step) => scale * step * side),
      ys = xs.map(f);
    if (!ys.every(Number.isFinite)) return [];
    const lines = xs.slice(1).map((x, index) => {
      const slope = (ys[index + 1] - ys[index]) / (x - xs[index]);
      return { slope, intercept: ys[index + 1] - slope * x };
    });
    const a = lines[1],
      b = lines[2],
      c = lines[3];
    const near = (p: number, q: number, tolerance: number) => Math.abs(p - q) <= tolerance;
    if (
      !near(a.slope, b.slope, 0.0001) ||
      !near(b.slope, c.slope, 0.00005) ||
      !near(a.intercept, b.intercept, 0.004) ||
      !near(b.intercept, c.intercept, 0.002)
    )
      return [];
    const edgeValues = [xMin, xMax].map((x) => c.slope * x + c.intercept);
    if (Math.max(...edgeValues) < yMin || Math.min(...edgeValues) > yMax) return [];
    const differs = [0, 0.2, 0.35, 0.5, 0.63, 0.8, 1].some((t) => {
      const x = xMin + span * t,
        y = f(x);
      return Number.isFinite(y) && Math.abs(y - c.slope * x - c.intercept) > 0.015 * rise;
    });
    return differs ? [c] : [];
  });
}
function refineIntersection(
  f: Field,
  g: Field,
  p: Point,
  xStep: number,
  yStep: number,
): Point | undefined {
  let [x, y] = p;
  for (let i = 0; i < 12; i++) {
    const A = f(x, y),
      B = g(x, y);
    if (!Number.isFinite(A + B)) return;
    if (Math.max(Math.abs(A), Math.abs(B)) < 1e-8) return [x, y];
    const fx = (f(x + xStep, y) - f(x - xStep, y)) / (2 * xStep),
      fy = (f(x, y + yStep) - f(x, y - yStep)) / (2 * yStep);
    const gx = (g(x + xStep, y) - g(x - xStep, y)) / (2 * xStep),
      gy = (g(x, y + yStep) - g(x, y - yStep)) / (2 * yStep);
    const det = fx * gy - fy * gx;
    if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return;
    x -= (gy * A - fy * B) / det;
    y -= (fx * B - gx * A) / det;
  }
}
export function calculatePlot(model: Plot, detail = 1): PlotResult {
  const { xMin, xMax, yMin, yMax, params } = model,
    span = xMax - xMin,
    rise = yMax - yMin;
  const result: PlotResult = {
    series: [],
    zeros: [],
    intersections: [],
    extrema: [],
    breaks: [],
    asymptotes: [],
    errors: [],
  };
  if (!plotRangeValid(model)) return { ...result, errors: ['Проверьте границы координат'] };
  const functions: Fn[] = [];
  const fields: { fn: Field; paths: Point[][] }[] = [];
  const sample = (f: (t: number) => Point, lo: number, hi: number, track = false) => {
    const chunks: Point[][] = [];
    let current: Point[] = [];
    const n = Math.round(440 * detail);
    for (let i = 0; i <= n; i++) {
      const t = lo + ((hi - lo) * i) / n,
        p = f(t),
        last = current.at(-1);
      if (!p.every(Number.isFinite) || (last && Math.abs(p[1] - last[1]) > rise * 0.65)) {
        if (current.length > 1) chunks.push(current);
        if (
          track &&
          last &&
          Math.abs(last[1] - p[1]) > rise * 0.65 &&
          Math.sign(last[1]) !== Math.sign(p[1]) &&
          (result.breaks.at(-1) ?? -Infinity) < t - span / 45
        )
          result.breaks.push(t);
        current = [];
      }
      if (p.every(Number.isFinite)) current.push(p);
    }
    if (current.length > 1) chunks.push(current);
    return chunks;
  };
  for (const [index, item] of model.items.slice(0, 12).entries()) {
    try {
      const s: PlotSeries = { color: item.color, paths: [] };
      if (item.mode === 'function' || item.mode === 'piecewise') {
        const f = functionFor(item, params);
        functions.push(f);
        s.paths = sample((x) => [x, f(x)], xMin, xMax, true);
        if (model.asymptotes && item.mode === 'function')
          for (const a of endAsymptotes(f, xMin, xMax, yMin, yMax)) {
            if (
              !result.asymptotes.some(
                (b) =>
                  Math.abs(a.slope - b.slope) < 0.0002 && Math.abs(a.intercept - b.intercept) < 0.005,
              )
            )
              result.asymptotes.push(a);
          }
        if (model.features) {
          for (const x of roots(f, xMin, xMax)) result.zeros.push([x, 0]);
          for (const x of roots((x) => slope(f, x), xMin, xMax))
            if (Number.isFinite(f(x))) result.extrema.push([x, f(x)]);
        }
        if (index === 0 && model.integral) {
          const [a, b] = model.integral;
          result.area = integral(f, a, b);
          if (Number.isFinite(result.area)) {
            const lo = Math.min(a, b),
              hi = Math.max(a, b);
            s.shaded = sample((x) => [x, f(x)], lo, hi).map((p) => [
              [p[0][0], 0],
              ...p,
              [p.at(-1)![0], 0],
            ]);
          }
        }
        if (index === 0 && model.probe !== undefined) result.probe = [model.probe, f(model.probe)];
        if (index === 0 && model.tangent !== undefined) {
          const x = model.tangent,
            k = slope(f, x),
            y = f(x);
          if (Number.isFinite(y) && Number.isFinite(k)) {
            const line = model.normal
              ? Math.abs(k) < 1e-8
                ? [
                    [x, yMin],
                    [x, yMax],
                  ]
                : [
                    [xMin, y - (xMin - x) / k],
                    [xMax, y - (xMax - x) / k],
                  ]
              : [
                  [xMin, y + k * (xMin - x)],
                  [xMax, y + k * (xMax - x)],
                ];
            result.series.push({ color: '#a9660d', dashed: true, paths: [line as Point[]] });
          }
        }
        if (index === 0 && model.derivative)
          result.series.push({
            color: '#cd4f73',
            dashed: true,
            paths: sample((x) => [x, slope(f, x)], xMin, xMax),
          });
        if (index === 0 && model.primitive) {
          let prev = xMin,
            v = 0;
          result.series.push({
            color: '#0b9f8d',
            dashed: true,
            paths: sample(
              (x) => {
                v += integral(f, prev, x, 8);
                prev = x;
                return [x, v];
              },
              xMin,
              xMax,
            ),
          });
        }
      } else if (item.mode === 'parametric' || item.mode === 'polar') {
        const variable = item.mode === 'polar' ? 'theta' : 't';
        const f = compile(normalize(item.expression).replace(/^(?:r|x)\s*=\s*/, ''), params, variable);
        const g =
          item.mode === 'parametric'
            ? compile(normalize(item.second || 't').replace(/^y\s*=\s*/, ''), params, variable)
            : null;
        const bound = (value: string | undefined, fallback: number) =>
          value?.trim() ? compile(value, params)() : fallback;
        const lo = bound(item.min, 0),
          hi = bound(item.max, 2 * Math.PI);
        if (!Number.isFinite(lo + hi) || hi <= lo) throw Error('Проверьте границы параметра');
        s.paths = sample((t) => (g ? [f(t), g(t)] : [f(t) * Math.cos(t), f(t) * Math.sin(t)]), lo, hi);
      } else if (item.mode === 'table') {
        if (item.expression.length > 8000) throw Error('Таблица слишком длинная');
        const points = item.expression
          .split(/[;\n]+/)
          .filter((v) => v.trim())
          .map((v) =>
            v
              .trim()
              .split(/[\s,]+/)
              .map(Number),
          );
        if (points.some((v) => v.length !== 2 || !v.every(Number.isFinite)))
          throw Error('Таблица: одна пара x, y в строке');
        s.paths = [points as Point[]];
      } else {
        const m = relation(item),
          f = compile(m ? '(' + m[1] + ')-(' + m[3] + ')' : item.expression, params);
        const comparisons = m && ['<', '>', '<=', '>='].includes(m[2]) ? m[2] : null;
        const n = Math.round(66 * detail),
          dx = span / n,
          dy = rise / n;
        const values = Array.from({ length: n + 1 }, (_, j) =>
          Array.from({ length: n + 1 }, (_, i) => f(xMin + i * dx, { y: yMin + j * dy })),
        );
        s.shaded = [];
        const sign = (v: number) => Number.isFinite(v) && v <= 0;
        for (let y = 0; y < n; y++)
          for (let x = 0; x < n; x++) {
            const corners: Point[] = [
              [xMin + x * dx, yMin + y * dy],
              [xMin + (x + 1) * dx, yMin + y * dy],
              [xMin + (x + 1) * dx, yMin + (y + 1) * dy],
              [xMin + x * dx, yMin + (y + 1) * dy],
            ];
            const v = [values[y][x], values[y][x + 1], values[y + 1][x + 1], values[y + 1][x]];
            if (!v.every(Number.isFinite)) continue;
            if (
              comparisons &&
              (comparisons.startsWith('<')
                ? v.reduce((a, b) => a + b, 0) < 0
                : v.reduce((a, b) => a + b, 0) > 0)
            )
              s.shaded.push(corners);
            const edges: Point[] = [];
            for (let i = 0; i < 4; i++) {
              const j = (i + 1) % 4;
              if (sign(v[i]) === sign(v[j])) continue;
              const ratio = v[i] / (v[i] - v[j]);
              edges.push([
                corners[i][0] + ratio * (corners[j][0] - corners[i][0]),
                corners[i][1] + ratio * (corners[j][1] - corners[i][1]),
              ]);
            }
            for (let i = 0; i + 1 < edges.length; i += 2) s.paths.push([edges[i], edges[i + 1]]);
          }
        s.dashed = comparisons === '<' || comparisons === '>';
        if (!comparisons) fields.push({ fn: (x, y) => f(x, { y }), paths: s.paths });
      }
      result.series.push(s);
    } catch (e) {
      result.errors.push(`График ${index + 1} · ${(e as Error).message}`);
    }
  }
  if (model.features) {
    const add = (point: Point) => {
      const [x, y] = point;
      if (
        Number.isFinite(x + y) &&
        x >= xMin &&
        x <= xMax &&
        y >= yMin &&
        y <= yMax &&
        !result.intersections.some((p) => Math.hypot((p[0] - x) / span, (p[1] - y) / rise) < 0.0003) &&
        result.intersections.length < 100
      )
        result.intersections.push(point);
    };
    for (let i = 0; i < functions.length; i++) {
      const f = functions[i];
      for (const g of functions.slice(i + 1))
        for (const x of roots((x) => f(x) - g(x), xMin, xMax)) add([x, f(x)]);
      for (const field of fields)
        for (const x of roots((x) => field.fn(x, f(x)), xMin, xMax)) add([x, f(x)]);
    }
    for (let i = 0; i < fields.length; i++) {
      const first = fields[i];
      for (const second of fields.slice(i + 1))
        for (const [p, q] of first.paths) {
          const a = second.fn(...p),
            b = second.fn(...q);
          if (!Number.isFinite(a + b) || a * b > 0 || Math.abs(a - b) < 1e-12) continue;
          const k = a / (a - b),
            seed: Point = [p[0] + k * (q[0] - p[0]), p[1] + k * (q[1] - p[1])];
          const solution = refineIntersection(first.fn, second.fn, seed, span / 1e5, rise / 1e5);
          if (solution) add(solution);
        }
    }
  }
  return result;
}
export function plotTicks(span: number) {
  const raw = span / 9,
    step = 10 ** Math.floor(Math.log10(raw));
  return step * (raw / step >= 5 ? 5 : raw / step >= 2 ? 2 : 1);
}
