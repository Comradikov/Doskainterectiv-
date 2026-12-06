import type { ConstantNode, FunctionNode, MathNode, SymbolNode } from 'mathjs';
import { expression } from './math';

export type CalculatorEntry = { input: string; approximate: boolean };
export type MathResult = { exact: string; approx: string; formal: boolean };

export function schoolNotation(text: string) {
  return text
    .trim()
    .replace(/[хХ]/g, 'x')
    .replace(/(?<=\d),(?=\d)/g, '.')
    .replace(/:/g, '/')
    .replace(/√\s*([0-9]+(?:\.\d+)?|x)/g, 'sqrt($1)')
    .replace(/\btg\b/gi, 'tan')
    .replace(/\blg\b/gi, 'log10');
}

function rationalTex(node: MathNode) {
  if (node.type === 'SymbolNode' && (node as SymbolNode).name === 'deg')
    return '\\left(\\frac{\\pi}{180}\\right)';
  if (node.type !== 'ConstantNode') return;
  const value = (node as ConstantNode).value;
  if (typeof value !== 'number' || !Number.isFinite(value)) throw Error('Проверьте число');
  if (Number.isInteger(value)) return String(value);
  const [digits, exponent] = String(value).toLowerCase().split('e');
  const denominatorPower = (digits.split('.')[1]?.length ?? 0) - Number(exponent ?? 0);
  if (denominatorPower > 100) throw Error('Слишком малая величина для точного ввода');
  return '\\frac{' + digits.replace('.', '') + '}{' + '1' + '0'.repeat(denominatorPower) + '}';
}

const unaryFunctions = new Set([
  'sqrt',
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'abs',
  'log',
  'log10',
  'exp',
]);

export function prepareCalculation(raw: string) {
  if (!raw.trim()) return { latex: '', compute: '' };
  if (raw.includes('=')) throw Error('Для решения равенства выберите «Уравнения»');
  const input = schoolNotation(raw).replace(/%\s*от\s*/gi, '% × ');
  if (
    [...input.matchAll(/(?:\d+(?:\.\d*)?|\.\d+)[eE]([+-]?\d+)/g)].some(
      (match) => Math.abs(Number(match[1])) > 100,
    )
  )
    throw Error('Слишком большой показатель в записи числа');
  if (/(?:\d[.,]?){16}/.test(input)) throw Error('Введите число не длиннее 15 цифр');
  // A typed comma is the decimal separator. The calculator offers unary functions only.
  let node: MathNode;
  try {
    node = expression(input);
  } catch {
    throw Error('Проверьте числа, знаки действий и скобки');
  }
  node.traverse((n) => {
    if (
      n.type === 'FunctionNode' &&
      (!unaryFunctions.has((n as FunctionNode).fn.name) || (n as FunctionNode).args.length !== 1)
    )
      throw Error('Эта функция недоступна в калькуляторе');
    if (
      n.type === 'OperatorNode' &&
      !['+', '-', '*', '/', '^'].includes((n as MathNode & { op: string }).op)
    )
      throw Error('Выберите арифметическую операцию');
    if (
      !['ConstantNode', 'ParenthesisNode', 'OperatorNode', 'FunctionNode', 'SymbolNode'].includes(n.type)
    )
      throw Error('Введите арифметическое выражение');
    if (n.type === 'ConstantNode' && Math.abs(Number((n as ConstantNode).value)) >= 1e15)
      throw Error('Слишком большое число');
  });
  const options = { parenthesis: 'auto', implicit: 'hide' } as const;
  return { latex: node.toTex(options), compute: node.toTex({ ...options, handler: rationalTex }) };
}

export function calculationLine(latex: string, result: MathResult, approximate: boolean) {
  const approximateOnly = !result.exact || (approximate && !!result.approx);
  const value = approximateOnly ? result.approx : result.exact;
  if (!value) throw Error('Дождитесь результата вычисления');
  if (!approximateOnly && value === latex) return latex;
  return latex + (approximateOnly ? '\\approx ' : '=') + value;
}

export type PadKey = {
  label: string;
  title?: string;
  text?: string;
  wrap?: [string, string];
  action?: 'back' | 'left' | 'right' | 'clear';
  latex?: string;
};
export function editAt(value: string, start: number, end: number, key: PadKey) {
  let fragment = key.text ?? key.label;
  const selected = value.slice(start, end);
  if (key.action === 'clear') return { value: '', caret: 0 };
  if (key.action === 'left' || key.action === 'right')
    return {
      value,
      caret:
        key.action === 'left'
          ? end > start
            ? start
            : Math.max(0, start - 1)
          : end > start
            ? end
            : Math.min(value.length, end + 1),
    };
  if (key.action === 'back') {
    if (start === end) start = Math.max(0, start - 1);
    fragment = '';
  }
  let advance: number;
  if (key.wrap) {
    const [prefix, suffix] = key.wrap;
    fragment = prefix + selected + suffix;
    advance = selected ? fragment.length : prefix.length;
  } else {
    if (key.label === 'x²')
      fragment = selected
        ? '(' + selected + ')²'
        : /[\dx)²³]$/i.test(value.slice(0, start))
          ? '²'
          : 'x²';
    advance = fragment.length;
  }
  return { value: value.slice(0, start) + fragment + value.slice(end), caret: start + advance };
}
