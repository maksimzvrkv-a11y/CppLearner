import React, { useEffect, useMemo, useState } from 'react';
import {
  Brain,
  Bug,
  Check,
  Copy,
  FileCode2,
  FileDown,
  FolderOpen,
  Hammer,
  Pencil,
  Play,
  Plus,
  ScanSearch,
  Trash2,
  Wand2
} from 'lucide-react';
import { useScratchpadStore } from '../../store/useScratchpadStore';
import { useCourseStore } from '../../store/useCourseStore';
import { useRunnerStore } from '../../store/useRunnerStore';
import { useCompanionStore } from '../../store/useCompanionStore';
import { useToolsStore } from '../../store/useToolsStore';
import { useDebugStore } from '../../store/useDebugStore';
import { CodeEditor } from '../editor/CodeEditor';
import { ConsolePanel } from '../runner/ConsolePanel';
import { UnderHoodPanel } from '../runner/UnderHoodPanel';
import { useResolvedTheme } from '../../lib/theme';
import { cn } from '../../lib/cn';
import { baseName } from '../../lib/format';
import { fileKind, isCmakeName, monacoLanguageFor, primarySourceName } from '@shared/codeFiles';
import { SCRATCH_TEMPLATES } from '@shared/scratchpad';
import type { ProjectFileInput, ScratchSnippet, TaskPublic } from '@shared/domain';
import { Button } from '../ui/Button';

/** Синтетическая задача-обёртка, чтобы переиспользовать ConsolePanel/UnderHoodPanel/DebugView. */
function toSyntheticTask(snippet: ScratchSnippet): TaskPublic {
  return {
    id: `scratch:${snippet.id}`,
    kind: 'code',
    title: `Песочница · ${snippet.name}`,
    statement: '',
    timeLimitMs: 5000,
    files: snippet.files.map((file) => ({ name: file.name, starter: file.content })),
    tests: []
  };
}

export function ScratchpadView(): React.JSX.Element {
  const snippets = useScratchpadStore((s) => s.snippets);
  const activeId = useScratchpadStore((s) => s.activeId);
  const loaded = useScratchpadStore((s) => s.loaded);
  const toolchain = useCourseStore((s) => s.toolchain);
  const showToast = useCourseStore((s) => s.showToast);
  const resolvedTheme = useResolvedTheme();

  const busyRun = useRunnerStore((s) => s.busy);
  const runResult = useRunnerStore((s) => s.runResult);
  const resultTaskId = useRunnerStore((s) => s.resultTaskId);
  const setSyntheticSources = useRunnerStore((s) => s.setSyntheticSources);
  const setSyntheticFile = useRunnerStore((s) => s.setSyntheticFile);
  const setStdin = useRunnerStore((s) => s.setStdin);

  const reviewing = useToolsStore((s) => s.reviewing);
  const runReview = useToolsStore((s) => s.runReview);
  const sanitizers = useToolsStore((s) => s.sanitizers);
  const checkSanitizers = useToolsStore((s) => s.checkSanitizers);

  const debugSessionTaskId = useDebugStore((s) => s.sessionTaskId);
  const debugStarting = useDebugStore((s) => s.starting);
  const debugBusy = useDebugStore((s) => s.busy);

  const [activeFile, setActiveFile] = useState<string>('main.cpp');
  const [templateId, setTemplateId] = useState<string>(SCRATCH_TEMPLATES[0].id);
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [underHoodOpen, setUnderHoodOpen] = useState(false);
  const [formatting, setFormatting] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (!loaded) void useScratchpadStore.getState().load().catch(() => undefined);
  }, [loaded]);

  useEffect(() => {
    if (!sanitizers.supported && sanitizers.checkedAt === '') void checkSanitizers();
  }, [sanitizers, checkSanitizers]);

  const snippet = useMemo(() => snippets.find((item) => item.id === activeId) ?? null, [snippets, activeId]);
  const syntheticId = snippet ? `scratch:${snippet.id}` : '';
  const syntheticTask = useMemo(() => (snippet ? toSyntheticTask(snippet) : null), [snippet]);

  // При смене сниппета — выбираем main.cpp (или первый файл) и сбрасываем переименование.
  useEffect(() => {
    if (!snippet) return;
    const names = snippet.files.map((f) => f.name);
    setActiveFile((current) => (names.includes(current) ? current : names.includes('main.cpp') ? 'main.cpp' : (names[0] ?? 'main.cpp')));
    setRenaming(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snippet?.id]);

  // Синхронизируем исходники синтетической задачи с текущим сниппетом (запуск/отладка/Панели).
  useEffect(() => {
    if (!snippet) return;
    const taskId = `scratch:${snippet.id}`;
    setSyntheticSources(taskId, Object.fromEntries(snippet.files.map((f) => [f.name, f.content])));
    setStdin(taskId, snippet.stdin ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syntheticId, snippet?.files, snippet?.stdin]);

  // Если для этого сниппета осталась debug-сессия другого сниппета — остановим.
  useEffect(() => {
    if (!debugSessionTaskId || debugSessionTaskId === syntheticId) return;
    if (!debugSessionTaskId.startsWith('scratch:')) return;
    void useDebugStore.getState().stopDebug();
  }, [syntheticId, debugSessionTaskId]);

  if (!snippet) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-5 p-8" data-testid="scratchpad-empty">
        <div className="max-w-lg text-center">
          <h2 className="text-lg font-semibold text-fg">Песочница</h2>
          <p className="mt-1 text-sm text-muted">
            Свободная среда для экспериментов: создайте сниппет из шаблона, пишите C++, запускайте, отлаживайте и
            форматируйте код — без привязки к порядку уроков.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <select
            data-testid="scratch-template-select"
            value={templateId}
            onChange={(e) => setTemplateId(e.target.value)}
            className="rounded-xl border border-border bg-surface px-3 py-2 text-xs text-fg outline-none focus:border-accent/60"
          >
            {SCRATCH_TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
          <Button
            variant="primary"
            data-testid="scratch-create-button"
            onClick={() => void useScratchpadStore.getState().createFromTemplate(templateId)}
          >
            <Plus size={15} /> Создать сниппет
          </Button>
        </div>
      </div>
    );
  }

  const files: ProjectFileInput[] = snippet.files.map((f) => ({ name: f.name, content: f.content }));
  const currentFile = snippet.files.find((f) => f.name === activeFile) ?? snippet.files[0];
  const currentFileName = currentFile?.name ?? primarySourceName(files);
  const isCmakeFile = isCmakeName(currentFileName);

  const mine = resultTaskId === syntheticId;
  const compile = mine ? (runResult?.compile ?? null) : null;
  const diagnostics = (compile?.diagnostics ?? []).filter((d) => baseName(d.file) === currentFileName);

  const filesSignature = files.map((f) => `${f.name}:${f.content}`).join('\u0000');

  const handleRun = (): void => {
    if (!syntheticTask || busyRun) return;
    setSyntheticSources(syntheticId, Object.fromEntries(snippet.files.map((f) => [f.name, f.content])));
    setStdin(syntheticId, snippet.stdin ?? '');
    useRunnerStore.getState().setConsoleOpen(true);
    void useRunnerStore
      .getState()
      .run(syntheticTask, { standard: snippet.standard, sanitizersEnabled: snippet.sanitizersEnabled });
  };

  const handleDebug = async (): Promise<void> => {
    if (!syntheticTask || !toolchain?.debugger || debugStarting || debugBusy) return;
    if (files.some((file) => isCmakeName(file.name))) {
      showToast('Отладка CMake-проекта из песочницы не поддерживается — используйте обычный или многофайловый шаблон', 'info');
      return;
    }
    setSyntheticSources(syntheticId, Object.fromEntries(snippet.files.map((f) => [f.name, f.content])));
    useRunnerStore.getState().setConsoleOpen(true);
    useRunnerStore.getState().setConsoleTab('debug');
    await useDebugStore.getState().startDebug(snippet.id, syntheticTask);
  };

  const handleReview = async (): Promise<void> => {
    if (!syntheticTask || reviewing) return;
    useRunnerStore.getState().setConsoleOpen(true);
    useRunnerStore.getState().setConsoleTab('review');
    await runReview(syntheticTask, files);
    showToast('Код-ревью завершено', 'info');
  };

  const handleFormat = async (): Promise<void> => {
    if (isCmakeFile) return;
    const code = currentFile?.content ?? '';
    setFormatting(true);
    try {
      const res = await window.api.code.format({ file: currentFileName, code });
      if (res.ok && res.code !== undefined) {
        useScratchpadStore.getState().updateFileLocal(snippet.id, currentFileName, res.code);
        setSyntheticFile(syntheticId, currentFileName, res.code);
        void window.api.scratch.save({ id: snippet.id, files: [{ name: currentFileName, content: res.code }] }).catch(() => undefined);
        showToast('Код отформатирован', 'success');
      } else {
        showToast(res.error ?? 'Не удалось отформатировать код', 'error');
      }
    } catch (error) {
      showToast(`Не удалось отформатировать код: ${error instanceof Error ? error.message : String(error)}`, 'error');
    } finally {
      setFormatting(false);
    }
  };

  const handleExport = async (mode: 'zip' | 'folder'): Promise<void> => {
    setExporting(true);
    try {
      const res = await window.api.project.export({ projectName: `scratch-${snippet.name}`, files, mode });
      if (res.ok && res.path) {
        showToast(mode === 'zip' ? `Архив сохранён: ${res.fileName ?? 'scratch.zip'}` : 'Проект экспортирован и открыт в папке', 'success');
      } else if (!res.ok) {
        showToast(res.error ?? 'Экспорт отменён', 'error');
      }
    } catch (error) {
      showToast(`Не удалось экспортировать: ${error instanceof Error ? error.message : String(error)}`, 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleExplain = async (): Promise<void> => {
    const errors = (compile?.diagnostics ?? [])
      .filter((d) => d.severity === 'error' || d.severity === 'fatal' || d.severity === 'linker')
      .slice(0, 4)
      .map((d) => ({
        message: d.translated ? `${d.translated.headline}: ${d.translated.detail}` : d.message,
        ...(d.line !== null ? { line: d.line } : {}),
        ...(d.column !== null ? { column: d.column } : {}),
        ...(d.file ? { file: baseName(d.file) ?? d.file } : {})
      }));
    const main = files.find((f) => f.name === currentFileName) ?? files[0];
    try {
      const res = await window.api.ai.explain({
        context: errors.length > 0 ? 'error' : 'task',
        taskTitle: `Песочница: ${snippet.name}`,
        code: (main?.content ?? '').slice(0, 6000),
        ...(errors.length > 0 ? { compilerErrors: errors } : {}),
        selectedText: `Объясни код из песочницы «${snippet.name}»${errors.length > 0 ? ' и ошибки компиляции' : ''}`
      });
      if (!res.ok) showToast(res.error ?? 'ИИ не ответил', 'error');
    } catch (error) {
      showToast(`Ошибка ИИ: ${error instanceof Error ? error.message : String(error)}`, 'error');
    }
  };

  return (
    <div className="flex h-full min-h-0" data-testid="scratchpad-view" data-files-signature={filesSignature}>
      <aside
        className="flex w-[250px] shrink-0 flex-col border-r border-border bg-surface/50"
        data-testid="scratch-sidebar"
      >
        <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
            Сниппеты ({snippets.length})
          </span>
          <div className="flex items-center gap-1">
            <select
              data-testid="scratch-template-select"
              value={templateId}
              onChange={(e) => setTemplateId(e.target.value)}
              className="max-w-[104px] rounded-lg border border-border bg-surface px-1.5 py-1 text-[10px] text-fg outline-none"
              title="Шаблон нового сниппета"
            >
              {SCRATCH_TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
            <button
              type="button"
              data-testid="scratch-create-button"
              onClick={() => void useScratchpadStore.getState().createFromTemplate(templateId)}
              title="Создать сниппет из шаблона"
              className="grid h-7 w-7 place-items-center rounded-lg bg-accent/15 text-accent transition-colors hover:bg-accent/25"
            >
              <Plus size={14} />
            </button>
          </div>
        </div>

        <ul className="flex-1 space-y-1 overflow-y-auto p-2">
          {snippets.map((item) => {
            const active = item.id === snippet.id;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  data-testid={`scratch-item-${item.id}`}
                  data-active={active ? 'true' : 'false'}
                  onClick={() => useScratchpadStore.getState().select(item.id)}
                  className={cn(
                    'flex w-full flex-col gap-0.5 rounded-xl px-2.5 py-2 text-left transition-colors',
                    active ? 'bg-surface-2 ring-1 ring-border' : 'text-muted hover:bg-surface-2/60 hover:text-fg'
                  )}
                >
                  <span className={cn('truncate text-sm font-medium', active ? 'text-fg' : '')}>{item.name}</span>
                  <span className="truncate text-[10px] text-muted">
                    {item.projectType} · {item.standard} ·{' '}
                    {new Date(item.updatedAt).toLocaleString('ru-RU', {
                      day: '2-digit',
                      month: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit'
                    })}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>

        <div className="border-t border-border px-3 py-2 text-[10px] uppercase tracking-wider text-muted">Шаблоны</div>
        <div className="grid grid-cols-1 gap-1 px-2 pb-2">
          {SCRATCH_TEMPLATES.map((t) => (
            <button
              key={t.id}
              type="button"
              data-testid={`scratch-quick-template-${t.id}`}
              onClick={() => void useScratchpadStore.getState().createFromTemplate(t.id)}
              title={t.description}
              className="truncate rounded-lg px-2 py-1 text-left text-[11px] text-muted transition-colors hover:bg-surface-2 hover:text-fg"
            >
              {t.title}
            </button>
          ))}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-2 border-b border-border bg-surface/60 px-4 py-2.5">
          <Button
            variant="primary"
            size="sm"
            data-testid="scratch-run-button"
            loading={busyRun === 'run'}
            disabled={busyRun !== null}
            onClick={handleRun}
            title="Скомпилировать и запустить (Ctrl+Enter)"
          >
            {busyRun !== 'run' && <Play size={14} />} Запустить
          </Button>
          <Button
            variant="secondary"
            size="sm"
            data-testid="scratch-debug-button"
            loading={debugStarting}
            disabled={busyRun !== null || debugStarting || debugBusy || !toolchain?.debugger || isCmakeFile}
            onClick={() => void handleDebug()}
            title="Собрать с -g -O0 и запустить под отладчиком gdb (F9 — точка останова)"
          >
            {!debugStarting && <Bug size={14} />} Отладка
          </Button>
          <Button
            variant="secondary"
            size="sm"
            data-testid="scratch-review-button"
            loading={reviewing}
            disabled={busyRun !== null || reviewing || !toolchain?.clangTidy}
            onClick={() => void handleReview()}
            title="Код-ревью clang-tidy + Core Guidelines"
          >
            {!reviewing && <ScanSearch size={14} />} Код-ревью
          </Button>
          <Button
            variant="ghost"
            size="sm"
            data-testid="scratch-underhood-button"
            disabled={busyRun !== null}
            onClick={() => setUnderHoodOpen(true)}
            title="Режим «Под капотом»: ассемблер g++ -S"
          >
            <Hammer size={14} /> Под капотом
          </Button>
          <Button
            variant="ghost"
            size="sm"
            data-testid="scratch-format-button"
            loading={formatting}
            disabled={busyRun !== null || isCmakeFile}
            onClick={() => void handleFormat()}
            title="Отформатировать текущий файл через clang-format"
          >
            {!formatting && <Wand2 size={14} />} Формат
          </Button>
          <Button
            variant="ghost"
            size="sm"
            data-testid="scratch-explain-button"
            onClick={() => void handleExplain()}
            title="Объяснить активный код и ошибки через ИИ-наставника"
          >
            <Brain size={14} /> Объясни
          </Button>
          <Button
            variant="ghost"
            size="sm"
            data-testid="scratch-export-zip-button"
            loading={exporting}
            disabled={busyRun !== null}
            onClick={() => void handleExport('zip')}
            title="Экспортировать сниппет в ZIP (CMakeLists.txt + README.md)"
          >
            {!exporting && <FileDown size={14} />} Экспорт (.zip)
          </Button>
          <Button
            variant="ghost"
            size="sm"
            data-testid="scratch-export-folder-button"
            disabled={busyRun !== null || exporting}
            onClick={() => void handleExport('folder')}
            title="Открыть проект в папке"
          >
            <FolderOpen size={14} /> Открыть в папке
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b border-border bg-surface/40 px-4 py-2 text-xs">
          {renaming ? (
            <div className="flex items-center gap-1.5">
              <input
                data-testid="scratch-name-input"
                value={renameValue}
                autoFocus
                onChange={(e) => setRenameValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    void useScratchpadStore.getState().rename(snippet.id, renameValue);
                    setRenaming(false);
                  }
                  if (e.key === 'Escape') setRenaming(false);
                }}
                className="w-56 rounded-lg border border-accent/50 bg-surface px-2 py-1 text-xs text-fg outline-none"
              />
              <button
                type="button"
                data-testid="scratch-name-save"
                onClick={() => {
                  void useScratchpadStore.getState().rename(snippet.id, renameValue);
                  setRenaming(false);
                }}
                className="grid h-7 w-7 place-items-center rounded-lg bg-accent/15 text-accent"
                title="Сохранить имя"
              >
                <Check size={14} />
              </button>
              <button
                type="button"
                onClick={() => setRenaming(false)}
                className="rounded-lg px-2 py-1 text-[11px] text-muted hover:text-fg"
              >
                Отмена
              </button>
            </div>
          ) : (
            <button
              type="button"
              data-testid="scratch-rename-button"
              data-snippet-name={snippet.name}
              onClick={() => {
                setRenameValue(snippet.name);
                setRenaming(true);
              }}
              className="flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2 py-1 font-medium text-fg transition-colors hover:border-accent/40"
              title="Переименовать сниппет"
            >
              <Pencil size={12} /> {snippet.name}
            </button>
          )}
          <button
            type="button"
            data-testid="scratch-duplicate-button"
            onClick={() => void useScratchpadStore.getState().duplicate(snippet.id)}
            className="flex items-center gap-1 rounded-lg border border-border bg-surface px-2 py-1 text-muted transition-colors hover:text-fg"
            title="Дублировать сниппет"
          >
            <Copy size={12} /> Дублировать
          </button>
          <button
            type="button"
            data-testid="scratch-delete-button"
            onClick={() => {
              void useScratchpadStore.getState().remove(snippet.id);
              showToast('Сниппет удалён', 'info');
            }}
            className="flex items-center gap-1 rounded-lg border border-danger/40 bg-danger/10 px-2 py-1 text-danger transition-colors hover:bg-danger/20"
            title="Удалить сниппет"
          >
            <Trash2 size={12} /> Удалить
          </button>

          <label htmlFor="scratch-standard" className="ml-2 text-[11px] text-muted">
            Стандарт
          </label>
          <select
            id="scratch-standard"
            data-testid="scratch-standard"
            value={snippet.standard}
            onChange={(e) =>
              void useScratchpadStore.getState().updateStandard(snippet.id, e.target.value as 'c++20' | 'c++23')
            }
            className="rounded-lg border border-border bg-surface px-2 py-1 text-[11px] text-fg outline-none focus:border-accent/60"
          >
            <option value="c++23">C++23</option>
            <option value="c++20">C++20</option>
          </select>

          <button
            type="button"
            role="switch"
            aria-checked={snippet.sanitizersEnabled}
            data-testid="scratch-sanitizers-toggle"
            disabled={!sanitizers.supported}
            onClick={() => void useScratchpadStore.getState().updateSanitizers(snippet.id, !snippet.sanitizersEnabled)}
            className={cn(
              'flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] transition-colors',
              snippet.sanitizersEnabled ? 'border-accent/60 bg-accent/10 text-fg' : 'border-border bg-surface text-muted',
              !sanitizers.supported && 'cursor-not-allowed opacity-40'
            )}
            title="Санитайзеры ASan/UBSan для запуска"
          >
            ASan/UBSan: {snippet.sanitizersEnabled ? 'вкл' : 'выкл'}
          </button>

          <span className="ml-auto flex items-center gap-2 text-[11px] text-muted">
            <span className="rounded-lg border border-border bg-surface px-2 py-1 font-mono" data-testid="scratch-filename">
              {currentFileName}
            </span>
            <span className="hidden xl:inline">
              Ctrl+Enter — запуск · F9 — точка останова{debugSessionTaskId === syntheticId ? ' · отладка активна' : ''}
            </span>
          </span>
        </div>

        <div className="flex min-h-0 flex-1">
          <div
            className="flex w-[164px] shrink-0 flex-col border-r border-border bg-surface/50 py-2"
            data-testid="scratch-file-tree"
            aria-label="Файлы сниппета"
          >
            <div className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted">Файлы</div>
            <ul className="space-y-0.5 px-1.5">
              {files.map((file) => {
                const active = file.name === currentFileName;
                const kind = fileKind(file.name);
                return (
                  <li key={file.name}>
                    <button
                      type="button"
                      data-testid={`scratch-file-tab-${file.name}`}
                      data-file-kind={kind}
                      data-active={active ? 'true' : 'false'}
                      title={file.name}
                      onClick={() => setActiveFile(file.name)}
                      className={cn(
                        'flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left font-mono text-[11px] transition-colors',
                        active ? 'bg-surface-2 text-fg ring-1 ring-border' : 'text-muted hover:bg-surface-2/60 hover:text-fg'
                      )}
                    >
                      <FileCode2
                        size={13}
                        className={cn(
                          'shrink-0',
                          kind === 'cmake'
                            ? 'text-slate-300/90'
                            : kind === 'module'
                              ? 'text-violet-300/90'
                              : kind === 'header'
                                ? 'text-amber-300/90'
                                : 'text-sky-300/90'
                        )}
                      />
                      <span className="truncate">{file.name}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="mt-auto px-3 pt-3 text-[10px] leading-relaxed text-muted">
              {snippet.projectType === 'cmake'
                ? 'Сборка через CMake + Ninja (цель main).'
                : snippet.projectType === 'module'
                  ? 'C++20-модуль .ixx собирается через g++ -fmodules-ts.'
                  : snippet.projectType === 'threads'
                    ? 'Многопоточность: std::thread + std::mutex.'
                    : 'Свободный эксперимент без проверки уроков.'}
            </div>
          </div>

          <div className="min-h-0 min-w-0 flex-1" data-testid="scratch-editor-container">
            <CodeEditor
              key={`${snippet.id}:${currentFileName}`}
              value={currentFile?.content ?? ''}
              onChange={(value) => {
                useScratchpadStore.getState().updateFileLocal(snippet.id, currentFileName, value);
                setSyntheticFile(syntheticId, currentFileName, value);
                useCompanionStore.getState().notifyTyping();
              }}
              theme={resolvedTheme}
              language={monacoLanguageFor(currentFileName)}
              diagnostics={diagnostics}
              onRun={handleRun}
              onRunTests={handleRun}
              breakpoints={[]}
              onToggleBreakpoint={() => undefined}
              debugLine={null}
              onTyping={() => useCompanionStore.getState().notifyTyping()}
            />
          </div>
        </div>

        {syntheticTask && (
          <ConsolePanel
            task={syntheticTask}
            lessonId={snippet.id}
            hideTests
            onStdinChange={(value) => useScratchpadStore.getState().updateStdin(snippet.id, value)}
          />
        )}
      </div>

      {syntheticTask && (
        <UnderHoodPanel
          open={underHoodOpen}
          onOpenChange={setUnderHoodOpen}
          task={syntheticTask}
          filesOverride={files}
        />
      )}
    </div>
  );
}

export default ScratchpadView;
