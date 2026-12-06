import type { Point } from './math';

export const constructions = {
  point: 'Точка',
  segment: 'Отрезок',
  line: 'Прямая',
  ray: 'Луч',
  vector: 'Вектор',
  vectorSum: 'Сумма векторов',
  vectorDiff: 'Разность векторов',
  vectorProjection: 'Проекция на вектор',
  vectorCopy: 'Отложить вектор от точки',
  vectorDot: 'Скалярное произведение',
  vectorAngle: 'Угол между векторами',
  angle: 'Угол',
  polygon: 'Многоугольник',
  regular: 'Правильный многоугольник',
  circle: 'Окружность',
  disk: 'Круг',
  ellipse: 'Эллипс',
  arc: 'Дуга',
  chord: 'Хорда',
  sector: 'Сектор',
  midpoint: 'Середина',
  parallel: 'Параллельная',
  perpendicular: 'Перпендикуляр',
  bisector: 'Биссектриса',
  median: 'Медиана',
  altitude: 'Высота',
  perpBisector: 'Серединный перпендикуляр',
  circumcircle: 'Описанная окружность',
  incircle: 'Вписанная окружность',
  tangent: 'Касательная',
  intersection: 'Пересечение',
  central: 'Симметрия относительно точки',
  reflection: 'Симметрия относительно прямой',
  rotation: 'Поворот',
  translation: 'Перенос',
  dilation: 'Масштабирование',
} as const;
export type Construction = keyof typeof constructions;
export const refsCount: Record<Construction, number> = {
  point: 0,
  segment: 2,
  line: 2,
  ray: 2,
  vector: 2,
  vectorSum: 2,
  vectorDiff: 2,
  vectorProjection: 2,
  vectorCopy: 2,
  vectorDot: 2,
  vectorAngle: 2,
  angle: 3,
  polygon: 3,
  regular: 2,
  circle: 2,
  disk: 2,
  ellipse: 3,
  arc: 3,
  chord: 3,
  sector: 3,
  midpoint: 2,
  parallel: 3,
  perpendicular: 3,
  bisector: 3,
  median: 3,
  altitude: 3,
  perpBisector: 2,
  circumcircle: 3,
  incircle: 3,
  tangent: 2,
  intersection: 2,
  central: 2,
  reflection: 3,
  rotation: 2,
  translation: 3,
  dilation: 2,
};
export type GeoNode = {
  id: string;
  kind: Construction;
  refs: string[];
  point?: Point;
  parameter?: number;
  name?: string;
  color?: string;
  hidden?: boolean;
};
export type Geometry = {
  mode?: 'vectors';
  nodes: GeoNode[];
  grid: boolean;
  measurements: boolean;
  marks: boolean;
  scale: number;
};
export type GeoShape = {
  point?: Point;
  line?: [Point, Point];
  type?: 'line' | 'ray' | 'segment' | 'vector';
  polygon?: Point[];
  fill?: boolean;
  circle?: { center: Point; radius: number };
  ellipse?: { center: Point; rx: number; ry: number; rotation: number };
  arc?: { center: Point; radius: number; start: number; end: number };
  right?: [Point, Point, Point];
  measurement?: string;
  guides?: [Point, Point][];
  labelAt?: Point;
};
const add = (a: Point, b: Point): Point => [a[0] + b[0], a[1] + b[1]];
const sub = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]];
const mul = (a: Point, k: number): Point => [a[0] * k, a[1] * k];
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1];
const cross = (a: Point, b: Point) => a[0] * b[1] - a[1] * b[0];
const norm = (a: Point) => Math.hypot(...a);
const unit = (a: Point) => mul(a, 1 / norm(a));
const orth = (a: Point): Point => [-a[1], a[0]];
const mid = (a: Point, b: Point) => mul(add(a, b), 0.5);
const fmt = (v: number) => Number(v.toFixed(2)).toString();
const rotate = (p: Point, a: number): Point => [
  p[0] * Math.cos(a) - p[1] * Math.sin(a),
  p[0] * Math.sin(a) + p[1] * Math.cos(a),
];
const project = (a: Point, b: Point, c: Point) =>
  add(b, mul(sub(c, b), dot(sub(c, b), sub(a, b)) / dot(sub(c, b), sub(c, b))));
const bounded = (t: number, type: GeoShape['type']) =>
  type === 'line' || (t >= -1e-8 && (type === 'ray' || t <= 1 + 1e-8));
function twoIntersections(a: GeoShape, b: GeoShape): Point[] {
  if (a.line && b.line) {
    const [p, q] = a.line,
      [c, d] = b.line,
      u = sub(q, p),
      v = sub(d, c),
      det = cross(u, v);
    if (Math.abs(det) < 1e-9) return [];
    const t = cross(sub(c, p), v) / det,
      k = cross(sub(c, p), u) / det;
    return bounded(t, a.type) && bounded(k, b.type) ? [add(p, mul(u, t))] : [];
  }
  if (a.circle && b.line) return twoIntersections(b, a);
  if (a.line && b.circle) {
    const [p, q] = a.line,
      u = sub(q, p),
      v = sub(p, b.circle.center),
      A = dot(u, u),
      B = 2 * dot(u, v),
      C = dot(v, v) - b.circle.radius ** 2,
      D = B * B - 4 * A * C;
    if (D < 0 || A === 0) return [];
    return [(-B + Math.sqrt(D)) / (2 * A), (-B - Math.sqrt(D)) / (2 * A)]
      .filter((t) => bounded(t, a.type))
      .map((t) => add(p, mul(u, t)));
  }
  if (a.circle && b.circle) {
    const p = a.circle.center,
      q = b.circle.center,
      r = a.circle.radius,
      s = b.circle.radius,
      d = norm(sub(q, p));
    if (d < 1e-9 || d > r + s || d < Math.abs(r - s)) return [];
    const x = (r * r - s * s + d * d) / (2 * d),
      y = Math.sqrt(Math.max(0, r * r - x * x)),
      u = unit(sub(q, p)),
      foot = add(p, mul(u, x));
    return [add(foot, mul(orth(u), y)), sub(foot, mul(orth(u), y))];
  }
  return [];
}
function transformShape(
  source: GeoShape,
  fn: (p: Point) => Point,
  k: number,
  angle = 0,
  reflect = false,
): GeoShape {
  const arc = source.arc;
  const newArc = arc && {
    center: fn(arc.center),
    radius: Math.abs(k) * arc.radius,
    start: arc.start + angle,
    end: arc.end + angle,
  };
  if (newArc && reflect && arc) {
    newArc.start = angle - arc.end;
    newArc.end = angle - arc.start;
  }
  return {
    ...source,
    point: source.point && fn(source.point),
    line: source.line?.map(fn) as GeoShape['line'],
    polygon: source.polygon?.map(fn),
    circle: source.circle && {
      center: fn(source.circle.center),
      radius: source.circle.radius * Math.abs(k),
    },
    ellipse: source.ellipse && {
      center: fn(source.ellipse.center),
      rx: source.ellipse.rx * Math.abs(k),
      ry: source.ellipse.ry * Math.abs(k),
      rotation: (reflect ? -source.ellipse.rotation : source.ellipse.rotation) + angle,
    },
    right: source.right?.map(fn) as GeoShape['right'],
    arc: newArc,
    measurement: undefined,
    guides: source.guides?.map(([p, q]) => [fn(p), fn(q)]),
    labelAt: source.labelAt && fn(source.labelAt),
  };
}
function build(n: GeoNode, dependencies: GeoShape[]): GeoShape | undefined {
  if (n.kind === 'point' && n.point?.every(Number.isFinite)) return { point: n.point };
  if (n.kind.startsWith('vector') && n.kind !== 'vector') {
    const [a, b] = dependencies;
    if (a.type !== 'vector' || !a.line) return;
    const [origin, end] = a.line,
      u = sub(end, origin);
    if (n.kind === 'vectorCopy') return b.point && vectorShape(b.point, u);
    if (b.type !== 'vector' || !b.line) return;
    const v = sub(b.line[1], b.line[0]);
    switch (n.kind) {
      case 'vectorSum': {
        const result = vectorShape(origin, add(u, v)),
          corner = result.line![1];
        return {
          ...result,
          guides: [
            [end, corner],
            [add(origin, v), corner],
          ],
        };
      }
      case 'vectorDiff':
        return vectorShape(origin, sub(u, v));
      case 'vectorProjection':
        return dot(v, v) > 1e-16 ? vectorShape(origin, mul(v, dot(u, v) / dot(v, v))) : undefined;
      case 'vectorDot':
        return { measurement: 'u · v = ' + fmt(dot(u, v)), labelAt: add(origin, [0, -0.55]) };
      case 'vectorAngle':
        return norm(u) * norm(v) > 1e-16
          ? {
              measurement:
                '∠ = ' + fmt((Math.atan2(Math.abs(cross(u, v)), dot(u, v)) * 180) / Math.PI) + '°',
              labelAt: add(origin, [0, -1]),
            }
          : undefined;
    }
  }
  if (n.kind === 'intersection') {
    const p = twoIntersections(dependencies[0], dependencies[1]).at(n.parameter === 2 ? 1 : 0);
    return p ? { point: p } : undefined;
  }
  if (['rotation', 'dilation', 'translation', 'central', 'reflection'].includes(n.kind)) {
    const [shape, p, q] = dependencies;
    if (!p?.point) return;
    const pivot = p.point;
    if (n.kind === 'translation' && q?.point) {
      const delta = sub(q.point, pivot);
      return transformShape(shape, (v) => add(v, delta), 1);
    }
    if (n.kind === 'reflection' && q?.point) {
      const direction = sub(q.point, pivot);
      if (norm(direction) < 1e-9) return;
      return transformShape(
        shape,
        (v) => sub(mul(project(v, pivot, q.point!), 2), v),
        1,
        2 * Math.atan2(direction[1], direction[0]),
        true,
      );
    }
    const k = n.kind === 'dilation' ? (n.parameter ?? 2) : n.kind === 'central' ? -1 : 1,
      a = n.kind === 'rotation' ? ((n.parameter ?? 45) * Math.PI) / 180 : 0;
    return transformShape(
      shape,
      (v) => add(pivot, mul(rotate(sub(v, pivot), a), k)),
      k,
      a + (k < 0 ? Math.PI : 0),
    );
  }
  if (n.kind === 'tangent') {
    const point = dependencies[0].point,
      circle = dependencies[1].circle;
    if (!point || !circle) return;
    const d = sub(point, circle.center),
      distance = norm(d);
    if (distance < circle.radius || distance < 1e-9) return;
    const p = add(
      circle.center,
      mul(
        rotate(unit(d), Math.acos(circle.radius / distance) * (n.parameter === 2 ? -1 : 1)),
        circle.radius,
      ),
    );
    return { type: 'line', line: [p, add(p, orth(sub(p, circle.center)))] };
  }
  const pts = dependencies.map((r) => r.point);
  if (pts.some((p) => !p)) return;
  const [a, b, c] = pts as Point[];
  const line = (p: Point, q: Point, type: GeoShape['type'] = 'line'): GeoShape | undefined =>
    [...p, ...q].every(Number.isFinite) && norm(sub(p, q)) > 1e-9
      ? {
          line: [p, q],
          type,
          measurement: type === 'segment' || type === 'vector' ? fmt(norm(sub(p, q))) : undefined,
        }
      : undefined;
  const polygon = (points: Point[]): GeoShape => {
    let perimeter = 0,
      area = 0;
    points.forEach((p, i) => {
      const q = points[(i + 1) % points.length];
      perimeter += norm(sub(p, q));
      area += cross(p, q);
    });
    return {
      polygon: points,
      fill: true,
      measurement: `S = ${fmt(Math.abs(area) / 2)} · P = ${fmt(perimeter)}`,
    };
  };
  switch (n.kind) {
    case 'line':
    case 'segment':
    case 'ray':
      return line(a, b, n.kind);
    case 'vector':
      return vectorShape(a, sub(b, a));
    case 'polygon':
      return polygon(pts as Point[]);
    case 'regular': {
      const k = Math.max(3, Math.min(20, Math.floor(n.parameter ?? 5)));
      return polygon(
        Array.from({ length: k }, (_, i) => add(a, rotate(sub(b, a), (2 * Math.PI * i) / k))),
      );
    }
    case 'midpoint':
      return { point: mid(a, b) };
    case 'median':
      return line(a, mid(b, c), 'segment');
    case 'altitude': {
      const foot = project(a, b, c),
        alt = line(a, foot, 'segment');
      if (alt) return { ...alt, right: [a, foot, norm(sub(b, foot)) > 1e-8 ? b : c] };
      return;
    }
    case 'parallel':
      return line(a, add(a, sub(c, b)));
    case 'perpendicular': {
      const perpendicular = line(a, add(a, orth(sub(c, b))));
      if (!perpendicular) return;
      const foot = project(a, b, c);
      if (norm(sub(a, foot)) <= 1e-8)
        return {
          ...perpendicular,
          right: [perpendicular.line![1], foot, norm(sub(b, foot)) > 1e-8 ? b : c],
        };
      return { ...perpendicular, right: [a, foot, norm(sub(b, foot)) > 1e-8 ? b : c] };
    }
    case 'perpBisector':
      return line(mid(a, b), add(mid(a, b), orth(sub(b, a))));
    case 'bisector': {
      if (norm(sub(a, b)) < 1e-9 || norm(sub(c, b)) < 1e-9) return;
      return line(b, add(b, add(unit(sub(a, b)), unit(sub(c, b)))), 'ray');
    }
    case 'angle': {
      const u = sub(a, b),
        v = sub(c, b),
        start = Math.atan2(u[1], u[0]),
        end = Math.atan2(v[1], v[0]);
      const delta = Math.atan2(cross(u, v), dot(u, v)),
        r = Math.min(norm(u), norm(v)) * 0.25;
      if (r < 1e-8) return;
      return {
        arc: {
          center: b,
          radius: r,
          start: delta > 0 ? start : end,
          end: delta > 0 ? start + delta : end - delta,
        },
        right: Math.abs(dot(unit(u), unit(v))) < 1e-7 ? [a, b, c] : undefined,
        measurement: fmt(Math.abs((delta * 180) / Math.PI)) + '°',
      };
    }
    case 'circle':
    case 'disk': {
      const radius = norm(sub(a, b));
      return {
        circle: { center: a, radius },
        fill: n.kind === 'disk',
        measurement: `r = ${fmt(radius)} · S = ${fmt(Math.PI * radius * radius)}`,
      };
    }
    case 'ellipse': {
      const rx = norm(sub(a, b)),
        ry = norm(sub(a, c)),
        rotation = Math.atan2(b[1] - a[1], b[0] - a[0]);
      return { ellipse: { center: a, rx, ry, rotation }, measurement: 'S = ' + fmt(Math.PI * rx * ry) };
    }
    case 'arc':
    case 'chord':
    case 'sector': {
      const radius = norm(sub(b, a)),
        direction = sub(c, a);
      if (radius < 1e-9 || norm(direction) < 1e-9) return;
      const start = Math.atan2(b[1] - a[1], b[0] - a[0]),
        end0 = Math.atan2(direction[1], direction[0]),
        end = end0 < start ? end0 + 2 * Math.PI : end0;
      if (n.kind === 'chord') return line(b, add(a, mul(unit(direction), radius)), 'segment');
      return {
        arc: { center: a, radius, start, end },
        fill: n.kind === 'sector',
        measurement:
          n.kind === 'arc'
            ? 'L = ' + fmt(radius * (end - start))
            : 'S = ' + fmt((radius * radius * (end - start)) / 2),
      };
    }
    case 'circumcircle': {
      const u = sub(b, a),
        v = sub(c, a),
        det = 2 * cross(u, v);
      if (Math.abs(det) < 1e-8) return;
      const center = add(a, [
        (dot(u, u) * v[1] - dot(v, v) * u[1]) / det,
        (dot(v, v) * u[0] - dot(u, u) * v[0]) / det,
      ]);
      return { circle: { center, radius: norm(sub(a, center)) } };
    }
    case 'incircle': {
      const A = norm(sub(c, b)),
        B = norm(sub(c, a)),
        C = norm(sub(b, a)),
        sum = A + B + C;
      if (sum < 1e-9) return;
      return {
        circle: {
          center: mul(add(add(mul(a, A), mul(b, B)), mul(c, C)), 1 / sum),
          radius: Math.abs(cross(sub(b, a), sub(c, a))) / sum,
        },
      };
    }
  }
}
export function geometryShapes(model: Geometry) {
  const nodes = new Map(model.nodes.map((n) => [n.id, n])),
    resolved = new Map<string, GeoShape | undefined>(),
    visiting = new Set<string>();
  const visit = (id: string): GeoShape | undefined => {
    if (resolved.has(id)) return resolved.get(id);
    const node = nodes.get(id);
    if (!node || visiting.has(id)) return;
    visiting.add(id);
    const refs = node.refs.map(visit);
    const shape =
      refs.every((value) => value !== undefined) && refs.length >= refsCount[node.kind]
        ? build(node, refs as GeoShape[])
        : undefined;
    resolved.set(id, shape);
    visiting.delete(id);
    return shape;
  };
  return model.nodes.map((node) => ({ node, shape: visit(node.id) }));
}
export function triangle(showConstructions = true): Geometry {
  const ids = Array.from({ length: 3 }, () => crypto.randomUUID());
  const nodes: GeoNode[] = ids.map((id, i) => ({
    id,
    kind: 'point',
    refs: [],
    point: (
      [
        [-3, -1.8],
        [3, -1.8],
        [-0.7, 2.2],
      ] as Point[]
    )[i],
    name: 'ABC'[i],
  }));
  const shape = (kind: Construction, refs = ids, color?: string) =>
    nodes.push({
      id: crypto.randomUUID(),
      kind,
      refs,
      color,
      hidden: !showConstructions && kind !== 'polygon' ? true : undefined,
    });
  shape('polygon');
  for (let i = 0; i < 3; i++) {
    const v = [ids[i], ids[(i + 1) % 3], ids[(i + 2) % 3]];
    shape('median', v, '#0b9f8d');
    shape('altitude', v, '#cd4f73');
  }
  shape('circumcircle', ids, '#8b70eb');
  return { nodes, grid: true, measurements: showConstructions, marks: true, scale: 37 };
}

function vectorShape(start: Point, delta: Point): GeoShape {
  return {
    type: 'vector',
    line: [start, add(start, delta)],
    measurement: '(' + fmt(delta[0]) + '; ' + fmt(delta[1]) + ')',
  };
}
export function vectorDiagram(): Geometry {
  const points: Point[] = [
    [0, 0],
    [3, 1],
    [1, 2],
  ];
  const nodes: GeoNode[] = points.map((point, i) => ({
    id: crypto.randomUUID(),
    kind: 'point',
    refs: [],
    point,
    name: ['O', 'A', 'B'][i],
  }));
  for (const [i, name, color] of [
    [1, 'u', '#0b8878'],
    [2, 'v', '#7254d3'],
  ] as const)
    nodes.push({
      id: crypto.randomUUID(),
      kind: 'vector',
      refs: [nodes[0].id, nodes[i].id],
      name,
      color,
    });
  return { mode: 'vectors', nodes, grid: true, measurements: true, marks: true, scale: 36 };
}
