import { describe, expect, it } from 'vitest';
import {
  calculatePlot,
  compile,
  exactDerivative,
  integral,
  newPlot,
  roots,
  type PlotItem,
} from '../../src/math';
import { geometryShapes, triangle } from '../../src/geometry';
import { buildMesh, newSolid, sectionArea, sectionPoints } from '../../src/solid';

const fx = (expression: string, color = '#6548db'): PlotItem => ({
  id: expression,
  mode: 'function',
  expression,
  color,
});
describe('графики и вычисления', () => {
  it('принимает привычную запись и LaTeX без выполнения кода', () => {
    expect(compile('2x + x²')(3)).toBe(15);
    expect(compile('\\frac{x^2}{2} + \\sqrt{4}')(4)).toBe(10);
    expect(compile('x < 0 ? -x : x')(-3)).toBe(3);
    expect(() => compile('x = 3')).toThrow();
    expect(() => compile('x.constructor')).toThrow();
    expect(() => compile('import(1)')).toThrow();
  });
  it('вычисляет пересечения, нули, экстремумы и площадь', () => {
    const model = newPlot();
    model.items = [fx('a*x^2+b*x+c'), fx('x - 1')];
    model.integral = [0, 2];
    const result = calculatePlot(model);
    expect(result.zeros.some(([x]) => Math.abs(x - 3) < 1e-5)).toBe(true);
    expect(result.extrema[0]).toEqual([expect.closeTo(1, 5), expect.closeTo(-4, 5)]);
    expect(result.intersections.map(([x]) => x)).toEqual([
      expect.closeTo((3 - Math.sqrt(17)) / 2, 5),
      expect.closeTo((3 + Math.sqrt(17)) / 2, 5),
    ]);
    expect(result.area).toBeCloseTo(-22 / 3);
    expect(result.series[0].shaded?.[0].length).toBeGreaterThan(4);
    model.params.a = 2;
    expect(calculatePlot(model).area).toBeCloseTo(-14 / 3);
    expect(exactDerivative('x^3')).toMatch(/3 \* x \^ 2/);
  });
  it('различает касательный корень и асимптоту, строит параметрическую и неявную кривые', () => {
    expect(roots(compile('(x-.135)^2'), -1, 1)[0]).toBeCloseTo(0.135, 4);
    expect(roots(compile('1/(x-.135)'), -1, 1)).toEqual([]);
    expect(integral(compile('x²'), 0, 3)).toBeCloseTo(9);
    const result = calculatePlot({
      ...newPlot(),
      items: [
        { id: 'curve', mode: 'parametric', expression: '2cos(t)', second: '2sin(t)', color: '#6548db' },
        { id: 'disk', mode: 'implicit', expression: 'x²+y²<=4', color: '#13a189' },
        { id: 'polar', mode: 'polar', expression: '2cos(3θ)', color: '#d15074' },
      ],
    });
    expect(result.errors).toEqual([]);
    expect(result.series[0].paths[0][0]).toEqual([2, 0]);
    expect(result.series[1].paths.length).toBeGreaterThan(30);
    expect(result.series[1].shaded!.length).toBeGreaterThan(30);
    expect(result.series[2].paths[0][0]).toEqual([2, 0]);
  });
});
describe('динамическая планиметрия', () => {
  it('пересчитывает три медианы, три высоты и окружность при переносе вершины', () => {
    const model = triangle();
    const before = geometryShapes(model);
    expect(before.filter((n) => n.node.kind === 'median' && n.shape?.line)).toHaveLength(3);
    expect(before.filter((n) => n.node.kind === 'altitude' && n.shape?.right)).toHaveLength(3);
    model.nodes[0].point = [-2.5, -0.8];
    const after = geometryShapes(model);
    expect(after.find((n) => n.node.kind === 'median')?.shape).not.toEqual(
      before.find((n) => n.node.kind === 'median')?.shape,
    );
    expect(after.find((n) => n.node.kind === 'altitude')?.shape).not.toEqual(
      before.find((n) => n.node.kind === 'altitude')?.shape,
    );
    const circle = after.find((n) => n.node.kind === 'circumcircle')!.shape!.circle!;
    for (const pt of model.nodes.slice(0, 3).map((n) => n.point!))
      expect(Math.hypot(pt[0] - circle.center[0], pt[1] - circle.center[1])).toBeCloseTo(
        circle.radius,
        9,
      );
  });
});
describe('стереометрия', () => {
  it('строит произвольное сечение куба и вычисляет объём', () => {
    const mesh = buildMesh(newSolid());
    expect(mesh.volume).toBe(27);
    expect(mesh.area).toBe(54);
    const axis = sectionPoints(mesh, [0, 0, 1, 1]);
    expect(axis).toHaveLength(4);
    expect(sectionArea(axis)).toBeCloseTo(9);
    const diagonal = sectionPoints(mesh, [1, 1, 1, 0]);
    expect(diagonal).toHaveLength(6);
    expect(sectionArea(diagonal)).toBeCloseTo((27 * Math.sqrt(3)) / 4);
    for (const p of diagonal) expect(p.x + p.y + p.z).toBeCloseTo(0);
    expect(sectionPoints(mesh, [0, 0, 1, 20])).toEqual([]);
  });
  it('семплирует высоту поверхности по функции двух переменных', () => {
    const mesh = buildMesh({
      ...newSolid(),
      kind: 'surface',
      expression: 'x^2-y^2',
      domain: [-2, 2, -2, 2],
    });
    expect(mesh.error).toBeUndefined();
    expect(mesh.faces.length).toBe(576);
    for (const point of mesh.vertices) expect(point.z).toBeCloseTo(point.x ** 2 - point.y ** 2, 10);
  });
});

it('вычисляет кусочную функцию и решения системы неявных уравнений', () => {
  const model = newPlot();
  model.items = [
    { ...fx('x², x < 0\nx+1 при x ≥ 0'), mode: 'piecewise' },
    { ...fx('x²+y²=4'), mode: 'implicit' },
    { ...fx('y=x'), mode: 'implicit' },
  ];
  const result = calculatePlot(model);
  expect(result.errors).toEqual([]);
  expect(result.series[0].paths[0].some(([x, y]) => x > 0 && Math.abs(y - x - 1) < 1e-6)).toBe(true);
  const a = Math.sqrt(2);
  expect(result.intersections.some(([x, y]) => Math.abs(x - a) + Math.abs(y - a) < 1e-5)).toBe(true);
  expect(result.intersections.some(([x, y]) => Math.abs(x + a) + Math.abs(y + a) < 1e-5)).toBe(true);
  expect(compile('ax²+bx+c', { a: 1, b: -2, c: -3 })(3)).toBe(0);
});
