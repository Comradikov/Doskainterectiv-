import {
  Vector3,
  Quaternion,
  CylinderGeometry,
  ConeGeometry,
  SphereGeometry,
  type BufferGeometry,
} from 'three';
import { compile } from './math';
import type { Point } from './math';
export const solids = {
  cube: 'Куб',
  box: 'Параллелепипед',
  prism: 'Призма',
  pyramid: 'Пирамида',
  cylinder: 'Цилиндр',
  cone: 'Конус',
  sphere: 'Сфера',
  plane: 'Плоскость',
  line: 'Прямая',
  vector: 'Вектор',
  surface: 'Поверхность z = f(x,y)',
  parametric: 'Параметрическая поверхность',
};
export type SolidKind = keyof typeof solids;
export type SolidAnchor =
  | { kind: 'vertex'; index: number }
  | { kind: 'edge'; index: number; t: number }
  | { kind: 'face'; index: number; triangle: number; weights: [number, number, number] };
export type Solid = {
  kind: SolidKind;
  dimensions: [number, number, number];
  plane: [number, number, number, number];
  section: boolean;
  anchors?: SolidAnchor[];
  axes?: boolean;
  yaw: number;
  pitch: number;
  perspective: number;
  opacity: number;
  hidden: boolean;
  expression: string;
  yExpression: string;
  zExpression: string;
  domain: [number, number, number, number];
};
export const presetBodies = ['cube', 'pyramid', 'prism', 'box', 'cylinder', 'cone', 'sphere'] as const;
const defaultDimensions: Partial<Record<SolidKind, Solid['dimensions']>> = {
  box: [4, 2.6, 2.4],
  prism: [3.8, 3, 3.5],
  pyramid: [4, 4, 3.5],
  cylinder: [3, 3, 4],
  cone: [3.7, 3, 4],
};
export const newSolid = (kind: SolidKind = 'cube'): Solid => ({
  kind,
  dimensions: [...(defaultDimensions[kind] ?? [3, 3, 3])],
  plane: [1, 1, 0.65, 0.45],
  section: false,
  anchors: [],
  axes: false,
  yaw: 0.68,
  pitch: 0.49,
  perspective: 8,
  opacity: 0.22,
  hidden: true,
  expression: kind === 'parametric' ? '(2+cos(v))*cos(u)' : 'sin(x)*cos(y)',
  yExpression: '(2+cos(v))*sin(u)',
  zExpression: 'sin(v)',
  domain: [-3.14, 3.14, -3.14, 3.14],
});
export type Mesh = {
  vertices: Vector3[];
  faces: number[][];
  edges: [number, number][];
  volume?: number;
  area?: number;
  error?: string;
};
function connect(vertices: Vector3[], faces: number[][]): Mesh {
  const edges = new Map<string, [number, number]>();
  for (const face of faces)
    for (let i = 0; i < face.length; i++) {
      const a = face[i],
        b = face[(i + 1) % face.length];
      edges.set([a, b].sort((x, y) => x - y).join(','), [a, b]);
    }
  return { vertices, faces, edges: [...edges.values()] };
}
function fromGeometry(g: BufferGeometry): Mesh {
  const pos = g.getAttribute('position'),
    indices = g.getIndex(),
    verts: Vector3[] = [],
    keys = new Map<string, number>(),
    remap: number[] = [],
    faces: number[][] = [];
  for (let i = 0; i < pos.count; i++) {
    const v = new Vector3(pos.getX(i), pos.getZ(i), pos.getY(i));
    const key = v
      .toArray()
      .map((k) => k.toFixed(7))
      .join(',');
    if (!keys.has(key)) {
      keys.set(key, verts.length);
      verts.push(v);
    }
    remap.push(keys.get(key)!);
  }
  for (let i = 0; i < (indices?.count ?? pos.count); i += 3) {
    const f = [0, 1, 2].map((k) => remap[indices ? indices.getX(i + k) : i + k]);
    if (new Set(f).size === 3) faces.push(f);
  }
  g.dispose();
  return connect(verts, faces);
}
const vec = (a: number, b: number, c: number) => new Vector3(a, b, c);
export function buildMesh(model: Solid): Mesh {
  const [a, b, h] = model.dimensions.map((n) => Math.max(0.05, Math.min(100, n))),
    r = a / 2;
  switch (model.kind) {
    case 'cube':
    case 'box': {
      const y = model.kind === 'cube' ? a : b,
        z = model.kind === 'cube' ? a : h;
      const vertices = [
        vec(-a / 2, -y / 2, -z / 2),
        vec(a / 2, -y / 2, -z / 2),
        vec(a / 2, y / 2, -z / 2),
        vec(-a / 2, y / 2, -z / 2),
        vec(-a / 2, -y / 2, z / 2),
        vec(a / 2, -y / 2, z / 2),
        vec(a / 2, y / 2, z / 2),
        vec(-a / 2, y / 2, z / 2),
      ];
      return {
        ...connect(vertices, [
          [0, 3, 2, 1],
          [4, 5, 6, 7],
          [0, 1, 5, 4],
          [1, 2, 6, 5],
          [2, 3, 7, 6],
          [3, 0, 4, 7],
        ]),
        volume: a * y * z,
        area: 2 * (a * y + a * z + y * z),
      };
    }
    case 'prism':
    case 'pyramid': {
      const n = Math.max(3, Math.min(16, Math.round(b))),
        base = Array.from({ length: n }, (_, i) =>
          vec(r * Math.cos((2 * Math.PI * i) / n), r * Math.sin((2 * Math.PI * i) / n), -h / 2),
        );
      const faces = [Array.from({ length: n }, (_, i) => n - i - 1)];
      let vertices: Vector3[];
      const A = (n * r * r * Math.sin((2 * Math.PI) / n)) / 2,
        P = 2 * n * r * Math.sin(Math.PI / n);
      if (model.kind === 'pyramid') {
        vertices = [...base, vec(0, 0, h / 2)];
        for (let i = 0; i < n; i++) faces.push([i, (i + 1) % n, n]);
        return {
          ...connect(vertices, faces),
          volume: (A * h) / 3,
          area: A + (P * Math.hypot(h, r * Math.cos(Math.PI / n))) / 2,
        };
      }
      vertices = [...base, ...base.map((v) => vec(v.x, v.y, h / 2))];
      faces.push(Array.from({ length: n }, (_, i) => i + n));
      for (let i = 0; i < n; i++) faces.push([i, (i + 1) % n, ((i + 1) % n) + n, i + n]);
      return { ...connect(vertices, faces), volume: A * h, area: 2 * A + P * h };
    }
    case 'sphere':
      return {
        ...fromGeometry(new SphereGeometry(r, 32, 18)),
        volume: (4 * Math.PI * r ** 3) / 3,
        area: 4 * Math.PI * r * r,
      };
    case 'cylinder':
      return {
        ...fromGeometry(new CylinderGeometry(r, r, h, 48)),
        volume: Math.PI * r * r * h,
        area: 2 * Math.PI * r * (r + h),
      };
    case 'cone':
      return {
        ...fromGeometry(new ConeGeometry(r, h, 48)),
        volume: (Math.PI * r * r * h) / 3,
        area: Math.PI * r * (r + Math.hypot(r, h)),
      };
    case 'plane':
      return connect(
        [vec(-a / 2, -b / 2, 0), vec(a / 2, -b / 2, 0), vec(a / 2, b / 2, 0), vec(-a / 2, b / 2, 0)],
        [[0, 1, 2, 3]],
      );
    case 'line':
    case 'vector': {
      const direction = vec(...model.dimensions);
      return {
        vertices: [model.kind === 'line' ? direction.clone().negate() : vec(0, 0, 0), direction],
        faces: [],
        edges: [[0, 1]],
      };
    }
    case 'surface':
    case 'parametric': {
      try {
        const [u0, u1, v0, v1] = model.domain;
        if (!(u0 < u1 && v0 < v1)) throw Error('Проверьте область поверхности');
        const f = compile(
          model.expression.replace(/^(?:[zx](?:\([^)]+\))?)\s*=\s*/, ''),
          {},
          model.kind === 'surface' ? 'x' : 'u',
        );
        const g = model.kind === 'parametric' ? compile(model.yExpression, {}, 'u') : null,
          z = model.kind === 'parametric' ? compile(model.zExpression, {}, 'u') : null;
        const vertices: Vector3[] = [],
          faces: number[][] = [],
          n = 24;
        for (let j = 0; j <= n; j++)
          for (let i = 0; i <= n; i++) {
            const u = u0 + ((u1 - u0) * i) / n,
              v = v0 + ((v1 - v0) * j) / n;
            vertices.push(
              g && z ? vec(f(u, { v }), g(u, { v }), z(u, { v })) : vec(u, v, f(u, { y: v })),
            );
          }
        for (let j = 0; j < n; j++)
          for (let i = 0; i < n; i++) {
            const k = j * (n + 1) + i,
              face = [k, k + 1, k + n + 2, k + n + 1];
            if (
              face.every((p) =>
                vertices[p].toArray().every((q) => Number.isFinite(q) && Math.abs(q) < 1000),
              )
            )
              faces.push(face);
          }
        if (!faces.length) throw Error('Нет конечных значений в выбранной области');
        return connect(vertices, faces);
      } catch (e) {
        return { vertices: [], faces: [], edges: [], error: (e as Error).message };
      }
    }
  }
}
export function supportsSection(kind: SolidKind) {
  return kind !== 'surface' && kind !== 'parametric' && kind !== 'line' && kind !== 'vector';
}
const edgeKey = (a: number, b: number) => Math.min(a, b) + ':' + Math.max(a, b);
const fan = (face: number[], i: number) => [face[0], face[i + 1], face[i + 2]];
export function anchorPoint(mesh: Mesh, anchor: SolidAnchor): Vector3 | undefined {
  if (anchor.kind === 'vertex') return mesh.vertices[anchor.index]?.clone();
  if (anchor.kind === 'edge') {
    const edge = mesh.edges[anchor.index];
    if (edge) return mesh.vertices[edge[0]].clone().lerp(mesh.vertices[edge[1]], anchor.t);
    return;
  }
  const face = mesh.faces[anchor.index];
  if (!face || anchor.triangle + 2 >= face.length) return;
  return fan(face, anchor.triangle).reduce(
    (point, i, j) => point.addScaledVector(mesh.vertices[i], anchor.weights[j]),
    new Vector3(),
  );
}
export function planeThrough(points: Vector3[]): Solid['plane'] | undefined {
  if (points.length !== 3) return;
  const [a, b, c] = points;
  const u = b.clone().sub(a),
    v = c.clone().sub(a),
    normal = u.clone().cross(v);
  if (normal.length() <= Math.max(1e-10, u.length() * v.length() * 1e-7)) return;
  normal.normalize();
  return [normal.x, normal.y, normal.z, normal.dot(a)];
}
export function sectionPlane(model: Solid, mesh: Mesh): Solid['plane'] | undefined {
  if (!supportsSection(model.kind)) return;
  if (model.anchors == null) return model.section ? model.plane : undefined;
  const points = model.anchors.map((a) => anchorPoint(mesh, a));
  if (points.every((p) => p !== undefined)) return planeThrough(points);
}

export function solidView(model: Solid, mesh: Mesh, width: number, height: number) {
  const transform = camera(model);
  const vertices = mesh.vertices.map(transform);
  const extent = Math.max(2, ...mesh.vertices.filter((p) => p.length() < 500).map((p) => p.length()));
  const scale = (Math.min(width, height) * 0.4) / extent;
  const divisor = (z: number) =>
    model.perspective > 0 ? Math.max(0.35, 1 - z / (model.perspective * Math.max(1, extent / 3))) : 1;
  const project = (p: Vector3): Point => {
    const z = divisor(p.z);
    return [width / 2 + (p.x * scale) / z, height / 2 - (p.y * scale) / z];
  };
  const points = vertices.map(project);
  const frontEdges = new Set<string>();
  const faces = mesh.faces.map((face) => {
    const [a, b, c] = face.map((i) => points[i]);
    const front = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) < 0;
    if (front) face.forEach((index, i) => frontEdges.add(edgeKey(index, face[(i + 1) % face.length])));
    return { face, front, z: face.reduce((sum, i) => sum + vertices[i].z, 0) / face.length };
  });
  return {
    points,
    vertices,
    extent,
    faces,
    transform,
    project,
    visibleEdge: (a: number, b: number) => frontEdges.has(edgeKey(a, b)),
    // Screen-space barycentric weights require correction for the perspective divide.
    correct: (indices: number[], weights: number[]) => {
      const world = weights.map((weight, i) => weight / divisor(vertices[indices[i]].z));
      const sum = world.reduce((a, b) => a + b, 0);
      return world.map((weight) => weight / sum);
    },
  };
}
export function pickSolidAnchor(
  model: Solid,
  mesh: Mesh,
  width: number,
  height: number,
  cursor: Point,
  tolerance = 11,
): SolidAnchor | undefined {
  const view = solidView(model, mesh, width, height);
  const [x, y] = cursor;
  const curved = ['cylinder', 'cone', 'sphere'].includes(model.kind);
  if (!curved) {
    const snap = mesh.edges
      .flatMap(([a, b], index) => {
        const visible = view.visibleEdge(a, b) || !mesh.faces.length;
        // Dashed edges can also be used for constructions.
        if (!visible && !model.hidden) return [];
        const [p, q] = [view.points[a], view.points[b]];
        const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
        const along = Math.max(
          0,
          Math.min(1, ((x - p[0]) * dx + (y - p[1]) * dy) / (dx * dx + dy * dy || 1)),
        );
        const distance = Math.hypot(x - p[0] - along * dx, y - p[1] - along * dy);
        if (distance > tolerance) return [];
        const t = view.correct([a, b], [1 - along, along])[1];
        const z = (1 - t) * view.vertices[a].z + t * view.vertices[b].z;
        return [{ index, a, b, t, z, distance, visible }];
      })
      .sort((a, b) => a.distance - b.distance || Number(b.visible) - Number(a.visible) || b.z - a.z)[0];
    if (snap) {
      for (const i of [snap.a, snap.b]) {
        const p = view.points[i];
        if (Math.hypot(x - p[0], y - p[1]) <= tolerance * 0.65) return { kind: 'vertex', index: i };
      }
      return { kind: 'edge', index: snap.index, t: snap.t };
    }
  }
  let best: { anchor: SolidAnchor; z: number } | undefined;
  mesh.faces.forEach((face, index) => {
    for (let triangle = 0; triangle < face.length - 2; triangle++) {
      const indices = fan(face, triangle);
      const [a, b, c] = indices.map((i) => view.points[i]);
      const [u, v] = [b[0] - a[0], b[1] - a[1]],
        [s, t] = [c[0] - a[0], c[1] - a[1]];
      const determinant = u * t - v * s;
      if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-7) continue;
      const j = ((x - a[0]) * t - (y - a[1]) * s) / determinant;
      const k = (u * (y - a[1]) - v * (x - a[0])) / determinant;
      if (j < 0 || k < 0 || j + k > 1) continue;
      const weights = view.correct(indices, [1 - j - k, j, k]) as [number, number, number];
      const z = indices.reduce((depth, i, n) => depth + weights[n] * view.vertices[i].z, 0);
      if (!best || z > best.z) best = { anchor: { kind: 'face', index, triangle, weights }, z };
    }
  });
  return best?.anchor;
}
export function sectionPoints(mesh: Mesh, [a, b, c, d]: Solid['plane']): Vector3[] {
  const len = Math.hypot(a, b, c);
  if (len < 1e-9) return [];
  const normal = vec(a / len, b / len, c / len),
    offset = d / len;
  const points: Vector3[] = [];
  const push = (v: Vector3) => {
    if (!points.some((p) => p.distanceToSquared(v) < 1e-12)) points.push(v.clone());
  };
  for (const [i, j] of mesh.edges) {
    const p = mesh.vertices[i],
      q = mesh.vertices[j],
      u = p.dot(normal) - offset,
      v = q.dot(normal) - offset;
    if (Math.abs(u) < 1e-8) push(p);
    if (Math.abs(v) < 1e-8) push(q);
    if (u * v < 0) push(p.clone().lerp(q, u / (u - v)));
  }
  if (points.length < 3) return points;
  const origin = points.reduce((sum, p) => sum.add(p), vec(0, 0, 0)).divideScalar(points.length);
  const x = normal
      .clone()
      .cross(Math.abs(normal.z) < 0.9 ? vec(0, 0, 1) : vec(0, 1, 0))
      .normalize(),
    y = normal.clone().cross(x);
  const angle = (p: Vector3) => {
    const v = p.clone().sub(origin);
    return Math.atan2(v.dot(y), v.dot(x));
  };
  return points.sort((p, q) => angle(p) - angle(q));
}
export function sectionArea(points: Vector3[]) {
  const sum = vec(0, 0, 0);
  for (let i = 0; i < points.length; i++)
    sum.add(points[i].clone().cross(points[(i + 1) % points.length]));
  return sum.length() / 2;
}
export function camera(model: Solid) {
  const yaw = new Quaternion().setFromAxisAngle(vec(0, 0, 1), model.yaw),
    pitch = new Quaternion().setFromAxisAngle(vec(1, 0, 0), model.pitch + Math.PI / 2);
  return (v: Vector3) => v.clone().applyQuaternion(yaw).applyQuaternion(pitch);
}
