import { newUUID } from './uuid';
import type { Assignment, Board, BoardItem, Material } from './types';
import { newPlot } from './math';
import { triangle } from './geometry';

const model = newPlot();
model.xMin = -5;
model.xMax = 7;
model.yMin = -6;
model.yMax = 9;
const pages = ['33988f0c-db41-4770-9e37-3c47b529a3b7', '9dec88fc-d4ee-4af6-a70b-c338dd23cefd'];
export const geometryDemoPage = pages[1];
const common = { page: 'main', x: 0, y: 0, w: 0, h: 0 };
const item = (
  kind: BoardItem['kind'],
  x: number,
  y: number,
  w: number,
  h: number,
  rest: Partial<BoardItem> = {},
): BoardItem => ({ ...common, x, y, w, h, kind, ...rest });
const sample: BoardItem[] = [
  item('page', 0, 0, 0, 0, { text: 'Парабола', page: 'main', data: { background: 'dots' }, order: 0 }),
  item('page', 0, 0, 0, 0, { text: 'Практика', page: pages[0], data: { background: 'dots' }, order: 1 }),
  item('page', 0, 0, 0, 0, {
    text: 'Построения',
    page: pages[1],
    data: { background: 'dots' },
    order: 2,
  }),
  item('text', 60, 65, 690, 43, {
    text: 'Квадратичная функция',
    color: '#25304a',
    data: { fontSize: 33, role: 'heading' },
  }),
  item('text', 62, 119, 700, 36, {
    text: 'Исследуем, как коэффициенты меняют форму и положение параболы.',
    color: '#66728b',
    data: { fontSize: 15 },
  }),
  item('plot', 60, 180, 473, 316, { text: 'Парабола на координатной плоскости', data: { plot: model } }),
  item('note', 557, 180, 224, 150, {
    text: 'Что произойдёт с параболой, если a станет отрицательным?',
    fill: '#fff2c9',
  }),
  item('text', 560, 373, 210, 32, {
    text: 'Нули функции',
    color: '#394565',
    data: { fontSize: 15, role: 'heading' },
  }),
  item('formula', 562, 410, 205, 38, { text: 'x_1=-1,\\quad x_2=3' }),
  item('arrow', 474, 429, 72, 28, { color: '#8066df', weight: 2, data: { reverse: false } }),
  item('formula', 65, 539, 390, 42, { text: 'y=ax^2+bx+c,\\qquad a\\ne 0' }),
  item('text', 62, 600, 455, 30, {
    text: 'Дважды нажмите на график, чтобы изменить коэффициенты.',
    color: '#69778f',
    data: { fontSize: 13 },
  }),
  item('text', 60, 74, 700, 68, {
    text: 'Практика',
    color: '#25304a',
    page: pages[0],
    data: { fontSize: 32, role: 'heading' },
  }),
  item('note', 60, 165, 310, 172, {
    text: 'Постройте графики y = x² − 4 и y = x + 2. Найдите координаты их пересечений.',
    page: pages[0],
  }),
  item('geometry', 60, 85, 535, 420, {
    text: 'Треугольник и зависимые построения',
    page: pages[1],
    data: { geometry: triangle() },
  }),
];
export const demoBoard: Board = {
  id: 'demo',
  name: 'Доска урока',
  course_id: 'demo',
  course_name: 'Алгебра · 8 класс',
  lesson_id: 'demo',
  lesson_name: 'Квадратичная функция',
  discipline: 'algebra',
  permission: 'manage',
  revision: 0,
  objects: sample.map((value, i) => ({
    id:
      i === 1
        ? pages[0]
        : i === 2
          ? pages[1]
          : i === 0
            ? '39ea740f-ee1f-477d-83be-e412a6ae7eba'
            : newUUID(),
    version: 1,
    value,
  })),
};
export const demoMaterials: Material[] = [
  {
    id: 'sample-pdf',
    name: 'Квадратичная функция.pdf',
    category: 'К уроку',
    content_type: 'application/pdf',
    external_url: null,
    size: 18129,
    created_at: '2026-12-01',
  },
  {
    id: 'reference-link',
    name: 'Справочник по функциям',
    category: 'К уроку',
    content_type: '',
    external_url: 'https://mathworld.wolfram.com/QuadraticFunction.html',
    size: 0,
    created_at: '2026-12-01',
  },
];
export const demoAssignments: Assignment[] = [
  {
    id: 'demo-homework',
    name: 'Вершина параболы',
    body: 'Найдите вершины парабол y = x² − 6x + 5 и y = −2x² + 8x. Постройте графики и проверьте ответы.',
    due_date: null,
    submission: null,
  },
];
