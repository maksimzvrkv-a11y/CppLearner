import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Bug,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileCode2,
  FileDown,
  FolderOpen,
  Hammer,
  Lightbulb,
  Play,
  ScanSearch,
  SquareTerminal,
  Wand2
} from 'lucide-react';
import { useCourseStore } from '../../store/useCourseStore';
import { useRunnerStore, projectFilesInput } from '../../store/useRunnerStore';
import { useCompanionStore } from '../../store/useCompanionStore';
import { useToolsStore } from '../../store/useToolsStore';
import { breakpointKey, useDebugStore } from '../../store/useDebugStore';
import { useResolvedTheme } from '../../lib/theme';
import { isLessonComplete, isTaskPassed } from '../../lib/progress';
import { formatMs, baseName } from '../../lib/format';
import { cn } from '../../lib/cn';
import { Markdown } from '../../lib/markdown';
import { Button } from '../ui/Button';
import { Confetti } from '../ui/Confetti';
import { CodeEditor } from '../editor/CodeEditor';
import { ConsolePanel } from '../runner/ConsolePanel';
import { UnderHoodPanel } from '../runner/UnderHoodPanel';
import { CodeReadingView } from './CodeReadingView';
import { LessonBookmarkToggle } from './LessonBookmarkToggle';
import { LessonNotesPanel } from './LessonNotesPanel';

export function PracticeView(): React.JSX.Element {
  const activeLessonId = useCourseStore((s) => s.activeLessonId);
  const course = useCourseStore((s) => s.course);
  const progress = useCourseStore((s) => s.progress);
  const activeTaskId = useCourseStore((s) => s.activeTaskId);
  const selectTask = useCourseStore((s) => s.selectTask);
  const recordTaskResult = useCourseStore((s) => s.recordTaskResult);
  const showToast = useCourseStore((s) => s.showToast);
  const toolchain = useCourseStore((s) => s.toolchain);

  const lesson = activeLessonId && course ? course.lessons[activeLessonId] : undefined;
  const task = lesson?.tasks.find((t) => t.id === activeTaskId) ?? lesson?.tasks[0];
  const taskId = task?.id ?? '';

  const sourceMap = useRunnerStore((s) => s.sources[taskId]);
  const busy = useRunnerStore((s) => s.busy);
  const resultTaskId = useRunnerStore((s) => s.resultTaskId);
  const runResult = useRunnerStore((s) => s.runResult);
  const testResult = useRunnerStore((s) => s.testResult);
  const setFileSource = useRunnerStore((s) => s.setFileSource);
  const run = useRunnerStore((s) => s.run);
  const runTests = useRunnerStore((s) => s.runTests);

  const debugSessionId = useDebugStore((s) => s.sessionId);
  const debugSessionTaskId = useDebugStore((s) => s.sessionTaskId);
  const debugState = useDebugStore((s) => s.state);
  const debugStarting = useDebugStore((s) => s.starting);
  const debugBusy = useDebugStore((s) => s.busy);
  const debugBreakpoints = useDebugStore((s) => s.breakpoints);
  const toggleBreakpoint = useDebugStore((s) => s.toggleBreakpoint);
  const startDebug = useDebugStore((s) => s.startDebug);

  const resolvedTheme = useResolvedTheme();
  const [confettiKey, setConfettiKey] = useState(0);
  const [hintsOpen, setHintsOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [activeFile, setActiveFile] = useState('main.cpp');
  const [underHoodOpen, setUnderHoodOpen] = useState(false);
  const [formatting, setFormatting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const runReview = useToolsStore((s) => s.runReview);
  const reviewing = useToolsStore((s) => s.reviewing);
  const sanitizers = useToolsStore((s) => s.sanitizers);
  const checkSanitizers = useToolsStore((s) => s.checkSanitizers);

  useEffect(() => {
    if (lesson && task && activeTaskId !== task.id) selectTask(task.id);
  }, [lesson, task, activeTaskId, selectTask]);

  // При смене задачи: сброс подсказок, выбор файла по умолчанию, остановка чужой debug-сессии.
  useEffect(() => {
    if (!task) return;
    setHintsOpen(false);
    if (task.kind === 'code') {
      const names = task.files.map((file) => file.name);
      setActiveFile((current) => {
        if (names.includes(current)) return current;
        return names.includes('main.cpp') ? 'main.cpp' : (names[0] ?? 'main.cpp');
      });
    }
    const debug = useDebugStore.getState();
    if (debug.sessionId && debug.sessionTaskId !== task.id) {
      void debug.stopDebug();
    }
  }, [taskId, task]);

  // Если задача-«Охота на баги» — проверяем поддержку санитайзеров текущим компилятором.
  useEffect(() => {
    if (task?.kind === 'bug-hunt' && !sanitizers.supported && sanitizers.checkedAt === '') {
      void checkSanitizers();
    }
  }, [task, sanitizers, checkSanitizers]);

  // Если отладчик остановился в другом файле проекта — переключаем редактор на него.
  useEffect(() => {
    if (!task || task.kind !== 'code' || !debugSessionId || debugSessionTaskId !== task.id) return;
    if (debugState?.status !== 'paused') return;
    const file = debugState.current?.file;
    if (file && task.files.some((item) => item.name === file)) {
      setActiveFile((current) => (current === file ? current : file));
    }
  }, [debugState, debugSessionId, debugSessionTaskId, task]);

  if (!lesson || !task) {
    return <div className="p-8 text-sm text-muted">Задача не найдена.</div>;
  }

  const isReading = task.kind === 'code-reading';
  const files = task.files;
  const activeFileObject = files.find((file) => file.name === activeFile) ?? files[0];
  const currentFileName = activeFileObject?.name ?? 'main.cpp';
  const code = isReading ? '' : (sourceMap?.[currentFileName] ?? activeFileObject?.starter ?? '');

  const mine = resultTaskId === task.id;
  const compile = mine ? (testResult?.compile ?? runResult?.compile ?? null) : null;
  const diagnostics = (compile?.diagnostics ?? []).filter((d) => baseName(d.file) === currentFileName);
  const isCmakeFile = currentFileName === 'CMakeLists.txt';
  const hasCmake = files.some((file) => file.name === 'CMakeLists.txt');
  const hasModules = files.some((file) => /\.(ixx|cppm)$/i.test(file.name));
  const fileTreeNote = hasCmake
    ? 'CMakeLists.txt собирает проект через CMake + Ninja (цель main).'
    : hasModules
      ? 'Файлы .ixx/.cppm — интерфейсные единицы C++20-модулей (import/export).'
      : 'Заголовки подключаются через #include "…"';
  const breakpoints = isCmakeFile ? [] : (debugBreakpoints[breakpointKey(task.id, currentFileName)] ?? []);
  const debugActive = debugSessionId !== null && debugSessionTaskId === task.id;
  const debugLine =
    debugActive && debugState?.status === 'paused' && debugState.current?.file === currentFileName
      ? (debugState.current.line ?? null)
      : null;

  const passed = isTaskPassed(progress, lesson.id, task.id);
  const attempts = progress.lessons[lesson.id]?.tasks[task.id]?.attempts ?? 0;

  const handleRun = (): void => {
    if (busy || isReading) return;
    void run(task);
  };

  const handleRunTests = async (): Promise<void> => {
    if (busy || isReading) return;
    const wasComplete = isLessonComplete(lesson, useCourseStore.getState().progress);
    const res = await runTests(lesson.id, task);
    if (!res) return;
    const ok = res.status === 'ok' && res.allPassed;
    const error = ok
      ? undefined
      : res.status === 'ok'
        ? 'Пройдены не все тесты'
        : res.error ?? 'Ошибка компиляции';
    await recordTaskResult(lesson.id, task.id, ok, error);
    if (ok) {
      setConfettiKey((k) => k + 1);
      const nowComplete = isLessonComplete(lesson, useCourseStore.getState().progress);
      if (!wasComplete && nowComplete) {
        showToast('Урок пройден полностью! Отличная работа.', 'success');
      } else {
        showToast('Все тесты пройдены — задача зачтена!', 'success');
      }
    } else if (res.status === 'ok') {
      const passedCount = res.results.filter((r) => r.passed).length;
      showToast(`Пройдено ${passedCount} из ${res.results.length} тестов — откройте вкладку «Тесты»`, 'info');
    }
  };

  const handleDebug = async (): Promise<void> => {
    if (busy || debugStarting || debugBusy || isReading) return;
    useRunnerStore.getState().setConsoleOpen(true);
    useRunnerStore.getState().setConsoleTab('debug');
    await startDebug(lesson.id, task);
  };

  const handleReview = async (): Promise<void> => {
    if (busy || reviewing || isReading) return;
    useRunnerStore.getState().setConsoleOpen(true);
    useRunnerStore.getState().setConsoleTab('review');
    await runReview(task);
    useCourseStore.getState().showToast('Код-ревью завершено', 'info');
  };

  const handleUnderHood = (): void => {
    setUnderHoodOpen(true);
    useCourseStore.getState().showToast('Собираем ассемблер…', 'info');
  };

  const handleFormat = async (): Promise<void> => {
    if (isReading || currentFileName === 'CMakeLists.txt') return;
    const code = sourceMap?.[currentFileName] ?? activeFileObject?.starter ?? '';
    setFormatting(true);
    try {
      const res = await window.api.code.format({ file: currentFileName, code });
      if (res.ok && res.code !== undefined) {
        setFileSource(task.id, currentFileName, res.code);
        useCourseStore.getState().showToast('Код отформатирован', 'success');
      } else {
        useCourseStore.getState().showToast(res.error ?? 'Не удалось отформатировать код', 'error');
      }
    } catch (error) {
      useCourseStore.getState().showToast(`Не удалось отформатировать код: ${error instanceof Error ? error.message : String(error)}`, 'error');
    } finally {
      setFormatting(false);
    }
  };

  const handleExport = async (mode: 'zip' | 'folder'): Promise<void> => {
    if (isReading) return;
    const files = projectFilesInput(task, useRunnerStore.getState().sources);
    setExporting(true);
    try {
      const res = await window.api.project.export({
        projectName: `${lesson.id}-${task.id}`,
        files,
        mode
      });
      if (res.ok && res.path) {
        if (mode === 'zip') {
          useCourseStore.getState().showToast(`Архив сохранён: ${res.fileName ?? 'project.zip'}`, 'success');
        } else {
          useCourseStore.getState().showToast('Проект экспортирован и открыт в папке', 'success');
        }
      } else if (!res.ok) {
        useCourseStore.getState().showToast(res.error ?? 'Экспорт отменён', 'error');
      }
    } catch (error) {
      useCourseStore.getState().showToast(`Не удалось экспортировать проект: ${error instanceof Error ? error.message : String(error)}`, 'error');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="flex h-full min-h-0" data-testid="practice-view">
      <Confetti trigger={confettiKey} />

      <aside
        className="flex w-[336px] shrink-0 flex-col overflow-y-auto border-r border-border bg-surface/50 px-5 py-5 xl:w-[400px]"
        data-testid="task-panel"
      >
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <LessonBookmarkToggle lessonId={lesson.id} />
          <button
            type="button"
            data-testid="lesson-notes-toggle"
            aria-expanded={notesOpen}
            onClick={() => setNotesOpen((v) => !v)}
            className={cn(
              'flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors',
              notesOpen ? 'border-accent/60 bg-accent/10 text-fg' : 'border-border bg-surface text-muted hover:text-fg'
            )}
            title="Личные заметки к уроку"
          >
            Заметки
          </button>
        </div>
        {notesOpen && (
          <div className="mb-4">
            <LessonNotesPanel lessonId={lesson.id} />
          </div>
        )}

        <div className="mb-4 flex flex-wrap items-center gap-2">
          {lesson.tasks.map((lessonTask, index) => {
            const done = isTaskPassed(progress, lesson.id, lessonTask.id);
            const active = lessonTask.id === task.id;
            return (
              <button
                key={lessonTask.id}
                type="button"
                data-testid={`task-chip-${lessonTask.id}`}
                data-active={active ? 'true' : 'false'}
                data-passed={done ? 'true' : 'false'}
                onClick={() => selectTask(lessonTask.id)}
                className={cn(
                  'flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors',
                  active
                    ? 'border-accent/50 bg-accent/10 text-fg'
                    : 'border-border bg-surface text-muted hover:text-fg'
                )}
              >
                {done ? (
                  <CheckCircle2 size={13} className="text-success" />
                ) : (
                  <span className="grid h-4 w-4 place-items-center rounded-full border border-current font-mono text-[10px]">
                    {index + 1}
                  </span>
                )}
                {lessonTask.title}
              </button>
            );
          })}
        </div>

        <h2 className="mb-2 text-lg font-semibold leading-tight text-fg">{task.title}</h2>
        <div className="mb-4 flex flex-wrap items-center gap-2 text-[11px] text-muted">
          <span
            data-testid={`task-status-${task.id}`}
            data-status={passed ? 'passed' : attempts > 0 ? 'attempted' : 'none'}
            className={cn(
              'rounded-full px-2 py-0.5 font-medium ring-1',
              passed
                ? 'bg-success/10 text-success ring-success/30'
                : attempts > 0
                  ? 'bg-warning/10 text-warning ring-warning/30'
                  : 'bg-surface-2 ring-border'
            )}
          >
            {passed ? 'Задача решена' : attempts > 0 ? `Попыток: ${attempts}` : 'Не решена'}
          </span>
          {isReading ? (
            <span>Code Reading · без запуска компилятора</span>
          ) : (
            <span>
              лимит: {formatMs(task.timeLimitMs)} на тест · {task.tests.length} открытых тестов + скрытые
            </span>
          )}
          {!isReading && task.kind === 'bug-hunt' && (
            <span
              data-testid="bug-hunt-badge"
              className="inline-flex items-center gap-1 rounded-full bg-danger/10 px-2 py-0.5 font-medium text-danger ring-1 ring-danger/30"
            >
              <Bug size={12} /> Охота на баги
            </span>
          )}
        </div>

        <Markdown text={task.statement} className="space-y-2.5 text-sm" />

        {task.outputFormat && (
          <div className="mt-4 rounded-xl border border-border bg-surface p-3">
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">Формат вывода</div>
            <pre className="selectable whitespace-pre-wrap font-mono text-xs leading-relaxed text-fg/85">
              {task.outputFormat}
            </pre>
          </div>
        )}

        {isReading ? (
          <div className="mt-4 rounded-xl border border-border bg-surface p-3 text-[11px] leading-relaxed text-muted">
            <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted">Как отвечать</div>
            {task.questionType === 'ub'
              ? 'Выберите один вариант с неопределённым поведением. Компилятор не запускается — рассуждайте по коду.'
              : 'Введите точный вывод программы. Регистр и пробелы в конце строк не важны, порядок строк — важен.'}
          </div>
        ) : (
          <div className="mt-4 space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-muted">Открытые тесты</div>
            {task.tests.map((test) => (
              <div key={test.id} className="rounded-xl border border-border bg-surface p-2.5 text-[11px]">
                <div className="mb-1 font-mono text-muted">Тест {test.id}</div>
                <div className="grid gap-1.5">
                  <div>
                    <span className="text-muted">stdin: </span>
                    <code className="selectable whitespace-pre-wrap font-mono text-fg/85">
                      {test.stdin.length > 0 ? test.stdin.replace(/\n/g, '⏎') : '—'}
                    </code>
                  </div>
                  <div>
                    <span className="text-muted">stdout: </span>
                    <code className="selectable whitespace-pre-wrap font-mono text-success/90">
                      {test.expectedStdout.replace(/\n/g, '⏎')}
                    </code>
                  </div>
                </div>
              </div>
            ))}
            <div className="text-[11px] text-muted">
              Скрытые тесты проверяют граничные случаи при нажатии «Проверить решение».
            </div>
          </div>
        )}

        {task.hints && task.hints.length > 0 && (
          <div className="mt-4">
            <button
              type="button"
              onClick={() => setHintsOpen((value) => !value)}
              data-testid="hints-toggle"
              className="flex w-full items-center justify-between rounded-xl border border-border bg-surface px-3 py-2 text-xs font-medium text-muted transition-colors hover:text-fg"
            >
              <span className="flex items-center gap-2">
                <Lightbulb size={14} className="text-warning" /> Подсказки ({task.hints.length})
              </span>
              {hintsOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
            <AnimatePresence initial={false}>
              {hintsOpen && (
                <motion.ul
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.2, ease: 'easeOut' }}
                  className="overflow-hidden"
                >
                  {task.hints.map((hint, index) => (
                    <li key={index} className="mt-2 flex gap-2 text-xs text-muted">
                      <span className="font-mono text-accent">{index + 1}.</span>
                      <Markdown text={hint} className="min-w-0 flex-1 [&_p]:text-xs" />
                    </li>
                  ))}
                </motion.ul>
              )}
            </AnimatePresence>
          </div>
        )}
      </aside>

      {isReading ? (
        <div className="min-w-0 flex-1">
          <CodeReadingView lessonId={lesson.id} task={task} />
        </div>
      ) : (
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex flex-wrap items-center gap-2 border-b border-border bg-surface/60 px-4 py-2.5">
            <Button
              variant="primary"
              size="sm"
              data-testid="run-button"
              loading={busy === 'run'}
              disabled={busy !== null}
              onClick={handleRun}
              title="Скомпилировать и запустить (Ctrl+Enter)"
            >
              {busy !== 'run' && <Play size={14} />} Скомпилировать и запустить
            </Button>
            <Button
              variant="success"
              size="sm"
              data-testid="test-button"
              loading={busy === 'tests'}
              disabled={busy !== null}
              onClick={() => void handleRunTests()}
              title="Проверить решение на всех тестах (Ctrl+Shift+Enter)"
            >
              {busy !== 'tests' && <CheckCheck size={15} />} Проверить решение
            </Button>
            <Button
              variant="secondary"
              size="sm"
              data-testid="debug-button"
              loading={debugStarting}
              disabled={busy !== null || debugStarting || debugBusy}
              onClick={() => void handleDebug()}
              title="Собрать с -g -O0 и запустить под отладчиком gdb (точки останова — клик слева от номера строки или F9)"
            >
              {!debugStarting && <Bug size={14} />} Отладка
            </Button>
            <Button
              variant="secondary"
              size="sm"
              data-testid="review-button"
              loading={reviewing}
              disabled={busy !== null || reviewing || isReading || !toolchain?.clangTidy}
              onClick={() => void handleReview()}
              title="Проверить решение через clang-tidy и сопоставить замечания с C++ Core Guidelines"
            >
              {!reviewing && <ScanSearch size={14} />} Код-ревью
            </Button>
            <Button
              variant="ghost"
              size="sm"
              data-testid="under-hood-button"
              disabled={busy !== null || isReading}
              onClick={handleUnderHood}
              title="Режим «Под капотом»: ассемблер g++ -S с привязкой к строкам C++"
            >
              <Hammer size={14} /> Под капотом
            </Button>
            <div className="flex items-center gap-1.5">
              <Button
                variant="ghost"
                size="sm"
                data-testid="format-button"
                loading={formatting}
                disabled={busy !== null || isReading || currentFileName === 'CMakeLists.txt'}
                onClick={() => void handleFormat()}
                title="Отформатировать код через clang-format"
              >
                {!formatting && <Wand2 size={14} />} Формат
              </Button>
              <Button
                variant="ghost"
                size="sm"
                data-testid="export-zip-button"
                loading={exporting}
                disabled={busy !== null || isReading}
                onClick={() => void handleExport('zip')}
                title="Экспортировать проект в ZIP (CMakeLists.txt + README.md)"
              >
                {!exporting && <FileDown size={14} />} Экспорт (.zip)
              </Button>
              <Button
                variant="ghost"
                size="sm"
                data-testid="export-folder-button"
                disabled={busy !== null || isReading || exporting}
                onClick={() => void handleExport('folder')}
                title="Сохранить проект в папку и открыть её в проводнике"
              >
                <FolderOpen size={14} /> Открыть в папке
              </Button>
            </div>
            <div className="ml-auto flex items-center gap-2 text-[11px] text-muted">
              <span className="rounded-lg border border-border bg-surface px-2 py-1 font-mono" data-testid="editor-filename">
                {currentFileName}
              </span>
              <span className="hidden xl:flex xl:items-center xl:gap-1.5">
                <SquareTerminal size={12} /> Ctrl+Enter — запуск · F9 — точка останова
              </span>
            </div>
          </div>

          <div className="flex min-h-0 flex-1">
            {files.length > 1 && (
              <div
                className="flex w-[176px] shrink-0 flex-col border-r border-border bg-surface/50 py-2"
                data-testid="file-tree"
                aria-label="Файлы проекта"
              >
                <div className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted">
                  Файлы проекта
                </div>
                <ul className="space-y-0.5 px-1.5">
                  {files.map((file) => {
                    const active = file.name === currentFileName;
                    const hasBreakpoints =
                      (debugBreakpoints[breakpointKey(task.id, file.name)] ?? []).length > 0;
                    const isCmakeEntry = file.name === 'CMakeLists.txt';
                    const isModuleEntry = /\.(ixx|cppm)$/i.test(file.name);
                    const isHeader = file.name.endsWith('.hpp') || file.name.endsWith('.h');
                    return (
                      <li key={file.name}>
                        <button
                          type="button"
                          data-testid={`file-tab-${file.name}`}
                          data-file-kind={isCmakeEntry ? 'cmake' : isModuleEntry ? 'module' : isHeader ? 'header' : 'source'}
                          data-active={active ? 'true' : 'false'}
                          title={file.name}
                          onClick={() => setActiveFile(file.name)}
                          className={cn(
                            'group flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left font-mono text-[11px] transition-colors',
                            active
                              ? 'bg-surface-2 text-fg ring-1 ring-border'
                              : 'text-muted hover:bg-surface-2/60 hover:text-fg'
                          )}
                        >
                          <FileCode2
                            size={13}
                            className={cn(
                              'shrink-0',
                              isCmakeEntry
                                ? 'text-slate-300/90'
                                : isModuleEntry
                                  ? 'text-violet-300/90'
                                  : isHeader
                                    ? 'text-amber-300/90'
                                    : 'text-sky-300/90'
                            )}
                          />
                          <span className="truncate">{file.name}</span>
                          {hasBreakpoints && (
                            <span
                              className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-danger"
                              title="есть точка останова"
                            />
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <div className="mt-auto px-3 pt-3 text-[10px] leading-relaxed text-muted" data-testid="file-tree-note">
                  {fileTreeNote}
                </div>
              </div>
            )}

            <div className="min-h-0 min-w-0 flex-1" data-testid="editor-container">
              <CodeEditor
                key={`${task.id}:${currentFileName}`}
                value={code}
                onChange={(value) => setFileSource(task.id, currentFileName, value)}
                theme={resolvedTheme}
                language={isCmakeFile ? 'plaintext' : 'cpp'}
                diagnostics={diagnostics}
                onRun={handleRun}
                onRunTests={() => void handleRunTests()}
                breakpoints={breakpoints}
                onToggleBreakpoint={(line) => {
                  if (!isCmakeFile) toggleBreakpoint(task.id, task, currentFileName, line);
                }}
                debugLine={isCmakeFile ? null : debugLine}
                onTyping={() => useCompanionStore.getState().notifyTyping()}
              />
            </div>
          </div>

          <ConsolePanel task={task} lessonId={lesson.id} />
        </div>
      )}

      <UnderHoodPanel open={underHoodOpen} onOpenChange={setUnderHoodOpen} task={isReading ? null : task} />
    </div>
  );
}