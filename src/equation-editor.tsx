import { useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Form } from './dialog';
import { MathPad, useTextPad } from './math-pad';
import { MathReadout } from './calculator-result';
import { equationLatex, solveEquation, typesetEquation, type Equation } from './equations';
import type { BoardItem } from './types';
export function EquationEditor({
  eq,
  set,
  item,
  save,
  close,
  readOnly,
}: {
  eq: Equation;
  set: (v: Equation) => void;
  item: BoardItem;
  save: (v: BoardItem) => Promise<void>;
  close: () => void;
  readOnly: boolean;
}) {
  const [verdict, check] = useState(''),
    [showPad, setShowPad] = useState(true);
  const { field, insert } = useTextPad(),
    active = useRef(-1),
    rows = useRef<(HTMLInputElement | null)[]>([]);
  let result: ReturnType<typeof solveEquation> | undefined,
    display = '',
    error = '';
  if (eq.input.trim()) {
    try {
      display = typesetEquation(eq.input);
    } catch {
      error = 'Введите обе части уравнения и проверьте скобки.';
    }
    if (display)
      try {
        result = solveEquation(eq.input);
      } catch {
        error =
          'Можно сохранить запись. Автопоиск действительных корней поддерживает линейные и квадратные уравнения по x.';
      }
  }
  const patch = (d: Partial<Equation>) => {
    set({ ...eq, ...d });
    check('');
  };
  const row = (i: number, text: string) =>
    patch({ steps: eq.steps.map((s, j) => (i === j ? text : s)) });
  return (
    <>
      <Form
        cancel={readOnly ? undefined : close}
        disabled={!readOnly && !display}
        label={readOnly ? 'Закрыть' : 'Сохранить на доске'}
        action={async () => {
          if (readOnly) {
            close();
            return;
          }
          const compact = {
            ...eq,
            answer: eq.answer && !!result,
            steps: eq.steps.map((s) => s.trim()).filter(Boolean),
          };
          const text = equationLatex(compact);
          if (text.length > 6000)
            throw Error('Сократите запись или вынесите часть шагов в отдельный блок');
          await save({
            ...item,
            text,
            h: Math.max(65, (1 + compact.steps.length + Number(compact.answer)) * 56),
            data: { ...item.data, equation: compact },
          });
        }}
      >
        <label>
          Условие
          <input
            ref={field}
            placeholder="Например, 2x + 3 = 11"
            inputMode={showPad ? 'none' : 'text'}
            onFocus={() => (active.current = -1)}
            data-dialog-entry="equation"
            required
            readOnly={readOnly}
            maxLength={500}
            value={eq.input}
            onChange={(e) => patch({ input: e.target.value })}
          />
        </label>
        {display && (
          <div className="calc-answer">
            <div>
              <small>Уравнение</small>
              <MathReadout label="Запись уравнения" latex={display} />
            </div>
            <div>
              {result && (!readOnly || eq.answer) && (
                <>
                  <small>Действительные корни</small>
                  <MathReadout label="Корни уравнения" latex={result.answer} />
                </>
              )}
            </div>
          </div>
        )}
        {!result && error && <p className="calc-hint">{error}</p>}
        {eq.steps.map((s, i) => (
          <div key={i} className="equation-step">
            <label>
              Шаг {i + 1}
              <input
                ref={(el) => {
                  rows.current[i] = el;
                }}
                inputMode={showPad ? 'none' : 'text'}
                onFocus={() => (active.current = i)}
                maxLength={500}
                value={s}
                readOnly={readOnly}
                onChange={(e) => row(i, e.target.value)}
              />
            </label>
            {!readOnly && (
              <button
                type="button"
                className="icon-button"
                aria-label={'Удалить шаг ' + (i + 1)}
                onClick={() => {
                  active.current = -1;
                  patch({ steps: eq.steps.filter((_, j) => i !== j) });
                }}
              >
                <X size={15} />
              </button>
            )}
          </div>
        ))}
        {!readOnly && (
          <div className="folder-actions">
            <button
              className="button secondary small"
              type="button"
              disabled={eq.steps.length >= 16}
              onClick={() => {
                patch({ steps: [...eq.steps, ''] });
                requestAnimationFrame(() => rows.current[eq.steps.length]?.focus());
              }}
            >
              <Plus size={16} />
              Строка решения
            </button>
            {eq.steps.length > 0 && (
              <button
                className="button secondary small"
                type="button"
                onClick={() => {
                  try {
                    const lines = [eq.input, ...eq.steps].map(solveEquation);
                    const i = lines.findIndex((r, i) => i > 0 && r.key !== lines[i - 1].key);
                    check(
                      i < 0
                        ? 'Все переходы сохраняют множество действительных корней.'
                        : 'На шаге ' + i + ' изменилось множество корней.',
                    );
                  } catch (e) {
                    check((e as Error).message);
                  }
                }}
              >
                Проверить переходы
              </button>
            )}
          </div>
        )}
        {!readOnly && (
          <MathPad
            mode="equation"
            open={showPad}
            setOpen={setShowPad}
            onKey={(k) => {
              const i = active.current,
                target = i < 0 ? field.current : rows.current[i];
              insert(target, k, (v) => (i < 0 ? patch({ input: v }) : row(i, v)));
            }}
          />
        )}
        {verdict && <p role="status">{verdict}</p>}
        {!readOnly && result && (
          <label className="check">
            <input
              type="checkbox"
              checked={eq.answer}
              onChange={(e) => patch({ answer: e.target.checked })}
            />
            Показать ответ на доске
          </label>
        )}
      </Form>
    </>
  );
}
