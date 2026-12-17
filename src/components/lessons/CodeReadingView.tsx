import React, { useState } from 'react';
import { CheckCircle2, Code2, Lightbulb, RotateCcw, XCircle } from 'lucide-react';
import type { TaskPublic } from '@shared/domain';
import { useCourseStore } from '../../store/useCourseStore';
import { TokenizedCode } from '../../lib/highlight';
import { cn } from '../../lib/cn';
import { Markdown } from '../../lib/markdown';
import { Button } from '../ui/Button';

interface CodeReadingViewProps {
  lessonId: string;
  task: TaskPublic;
}

interface ReadingResult {
  correct: boolean;
  correctAnswer: string;
  explanation: string;
}

/** Правая панель задачи Code Reading: фиксированный код и проверка ответа без запуска компилятора. */
export function CodeReadingView({ lessonId, task }: CodeReadingViewProps): React.JSX.Element {
  const progress = useCourseStore((s) => s.progress);
  const showToast = useCourseStore((s) => s.showToast);
  const [textAnswer, setTextAnswer] = useState('');
  const [selected, setSelected] = useState<number | null>(null);
  const [result, setResult] = useState<ReadingResult | null>(null);
  const [checking, setChecking] = useState(false);

  const passed = progress.lessons[lessonId]?.tasks[task.id]?.status === 'passed';
  const isUb = task.questionType === 'ub';
  const code = task.code ?? '';
  const lines = code.replace(/\n$/, '').split('\n');

  const canSubmit = isUb ? selected !== null : textAnswer.trim().length > 0;

  const check = async (): Promise<void> => {
    if (!canSubmit || checking) return;
    setChecking(true);
    try {
      const answer = isUb ? (selected as number) : textAnswer;
      const res = await window.api.code.checkReading({ lessonId, taskId: task.id, answer });
      setResult({ correct: res.correct, correctAnswer: res.correctAnswer, explanation: res.explanation });
      useCourseStore.setState({ progress: res.progress });
      if (res.correct) {
        showToast('Верный ответ! Задача зачтена.', 'success');
      } else {
        showToast('Неверно — прочитайте разбор и попробуйте ещё раз', 'info');
      }
    } catch (error) {
      showToast(`Не удалось проверить ответ: ${error instanceof Error ? error.message : String(error)}`, 'error');
    } finally {
      setChecking(false);
    }
  };

  const reset = (): void => {
    setResult(null);
    setTextAnswer('');
    setSelected(null);
  };

  const locked = Boolean(result?.correct);

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 overflow-y-auto px-5 py-4" data-testid="code-reading-view">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-accent/10 px-2.5 py-1 font-medium text-accent ring-1 ring-accent/30">
          <Code2 size={13} /> Code Reading · без запуска компилятора
        </span>
        <span>{isUb ? 'Найдите строку с неопределённым поведением' : 'Предскажите вывод программы'}</span>
      </div>

      <div className="overflow-hidden rounded-2xl border border-border bg-[#101722] shadow-lg shadow-black/10">
        <div className="flex items-center justify-between border-b border-white/5 bg-white/[0.03] px-4 py-2.5">
          <span className="flex items-center gap-2 text-xs font-medium text-slate-300">
            <Code2 size={14} className="text-sky-300" /> Фиксированная программа
          </span>
          <span className="rounded-full bg-white/5 px-2 py-0.5 text-[11px] text-slate-400">
            {lines.length} строк
          </span>
        </div>
        <div className="flex overflow-x-auto py-3 font-mono text-[13px] leading-6">
          <div
            className="select-none border-r border-white/5 px-3 text-right text-slate-600"
            aria-hidden="true"
          >
            {lines.map((_, index) => (
              <div key={index}>{index + 1}</div>
            ))}
          </div>
          <div className="min-w-0 flex-1 pl-3 pr-4">
            <TokenizedCode code={code} dense />
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-surface p-4">
        <div className="mb-3 text-sm font-semibold text-fg">
          {isUb ? 'Где в программе неопределённое поведение (UB)?' : 'Что выведет программа?'}
        </div>

        {isUb ? (
          <div className="space-y-1.5" role="radiogroup" aria-label="Варианты ответа">
            {(task.options ?? []).map((option, index) => {
              const chosen = selected === index;
              const isRight = Boolean(result) && result?.correctAnswer === option;
              return (
                <button
                  key={index}
                  type="button"
                  role="radio"
                  aria-checked={chosen}
                  data-testid={`reading-option-${index}`}
                  disabled={locked}
                  onClick={() => {
                    setSelected(index);
                    if (result && !result.correct) setResult(null);
                  }}
                  className={cn(
                    'flex w-full items-start gap-2.5 rounded-xl border px-3 py-2 text-left text-sm transition-colors disabled:cursor-default',
                    result
                      ? isRight
                        ? 'border-success/50 bg-success/10 text-fg'
                        : chosen
                          ? 'border-danger/50 bg-danger/10 text-fg'
                          : 'border-border bg-surface text-muted'
                      : chosen
                        ? 'border-accent/60 bg-accent/10 text-fg'
                        : 'border-border bg-surface text-muted hover:border-accent/30 hover:text-fg'
                  )}
                >
                  <span
                    className={cn(
                      'mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full border',
                      chosen || isRight ? 'border-current' : 'border-border'
                    )}
                  >
                    {chosen && <span className="h-2 w-2 rounded-full bg-current" />}
                  </span>
                  <span className="flex-1 leading-snug">{option}</span>
                  {result && isRight && <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-success" />}
                  {result && chosen && !isRight && <XCircle size={15} className="mt-0.5 shrink-0 text-danger" />}
                </button>
              );
            })}
          </div>
        ) : (
          <div>
            <label
              htmlFor="reading-answer-input"
              className="mb-1.5 block text-[11px] font-medium uppercase tracking-wider text-muted"
            >
              Ваш ответ (вывод программы)
            </label>
            <textarea
              id="reading-answer-input"
              data-testid="reading-answer-input"
              value={textAnswer}
              disabled={locked}
              spellCheck={false}
              onChange={(event) => {
                setTextAnswer(event.target.value);
                if (result && !result.correct) setResult(null);
              }}
              placeholder="Введите точный вывод программы…"
              className="min-h-[84px] w-full resize-y rounded-xl border border-border bg-bg px-3 py-2 font-mono text-sm text-fg outline-none transition-colors placeholder:text-muted/60 focus:border-accent/60 disabled:opacity-70"
            />
          </div>
        )}

        {result && (
          <div
            data-testid="reading-result"
            data-correct={result.correct ? 'true' : 'false'}
            className={cn(
              'mt-3 rounded-xl border p-3 text-xs',
              result.correct ? 'border-success/35 bg-success/5' : 'border-danger/35 bg-danger/5'
            )}
          >
            <div className="flex items-center gap-1.5 text-sm font-semibold text-fg">
              {result.correct ? (
                <CheckCircle2 size={16} className="text-success" />
              ) : (
                <XCircle size={16} className="text-danger" />
              )}
              {result.correct ? 'Верно!' : 'Неверно'}
            </div>
            {!result.correct && (
              <div className="mt-1.5 text-fg/85">
                Правильный ответ:{' '}
                <span className="whitespace-pre-wrap font-mono text-accent-2">{result.correctAnswer}</span>
              </div>
            )}
            <div className="mt-1.5 flex items-start gap-1.5 leading-relaxed text-fg/85">
              <Lightbulb size={13} className="mt-0.5 shrink-0 text-warning" />
              <Markdown text={result.explanation} className="min-w-0 flex-1 [&_p]:text-xs" />
            </div>
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {!locked && (
            <Button
              variant="primary"
              data-testid="reading-check"
              disabled={!canSubmit}
              loading={checking}
              onClick={() => void check()}
            >
              Проверить ответ
            </Button>
          )}
          {(result || passed) && (
            <Button variant="ghost" size="sm" data-testid="reading-reset" onClick={reset}>
              <RotateCcw size={14} /> {locked || passed ? 'Ответить заново' : 'Сбросить'}
            </Button>
          )}
          {passed && !result && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-success" data-testid="reading-already-passed">
              <CheckCircle2 size={14} /> Задача уже решена верно
            </span>
          )}
          {!isUb && !locked && (
            <span className="text-[11px] text-muted">
              Регистр и пробелы в конце строк не важны, но порядок строк — важен.
            </span>
          )}
        </div>
      </div>
    </div>
  );
}