import React, { useState } from 'react';
import {
  Bug,
  ChevronDown,
  ChevronUp,
  CircleDot,
  CornerDownRight,
  CornerUpRight,
  Layers,
  Play,
  Plus,
  RotateCcw,
  Square,
  StepForward,
  Trash2,
  X
} from 'lucide-react';
import type { TaskPublic } from '@shared/domain';
import { useDebugStore } from '../../store/useDebugStore';
import { cn } from '../../lib/cn';
import { Button } from '../ui/Button';

const REASON_LABEL: Record<string, string> = {
  'breakpoint-hit': 'точка останова',
  'end-stepping-range': 'шаг выполнен',
  'function-finished': 'выход из функции',
  'exited-normally': 'нормальное завершение',
  exited: 'программа завершена',
  'exited-signalled': 'аварийное завершение',
  'signal-received': 'получен сигнал'
};

export function DebugView({ lessonId, task }: { lessonId: string; task: TaskPublic }): React.JSX.Element {
  const sessionId = useDebugStore((s) => s.sessionId);
  const state = useDebugStore((s) => s.state);
  const starting = useDebugStore((s) => s.starting);
  const busy = useDebugStore((s) => s.busy);
  const error = useDebugStore((s) => s.error);
  const compileFailure = useDebugStore((s) => s.compileFailure);
  const watchExpressions = useDebugStore((s) => s.watchExpressions);
  const prevVariables = useDebugStore((s) => s.prevVariables);
  const startDebug = useDebugStore((s) => s.startDebug);
  const sendAction = useDebugStore((s) => s.sendAction);
  const selectFrame = useDebugStore((s) => s.selectFrame);
  const addWatch = useDebugStore((s) => s.addWatch);
  const removeWatch = useDebugStore((s) => s.removeWatch);
  const stopDebug = useDebugStore((s) => s.stopDebug);

  const [watchInput, setWatchInput] = useState('');

  const paused = Boolean(sessionId && state?.status === 'paused');
  const exited = Boolean(sessionId && state?.status === 'exited');
  const current = state?.current;
  const frames = state?.frames ?? [];
  const variables = state?.variables ?? [];
  const selectedFrame = state?.selectedFrame ?? 0;
  const selectedFrameInfo = frames.find((frame) => frame.level === selectedFrame);

  const submitWatch = (): void => {
    const value = watchInput.trim();
    if (!value) return;
    void addWatch(value);
    setWatchInput('');
  };

  // Нет активной сессии — показываем пояснение и последнюю ошибку (если была).
  if (!sessionId || !state) {
    return (
      <div className="space-y-3" data-testid="debug-view">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="primary"
            data-testid="debug-start-hint"
            loading={starting}
            onClick={() => void startDebug(lessonId, task)}
          >
            {!starting && <Bug size={14} />} Запустить отладку
          </Button>
          <span className="text-xs text-muted">
            Поставьте точку останова кликом по полю слева от номера строки (или F9), затем запустите отладку.
          </span>
        </div>
        {error && (
          <div
            className="rounded-xl border border-danger/40 bg-danger/10 p-3 text-xs text-danger"
            data-testid="debug-error"
          >
            <div className="font-semibold">{error}</div>
            {compileFailure && (
              <pre className="mt-2 max-h-28 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-danger/90">
                {compileFailure.raw.trim() || compileFailure.message}
              </pre>
            )}
          </div>
        )}
        {!error && (
          <div className="text-xs text-muted">
            Отладчик остановит программу на точках останова и покажет переменные, стек вызовов и вывод программы.
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-2" data-testid="debug-view">
      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          size="sm"
          variant="primary"
          data-testid="debug-continue"
          disabled={!paused || busy}
          onClick={() => void sendAction('continue')}
          title="Продолжить до следующей точки останова"
        >
          <Play size={13} /> Продолжить
        </Button>
        <Button
          size="sm"
          variant="secondary"
          data-testid="debug-next"
          disabled={!paused || busy}
          onClick={() => void sendAction('next')}
          title="Шаг через (Step Over)"
        >
          <StepForward size={14} /> Шаг через
        </Button>
        <Button
          size="sm"
          variant="secondary"
          data-testid="debug-step"
          disabled={!paused || busy}
          onClick={() => void sendAction('step')}
          title="Шаг внутрь (Step Into)"
        >
          <CornerDownRight size={14} /> Шаг внутрь
        </Button>
        <Button
          size="sm"
          variant="secondary"
          data-testid="debug-finish"
          disabled={!paused || busy}
          onClick={() => void sendAction('finish')}
          title="Шаг из функции (Step Out)"
        >
          <CornerUpRight size={14} /> Шаг из
        </Button>
        <Button
          size="sm"
          variant="ghost"
          data-testid="debug-restart"
          disabled={busy}
          onClick={() => void sendAction('restart')}
          title="Перезапустить программу"
        >
          <RotateCcw size={14} /> Заново
        </Button>
        <Button
          size="sm"
          variant="danger"
          data-testid="debug-stop"
          disabled={busy}
          onClick={() => void stopDebug()}
          title="Завершить отладочную сессию"
        >
          <Square size={13} /> Стоп
        </Button>

        <span
          className="ml-auto inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium ring-1"
          data-testid="debug-status"
          data-status={state.status}
          data-reason={state.reason ?? ''}
        >
          {starting || busy ? (
            <span className="text-muted">Выполняется…</span>
          ) : exited ? (
            <>
              <Square size={11} className="text-muted" />
              <span className="bg-surface-2 text-muted ring-border">
                Завершено · код возврата {state.exitCode ?? '—'}
              </span>
            </>
          ) : (
            <>
              <CircleDot size={12} className="text-warning" />
              <span className="text-warning">
                {current?.file ?? '?'}:{current?.line ?? '?'} · {current?.func ?? '?'}
                {state.reason ? ` · ${REASON_LABEL[state.reason] ?? state.reason}` : ''}
              </span>
            </>
          )}
        </span>
      </div>

      {(error || compileFailure) && (
        <div className="rounded-xl border border-danger/40 bg-danger/10 p-2.5 text-xs text-danger" data-testid="debug-error">
          <div className="font-semibold">{error ?? compileFailure?.message}</div>
          {compileFailure && (
            <pre className="mt-1 max-h-20 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-danger/90">
              {compileFailure.raw.trim()}
            </pre>
          )}
        </div>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 md:grid-cols-[1.15fr_0.85fr_1fr]">
        {/* Переменные и Watch */}
        <div className="flex min-h-0 flex-col gap-2 overflow-y-auto pr-1">
          <div className="rounded-xl border border-border bg-surface p-2.5">
            <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">
              <Layers size={12} className="text-accent" /> Переменные
              {selectedFrameInfo && (
                <span className="font-normal normal-case text-muted">· кадр {selectedFrameInfo.func}</span>
              )}
            </div>
            {variables.length === 0 ? (
              <div className="text-[11px] text-muted">Нет локальных переменных</div>
            ) : (
              <ul className="space-y-0.5 font-mono text-[11px]" data-testid="debug-variables">
                {variables.map((variable) => {
                  const changed =
                    prevVariables[variable.name] !== undefined &&
                    prevVariables[variable.name] !== variable.value;
                  return (
                    <li
                      key={variable.name}
                      data-testid={`debug-var-${variable.name}`}
                      data-changed={changed ? 'true' : 'false'}
                      data-value={variable.value}
                      className={cn(
                        'flex items-baseline justify-between gap-2 rounded px-1.5 py-0.5',
                        changed && 'bg-warning/10'
                      )}
                    >
                      <span className="text-fg/85">
                        {variable.name}
                        {variable.type && <span className="text-muted">: {variable.type}</span>}
                      </span>
                      <span className={cn('font-semibold', changed ? 'text-warning' : 'text-accent-2')}>
                        {variable.value}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="rounded-xl border border-border bg-surface p-2.5">
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">Watch</div>
            <div className="mb-1.5 flex gap-1.5">
              <input
                data-testid="debug-watch-input"
                value={watchInput}
                onChange={(event) => setWatchInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') submitWatch();
                }}
                placeholder="выражение, например a + b"
                spellCheck={false}
                className="min-w-0 flex-1 rounded-lg border border-border bg-bg px-2 py-1 font-mono text-[11px] text-fg outline-none focus:border-accent/60"
              />
              <button
                type="button"
                data-testid="debug-watch-add"
                onClick={submitWatch}
                title="Добавить выражение в Watch"
                className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-border text-muted transition-colors hover:bg-surface-2 hover:text-fg"
              >
                <Plus size={13} />
              </button>
            </div>
            {watchExpressions.length === 0 ? (
              <div className="text-[11px] text-muted">Добавьте выражение — оно вычисляется на каждой остановке.</div>
            ) : (
              <ul className="space-y-0.5 font-mono text-[11px]">
                {watchExpressions.map((expression) => {
                  const evaluated = state.watch.find((item) => item.expression === expression);
                  return (
                    <li key={expression} className="flex items-baseline gap-2 rounded px-1.5 py-0.5">
                      <span className="min-w-0 flex-1 truncate text-fg/85">{expression}</span>
                      <span
                        className={cn(
                          'max-w-[45%] truncate font-semibold',
                          evaluated?.error ? 'text-danger' : 'text-accent-2'
                        )}
                        title={evaluated?.value}
                      >
                        {exited ? '—' : evaluated?.value ?? '…'}
                      </span>
                      <button
                        type="button"
                        onClick={() => void removeWatch(expression)}
                        aria-label={`Убрать ${expression} из Watch`}
                        className="text-muted hover:text-danger"
                      >
                        <X size={11} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {/* Стек вызовов */}
        <div className="flex min-h-0 flex-col overflow-y-auto rounded-xl border border-border bg-surface p-2.5">
          <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">
            <ChevronDown size={12} className="text-accent" /> Стек вызовов
            <span className="font-normal normal-case text-muted">({frames.length})</span>
          </div>
          {frames.length === 0 ? (
            <div className="text-[11px] text-muted">Стек пуст — программа не остановлена.</div>
          ) : (
            <ul className="space-y-1" data-testid="debug-callstack">
              {frames.map((frame) => (
                <li key={frame.level}>
                  <button
                    type="button"
                    data-testid={`debug-frame-${frame.level}`}
                    data-active={frame.level === selectedFrame ? 'true' : 'false'}
                    onClick={() => void selectFrame(frame.level)}
                    className={cn(
                      'flex w-full items-baseline gap-2 rounded-lg px-2 py-1 text-left font-mono text-[11px] transition-colors',
                      frame.level === selectedFrame
                        ? 'bg-accent/15 text-fg ring-1 ring-accent/40'
                        : 'text-muted hover:bg-surface-2 hover:text-fg'
                    )}
                  >
                    <span className="text-muted">#{frame.level}</span>
                    <span className="font-semibold">{frame.func}</span>
                    <span className="ml-auto truncate text-[10px] text-muted">
                      {frame.file ?? '?'}:{frame.line ?? '?'}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Вывод программы */}
        <div className="flex min-h-0 flex-col rounded-xl border border-border bg-surface p-2.5">
          <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">
            <ChevronUp size={12} className="text-accent" /> Вывод программы
          </div>
          <pre
            data-testid="debug-output"
            className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap rounded-lg bg-bg/60 p-2 font-mono text-[11px] text-fg/90"
          >
            {state.output.length > 0 ? state.output : '— (пусто)'}
          </pre>
          {exited && (
            <div className="mt-2 flex items-center gap-1.5 text-[11px] text-muted">
              <Trash2 size={11} /> Программа завершена. Можно нажать «Заново» или «Стоп».
            </div>
          )}
        </div>
      </div>
    </div>
  );
}