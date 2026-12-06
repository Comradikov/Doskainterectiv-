import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Maximize2, Minimize2, Trash2 } from 'lucide-react';
import { convertAsciiMathToLatex, MathfieldElement } from 'mathlive';
import type { BoardItem } from './types';
import { Dialog, Form, focusDialogEntry } from './dialog';
import { EquationEditor } from './equation-editor';
import {
  calculationLine,
  prepareCalculation,
  schoolNotation,
  type MathResult,
  type PadKey,
} from './calculator-input';
import { MathPad, useTextPad } from './math-pad';
import { MathReadout, useCalculation } from './calculator-result';

type Mode = 'calc' | 'equation' | 'formula';
const names: Record<Mode, string> = {
  calc: 'Вычисления',
  equation: 'Уравнения',
  formula: 'Формулы',
};

function Results({ result }: { result: MathResult }) {
  return (
    <div className="calc-answer" aria-live="polite">
      {result.exact && (
        <div>
          <small>{result.formal ? 'Символьная форма' : 'Точно'}</small>
          <MathReadout label="Точный результат" latex={result.exact} />
        </div>
      )}
      {result.approx && (
        <div>
          <small>Приближённо</small>
          <MathReadout label="Приближённый результат" latex={result.approx} />
        </div>
      )}
    </div>
  );
}

function VisualInput({
  value,
  change,
  readOnly,
  field,
}: {
  value: string;
  change: (v: string) => void;
  readOnly: boolean;
  field: React.RefObject<MathfieldElement | null>;
}) {
  const host = useRef<HTMLDivElement>(null),
    latest = useRef(change);
  latest.current = change;
  useLayoutEffect(() => {
    const el = new MathfieldElement();
    el.mathVirtualKeyboardPolicy = 'manual';
    el.readOnly = readOnly;
    el.setAttribute('aria-label', 'Визуальная формула');
    el.setAttribute('placeholder', '\\text{Введите формулу}');
    el.dataset.dialogEntry = 'formula';
    const update = () => latest.current(el.value);
    el.addEventListener('input', update);
    host.current?.append(el);
    field.current = el;
    return () => {
      el.removeEventListener('input', update);
      el.remove();
      field.current = null;
    };
  }, [readOnly, field]);
  useLayoutEffect(() => {
    if (field.current && field.current.value !== value)
      field.current.setValue(value, { silenceNotifications: true });
  }, [value, field]);
  return (
    <div
      ref={host}
      className="math-field-wrap"
      onPointerDownCapture={() => {
        if (!readOnly && field.current && document.activeElement !== field.current) {
          HTMLElement.prototype.focus.call(field.current, {
            preventScroll: true,
          });
        }
      }}
    />
  );
}

export function Calculator({
  item,
  creating,
  readOnly,
  save,
  close,
}: {
  item: BoardItem;
  creating: boolean;
  readOnly: boolean;
  save: (v: BoardItem) => Promise<void>;
  close: () => void;
}) {
  const initial: Mode = item.data?.equation ? 'equation' : item.data?.calculator ? 'calc' : 'formula';
  const [mode, setMode] = useState<Mode>(initial),
    [full, setFull] = useState(false);
  const [input, setInput] = useState(item.data?.calculator?.input ?? '');
  const [eq, setEq] = useState(item.data?.equation ?? { input: '', steps: [], answer: false });
  const [latex, setLatex] = useState(
    item.data?.formulaInput ?? (initial === 'formula' ? (item.text ?? '') : ''),
  );
  const [withResult, setWithResult] = useState(Boolean(item.data?.formulaInput));
  const [approximate, setApproximate] = useState(item.data?.calculator?.approximate ?? false);
  const [showPad, setShowPad] = useState(true);
  const mathField = useRef<MathfieldElement | null>(null);
  const { field, insert } = useTextPad();
  const prepared = useMemo<{
    latex: string;
    compute: string;
    error?: string;
  }>(() => {
    if (mode !== 'calc') return { latex: '', compute: '' };
    try {
      return prepareCalculation(input);
    } catch (e) {
      return { latex: '', compute: '', error: (e as Error).message };
    }
  }, [input, mode]);
  const current =
    mode === 'calc'
      ? prepared.compute
      : mode === 'formula' && !latex.includes('\\placeholder')
        ? latex
        : '';
  const evaluation = useCalculation(current);
  const result = evaluation.result;
  const accuracy = !!result?.approx && (!result.exact || approximate);
  const title = mode === 'formula' ? 'Формула' : mode === 'equation' ? 'Уравнение' : 'Калькулятор';

  const openAsFormula = (source: string) => {
    const text = source.trim();
    setLatex(text.includes('\\') ? text : convertAsciiMathToLatex(schoolNotation(text)));
    setMode('formula');
  };
  const switchMode = (next: Mode) => {
    if (next === 'formula' && !latex.trim()) {
      openAsFormula(mode === 'calc' ? input : eq.input);
      return;
    }
    if (next === 'equation' && mode === 'calc' && !eq.input && input.includes('='))
      setEq({ ...eq, input });
    setMode(next);
  };
  const visualKey = (k: PadKey) => {
    const el = mathField.current;
    if (!el || readOnly) return;
    HTMLElement.prototype.focus.call(el, { preventScroll: true });
    if (k.action) {
      const commands = {
        back: 'deleteBackward',
        left: 'moveToPreviousChar',
        right: 'moveToNextChar',
        clear: 'deleteAll',
      } as const;
      el.executeCommand(commands[k.action]);
    } else {
      const mapped: Record<string, string> = {
        '÷': '\\div',
        '×': '\\times',
        '−': '-',
        π: '\\pi',
        '(': '(',
        ')': ')',
      };
      el.insert(k.latex ?? mapped[k.label] ?? k.label, {
        selectionMode: 'placeholder',
        focus: true,
      });
    }
    setLatex(el.value);
  };
  const commit = async () => {
    if (readOnly) {
      close();
      return;
    }
    let text: string;
    const { equation: _eq, calculator: _calc, formulaInput: _formula, ...data } = item.data ?? {};
    if (mode === 'calc') {
      if (!result)
        throw Error(prepared.error || evaluation.error || 'Введите выражение и дождитесь ответа');
      text = calculationLine(prepared.latex, result, accuracy);
      await save({
        ...item,
        text,
        data: { ...data, calculator: { input, approximate: accuracy } },
      });
    } else {
      text = latex.trim();
      if (!text) throw Error('Введите формулу');
      if (text.includes('\\placeholder')) throw Error('Заполните поля шаблона');
      if (withResult) {
        if (!result) throw Error(evaluation.error || 'Дождитесь результата вычисления');
        text = calculationLine(text, result, !result.exact);
      }
      if (text.length > 6000) throw Error('Формула слишком длинная для доски');
      await save({
        ...item,
        text,
        data: withResult ? { ...data, formulaInput: latex } : data,
      });
    }
  };
  return (
    <Dialog title={title} close={close} full={full} focusEntry={readOnly ? undefined : mode}>
      <div className="calc-top">
        {creating && !readOnly && (
          <div className="calc-tabs" role="group" aria-label="Режим калькулятора">
            {(Object.keys(names) as Mode[]).map((m) => (
              <button
                key={m}
                aria-pressed={m === mode}
                onClick={(e) => {
                  if (m === mode) focusDialogEntry(e.currentTarget.closest('dialog'), mode);
                  else switchMode(m);
                }}
              >
                {names[m]}
              </button>
            ))}
          </div>
        )}
        <button
          type="button"
          className="icon-button"
          aria-label={full ? 'Свернуть' : 'На весь экран'}
          onClick={() => setFull(!full)}
        >
          {full ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
        </button>
      </div>
      {mode === 'equation' ? (
        <EquationEditor
          eq={eq}
          set={setEq}
          item={item}
          readOnly={readOnly}
          save={async (v) => {
            const { calculator: _c, formulaInput: _f, ...data } = v.data ?? {};
            await save({ ...v, data });
          }}
          close={close}
        />
      ) : (
        <Form
          label={readOnly ? 'Закрыть' : 'Сохранить на доске'}
          cancel={readOnly ? undefined : close}
          action={commit}
          disabled={
            !readOnly &&
            (mode === 'calc'
              ? !result
              : !latex.trim() || latex.includes('\\placeholder') || (withResult && !result))
          }
        >
          {mode === 'calc' ? (
            <>
              <label className="calc-entry">
                Выражение
                <span className="calc-input">
                  <input
                    ref={field}
                    aria-label="Выражение"
                    data-dialog-entry="calc"
                    readOnly={readOnly}
                    autoComplete="off"
                    spellCheck={false}
                    inputMode={showPad ? 'none' : 'text'}
                    maxLength={500}
                    placeholder="Например, 1/3 + 1/6"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                  />
                  {!readOnly && input && (
                    <button
                      type="button"
                      className="icon-button"
                      aria-label="Очистить выражение"
                      onClick={() => {
                        setInput('');
                        field.current?.focus();
                      }}
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </span>
              </label>
              {prepared.latex && (
                <div className="calc-typeset">
                  <MathReadout label="Математическая запись" latex={prepared.latex} />
                </div>
              )}
            </>
          ) : (
            <>
              <VisualInput value={latex} change={setLatex} field={mathField} readOnly={readOnly} />
              <details
                className="calc-source"
                onToggle={(e) => {
                  const details = e.currentTarget;
                  if (details.open && details.querySelector('summary') === document.activeElement)
                    details.querySelector('textarea')?.focus({ preventScroll: true });
                }}
              >
                <summary>
                  <ChevronDown size={14} />
                  Исходный LaTeX
                </summary>
                <textarea
                  aria-label="LaTeX"
                  maxLength={6000}
                  readOnly={readOnly}
                  rows={2}
                  value={latex}
                  onChange={(e) => setLatex(e.target.value)}
                />
              </details>
            </>
          )}
          {result && <Results result={result} />}
          {creating && mode === 'calc' && input.includes('=') ? (
            <button
              type="button"
              className="button secondary small"
              onClick={() => openAsFormula(input)}
            >
              Открыть в редакторе формул
            </button>
          ) : (
            (prepared.error || (mode === 'calc' && evaluation.error)) && (
              <p className="calc-hint" role="alert">
                {prepared.error || evaluation.error}
              </p>
            )
          )}
          {mode === 'formula' && evaluation.error && (
            <p className="calc-hint">{evaluation.error} Формулу можно сохранить как запись.</p>
          )}
          {!result && current && !evaluation.error && (
            <p className="calc-hint" role="status">
              Вычисляем…
            </p>
          )}
          {!readOnly && (
            <>
              <MathPad
                key={mode}
                mode={mode}
                open={showPad}
                setOpen={setShowPad}
                onKey={(k) => (mode === 'calc' ? insert(field.current, k, setInput) : visualKey(k))}
              />
              {mode === 'formula' && latex.includes('\\placeholder') && (
                <button
                  type="button"
                  className="button secondary small"
                  onClick={() => {
                    if (mathField.current)
                      HTMLElement.prototype.focus.call(mathField.current, {
                        preventScroll: true,
                      });
                    mathField.current?.executeCommand('moveToNextPlaceholder');
                  }}
                >
                  Следующее поле шаблона
                </button>
              )}
              {mode === 'formula' && (result || withResult) && (
                <label className="check">
                  <input
                    type="checkbox"
                    checked={withResult}
                    onChange={(e) => setWithResult(e.target.checked)}
                  />
                  Добавить результат на доску
                </label>
              )}
              {mode === 'calc' && result?.exact && result.approx && (
                <label className="check">
                  <input
                    type="checkbox"
                    checked={approximate}
                    onChange={(e) => setApproximate(e.target.checked)}
                  />
                  На доску с приближённым ответом
                </label>
              )}
            </>
          )}
        </Form>
      )}
    </Dialog>
  );
}
