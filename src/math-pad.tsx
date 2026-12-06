import { useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Delete, Keyboard } from 'lucide-react';
import { editAt, type PadKey } from './calculator-input';

const back: PadKey = { label: '⌫', title: 'Стереть символ', action: 'back' };
const left: PadKey = { label: '←', title: 'Курсор влево', action: 'left' };
const right: PadKey = { label: '→', title: 'Курсор вправо', action: 'right' };
const square: PadKey = { label: 'x²', title: 'В квадрат', latex: '^{2}' };
const root: PadKey = {
  label: '√',
  title: 'Квадратный корень',
  wrap: ['√(', ')'],
  latex: '\\sqrt{#0}',
};
const frac: PadKey = { label: 'a/b', title: 'Дробь', latex: '\\frac{#0}{#?}' };
const key = (label: string): PadKey => ({ label });
const basic = (mode: Mode): PadKey[] => [
  ...['7', '8', '9', '÷'].map(key),
  mode === 'formula' ? frac : key('('),
  back,
  ...['4', '5', '6', '×'].map(key),
  mode === 'formula' ? root : key(')'),
  square,
  ...['1', '2', '3', '−'].map(key),
  key('x'),
  left,
  key('0'),
  {
    label: ',',
    title: 'Десятичный разделитель',
    text: mode === 'plot' ? '.' : ',',
    latex: '.',
  },
  key('+'),
  mode === 'equation' || mode === 'formula' ? key('=') : root,
  mode === 'equation' ? { label: 'xⁿ', title: 'Степень', text: '^' } : key('π'),
  right,
];
const funcs: PadKey[] = ['sin', 'cos', 'tg', 'ln', 'lg', 'abs'].map((f) => ({
  label: f,
  title: f === 'abs' ? 'Модуль' : f,
  wrap: [(f === 'tg' ? 'tan' : f === 'lg' ? 'log10' : f) + '(', ')'],
  latex:
    f === 'abs'
      ? '\\left|#0\\right|'
      : (f === 'tg' ? '\\tan' : f === 'lg' ? '\\log_{10}' : '\\' + f) + '\\left(#0\\right)',
}));
const templates: PadKey[] = [
  frac,
  root,
  { label: 'xⁿ', title: 'Степень', latex: '^{#?}' },
  { label: 'xₙ', title: 'Индекс', latex: '_{#?}' },
  { label: '∫', title: 'Интеграл', latex: '\\int_{#?}^{#?}#?' },
  { label: 'Σ', title: 'Сумма', latex: '\\sum_{#?}^{#?}#?' },
  { label: 'lim', title: 'Предел', latex: '\\lim_{#?\\to#?}#?' },
  { label: 'd/dx', title: 'Производная', latex: '\\frac{d}{dx}#?' },
  {
    label: '[▦]',
    title: 'Матрица',
    latex: '\\begin{pmatrix}#?&#?\\\\#?&#?\\end{pmatrix}',
  },
  {
    label: '{…',
    title: 'Система',
    latex: '\\begin{cases}#?\\\\#?\\end{cases}',
  },
  { label: '→v', title: 'Вектор', latex: '\\vec{#0}' },
  { label: '±', latex: '\\pm' },
  { label: '( )', title: 'Скобки', latex: '\\left(#0\\right)' },
];
type Mode = 'calc' | 'equation' | 'formula' | 'plot';
const layouts = {
  calc: ['Цифры', 'Функции', 'Знаки'],
  equation: ['Цифры'],
  formula: ['Цифры', 'Буквы', 'Шаблоны', 'Функции', 'Символы'],
  plot: ['Цифры', 'Функции', 'Знаки'],
} as const;
const extraKeys: Record<string, PadKey[]> = {
  Буквы: [...'abcdefghijklmnopqrstuvwxyz=+'.split('').map(key), back, right],
  Шаблоны: templates,
  Функции: [
    ...funcs,
    { label: '°', title: 'Градусы', latex: '^{\\circ}' },
    { label: '%', title: 'Процент', latex: '\\%' },
    key('π'),
    { label: 'xⁿ', title: 'Степень', text: '^', latex: '^{#?}' },
    key('e'),
    back,
    left,
    right,
  ],
  Символы: [
    ...['α', 'β', 'γ', 'θ', 'λ', 'μ', 'π', '∞', '≤', '≥', '≠', '∈', '∀', '∃'].map(key),
    left,
    right,
  ],
  Знаки: [...['x', 'y', 't', 'θ', 'a', 'b', 'c', '=', '≤', '≥', '<', '>'].map(key), back, left, right],
};
export function MathPad({
  mode,
  onKey,
  open,
  setOpen,
}: {
  mode: Mode;
  onKey: (key: PadKey) => void;
  open: boolean;
  setOpen: (v: boolean) => void;
}) {
  const [group, setGroup] = useState('Цифры');
  const groups = layouts[mode];
  const keys = extraKeys[group] ?? basic(mode);
  return (
    <div className="math-pad">
      <div className="pad-heading">
        <button type="button" className="pad-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Keyboard size={16} />
          Клавиатура
        </button>
        {open && groups.length > 1 && (
          <div className="pad-groups" onMouseDown={(e) => e.preventDefault()}>
            {groups.map((g) => (
              <button type="button" key={g} aria-pressed={g === group} onClick={() => setGroup(g)}>
                {g}
              </button>
            ))}
          </div>
        )}
      </div>
      {open && (
        <div className="pad-grid" role="group" aria-label="Математическая клавиатура">
          {keys.map((k) => (
            <button
              type="button"
              key={k.label}
              className={/^\d$/.test(k.label) ? 'digit' : k.action ? 'cursor' : 'operator'}
              aria-label={k.title ?? k.label}
              title={k.title}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onKey(k)}
            >
              {k.action === 'back' ? (
                <Delete size={18} />
              ) : k.action === 'left' ? (
                <ChevronLeft size={17} />
              ) : k.action === 'right' ? (
                <ChevronRight size={17} />
              ) : (
                k.label
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
export function useTextPad() {
  const field = useRef<HTMLInputElement | null>(null);
  const pending = useRef<{ target: HTMLInputElement; caret: number } | null>(null);
  const place = () => {
    const move = pending.current;
    if (move && move.target.isConnected) {
      move.target.focus({ preventScroll: true });
      move.target.setSelectionRange(move.caret, move.caret);
    }
    pending.current = null;
  };
  useLayoutEffect(place);
  const insert = (target: HTMLInputElement | null, k: PadKey, update: (s: string) => void) => {
    if (!target || target.readOnly) return;
    const { value, caret } = editAt(
      target.value,
      target.selectionStart ?? target.value.length,
      target.selectionEnd ?? target.value.length,
      k,
    );
    if (target.maxLength >= 0 && value.length > target.maxLength) return;
    pending.current = { target, caret };
    if (value === target.value) place();
    else update(value);
  };
  return { field, insert };
}
