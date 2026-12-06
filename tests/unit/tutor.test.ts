import { expect, test } from 'vitest';
import { solveEquation, equationLatex } from '../../src/equations';
import { geometryShapes, vectorDiagram, type Construction } from '../../src/geometry';
import { defaultPaper, snapPoint } from '../../src/paper';

test('сравнивает точные множества действительных корней и отвергает неподдерживаемые операции', () => {
  const same = (a: string, b: string) => expect(solveEquation(a).key).toBe(solveEquation(b).key);
  same('2x + 3 = 11', 'x = 4');
  same('(x-2)^2=0', 'x=2');
  same('x/3=0.5', '2x=3');
  same('x^2+1=0', '0=1');
  same('2(x+1)=2x+2', '0=0');
  same('2x²-4=0', 'x^2=2');
  expect(solveEquation('x^2=x').key).not.toBe(solveEquation('x=1').key);
  expect(solveEquation('x^2=9').answer).toContain('-3');
  expect(solveEquation('x^2=2').answer).toContain('sqrt');
  expect(() => solveEquation('x/x=1')).toThrow();
  expect(() => solveEquation('x/0=1')).toThrow();
  expect(equationLatex({ input: '2x=8', steps: ['x=4'], answer: true })).toContain('gathered');
});
test('перестраивает арифметику, угол и проекцию после перемещения конца вектора', () => {
  const model = vectorDiagram(),
    [origin, end, , u, v] = model.nodes;
  function result(kind: Construction, refs = [u.id, v.id]) {
    return geometryShapes({ ...model, nodes: [...model.nodes, { id: 'res', kind, refs }] }).at(-1)
      ?.shape;
  }
  expect(result('vectorSum')?.line).toEqual([
    [0, 0],
    [4, 3],
  ]);
  expect(result('vectorDiff')?.line?.[1]).toEqual([2, -1]);
  expect(result('vectorProjection')?.line?.[1]).toEqual([1, 2]);
  expect(result('vectorDot')?.measurement).toContain('5');
  expect(result('vectorAngle')?.measurement).toContain('45°');
  expect(result('vectorCopy', [u.id, end.id])?.line).toEqual([
    [3, 1],
    [6, 2],
  ]);
  end.point = [4, 2];
  expect(result('vectorSum')?.line?.[1]).toEqual([5, 4]);
  end.point = origin.point;
  expect(result('vectorAngle')).toBeUndefined();
  expect(result('vectorDot')?.measurement).toContain('= 0');
});
test('привязка учитывает смещение начала сетки и вид бумаги', () => {
  const paper = { ...defaultPaper(), origin: [5, 6] as [number, number], step: 20, snap: true };
  expect(snapPoint({ x: 23, y: 30 }, paper)).toEqual({ x: 25, y: 26 });
  expect(snapPoint({ x: 23, y: 30 }, { ...paper, background: 'lines' })).toEqual({ x: 23, y: 26 });
  expect(snapPoint({ x: 14, y: 24 }, { ...paper, background: 'isometric' }).x).toBe(15);
  expect(snapPoint({ x: 23, y: 30 }, { ...paper, snap: false })).toEqual({ x: 23, y: 30 });
});

import { editAt, prepareCalculation, calculationLine } from '../../src/calculator-input';
test('принимает школьную запись и вычисляет десятичные дроби как рациональные числа', () => {
  const school = prepareCalculation('1,5 × (√9 + 2)');
  expect(school.latex).toContain('\\sqrt{9}');
  expect(school.compute).toContain('\\frac{15}{10}');
  expect(prepareCalculation('sin((10+20)°)').compute).toContain('\\frac{\\pi}{180}');
  expect(prepareCalculation('15% от 800').compute).toContain('800');
  expect(prepareCalculation('tg(π/4)').latex).toContain('\\tan');
  expect(solveEquation('0,5х = 2').answer).toBe('x=4');
  expect(equationLatex({ input: 'sin(x)=0', steps: [], answer: false })).toContain('\\sin');
  expect(() => prepareCalculation('x=2')).toThrow();
  expect(() => prepareCalculation('round(3.5)')).toThrow();
  expect(calculationLine('2/3', { exact: 'q', approx: '0.667', formal: false }, true)).toBe(
    '2/3\\approx 0.667',
  );
});
test('клавиши вставляют символы в выделение и сохраняют позицию внутри корня', () => {
  const root = { label: '√', wrap: ['√(', ')'] as [string, string] };
  expect(editAt('2+9', 2, 3, root)).toEqual({ value: '2+√(9)', caret: 6 });
  expect(editAt('3', 0, 0, root)).toEqual({ value: '√()3', caret: 2 });
  expect(editAt('234', 1, 2, { label: '8' })).toEqual({ value: '284', caret: 2 });
  expect(editAt('2x', 2, 2, { label: 'x²' })).toEqual({ value: '2x²', caret: 3 });
  expect(editAt('234', 1, 3, { label: '⌫', action: 'back' })).toEqual({ value: '2', caret: 1 });
});
