export const subjects = {
  algebra: {
    title: 'Алгебра',
    description: 'Функции, уравнения и математические выражения.',
    example: 'Квадратичная функция',
    tools: [
      {
        kind: 'calculator',
        title: 'Калькулятор',
        description: 'Вычисляйте выражения, решайте уравнения и записывайте формулы.',
      },
      {
        kind: 'plot',
        title: 'Графики функций',
        description: 'Постройте график и исследуйте его свойства.',
      },
      {
        kind: 'formula',
        title: 'Редактор формул',
        description: 'Введите выражение, матрицу или систему уравнений.',
      },
    ],
  },
  geometry: {
    title: 'Геометрия',
    description: 'Построения на плоскости и модели в пространстве.',
    example: 'Треугольник и его построения',
    tools: [
      {
        kind: 'geometry',
        title: 'Планиметрия',
        description: 'Стройте фигуры и перетаскивайте их вершины.',
      },
      { kind: 'solid', title: 'Стереометрия', description: 'Вращайте тела и исследуйте сечения.' },
    ],
  },
} as const;

export type Subject = keyof typeof subjects;
export type Discipline = Subject | 'other';
export type MathKind = (typeof subjects)[Subject]['tools'][number]['kind'];

export function isSubject(value: unknown): value is Subject {
  return value === 'algebra' || value === 'geometry';
}
export const subjectPath = (subject: Subject) => '/subjects/' + subject;
export const examplePath = (subject: Subject, tool?: MathKind) =>
  '/demo/' + subject + (tool ? '/' + tool : '');
