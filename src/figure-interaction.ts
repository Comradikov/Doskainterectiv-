import { figureFrame, geometryScale, resolvedGeometry, solidMesh } from './draw';
import { anchorPoint, pickSolidAnchor, planeThrough, solidView, type SolidAnchor } from './solid';
import { snapPoint } from './paper';
import type { Point } from './math';
import type { BoardItem, Paper } from './types';

type Position = { x: number; y: number };
export type FigurePart =
  | { kind: 'vertex'; id: string }
  | { kind: 'orbit' }
  | { kind: 'anchor'; index: number }
  | { kind: 'body' };

function nearSegment(p: Point, a: Point, b: Point, tol: number, type = 'segment') {
  const dx = b[0] - a[0],
    dy = b[1] - a[1];
  let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1);
  if (type !== 'line') t = Math.max(0, t);
  if (type !== 'line' && type !== 'ray') t = Math.min(1, t);
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy) <= tol;
}
function inPolygon(p: Point, points: Point[], tol: number) {
  let inside = false;
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length];
    if (nearSegment(p, a, b, tol)) return true;
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < a[0] + ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]))
      inside = !inside;
  }
  return inside;
}

export function boardAnchor(v: BoardItem, p: Position, tolerance: number) {
  const s = v.data?.solid;
  if (!s) return;
  const f = figureFrame(v);
  return pickSolidAnchor(s, solidMesh(s), f.w, f.h, [p.x - f.x, p.y - f.y], tolerance);
}
export function figurePart(v: BoardItem, at: Position, tolerance: number): FigurePart | undefined {
  const f = figureFrame(v),
    x = at.x - f.x,
    y = at.y - f.y;
  if (v.text && x >= 0 && x < Math.min(f.w, v.text.length * 8 + 15) && y < 0 && at.y > v.y + 8)
    return { kind: 'body' };
  if (x < -tolerance || y < -tolerance || x > f.w + tolerance || y > f.h + tolerance) return;
  const solid = v.data?.solid;
  if (solid) {
    if (solid.anchors?.length) {
      const mesh = solidMesh(solid),
        view = solidView(solid, mesh, f.w, f.h);
      const index = solid.anchors.findIndex((a) => {
        const point = anchorPoint(mesh, a);
        if (!point) return false;
        const [px, py] = view.project(view.transform(point));
        return Math.hypot(x - px, y - py) <= tolerance;
      });
      if (index !== -1) return { kind: 'anchor', index };
    }
    if (boardAnchor(v, at, tolerance)) return { kind: 'orbit' };
    return;
  }
  const g = v.data?.geometry;
  if (!g) return;
  const k = geometryScale(g, f.w, f.h),
    p: Point = [(x - f.w / 2) / k, (f.h / 2 - y) / k],
    tol = tolerance / k;
  const distance = (a: Point) => Math.hypot(p[0] - a[0], p[1] - a[1]);
  let closest = tol,
    vertex;
  for (const node of g.nodes) {
    if (node.hidden || node.kind !== 'point' || !node.point) continue;
    const d = distance(node.point);
    if (d <= closest) {
      closest = d;
      vertex = node.id;
    }
  }
  if (vertex) return { kind: 'vertex', id: vertex };
  const hit = resolvedGeometry(g).some(({ node, shape: s }) => {
    if (node.hidden || !s) return false;
    if (s.point && distance(s.point) <= tol) return true;
    if (s.line && nearSegment(p, s.line[0], s.line[1], tol, s.type)) return true;
    if (s.polygon && inPolygon(p, s.polygon, tol)) return true;
    if (s.circle)
      return (
        Math.abs(distance(s.circle.center) - s.circle.radius) <= tol ||
        (s.fill && distance(s.circle.center) < s.circle.radius)
      );
    if (s.ellipse) {
      const { center, rx, ry, rotation } = s.ellipse;
      const dx = p[0] - center[0],
        dy = p[1] - center[1],
        c = Math.cos(rotation),
        sin = Math.sin(rotation);
      return (
        Math.abs(Math.hypot((dx * c + dy * sin) / rx, (dy * c - dx * sin) / ry) - 1) *
          Math.min(rx, ry) <=
        tol
      );
    }
    if (s.arc) {
      const { center, radius, start, end } = s.arc,
        turn = 2 * Math.PI;
      const angle = (Math.atan2(p[1] - center[1], p[0] - center[0]) - start + turn * 2) % turn;
      return (
        angle <= end - start + tol / Math.max(radius, tol) &&
        (Math.abs(distance(center) - radius) <= tol || (s.fill && distance(center) < radius))
      );
    }
    return false;
  });
  if (hit) return { kind: 'body' };
}

export function setBoardAnchor(v: BoardItem, index: number, anchor: SolidAnchor): BoardItem | undefined {
  const s = v.data?.solid;
  if (!s) return;
  const mesh = solidMesh(s),
    point = anchorPoint(mesh, anchor),
    anchors = [...(s.anchors ?? [])];
  if (
    !point ||
    index < 0 ||
    index > anchors.length ||
    index > 2 ||
    anchors.some((a, i) => i !== index && (anchorPoint(mesh, a)?.distanceTo(point) ?? 1) < 1e-6)
  )
    return;
  anchors[index] = anchor;
  if (anchors.length === 3 && !planeThrough(anchors.map((a) => anchorPoint(mesh, a)!))) return;
  return { ...v, data: { ...v.data, solid: { ...s, anchors, section: anchors.length === 3 } } };
}

export function dragFigure(
  v: BoardItem,
  part: FigurePart,
  from: Position,
  to: Position,
  zoom: number,
  paper?: Paper,
) {
  const dx = to.x - from.x,
    dy = to.y - from.y,
    s = v.data?.solid;
  if (part.kind === 'orbit' && s)
    return {
      ...v,
      data: {
        ...v.data,
        solid: {
          ...s,
          yaw: s.yaw + dx * zoom * 0.012,
          pitch: Math.max(-1.45, Math.min(1.45, s.pitch + dy * zoom * 0.01)),
        },
      },
    };
  if (part.kind === 'anchor' && s) {
    const a = boardAnchor(v, to, 10 / zoom);
    return a && setBoardAnchor(v, part.index, a);
  }
  const g = v.data?.geometry;
  if (!g || part.kind !== 'vertex') return;
  const node = g.nodes.find((n) => n.id === part.id),
    f = figureFrame(v);
  if (!node?.point) return;
  const k = geometryScale(g, f.w, f.h),
    cx = f.x + f.w / 2,
    cy = f.y + f.h / 2;
  const target = snapPoint({ x: cx + node.point[0] * k + dx, y: cy - node.point[1] * k + dy }, paper);
  const point: Point = [(target.x - cx) / k, (cy - target.y) / k];
  if (point.some((n) => !Number.isFinite(n) || Math.abs(n) > 10000)) return;
  const nodes = g.nodes.map((n) => (n === node ? { ...n, point } : n));
  // Expand the drawing area around its old origin without shifting any of the other vertices.
  const factor = Math.max(
    1,
    ((Math.abs(target.x - cx) + 12) * 2) / f.w,
    ((Math.abs(target.y - cy) + 12) * 2) / f.h,
  );
  if (factor === 1) return { ...v, data: { ...v.data, geometry: { ...g, nodes } } };
  const top = f.y - v.y,
    w = f.w * factor + 2,
    h = f.h * factor + top + 1;
  if (w > 1e6 || h > 1e6) return;
  const next = { ...v, w, h, x: cx - w / 2, y: v.y };
  const area = figureFrame(next);
  next.y += cy - (area.y + area.h / 2);
  const scale = k / Math.min(area.w / 540, area.h / 380);
  if (scale < 1) return;
  return {
    ...next,
    data: { ...v.data, geometry: { ...g, nodes, scale } },
  };
}
