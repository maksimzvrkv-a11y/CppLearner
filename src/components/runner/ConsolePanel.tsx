import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BookOpen,
  Bug,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Hammer,
  Lightbulb,
  ListChecks,
  ScanSearch,
  SquareTerminal,
  TriangleAlert,
  XCircle
} from 'lucide-react';
import type {
  ClangTidyFinding,
  CompileResult,
  Diagnostic,
  RunResult,
  RunTestsResult,
  TaskPublic,
  TestCaseResult,
  VisibleTestCase
} from '@shared/domain';
import { useRunnerStore, type ConsoleTab } from '../../store/useRunnerStore';
import { useCourseStore } from '../../store/useCourseStore';
import { useDebugStore } from '../../store/useDebugStore';
import { useToolsStore } from '../../store/useToolsStore';
import { DebugView } from '../debugger/DebugView';
import { cn } from '../../lib/cn';
import { baseName, formatMemory, formatMs } from '../../lib/format';
import { springSnappy } from '../../animations/variants';

const TABS: { id: ConsoleTab; label: string; icon: React.ComponentType<{ size?: string | number }> }[] = [
  { id: 'output', label: 'Результат', icon: SquareTerminal },
  { id: 'compiler', label: 'Компилятор', icon: Hammer },
  { id: 'tests', label: 'Тесты', icon: ListChecks },
  { id: 'review', label: 'Код-ревью', icon: ScanSearch },
  { id: 'debug', label: 'Отладчик', icon: Bug }
];

function errorDiagnostics(diagnostics: Diagnostic[]): Diagnostic[] {
  return diagnostics.filter((d) => d.severity === 'error' || d.severity === 'fatal' || d.severity === 'linker');
}

const SEVERITY_STYLE: Record<Diagnostic['severity'], { label: string; cls: string }> = {
  error: { label: 'ошибка', cls: 'bg-danger/15 text-danger ring-danger/30' },
  fatal: { label: 'фатальная', cls: 'bg-danger/15 text-danger ring-danger/30' },
  linker: { label: 'линкер', cls: 'bg-danger/15 text-danger ring-danger/30' },
  warning: { label: 'предупреждение', cls: 'bg-warning/15 text-warning ring-warning/30' },
  note: { label: 'примечание', cls: 'bg-surface-2 text-muted ring-border' }
};

export function ConsolePanel({
  task,
  lessonId,
  hideTests = false,
  onStdinChange
}: {
  task: TaskPublic;
  lessonId: string;
  hideTests?: boolean;
  /** Дополнительный обработчик изменения stdin (песочница сохраняет его в сниппет). */
  onStdinChange?: (value: string) => void;
}): React.JSX.Element {
  const debugActive = useDebugStore((s) => Boolean(s.sessionId));
  const consoleTab = useRunnerStore((s) => s.consoleTab);
  const setConsoleTab = useRunnerStore((s) => s.setConsoleTab);
  const consoleOpen = useRunnerStore((s) => s.consoleOpen);
  const setConsoleOpen = useRunnerStore((s) => s.setConsoleOpen);
  const busy = useRunnerStore((s) => s.busy);
  const resultTaskId = useRunnerStore((s) => s.resultTaskId);
  const allRunResult = useRunnerStore((s) => s.runResult);
  const allTestResult = useRunnerStore((s) => s.testResult);
  const stdins = useRunnerStore((s) => s.stdins);
  const setStdin = useRunnerStore((s) => s.setStdin);
  const review = useToolsStore((s) => s.review);
  const reviewTaskId = useToolsStore((s) => s.reviewTaskId);
  const reviewing = useToolsStore((s) => s.reviewing);

  const mine = resultTaskId === task.id;
  const runResult = mine ? allRunResult : null;
  const testResult = mine ? allTestResult : null;
  const compile = testResult?.compile ?? runResult?.compile ?? null;
  const diagnostics = compile?.diagnostics ?? [];
  const errors = errorDiagnostics(diagnostics).length;
  const warnings = diagnostics.filter((d) => d.severity === 'warning').length;
  const stdin = stdins[task.id] ?? '';
  const reviewMine = reviewTaskId === task.id ? review : null;
  const reviewFindings = reviewMine?.findings.length ?? 0;
  const bodyHeight = consoleTab === 'debug' ? 360 : 244;

  return (
    <section className="shrink-0 border-t border-border bg-surface" data-testid="console-panel">
      <div className="flex h-[42px] items-center gap-1 px-3">
        <button
          type="button"
          onClick={() => setConsoleOpen(!consoleOpen)}
          data-testid="console-toggle"
          aria-label={consoleOpen ? 'Свернуть консоль' : 'Развернуть консоль'}
          className="grid h-7 w-7 place-items-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-fg"
        >
          {consoleOpen ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
        </button>
        <div className="relative flex items-center gap-0.5" role="tablist" aria-label="Вкладки консоли">
          {TABS.filter((tab) => !(hideTests && tab.id === 'tests')).map((tab) => {
            const Icon = tab.icon;
            const active = consoleTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`console-tab-${tab.id}`}
                onClick={() => {
                  setConsoleTab(tab.id);
                  if (!consoleOpen) setConsoleOpen(true);
                }}
                className={cn(
                  'relative flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors',
                  active ? 'text-fg' : 'text-muted hover:text-fg'
                )}
              >
                {active && (
                  <motion.span
                    layoutId="console-tab-indicator"
                    className="absolute inset-0 rounded-lg bg-surface-2 ring-1 ring-border"
                    transition={springSnappy}
                  />
                )}
                <span className="relative z-10 flex items-center gap-1.5">
                  <Icon size={13} />
                  {tab.label}
                  {tab.id === 'compiler' && errors > 0 && (
                    <span className="rounded-full bg-danger/20 px-1.5 text-[10px] font-mono text-danger">{errors}</span>
                  )}
                  {tab.id === 'tests' && testResult?.status === 'ok' && (
                    <span
                      className={cn(
                        'rounded-full px-1.5 text-[10px] font-mono',
                        testResult.allPassed ? 'bg-success/20 text-success' : 'bg-danger/20 text-danger'
                      )}
                    >
                      {testResult.results.filter((r) => r.passed).length}/{testResult.results.length}
                    </span>
                  )}
                  {tab.id === 'review' && reviewMine && reviewMine.ok && reviewFindings > 0 && (
                    <span className="rounded-full bg-warning/20 px-1.5 text-[10px] font-mono text-warning">{reviewFindings}</span>
                  )}
                  {tab.id === 'review' && reviewing && (
                    <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-label="идёт код-ревью" />
                  )}
                  {tab.id === 'compiler' && warnings > 0 && errors === 0 && (
                    <span className="rounded-full bg-warning/20 px-1.5 text-[10px] font-mono text-warning">{warnings}</span>
                  )}
                  {tab.id === 'debug' && debugActive && (
                    <span className="h-1.5 w-1.5 rounded-full bg-warning" aria-label="сессия отладки активна" />
                  )}
                </span>
              </button>
            );
          })}
        </div>

        <div className="ml-auto flex items-center gap-2 pr-1 text-[11px] text-muted">
          {busy && <span className="animate-pulse-soft">Выполняется…</span>}
        </div>
      </div>

      <AnimatePresence initial={false}>
        {consoleOpen && (
          <motion.div
            key="console-body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: bodyHeight, opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
            className="overflow-hidden"
          >
            <div
              style={{ height: bodyHeight }}
              className="overflow-y-auto border-t border-border/70 bg-bg/40 px-4 py-3"
              data-testid="console-body"
            >
              {consoleTab === 'output' && (
                <OutputView
                  task={task}
                  stdin={stdin}
                  setStdin={(value) => {
                    setStdin(task.id, value);
                    onStdinChange?.(value);
                  }}
                  runResult={runResult}
                />
              )}
              {consoleTab === 'compiler' && <CompilerView compile={compile} />}
              {consoleTab === 'tests' && <TestsView testResult={testResult} task={task} />}
              {consoleTab === 'review' && <ReviewView task={task} />}
              {consoleTab === 'debug' && <DebugView lessonId={lessonId} task={task} />}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

function OutputView({
  task,
  stdin,
  setStdin,
  runResult
}: {
  task: TaskPublic;
  stdin: string;
  setStdin: (value: string) => void;
  runResult: RunResult | null;
}): React.JSX.Element {
  const sampleStdin = task.tests[0]?.stdin ?? '';
  const status = runResult?.status;
  return (
    <div className="grid h-full grid-cols-1 gap-4 md:grid-cols-[minmax(180px,280px)_1fr]">
      <div className="flex min-h-0 flex-col">
        <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-muted">
          <span>Стандартный ввод (stdin)</span>
          {sampleStdin && (
            <button
              type="button"
              data-testid="fill-sample-stdin"
              onClick={() => setStdin(sampleStdin)}
              className="rounded-md px-1.5 py-0.5 text-[10px] normal-case text-accent transition-colors hover:bg-surface-2"
              title="Подставить входные данные первого открытого теста"
            >
              пример из условия
            </button>
          )}
        </div>
        <textarea
          data-testid="stdin-input"
          value={stdin}
          onChange={(event) => setStdin(event.target.value)}
          spellCheck={false}
          placeholder="Например: 42"
          className="min-h-0 flex-1 resize-none rounded-xl border border-border bg-surface p-2.5 font-mono text-xs text-fg outline-none transition-colors placeholder:text-muted/60 focus:border-accent/60"
        />
      </div>

      <div className="min-h-0 overflow-y-auto pr-1">
        {!runResult ? (
          <div className="flex h-full items-center justify-center text-xs text-muted">
            Нажмите «Скомпилировать и запустить» — здесь появится результат выполнения.
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <RunStatusBadge runResult={runResult} />
              {runResult.run && (
                <span className="flex items-center gap-3 font-mono text-[11px] text-muted">
                  <span className="flex items-center gap-1">
                    <Clock size={11} /> {formatMs(runResult.run.durationMs)}
                  </span>
                  <span>память: {formatMemory(runResult.run.memoryKb)}</span>
                  <span>код возврата: {runResult.run.exitCode ?? '—'}</span>
                </span>
              )}
              {runResult.compile && (
                <span className="font-mono text-[11px] text-muted">компиляция: {formatMs(runResult.compile.durationMs)}</span>
              )}
            </div>

            {status === 'compile-error' && (
              <div className="text-xs text-muted">
                Компилятор нашёл ошибки. Перейдите на вкладку{' '}
                <button
                  type="button"
                  onClick={() => useRunnerStore.getState().setConsoleTab('compiler')}
                  className="font-medium text-accent underline-offset-2 hover:underline"
                >
                  «Компилятор»
                </button>{' '}
                — там расшифровка и подсказки.
              </div>
            )}

            {runResult.run && (
              <>
                <div>
                  <div className="mb-1 text-[11px] font-medium uppercase tracking-wider text-muted">Вывод (stdout)</div>
                  <pre
                    data-testid="stdout-output"
                    className="max-h-28 overflow-auto whitespace-pre-wrap rounded-xl border border-border bg-surface p-2.5 font-mono text-xs text-fg"
                  >
                    {runResult.run.stdout.length > 0 ? runResult.run.stdout : '— (пусто)'}
                  </pre>
                </div>
                {runResult.run.stderr.length > 0 && (
                  <div>
                    <div className="mb-1 text-[11px] font-medium uppercase tracking-wider text-danger">Ошибки (stderr)</div>
                    <pre className="max-h-24 overflow-auto whitespace-pre-wrap rounded-xl border border-danger/30 bg-danger/5 p-2.5 font-mono text-xs text-danger">
                      {runResult.run.stderr}
                    </pre>
                  </div>
                )}
                {runResult.run.timedOut && (
                  <div className="rounded-xl border border-warning/40 bg-warning/10 p-2.5 text-xs text-warning">
                    Программа не завершилась за отведённое время и была принудительно остановлена. Проверьте, нет ли
                    бесконечного цикла.
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function RunStatusBadge({ runResult }: { runResult: RunResult }): React.JSX.Element {
  const map: Record<RunResult['status'], { label: string; cls: string }> = {
    ok: { label: 'Программа завершилась успешно', cls: 'bg-success/10 text-success ring-success/30' },
    'run-error': {
      label: `Программа завершилась с кодом ${runResult.run?.exitCode ?? '?'}`,
      cls: 'bg-danger/10 text-danger ring-danger/30'
    },
    timeout: { label: 'Превышен лимит времени — процесс остановлен', cls: 'bg-warning/10 text-warning ring-warning/30' },
    'compile-error': {
      label: 'Ошибка компиляции',
      cls: 'bg-danger/10 text-danger ring-danger/30'
    },
    'spawn-error': {
      label: `Не удалось запустить: ${runResult.error ?? 'неизвестная ошибка'}`,
      cls: 'bg-danger/10 text-danger ring-danger/30'
    }
  };
  const entry = map[runResult.status];
  return (
    <span
      data-testid="run-status"
      data-status={runResult.status}
      className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium ring-1', entry.cls)}
    >
      {entry.label}
    </span>
  );
}

function CompilerView({ compile }: { compile: CompileResult | null }): React.JSX.Element {
  if (!compile) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-muted">
        Запустите программу или проверьте решение — здесь появится вывод компилятора g++.
      </div>
    );
  }
  const diagnostics = compile.diagnostics;
  const errors = errorDiagnostics(diagnostics);
  const warnings = diagnostics.filter((d) => d.severity === 'warning');
  return (
    <div className="space-y-3" data-testid="compiler-view">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {compile.ok ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-success/10 px-2.5 py-1 font-medium text-success ring-1 ring-success/30">
            <CheckCircle2 size={13} /> Компиляция успешна
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-danger/10 px-2.5 py-1 font-medium text-danger ring-1 ring-danger/30">
            <XCircle size={13} /> Ошибок: {errors.length}
          </span>
        )}
        {warnings.length > 0 && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-warning/10 px-2.5 py-1 font-medium text-warning ring-1 ring-warning/30">
            <TriangleAlert size={13} /> Предупреждений: {warnings.length}
          </span>
        )}
        <span className="font-mono text-[11px] text-muted">время: {formatMs(compile.durationMs)}</span>
        {compile.timedOut && <span className="text-[11px] text-warning">компиляция прервана по таймауту</span>}
        {compile.error && <span className="text-[11px] text-danger">{compile.error}</span>}
      </div>

      {diagnostics.filter((d) => d.severity !== 'note').length === 0 && compile.ok && (
        <div className="text-xs text-muted">Замечаний нет: ни одной ошибки и ни одного предупреждения.</div>
      )}

      <div className="space-y-2">
        {diagnostics
          .filter((d) => d.severity !== 'note')
          .map((diagnostic, index) => {
            const style = SEVERITY_STYLE[diagnostic.severity];
            return (
              <div
                key={`${diagnostic.raw}-${index}`}
                className="rounded-xl border border-border bg-surface p-3"
                data-testid="diagnostic"
              >
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className={cn('rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase ring-1', style.cls)}>
                    {style.label}
                  </span>
                  <span className="font-mono text-[11px] text-muted">
                    {diagnostic.file ? `${baseName(diagnostic.file) ?? diagnostic.file} · ` : ''}
                    {diagnostic.line !== null ? `строка ${diagnostic.line}` : 'без привязки к строке'}
                    {diagnostic.column !== null ? `, столбец ${diagnostic.column}` : ''}
                  </span>
                  <span className="selectable min-w-0 flex-1 font-mono text-[11px] text-fg/80">{diagnostic.message}</span>
                </div>
                {diagnostic.translated && (
                  <div className="mt-2.5 rounded-lg border border-accent/25 bg-accent/5 p-3">
                    <div className="text-[13px] font-semibold text-fg">{diagnostic.translated.headline}</div>
                    <p className="mt-1 text-xs leading-relaxed text-fg/80">{diagnostic.translated.detail}</p>
                    {diagnostic.translated.hint && (
                      <div className="mt-2 flex items-start gap-1.5 text-xs text-accent-2">
                        <Lightbulb size={13} className="mt-0.5 shrink-0" />
                        <span>{diagnostic.translated.hint}</span>
                      </div>
                    )}
                    {diagnostic.translated.rule && (
                      <div className="mt-1.5 flex items-start gap-1.5 text-[11px] text-muted">
                        <BookOpen size={12} className="mt-0.5 shrink-0" />
                        <span>{diagnostic.translated.rule}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
      </div>

      {compile.rawOutput.trim().length > 0 && (
        <details className="group rounded-xl border border-border bg-surface p-2.5 text-xs text-muted">
          <summary className="cursor-pointer select-none font-medium hover:text-fg">
            Оригинальный вывод компилятора
          </summary>
          <pre className="selectable mt-2 max-h-40 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-fg/75">
            {compile.rawOutput}
          </pre>
        </details>
      )}
    </div>
  );
}

function ReviewView({ task }: { task: TaskPublic }): React.JSX.Element {
  const review = useToolsStore((s) => s.review);
  const reviewTaskId = useToolsStore((s) => s.reviewTaskId);
  const reviewing = useToolsStore((s) => s.reviewing);
  const toolchain = useCourseStore((s) => s.toolchain);

  if (!review || reviewTaskId !== task.id) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-muted" data-testid="review-empty">
        <ScanSearch size={20} className="text-muted/60" />
        <span>Нажмите «Код-ревью» — clang-tidy проверит решение по C++ Core Guidelines.</span>
        {reviewing && <span className="text-accent">Анализ…</span>}
      </div>
    );
  }
  if (!review.ok) {
    return (
      <div className="rounded-xl border border-danger/40 bg-danger/10 p-3 text-xs text-danger" data-testid="review-error">
        Не удалось запустить код-ревью: {review.error ?? 'неизвестная ошибка'}
      </div>
    );
  }
  const findings = review.findings;
  return (
    <div className="space-y-3" data-testid="review-view">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span
          className={cn(
            'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-medium ring-1',
            findings.length === 0
              ? 'bg-success/10 text-success ring-success/30'
              : 'bg-warning/10 text-warning ring-warning/30'
          )}
          data-testid="review-summary"
        >
          {findings.length === 0 ? <CheckCircle2 size={14} /> : <TriangleAlert size={14} />}
          {findings.length === 0 ? 'Замечаний по Core Guidelines нет' : `Найдено замечаний: ${findings.length}`}
        </span>
        <span className="font-mono text-[11px] text-muted">clang-tidy · {formatMs(review.durationMs)}</span>
        {!toolchain?.clangTidy && (
          <span className="text-[11px] text-muted">clang-tidy не установлен — используйте MSYS2 пакет clang-tools-extra</span>
        )}
      </div>

      {findings.length > 0 && (
        <div className="space-y-2">
          {findings.map((finding, index) => (
            <ReviewFinding key={index} finding={finding} />
          ))}
        </div>
      )}

      {review.rawOutput.trim().length > 0 && (
        <details className="rounded-xl border border-border bg-surface" data-testid="review-raw">
          <summary className="cursor-pointer select-none px-3 py-2 text-xs font-medium text-muted hover:text-fg">
            Оригинальный вывод clang-tidy
          </summary>
          <pre className="selectable max-h-48 overflow-auto whitespace-pre-wrap px-3 pb-3 font-mono text-[11px] text-fg/75">
            {review.rawOutput}
          </pre>
        </details>
      )}
    </div>
  );
}

function ReviewFinding({ finding }: { finding: ClangTidyFinding }): React.JSX.Element {
  return (
    <div
      data-testid="review-finding"
      data-check={finding.checkName ?? ''}
      className="rounded-xl border border-border bg-surface p-3"
    >
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span
          className={cn(
            'rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase ring-1',
            finding.severity === 'error'
              ? 'bg-danger/15 text-danger ring-danger/30'
              : 'bg-warning/15 text-warning ring-warning/30'
          )}
        >
          {finding.severity === 'error' ? 'ошибка' : 'замечание'}
        </span>
        <span className="font-mono text-[11px] text-muted">
          {finding.file ? `${baseName(finding.file) ?? finding.file} · ` : ''}
          {finding.line !== null ? `строка ${finding.line}` : '—'}
          {finding.column !== null ? `, столбец ${finding.column}` : ''}
        </span>
        {finding.checkName && <span className="font-mono text-[10px] text-accent-2">{finding.checkName}</span>}
      </div>
      <div className="selectable mt-2 text-xs leading-relaxed text-fg/85">{finding.message}</div>
      {finding.guideline && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-muted">
          <BookOpen size={12} className="text-accent" />
          <span>C++ Core Guidelines: <span className="font-mono text-fg/80">{finding.guideline}</span></span>
          {finding.guidelineUrl && (
            <a
              href={finding.guidelineUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-accent underline-offset-2 hover:underline"
              data-testid="review-guideline-link"
            >
              открыть правило <ExternalLink size={11} />
            </a>
          )}
        </div>
      )}
    </div>
  );
}

function TestsView({ testResult, task }: { testResult: RunTestsResult | null; task: TaskPublic }): React.JSX.Element {
  if (!testResult) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-muted">
        Нажмите «Проверить решение» — программа будет собрана и прогнана на открытых и скрытых тестах.
      </div>
    );
  }
  if (testResult.status === 'spawn-error') {
    return (
      <div className="rounded-xl border border-danger/40 bg-danger/10 p-3 text-xs text-danger" data-testid="tests-spawn-error">
        Не удалось выполнить проверку: {testResult.error ?? 'неизвестная ошибка'}
      </div>
    );
  }
  if (testResult.status === 'compile-error') {
    return (
      <div className="space-y-2 text-xs text-muted" data-testid="tests-compile-error">
        <div className="rounded-xl border border-danger/40 bg-danger/10 p-3 text-danger">
          Решение не скомпилировалось — тесты не запускались.
        </div>
        <button
          type="button"
          onClick={() => useRunnerStore.getState().setConsoleTab('compiler')}
          className="text-accent underline-offset-2 hover:underline"
        >
          Открыть вкладку «Компилятор»
        </button>
      </div>
    );
  }
  const passed = testResult.results.filter((r) => r.passed).length;
  const total = testResult.results.length;
  const totalTime = testResult.results.reduce((sum, r) => sum + r.durationMs, 0);
  return (
    <div className="space-y-3" data-testid="tests-view" data-all-passed={testResult.allPassed ? 'true' : 'false'}>
      <div className="flex flex-wrap items-center gap-2">
        <span
          data-testid="tests-summary"
          className={cn(
            'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1',
            testResult.allPassed
              ? 'bg-success/10 text-success ring-success/30'
              : 'bg-danger/10 text-danger ring-danger/30'
          )}
        >
          {testResult.allPassed ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
          {testResult.allPassed ? 'Все тесты пройдены!' : `Пройдено ${passed} из ${total}`}
        </span>
        <span className="font-mono text-[11px] text-muted">
          тестов: {total} · суммарное время: {formatMs(totalTime)} · лимит на тест: {formatMs(testResult.timeLimitMs)}
        </span>
      </div>
      <div className="space-y-2">
        {testResult.results.map((result, index) => (
          <TestRow
            key={result.id}
            result={result}
            index={index}
            visibleTest={task.tests.find((t) => t.id === result.id)}
          />
        ))}
      </div>
    </div>
  );
}

function TestRow({
  result,
  index,
  visibleTest
}: {
  result: TestCaseResult;
  index: number;
  visibleTest?: VisibleTestCase;
}): React.JSX.Element {
  const title = result.visible ? `Тест ${result.id}` : `Скрытый тест ${index + 1}`;
  return (
    <div
      data-testid={result.visible ? `test-result-${result.id}` : 'test-result-hidden'}
      data-passed={result.passed ? 'true' : 'false'}
      className={cn(
        'rounded-xl border p-3',
        result.passed ? 'border-success/25 bg-success/5' : 'border-danger/30 bg-danger/5'
      )}
    >
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {result.passed ? (
          <CheckCircle2 size={16} className="text-success" />
        ) : (
          <XCircle size={16} className="text-danger" />
        )}
        <span className="font-medium text-fg">{title}</span>
        <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-muted">
          {result.visible ? 'открытый' : 'скрытый'}
        </span>
        {result.timedOut && (
          <span className="rounded-md bg-warning/15 px-1.5 py-0.5 text-[10px] font-medium text-warning">
            таймаут — процесс остановлен
          </span>
        )}
        <span className="ml-auto flex items-center gap-3 font-mono text-[11px] text-muted">
          <span className="flex items-center gap-1">
            <Clock size={11} /> {formatMs(result.durationMs)}
          </span>
          <span>память: {formatMemory(result.memoryKb)}</span>
        </span>
      </div>

      {result.visible && visibleTest && (
        <div className="mt-2.5 grid gap-2 text-[11px] md:grid-cols-3">
          <div>
            <div className="mb-1 text-muted">stdin</div>
            <pre className="whitespace-pre-wrap rounded-lg bg-surface-2/70 p-2 font-mono text-fg/85">
              {visibleTest.stdin.length > 0 ? visibleTest.stdin : '— (пусто)'}
            </pre>
          </div>
          <div>
            <div className="mb-1 text-muted">ожидается</div>
            <pre className="whitespace-pre-wrap rounded-lg bg-surface-2/70 p-2 font-mono text-success/90">
              {result.expectedStdout ?? visibleTest.expectedStdout}
            </pre>
          </div>
          <div>
            <div className="mb-1 text-muted">получено</div>
            <pre
              className={cn(
                'whitespace-pre-wrap rounded-lg bg-surface-2/70 p-2 font-mono',
                result.passed ? 'text-fg/85' : 'text-danger'
              )}
            >
              {result.stdout.length > 0 ? result.stdout : '— (пусто)'}
            </pre>
          </div>
        </div>
      )}

      {result.visible && !result.passed && result.stderr.trim().length > 0 && (
        <pre className="mt-2 whitespace-pre-wrap rounded-lg border border-danger/25 bg-danger/5 p-2 font-mono text-[11px] text-danger">
          stderr: {result.stderr}
        </pre>
      )}

      {!result.visible && !result.passed && (
        <div className="mt-2 text-[11px] text-muted">
          Скрытый тест не пройден. Проверьте граничные случаи (ноль, отрицательные числа, большие значения) и точность
          формата вывода.
        </div>
      )}
    </div>
  );
}