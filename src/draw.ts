import { linkAddress } from './board-link';
import { Vector3 } from 'three';
import {
  calculatePlot,
  plotRangeValid,
  plotTicks,
  type Plot,
  type PlotResult,
  type Point,
} from './math';
import { geometryShapes, type Geometry } from './geometry';
import {
  buildMesh,
  anchorPoint,
  sectionPlane,
  solidView,
  sectionArea,
  sectionPoints,
  type Mesh,
  type Solid,
  type SolidAnchor,
} from './solid';
import { imageBitmap, pdfCanvas } from './media';
import type { Background, BoardItem, Item, Paper, View } from './types';

type Ctx = CanvasRenderingContext2D;
const plotCache = new WeakMap<Plot, PlotResult>();
const geomCache = new WeakMap<Geometry, ReturnType<typeof geometryShapes>>();
const meshCache = new Map<string, Mesh>();
const media = new Map<
  string,
  { image?: CanvasImageSource; promise: Promise<CanvasImageSource>; error?: boolean }
>();
export function clearDrawMedia() {
  for (const v of media.values())
    if (typeof ImageBitmap !== 'undefined' && v.image instanceof ImageBitmap) v.image.close();
  media.clear();
}
export function loadedPlot(model: Plot) {
  let data = plotCache.get(model);
  if (!data) {
    data = calculatePlot(model);
    plotCache.set(model, data);
  }
  return data;
}
export function storePlot(model: Plot, result: PlotResult) {
  plotCache.set(model, result);
}
const palette = {
  axes: '#8f9cb7',
  grid: '#e9edf6',
  label: '#67738e',
  ink: '#202740',
  outline: '#dfe4f1',
};
function cssColor(value: string, fallback = '#6548db') {
  return /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
}
export const rounded = (ctx: Ctx, x: number, y: number, w: number, h: number, r: number) => {
  ctx.beginPath();
  ctx.roundRect(x, y, Math.max(0, w), Math.max(0, h), r);
};
function path(ctx: Ctx, points: Point[], close = false) {
  if (!points.length) return;
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (const p of points.slice(1)) ctx.lineTo(...p);
  if (close) ctx.closePath();
}
function line(ctx: Ctx, a: Point, b: Point) {
  ctx.beginPath();
  ctx.moveTo(...a);
  ctx.lineTo(...b);
  ctx.stroke();
}
function dot(ctx: Ctx, x: number, y: number, r: number) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}
function arrow(ctx: Ctx, a: Point, b: Point, size = 9) {
  const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
  path(ctx, [
    [b[0] - size * Math.cos(angle - 0.49), b[1] - size * Math.sin(angle - 0.49)],
    b,
    [b[0] - size * Math.cos(angle + 0.49), b[1] - size * Math.sin(angle + 0.49)],
  ]);
  ctx.stroke();
}
export function drawGrid(
  ctx: Ctx,
  width: number,
  height: number,
  view: View,
  background: Background,
  dark = false,
  paper?: Paper,
) {
  ctx.save();
  ctx.fillStyle = paper?.color ?? (dark ? '#1b2031' : '#f7f8fc');
  ctx.fillRect(0, 0, width, height);
  const ox = view.x + (paper?.origin[0] ?? 0) * view.zoom,
    oy = view.y + (paper?.origin[1] ?? 0) * view.zoom;
  const base = (paper?.step || 24) * view.zoom;
  if (!Number.isFinite(base) || base <= 0) {
    ctx.restore();
    return;
  }
  let skip = 1;
  while (base * skip < Math.max(10, width / 600, height / 600)) skip *= 2;
  const step = base * skip,
    major = paper?.major ?? 0,
    opacity = paper?.opacity ?? 1;
  const stroke = (x: number, y: number, x2: number, y2: number) => {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  };
  const mark = (i: number) => {
    const strong = major > 0 && (i * skip) % major === 0;
    ctx.globalAlpha = Math.min(1, opacity * (strong ? 1.8 : 1));
    ctx.lineWidth = strong ? 1.5 : 1;
  };
  ctx.strokeStyle = paper?.ink ?? (dark ? '#31384b' : '#e6eaf3');
  ctx.fillStyle = paper?.ink ?? (dark ? '#3d455b' : '#dce1ee');
  const rowStep = background === 'isometric' ? (step * Math.sqrt(3)) / 2 : step;
  if (background !== 'plain') {
    for (let j = Math.ceil(-oy / rowStep); oy + j * rowStep <= height; j++) {
      const y = oy + j * rowStep;
      mark(j);
      if (background === 'dots') {
        for (let i = Math.ceil(-ox / step); ox + i * step <= width; i++)
          ctx.fillRect(Math.round(ox + i * step), Math.round(y), 1.5, 1.5);
      } else stroke(0, y, width, y);
    }
    if (background === 'grid')
      for (let i = Math.ceil(-ox / step); ox + i * step <= width; i++) {
        mark(i);
        stroke(ox + i * step, 0, ox + i * step, height);
      }
    if (background === 'isometric')
      for (const slope of [-1 / Math.sqrt(3), 1 / Math.sqrt(3)]) {
        const offset = ox - oy * slope,
          dx = height * slope;
        for (
          let i = Math.ceil((-offset - Math.max(0, dx)) / step);
          offset + i * step + Math.min(0, dx) <= width;
          i++
        ) {
          mark(i);
          stroke(offset + i * step, 0, offset + i * step + dx, height);
        }
      }
  }
  if (paper?.axes) {
    ctx.globalAlpha = 0.95;
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = paper.ink;
    ctx.fillStyle = paper.ink;
    ctx.font = '12px Inter Variable,sans-serif';
    stroke(0, oy, width, oy);
    stroke(ox, 0, ox, height);
    if (oy >= 0 && oy <= height) {
      arrow(ctx, [width - 20, oy], [width - 3, oy], 7);
      ctx.fillText('x', width - 14, oy - 8);
    }
    if (ox >= 0 && ox <= width) {
      arrow(ctx, [ox, 20], [ox, 3], 7);
      ctx.fillText('y', ox + 8, 14);
    }
    const tick = skip * Math.max(1, Math.ceil(48 / step)),
      space = base * tick;
    for (let i = Math.ceil(-ox / space); ox + i * space <= width; i++) {
      const x = ox + i * space;
      stroke(x, oy - 3, x, oy + 3);
      ctx.fillText(String(+(i * tick * paper.unit).toFixed(4)), x + 3, oy + 15);
    }
    for (let j = Math.ceil(-oy / space); oy + j * space <= height; j++) {
      if (!j) continue;
      const y = oy + j * space;
      stroke(ox - 3, y, ox + 3, y);
      ctx.fillText(String(+(-j * tick * paper.unit).toFixed(4)), ox + 5, y - 4);
    }
  }
  ctx.restore();
}
export function drawPlot(
  ctx: Ctx,
  model: Plot,
  w: number,
  h: number,
  detail = false,
  provided?: PlotResult,
) {
  const { xMin, xMax, yMin, yMax } = model;
  const result = provided ?? loadedPlot(model);
  if (!plotRangeValid(model)) return;
  const px = (x: number) => ((x - xMin) * w) / (xMax - xMin),
    py = (y: number) => ((yMax - y) * h) / (yMax - yMin);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.clip();
  ctx.fillStyle = '#fbfcff';
  ctx.fillRect(0, 0, w, h);
  const sx = plotTicks(xMax - xMin),
    sy = plotTicks(yMax - yMin);
  const ox = Math.min(w - 14, Math.max(12, px(0))),
    oy = Math.min(h - 14, Math.max(12, py(0)));
  ctx.lineWidth = 1;
  ctx.font = '10px Inter Variable, sans-serif';
  ctx.fillStyle = palette.label;
  for (let x = Math.ceil(xMin / sx) * sx; x <= xMax; x += sx) {
    const pos = px(x);
    if (model.grid) {
      ctx.strokeStyle = palette.grid;
      line(ctx, [pos, 0], [pos, h]);
    }
    if (model.axes && Math.abs(x) > sx / 20)
      ctx.fillText(Number(x.toPrecision(5)).toString(), pos + 3, oy + 13);
  }
  for (let y = Math.ceil(yMin / sy) * sy; y <= yMax; y += sy) {
    const pos = py(y);
    if (model.grid) {
      ctx.strokeStyle = palette.grid;
      line(ctx, [0, pos], [w, pos]);
    }
    if (model.axes && Math.abs(y) > sy / 20)
      ctx.fillText(Number(y.toPrecision(5)).toString(), ox + 4, pos - 3);
  }
  if (model.axes) {
    ctx.strokeStyle = palette.axes;
    ctx.lineWidth = 1.15;
    if (py(0) >= 0 && py(0) <= h) {
      line(ctx, [0, py(0)], [w - 5, py(0)]);
      arrow(ctx, [0, py(0)], [w - 5, py(0)], 5);
      ctx.fillText('x', w - 11, py(0) - 7);
    }
    if (px(0) >= 0 && px(0) <= w) {
      line(ctx, [px(0), h], [px(0), 6]);
      arrow(ctx, [px(0), h], [px(0), 6], 5);
      ctx.fillText('y', px(0) + 6, 10);
    }
  }
  for (const s of result.series) {
    const color = cssColor(s.color);
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.14;
    if (s.shaded?.length) {
      ctx.beginPath();
      for (const a of s.shaded) {
        ctx.moveTo(px(a[0][0]), py(a[0][1]));
        for (const p of a.slice(1)) ctx.lineTo(px(p[0]), py(p[1]));
        ctx.closePath();
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.lineWidth = detail ? 2.7 : 2.5;
    ctx.setLineDash(s.dashed ? [5, 4] : []);
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (const a of s.paths) {
      if (!a.length) continue;
      ctx.moveTo(px(a[0][0]), py(a[0][1]));
      for (const [x, y] of a.slice(1)) ctx.lineTo(px(x), py(y));
    }
    ctx.stroke();
  }
  ctx.strokeStyle = '#d59152';
  ctx.lineWidth = 1;
  ctx.setLineDash([5, 4]);
  for (const x of result.breaks) line(ctx, [px(x), 0], [px(x), h]);
  for (const a of result.asymptotes)
    line(ctx, [0, py(a.slope * xMin + a.intercept)], [w, py(a.slope * xMax + a.intercept)]);
  ctx.setLineDash([]);
  const markers: [[number, number][], string][] = [
    [result.zeros, '#6548db'],
    [result.extrema, '#0b9f8d'],
    [result.intersections, '#cd4f73'],
    [result.probe ? [result.probe] : [], '#db8b12'],
  ];
  for (const [points, color] of markers)
    for (const [x, y] of points) {
      if (!Number.isFinite(x + y)) continue;
      ctx.fillStyle = '#fff';
      dot(ctx, px(x), py(y), 5);
      ctx.fillStyle = color;
      dot(ctx, px(x), py(y), 3.7);
      if (detail) {
        ctx.font = '11px Inter Variable, sans-serif';
        ctx.fillText(`(${+x.toFixed(3)}; ${+y.toFixed(3)})`, px(x) + 6, py(y) - 5);
      }
    }
  ctx.restore();
}
export const geometryScale = (g: Geometry, w: number, h: number) => g.scale * Math.min(w / 540, h / 380);
export function figureFrame(v: BoardItem) {
  // Keep existing figures aligned with handwritten annotations made over the old preview.
  const top = Math.min(42, v.h * 0.25);
  return { x: v.x + 1, y: v.y + top, w: Math.max(1, v.w - 2), h: Math.max(1, v.h - top - 1) };
}
export function resolvedGeometry(model: Geometry) {
  let data = geomCache.get(model);
  if (!data) {
    data = geometryShapes(model);
    geomCache.set(model, data);
  }
  return data;
}
export function drawGeometry(
  ctx: Ctx,
  model: Geometry,
  w: number,
  h: number,
  onSheet = false,
  dark = false,
) {
  const data = resolvedGeometry(model);
  const k = geometryScale(model, w, h),
    map = (p: Point): Point => [w / 2 + p[0] * k, h / 2 - p[1] * k];
  if (!Number.isFinite(k) || k <= 0) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.clip();
  if (!onSheet) drawGrid(ctx, w, h, { x: w / 2, y: h / 2, zoom: 1 }, model.grid ? 'dots' : 'plain');
  const style = (color: string) => {
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.8;
  };
  for (const { node, shape } of [
    ...data.filter((a) => !a.shape?.point),
    ...data.filter((a) => a.shape?.point),
  ]) {
    if (!shape || node.hidden) continue;
    style(cssColor(node.color ?? (dark ? '#ae99ff' : '#6548db')));
    let label: Point | undefined;
    if (shape.polygon) {
      const points = shape.polygon.map(map);
      path(ctx, points, true);
      ctx.globalAlpha = 0.1;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.stroke();
      label = [
        points.reduce((sum, p) => sum + p[0], 0) / points.length,
        points.reduce((sum, p) => sum + p[1], 0) / points.length,
      ];
      if (model.marks) {
        const sides = points.map((p, i) => {
          const q = points[(i + 1) % points.length];
          return { p, q, length: Math.hypot(p[0] - q[0], p[1] - q[1]) };
        });
        sides.forEach(({ p, q, length }, i) => {
          if (length < 1e-8 || !sides.some((s, j) => j !== i && Math.abs(s.length - length) < 0.015))
            return;
          const x = (p[0] + q[0]) / 2,
            y = (p[1] + q[1]) / 2,
            dx = ((q[1] - p[1]) / length) * 5,
            dy = ((p[0] - q[0]) / length) * 5;
          line(ctx, [x - dx, y - dy], [x + dx, y + dy]);
        });
      }
    }
    if (shape.circle) {
      const { center, radius } = shape.circle,
        p = map(center);
      ctx.beginPath();
      ctx.arc(...p, radius * k, 0, Math.PI * 2);
      if (shape.fill) {
        ctx.globalAlpha = 0.12;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.stroke();
      label = [p[0] + 8, p[1] - 12];
    }
    if (shape.ellipse) {
      const { center, rx, ry, rotation } = shape.ellipse,
        p = map(center);
      ctx.beginPath();
      ctx.ellipse(...p, rx * k, ry * k, -rotation, 0, Math.PI * 2);
      ctx.stroke();
      label = p;
    }
    if (shape.arc) {
      const { center, radius, start, end } = shape.arc,
        p = map(center);
      ctx.beginPath();
      if (shape.fill) ctx.moveTo(...p);
      ctx.arc(...p, radius * k, -end, -start);
      if (shape.fill) {
        ctx.closePath();
        ctx.globalAlpha = 0.12;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.stroke();
      label = map([
        center[0] + (radius + 0.28) * Math.cos((start + end) / 2),
        center[1] + (radius + 0.28) * Math.sin((start + end) / 2),
      ]);
    }
    if (shape.labelAt) label = map(shape.labelAt);
    if (shape.guides && model.marks) {
      ctx.setLineDash([4, 4]);
      for (const [p, q] of shape.guides) line(ctx, map(p), map(q));
      ctx.setLineDash([]);
    }
    if (shape.line) {
      const [a, b] = shape.line.map(map),
        d: [number, number] = [b[0] - a[0], b[1] - a[1]],
        len = Math.hypot(...d),
        s = (w + h) / len + 2;
      const start: Point = shape.type === 'line' ? [a[0] - d[0] * s, a[1] - d[1] * s] : a,
        end: Point =
          shape.type === 'line' || shape.type === 'ray' ? [a[0] + d[0] * s, a[1] + d[1] * s] : b;
      if (['altitude', 'median', 'perpBisector'].includes(node.kind)) ctx.setLineDash([5, 4]);
      line(ctx, start, end);
      ctx.setLineDash([]);
      if (shape.type === 'vector' && len > 1e-8) arrow(ctx, a, b);
      label = [(a[0] + b[0]) / 2 + 4, (a[1] + b[1]) / 2 - 5];
    }
    if (shape.right && model.marks) {
      const [a, b, c] = shape.right.map(map),
        u = Math.hypot(a[0] - b[0], a[1] - b[1]),
        v = Math.hypot(c[0] - b[0], c[1] - b[1]);
      if (u > 0 && v > 0) {
        const p: Point = [((a[0] - b[0]) * 9) / u, ((a[1] - b[1]) * 9) / u],
          q: Point = [((c[0] - b[0]) * 9) / v, ((c[1] - b[1]) * 9) / v];
        path(ctx, [
          [b[0] + p[0], b[1] + p[1]],
          [b[0] + p[0] + q[0], b[1] + p[1] + q[1]],
          [b[0] + q[0], b[1] + q[1]],
        ]);
        ctx.stroke();
      }
    }
    if (shape.point) {
      const p = map(shape.point);
      ctx.fillStyle = '#fff';
      dot(ctx, ...p, 5.4);
      ctx.fillStyle = '#6548db';
      dot(ctx, ...p, node.kind === 'point' ? 3.7 : 2.8);
      ctx.font = '600 12px Inter Variable, sans-serif';
      ctx.fillText(node.name || '', p[0] + 8, p[1] - 7);
    }
    if (model.measurements && label && shape.measurement) {
      ctx.font = '11px Inter Variable, sans-serif';
      ctx.fillStyle = dark ? '#cbd3ec' : '#384568';
      ctx.fillText(shape.measurement, label[0], label[1]);
    }
  }
  ctx.restore();
}
export function solidMesh(model: Solid) {
  const surface = model.kind === 'surface' || model.kind === 'parametric';
  const key = JSON.stringify(
    surface
      ? [model.kind, model.expression, model.yExpression, model.zExpression, model.domain]
      : [model.kind, model.dimensions],
  );
  const existing = meshCache.get(key);
  if (existing) return existing;
  if (meshCache.size >= 24) {
    const earliest = meshCache.keys().next().value;
    if (earliest) meshCache.delete(earliest);
  }
  const mesh = buildMesh(model);
  meshCache.set(key, mesh);
  return mesh;
}
export function drawSolid(
  ctx: Ctx,
  model: Solid,
  w: number,
  h: number,
  options?: { hover?: SolidAnchor; showTargets?: boolean; onSheet?: boolean; dark?: boolean },
) {
  const mesh = solidMesh(model),
    view = solidView(model, mesh, w, h);
  const { transform, project, extent, points } = view;
  const surface = model.kind === 'surface' || model.kind === 'parametric';
  const dense = surface || ['cylinder', 'cone', 'sphere'].includes(model.kind);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.clip();
  if (!options?.onSheet) {
    ctx.fillStyle = '#fafbfe';
    ctx.fillRect(0, 0, w, h);
  }
  if (model.axes) {
    const origin = project(transform(new Vector3()));
    (
      [
        [1, 0, 0, 'x'],
        [0, 1, 0, 'y'],
        [0, 0, 1, 'z'],
      ] as const
    ).forEach(([x, y, z, label], i) => {
      const p = project(transform(new Vector3(x, y, z).multiplyScalar(extent * 1.12)));
      ctx.strokeStyle = ['#b46884', '#439d8a', '#627fc5'][i];
      ctx.fillStyle = ctx.strokeStyle;
      ctx.lineWidth = 1;
      line(ctx, origin, p);
      arrow(ctx, origin, p, 5);
      ctx.font = '11px Inter Variable, sans-serif';
      ctx.fillText(label, p[0] + 5, p[1] - 2);
    });
  }
  for (const { face, z, front } of [...view.faces].sort((a, b) => a.z - b.z)) {
    const outline = face.map((i) => points[i]);
    if (!outline.every((p) => p.every(Number.isFinite))) continue;
    path(ctx, outline, true);
    ctx.fillStyle = surface
      ? `hsla(${230 + z * 10},68%,57%,${Math.max(0.12, model.opacity)})`
      : `rgba(111,87,218,${model.opacity * (front ? 1 : 0.28)})`;
    ctx.fill();
  }
  for (const [i, j] of mesh.edges) {
    const p = points[i],
      q = points[j];
    if (!p.every(Number.isFinite) || !q.every(Number.isFinite)) continue;
    const visible = surface || view.visibleEdge(i, j) || !mesh.faces.length;
    if (!visible && !model.hidden) continue;
    ctx.strokeStyle = visible
      ? options?.dark
        ? '#baaaff'
        : dense
          ? '#6655ac8a'
          : '#6548db'
      : '#9e90cc';
    ctx.lineWidth = dense ? 0.67 : 1.8;
    ctx.setLineDash(visible ? [] : [5, 4]);
    line(ctx, p, q);
    if (model.kind === 'vector') arrow(ctx, p, q);
  }
  ctx.setLineDash([]);
  const plane = sectionPlane(model, mesh);
  if (plane) {
    const section = sectionPoints(mesh, plane).map((p) => project(transform(p)));
    if (section.length >= 2) {
      path(ctx, section, section.length >= 3);
      ctx.fillStyle = '#18a58a50';
      if (section.length >= 3) ctx.fill();
      ctx.strokeStyle = '#108771';
      ctx.lineWidth = 2.45;
      ctx.stroke();
    }
  }
  if (options?.showTargets && !dense) {
    const available = new Set(
      mesh.edges.filter(([a, b]) => model.hidden || view.visibleEdge(a, b)).flat(),
    );
    for (const index of available) {
      ctx.fillStyle = '#fff';
      dot(ctx, ...points[index], 4.4);
      ctx.fillStyle = '#7760c8';
      dot(ctx, ...points[index], 2.4);
    }
  }
  for (const [i, anchor] of (model.anchors ?? []).entries()) {
    const point = anchorPoint(mesh, anchor);
    if (!point) continue;
    const p = project(transform(point));
    ctx.fillStyle = '#fff';
    dot(ctx, ...p, 7);
    ctx.fillStyle = '#13866f';
    dot(ctx, ...p, 4.8);
    ctx.font = '700 13px Inter Variable, sans-serif';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 3.5;
    ctx.strokeText('ABC'[i], p[0] + 8, p[1] - 7);
    ctx.fillText('ABC'[i], p[0] + 8, p[1] - 7);
  }
  if (options?.hover) {
    const point = anchorPoint(mesh, options.hover);
    if (point) {
      const p = project(transform(point));
      ctx.fillStyle = '#8adccc';
      dot(ctx, ...p, 6);
      ctx.fillStyle = '#12816f';
      dot(ctx, ...p, 3);
    }
  }
  ctx.restore();
}
export function solidStats(model: Solid) {
  const mesh = solidMesh(model),
    plane = sectionPlane(model, mesh);
  return {
    volume: mesh.volume,
    area: mesh.area,
    error: mesh.error,
    section: plane ? sectionArea(sectionPoints(mesh, plane)) : undefined,
  };
}
type Context = {
  board?: string;
  ns?: string;
  dark?: boolean;
  showSolidTargets?: boolean;
  underlays?: BoardItem[];
  invalidate?: () => void;
  export?: boolean;
};
function obtain(value: BoardItem, context: Context) {
  const base =
    value.kind === 'formula'
      ? (value.text ?? '') + ':' + (context.dark ? 'dark' : 'light')
      : (context.ns ?? '') + ':' + context.board + ':' + value.material + ':' + value.pdfPage;
  const key = value.kind + ':' + base + (context.export && value.kind === 'pdf' ? ':export' : '');
  let entry = media.get(key);
  if (entry?.error && navigator.onLine && value.material) {
    media.delete(key);
    entry = undefined;
  }
  if (!entry) {
    const promise =
      value.kind === 'formula'
        ? import('./formula-image').then((m) =>
            m.formulaImage(value.text ?? '', context.dark ? '#e6e9f9' : '#202740'),
          )
        : value.kind === 'pdf'
          ? pdfCanvas(
              value.material!,
              value.pdfPage ?? 1,
              context.board,
              context.ns,
              context.export ? 2.4 : 1.4,
            )
          : imageBitmap(value.material!, context.board, context.ns);
    entry = { promise };
    media.set(key, entry);
    const bound = entry;
    void promise.then(
      (img) => {
        bound.image = img;
        context.invalidate?.();
      },
      () => {
        bound.error = true;
      },
    );
    if (media.size > 160) {
      const first = media.keys().next().value;
      if (first && first !== key) media.delete(first);
    }
  }
  return entry;
}
export async function prepareImages(items: Item[], ctx: Context) {
  const results = await Promise.allSettled(
    items.flatMap((o) =>
      o.value && ['formula', 'image', 'pdf'].includes(o.value.kind)
        ? [obtain(o.value, ctx).promise]
        : [],
    ),
  );
  return results.filter((r) => r.status === 'rejected').length;
}
export function getConnector(value: BoardItem, objects?: Map<string, BoardItem>) {
  const a = value.from && objects?.get(value.from),
    b = value.to && objects?.get(value.to);
  if (a && b) {
    const ac: Point = [a.x + a.w / 2, a.y + a.h / 2],
      bc: Point = [b.x + b.w / 2, b.y + b.h / 2],
      dx = bc[0] - ac[0],
      dy = bc[1] - ac[1];
    const k = (v: BoardItem) =>
      Math.min(v.w / 2 / Math.max(1e-4, Math.abs(dx)), v.h / 2 / Math.max(1e-4, Math.abs(dy)));
    return [
      [ac[0] + dx * k(a), ac[1] + dy * k(a)],
      [bc[0] - dx * k(b), bc[1] - dy * k(b)],
    ] as [Point, Point];
  }
  return (
    value.data?.reverse
      ? [
          [value.x, value.y + value.h],
          [value.x + value.w, value.y],
        ]
      : [
          [value.x, value.y],
          [value.x + value.w, value.y + value.h],
        ]
  ) as [Point, Point];
}
function wrapped(ctx: Ctx, text: string, x: number, y: number, w: number, h: number, step: number) {
  const lines: string[] = [];
  for (const block of text.split('\n')) {
    let acc = '';
    for (const word of block.split(/\s+/)) {
      const line = acc ? acc + ' ' + word : word;
      if (acc && ctx.measureText(line).width > w) {
        lines.push(acc);
        acc = word;
      } else acc = line;
    }
    lines.push(acc);
  }
  for (const [i, line] of lines.entries()) if (i * step < h) ctx.fillText(line, x, y + i * step, w);
}

const darkInk: Record<string, string> = {
  '#31394e': '#e9eafa',
  '#25304a': '#f0edfc',
  '#66728b': '#bfc7e0',
  '#394565': '#d4d9f0',
  '#69778f': '#b5c0dd',
};
export function drawItem(
  ctx: Ctx,
  value: BoardItem,
  context: Context,
  objects?: Map<string, BoardItem>,
) {
  const { kind, x, y, w, h } = value;
  if (kind === 'page') return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const original = cssColor(value.color ?? '#31394e');
  const onMaterial =
    context.dark &&
    context.underlays?.some(
      (other) =>
        (other.order ?? 0) < (value.order ?? 0) &&
        x + w / 2 >= other.x &&
        x + w / 2 <= other.x + other.w &&
        y + h / 2 >= other.y &&
        y + h / 2 <= other.y + other.h,
    );

  ctx.strokeStyle = context.dark && !onMaterial ? (darkInk[original] ?? original) : original;
  ctx.fillStyle = ctx.strokeStyle;
  ctx.lineWidth = value.weight ?? 2.3;
  try {
    if (kind === 'pen' || kind === 'pencil' || kind === 'marker') {
      const p = value.points ?? [];
      ctx.globalAlpha = kind === 'marker' ? 0.29 : kind === 'pencil' ? 0.7 : 1;
      if (p.length === 1) dot(ctx, x + p[0][0], y + p[0][1], ctx.lineWidth / 2);
      const width = ctx.lineWidth;
      for (let i = 1; i < p.length; i++) {
        const k = p[i][2] === undefined ? 1 : 0.36 + 1.28 * p[i][2];
        ctx.lineWidth = width * k;
        line(ctx, [x + p[i - 1][0], y + p[i - 1][1]], [x + p[i][0], y + p[i][1]]);
      }
    } else if (kind === 'line' || kind === 'arrow') {
      const [a, b] = getConnector(value, objects);
      line(ctx, a, b);
      if (kind === 'arrow') arrow(ctx, a, b, 10 + ctx.lineWidth);
    } else if (kind === 'rectangle' || kind === 'ellipse' || kind === 'triangle') {
      if (kind === 'rectangle') rounded(ctx, x, y, w, h, 1);
      else if (kind === 'ellipse') {
        ctx.beginPath();
        ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, 2 * Math.PI);
      } else
        path(
          ctx,
          [
            [x + w / 2, y],
            [x + w, y + h],
            [x, y + h],
          ],
          true,
        );
      if (value.fill) {
        ctx.fillStyle = cssColor(value.fill);
        ctx.globalAlpha = 0.18;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.stroke();
    } else if (kind === 'image' || kind === 'pdf' || kind === 'formula') {
      const entry = obtain(value, context);
      if (kind === 'pdf') {
        ctx.fillStyle = '#fff';
        ctx.fillRect(x, y, w, h);
      }
      if (entry.image) {
        if (kind === 'formula') {
          const img = entry.image as HTMLImageElement,
            s = Math.min(w / img.width, h / img.height);
          ctx.drawImage(img, x, y + (h - img.height * s) / 2, img.width * s, img.height * s);
        } else ctx.drawImage(entry.image, x, y, w, h);
      } else {
        if (kind !== 'formula') {
          ctx.fillStyle = '#eaedf5';
          ctx.fillRect(x, y, w, h);
        }
        ctx.fillStyle = '#68728b';
        ctx.font = '13px Inter Variable,sans-serif';
        ctx.fillText(
          entry.error
            ? 'Не удалось открыть'
            : kind === 'formula'
              ? (value.text ?? '')
              : 'Открываем файл…',
          x + 8,
          y + 24,
          w - 16,
        );
      }
    } else if (kind === 'link') {
      const address = linkAddress(value.url ?? '');
      ctx.translate(x, y);
      ctx.scale(w / 300, h / 74);
      rounded(ctx, 0, 0, 300, 74, 8);
      ctx.fillStyle = context.dark ? '#292d40' : '#ffffff';
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = context.dark ? '#54546e' : '#d8d9e6';
      ctx.stroke();
      ctx.clip();
      ctx.fillStyle = context.dark ? '#3a3454' : '#eeeafa';
      rounded(ctx, 12, 17, 40, 40, 7);
      ctx.fill();
      ctx.strokeStyle = context.dark ? '#c7b9ff' : '#6044bb';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(24, 32, 13, 12);
      ctx.fillStyle = context.dark ? '#3a3454' : '#eeeafa';
      ctx.fillRect(30, 27, 11, 10);
      line(ctx, [30, 37], [40, 27]);
      line(ctx, [33, 27], [40, 27]);
      line(ctx, [40, 27], [40, 34]);
      ctx.fillStyle = context.dark ? '#f2effc' : '#252739';
      ctx.font = '600 15px Inter Variable,sans-serif';
      ctx.fillText(value.text || address?.hostname || 'Ссылка', 64, 31, 223);
      ctx.fillStyle = context.dark ? '#b5b4c7' : '#626579';
      ctx.font = '12px Inter Variable,sans-serif';
      const label = address
        ? address.host +
          (address.pathname === '/' ? '' : address.pathname) +
          address.search +
          address.hash
        : '';
      ctx.fillText(label.length > 44 ? label.slice(0, 41) + '…' : label, 64, 52, 223);
    } else if (kind === 'text' || kind === 'note') {
      const heading = value.data?.role === 'heading';
      if (kind === 'note') {
        ctx.fillStyle = value.fill ? cssColor(value.fill, '#fff4cc') : '#fff4cc';
        rounded(ctx, x, y, w, h, 6);
        ctx.fill();
        ctx.strokeStyle = '#d6ad543d';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = '#ad741b';
        ctx.font = '700 10px Inter Variable, sans-serif';
        ctx.fillText('ЗАМЕТКА', x + 15, y + 25);
        ctx.fillStyle = '#504126';
      }
      const size = value.data?.fontSize ?? (kind === 'note' ? 15 : 18),
        offset = kind === 'note' ? 15 : 0;
      ctx.font = `${heading ? 700 : kind === 'note' ? 500 : 500} ${size}px Inter Variable, sans-serif`;
      ctx.textBaseline = 'top';
      wrapped(
        ctx,
        value.text ?? '',
        x + offset,
        y + (kind === 'note' ? 39 : 2),
        w - offset * 2,
        h - (kind === 'note' ? 44 : 0),
        size * 1.45,
      );
    } else {
      if (kind === 'geometry' || kind === 'solid') {
        const f = figureFrame(value);
        if (value.text) {
          ctx.fillStyle = context.dark ? '#cbd3ec' : palette.label;
          ctx.font = '500 13px Inter Variable, sans-serif';
          ctx.fillText(value.text, x + 8, y + 25, Math.max(1, w - 16));
        }
        ctx.translate(f.x, f.y);
        if (kind === 'geometry' && value.data?.geometry)
          drawGeometry(ctx, value.data.geometry, f.w, f.h, true, context.dark);
        if (kind === 'solid' && value.data?.solid)
          drawSolid(ctx, value.data.solid, f.w, f.h, {
            onSheet: true,
            dark: context.dark,
            showTargets: context.showSolidTargets,
          });
        return;
      }
      const titleHeight = 42;
      rounded(ctx, x, y, w, h, 9);
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.strokeStyle = palette.outline;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.clip();
      ctx.fillStyle = '#e9e2ff';
      rounded(ctx, x + 11, y + 9, 24, 24, 6);
      ctx.fill();
      ctx.font = '700 14px Inter Variable, sans-serif';
      ctx.fillStyle = '#6548db';
      ctx.fillText('ƒ', x + 18, y + 26);
      ctx.fillStyle = palette.ink;
      ctx.font = '650 13px Inter Variable, sans-serif';
      ctx.fillText(value.text || 'График функции', x + 43, y + 26, w - 74);
      ctx.fillStyle = '#8b96ad';
      ctx.font = '14px Inter Variable, sans-serif';
      ctx.fillText('↗', x + w - 24, y + 26);
      ctx.translate(x + 1, y + titleHeight);
      if (kind === 'plot' && value.data?.plot)
        drawPlot(ctx, value.data.plot, w - 2, h - titleHeight - 1);
    }
  } catch {
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#a24458';
    ctx.font = '13px Inter Variable, sans-serif';
    ctx.fillText('Не удалось отобразить объект', x + 5, y + 18, Math.max(w, 120));
  } finally {
    ctx.restore();
  }
}
