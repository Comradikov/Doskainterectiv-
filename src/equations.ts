import { expression } from './math';
import { schoolNotation } from './calculator-input';
import type { MathNode } from 'mathjs';

// A polynomial (a + bx + cx²) with a shared, positive denominator.
type Poly = { n: bigint[]; d: bigint };
const gcd = (a: bigint, b: bigint): bigint => (b === 0n ? (a < 0n ? -a : a) : gcd(b, a % b));
function poly(n: bigint[], d = 1n): Poly {
  if (!d) throw Error('Деление на ноль');
  while (n.length > 1 && n.at(-1) === 0n) n.pop();
  if (n.length > 3) throw Error('Поддерживаются степени x до второй');
  if ([...n, d].some((v) => v.toString().length > 150)) throw Error('Слишком большие коэффициенты');
  const factor = n.reduce((g, v) => gcd(g, v), d) * (d < 0n ? -1n : 1n);
  return { n: n.map((x) => x / factor), d: d / factor };
}
const plus = (a: Poly, b: Poly, sign: bigint) =>
  poly(
    Array.from(
      { length: Math.max(a.n.length, b.n.length) },
      (_, i) => (a.n[i] ?? 0n) * b.d + sign * (b.n[i] ?? 0n) * a.d,
    ),
    a.d * b.d,
  );
function times(a: Poly, b: Poly) {
  const n = Array<bigint>(a.n.length + b.n.length - 1).fill(0n);
  a.n.forEach((v, i) =>
    b.n.forEach((w, j) => {
      n[i + j] += v * w;
    }),
  );
  return poly(n, a.d * b.d);
}
function readNode(node: MathNode): Poly {
  const v = node as MathNode & {
    value: number;
    name: string;
    args: MathNode[];
    content: MathNode;
    op: string;
  };
  if (v.type === 'ParenthesisNode') return readNode(v.content);
  if (v.type === 'ConstantNode') {
    const text = String(v.value);
    if (!/^\d+(?:\.\d{1,10})?$/.test(text) || v.value > 1e8)
      throw Error('Введите целое число или дробь');
    return poly([BigInt(text.replace('.', ''))], 10n ** BigInt(text.split('.')[1]?.length ?? 0));
  }
  if (v.type === 'SymbolNode' && v.name === 'x') return poly([0n, 1n]);
  if (v.type !== 'OperatorNode') throw Error('Для проверки используйте уравнение с переменной x');
  const a = readNode(v.args[0]);
  if (v.args.length === 1 && (v.op === '-' || v.op === '+'))
    return poly(
      a.n.map((n) => (v.op === '-' ? -n : n)),
      a.d,
    );
  if (v.args.length !== 2) throw Error('Операция не поддерживается');
  const b = readNode(v.args[1]);
  switch (v.op) {
    case '+':
      return plus(a, b, 1n);
    case '-':
      return plus(a, b, -1n);
    case '*':
      return times(a, b);
    case '/':
      if (b.n.length === 1) return times(a, poly([b.d], b.n[0]));
      break;
    case '^':
      if (b.d === 1n && b.n.length === 1) {
        if (b.n[0] === 0n && !(a.n.length === 1 && a.n[0] === 0n)) return poly([1n]);
        if (b.n[0] === 1n) return a;
        if (b.n[0] === 2n) return times(a, a);
      }
      break;
  }
  throw Error('Для проверки используйте линейное или квадратное уравнение с постоянным знаменателем');
}
function rational(n: bigint, d: bigint) {
  const p = poly([n], d);
  return p.d === 1n ? String(p.n[0]) : '\\frac{' + p.n[0] + '}{' + p.d + '}';
}
function intSqrt(n: bigint) {
  let a = n,
    b = (n + 1n) / 2n;
  while (b < a) {
    a = b;
    b = (a + n / a) / 2n;
  }
  return a;
}
function equationSides(raw: string) {
  const parts = schoolNotation(raw).split('=');
  if (parts.length !== 2 || parts.some((s) => !s.trim()))
    throw Error('Введите две части уравнения со знаком равенства');
  const [left, right] = parts.map(expression);
  const options = { parenthesis: 'auto', implicit: 'hide' } as const;
  return { left, right, latex: left.toTex(options) + '=' + right.toTex(options) };
}
export const typesetEquation = (input: string) => equationSides(input).latex;
export function solveEquation(raw: string) {
  const { left, right, latex } = equationSides(raw);
  const p = plus(readNode(left), readNode(right), -1n),
    factor = p.n.reduce(gcd, 0n) || 1n,
    sign = p.n.at(-1)! < 0n ? -1n : 1n;
  const [c, b = 0n, a = 0n] = p.n.map((n) => (n / factor) * sign);
  if (!a && !b)
    return { latex, key: c ? 'empty' : 'all', answer: c ? '\\varnothing' : 'x\\in\\mathbb{R}' };
  if (!a) return { latex, key: 'one:' + rational(-c, b), answer: 'x=' + rational(-c, b) };
  const delta = b * b - 4n * a * c;
  if (delta < 0n) return { latex, key: 'empty', answer: '\\varnothing' };
  if (!delta) return { latex, key: 'one:' + rational(-b, 2n * a), answer: 'x=' + rational(-b, 2n * a) };
  const root = intSqrt(delta),
    answer =
      root * root === delta
        ? 'x\\in\\left\\{' +
          rational(-b - root, 2n * a) +
          ',\\,' +
          rational(-b + root, 2n * a) +
          '\\right\\}'
        : 'x=\\frac{' + -b + '\\pm\\sqrt{' + delta + '}}{' + 2n * a + '}';
  return { latex, key: ['two', a, b, c].join(':'), answer };
}
export type Equation = { input: string; steps: string[]; answer: boolean };
export function equationLatex(eq: Equation) {
  const lines = [eq.input, ...eq.steps.filter((s) => s.trim())].map(typesetEquation);
  if (eq.answer) lines.push(solveEquation(eq.input).answer);
  return lines.length === 1 ? lines[0] : '\\begin{gathered}' + lines.join('\\\\') + '\\end{gathered}';
}
