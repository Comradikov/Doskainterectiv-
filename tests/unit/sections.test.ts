import { expect, it } from 'vitest';
import { Vector3 } from 'three';
import {
  anchorPoint,
  buildMesh,
  newSolid,
  pickSolidAnchor,
  planeThrough,
  sectionArea,
  sectionPlane,
  sectionPoints,
  solidView,
  type SolidAnchor,
} from '../../src/solid';

it('строит плоскость по трём привязкам и пересчитывает её при изменении размеров тела', () => {
  const anchors: SolidAnchor[] = [
    { kind: 'vertex', index: 0 },
    { kind: 'vertex', index: 2 },
    { kind: 'vertex', index: 6 },
  ];
  const cube = { ...newSolid(), anchors, section: true };
  const mesh = buildMesh(cube),
    plane = sectionPlane(cube, mesh)!;
  expect(plane).toBeDefined();
  expect(sectionArea(sectionPoints(mesh, plane))).toBeCloseTo(9 * Math.sqrt(2));
  const larger = { ...cube, dimensions: [6, 6, 6] as [number, number, number] },
    largeMesh = buildMesh(larger);
  expect(sectionArea(sectionPoints(largeMesh, sectionPlane(larger, largeMesh)!))).toBeCloseTo(
    36 * Math.sqrt(2),
  );
  expect(sectionPlane({ ...cube, anchors: [] }, mesh)).toBeUndefined();
  expect(planeThrough([new Vector3(), new Vector3(1, 1, 1), new Vector3(2, 2, 2)])).toBeUndefined();
});
it('привязывает точку к ребру или грани с учётом перспективы', () => {
  const body = newSolid(),
    mesh = buildMesh(body),
    w = 600,
    h = 460,
    view = solidView(body, mesh, w, h);
  const edge = mesh.edges.find(([a, b]) => view.visibleEdge(a, b))!,
    p = mesh.vertices[edge[0]].clone().lerp(mesh.vertices[edge[1]], 0.43);
  const picked = pickSolidAnchor(body, mesh, w, h, view.project(view.transform(p)), 0.001)!;
  expect(picked.kind).toBe('edge');
  expect(anchorPoint(mesh, picked)?.distanceTo(p)).toBeCloseTo(0, 7);
  const face = { ...body, perspective: 0, hidden: false },
    flat = solidView(face, mesh, w, h);
  const visible = flat.faces.find((f) => f.front)!;
  const centre = visible.face
    .reduce((sum, i) => sum.add(mesh.vertices[i]), new Vector3())
    .divideScalar(visible.face.length);
  const onFace = pickSolidAnchor(face, mesh, w, h, flat.project(flat.transform(centre)), 1)!;
  expect(onFace.kind).toBe('face');
  expect(anchorPoint(mesh, onFace)?.distanceTo(centre)).toBeCloseTo(0, 7);
});
