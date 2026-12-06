import { ComputeEngine, type BoxedExpression } from '@cortex-js/compute-engine';

const safe = new Set([
  'Add',
  'Subtract',
  'Negate',
  'Multiply',
  'Divide',
  'Rational',
  'Power',
  'Square',
  'Sqrt',
  'Root',
  'Abs',
  'Sin',
  'Cos',
  'Tan',
  'Arcsin',
  'Arccos',
  'Arctan',
  'Log',
  'Ln',
  'Exp',
  'Tuple',
  'List',
  'Matrix',
  'Delimiter',
  'Symbol',
  'Integrate',
  'Limit',
  'D',
  'Derivative',
  'Sum',
  'Product',
  'Limits',
  'Function',
  'Block',
  'Determinant',
  'Factorial',
  'Equal',
  'Less',
  'Greater',
  'LessEqual',
  'GreaterEqual',
  'NotEqual',
  'And',
  'Or',
  'Not',
]);
const unsolved = new Set(['Integrate', 'Limit', 'D', 'Derivative', 'Sum', 'Product', 'Determinant']);
const ce = new ComputeEngine();

function boardLatex(text: string) {
  return text
    .replace(/\\exponentialE\b/g, '\\mathrm{e}')
    .replace(/\\imaginaryI\b/g, '\\mathrm{i}')
    .replace(/\\differentialD\b/g, '\\mathrm{d}');
}
function hasRoundedNumber(expr: BoxedExpression): boolean {
  const n = expr.numericValue;
  if (n != null) return typeof n === 'number' ? !Number.isSafeInteger(n) : !n.isExact;
  return expr.ops?.some(hasRoundedNumber) ?? false;
}
function calculate(latex: string) {
  if (latex.length > 1000) throw Error('Выражение слишком длинное для вычисления');
  const exp = ce.parse(latex);
  if (!exp.isValid) throw Error('Проверьте математическое выражение');
  let nodes = 0;
  const validate = (x: unknown, depth = 0): boolean => {
    if (++nodes > 160 || depth > 35) return false;
    if (typeof x === 'number')
      return Number.isFinite(x) && (Number.isSafeInteger(x) || Math.abs(x) < 1e6);
    if (typeof x === 'string') return x.length < 30;
    if (!Array.isArray(x) || x.length > 30 || !safe.has(String(x[0]))) return false;
    const [kind, a, b, c] = x;
    if (kind === 'Power' && typeof b === 'number' && Math.abs(b) > 1000) return false;
    if (kind === 'Factorial' && typeof a === 'number' && (a < 0 || a > 150)) return false;
    if (kind === 'Limits' && typeof b === 'number' && typeof c === 'number' && Math.abs(b - c) > 200)
      return false;
    return x.slice(1).every((child) => validate(child, depth + 1));
  };
  if (!validate(exp.json))
    throw Error(
      'В этом выражении доступно отображение. Для вычисления сократите выражение или используйте поддерживаемые операции.',
    );
  const exact = exp.simplify().evaluate(),
    approx = exp.N();
  if (exact.isNaN || exact.isFinite === false || approx.isNaN || approx.isFinite === false)
    throw Error('Выражение не определено. Проверьте деление на ноль и область определения.');
  const symbolic = exact.unknowns.length > 0 || unsolved.has(String(exact.operator));
  const rounded = hasRoundedNumber(exact);
  // Keep the original symbolic form when the engine rounded one of its coefficients.
  const exactText = boardLatex(
    rounded ? (symbolic ? latex : '') : exact.toLatex({ fractionalDigits: 'max' }),
  );
  const decimal =
    approx.unknowns.length || unsolved.has(String(approx.operator))
      ? ''
      : boardLatex(approx.toLatex({ fractionalDigits: 10 }));
  if (exactText.length > 2500 || decimal.length > 2500)
    throw Error('Результат слишком длинный для доски');
  return {
    exact: exactText,
    approx: decimal === exactText ? '' : decimal,
    formal: symbolic,
  };
}
self.onmessage = (event: MessageEvent<string>) => {
  try {
    self.postMessage({ result: calculate(event.data) });
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : 'Не удалось вычислить выражение' });
  }
};
