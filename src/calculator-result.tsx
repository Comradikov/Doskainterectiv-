import { useEffect, useRef, useState } from 'react';
import { MathfieldElement } from 'mathlive';
import 'mathlive/fonts.css';
import type { MathResult } from './calculator-input';

MathfieldElement.fontsDirectory = null;
MathfieldElement.soundsDirectory = null;

export function MathReadout({ latex, label }: { latex: string; label: string }) {
  const host = useRef<HTMLSpanElement>(null);
  const field = useRef<MathfieldElement | null>(null);
  useEffect(() => {
    const el = new MathfieldElement();
    el.readOnly = true;
    el.tabIndex = -1;
    el.mathVirtualKeyboardPolicy = 'manual';
    el.setAttribute('aria-hidden', 'true');
    host.current?.append(el);
    field.current = el;
    return () => {
      el.remove();
      field.current = null;
    };
  }, []);
  useEffect(() => {
    if (field.current) field.current.setValue(latex, { silenceNotifications: true });
  }, [latex]);
  return (
    <span
      className="math-readout"
      role="math"
      aria-label={label}
      aria-description={latex}
      data-latex={latex}
      ref={host}
    />
  );
}
type Evaluation = { input: string; result?: MathResult; error?: string };
export function useCalculation(latex: string, manualRun = 0) {
  const [state, setState] = useState<Evaluation>({ input: '' });
  useEffect(() => {
    if (!latex) return;
    let active = true,
      worker: Worker | undefined,
      deadline = 0;
    const finish = (value: Evaluation) => {
      if (active) setState(value);
      worker?.terminate();
      window.clearTimeout(deadline);
    };
    const delay = window.setTimeout(() => {
      try {
        worker = new Worker(new URL('./formula.worker.ts', import.meta.url), { type: 'module' });
        worker.onmessage = (e) => finish({ input: latex, ...e.data });
        worker.onerror = () => finish({ input: latex, error: 'Не удалось запустить модуль вычислений' });
        deadline = window.setTimeout(
          () => finish({ input: latex, error: 'Вычисление заняло слишком много времени' }),
          4000,
        );
        worker.postMessage(latex);
      } catch {
        finish({ input: latex, error: 'Модуль вычислений недоступен в этом браузере' });
      }
    }, 220);
    return () => {
      active = false;
      clearTimeout(delay);
      clearTimeout(deadline);
      worker?.terminate();
    };
  }, [latex, manualRun]);
  return state.input === latex ? state : { input: latex };
}
