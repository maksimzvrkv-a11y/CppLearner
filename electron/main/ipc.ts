import { app, clipboard, desktopCapturer, dialog, ipcMain, shell } from 'electron';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type {
  AiExplainRequest,
  AiExplainResponse,
  AiStatus,
  AiTestResponse,
  AppSettings,
  AssemblyResult,
  AutoBackupInfo,
  BackupExportReport,
  BackupImportPreviewResult,
  BackupImportResult,
  CodeReviewResult,
  CompanionModeSetting,
  CompanionPreset,
  CompanionSettings,
  CompilerInfo,
  HotkeySettings,
  HotkeyStatus,
  LessonBookmark,
  LessonNote,
  LessonProgress,
  MiniQuizQuestion,
  MiniQuizResult,
  RunResult,
  RunTestsResult,
  SanitizerStatus,
  ScratchSnippet,
  SrsRating,
  StudySummary,
  TaskProgress,
  UserProgress
} from '@shared/domain';
import {
  IPC_CHANNELS,
  type AssemblyRequest,
  type BackupAutoRestoreRequest,
  type BackupImportRequest,
  type CodeReadingRequest,
  type CodeReadingResult,
  type CodeReviewRequest,
  type DebugActionRequest,
  type DebugStartRequest,
  type ExportRequest,
  type FormatRequest,
  type FormatResult,
  type ScratchRunRequest,
  type ScratchSaveRequest,
  type ToolchainStatus,
  type ToolchainValidation
} from '@shared/ipc-contracts';
import {
  createSnippetFromTemplate,
  deleteSnippet,
  duplicateSnippet,
  findSnippet,
  renameSnippet,
  setSnippetFileContent,
  updateSnippet
} from '@shared/scratchpad';
import { isLessonBookmarked, setLessonNote, toggleBookmark } from '@shared/lessonExtras';
import { buildStudySummary, bumpActivity, localDateKey } from '@shared/studyStats';
import {
  autoBackupDir,
  createAutoBackup,
  exportBackupToFile,
  importBackupText,
  listAutoBackups,
  previewBackupText,
  readAutoBackup
} from './backup';
import { compileAndRun, runTestSuite, validateSourceFiles } from '../toolchain/compilerRunner';
import { findCompiler, getCompilerInfo } from '../toolchain/findCompiler';
import { findGdb } from '../toolchain/findGdb';
import { findLintTool } from '../toolchain/findLintTools';
import { runClangTidy } from '../toolchain/clangTidy';
import { formatSource } from '../toolchain/clangFormat';
import { compileAssembly } from '../toolchain/assembly';
import { detectSanitizerSupport } from '../toolchain/sanitizers';
import { exportProjectFolder, exportProjectZip } from './exportManager';
import { DebugManager } from './debugManager';
import { CompanionWindowManager } from './companionWindow';
import { encryptSecret, decryptSecret, SecretError, type SafeStorageLike } from './secrets';
import { chatCompletion, AiClientError, validateChatConfig, type ChatConfig } from '../ai/client';
import { runExplain, deriveTopic, shortenAnswer } from '../ai/explain';
import { reviewCard } from '../srs/fsrs';
import { addCard, deckStats, gradeQuizAnswer, makeQuizQuestion, type BuiltQuiz } from '../srs/deck';
import {
  findLesson,
  findTask,
  gradeQuiz,
  gradeReadingAnswer,
  loadCourse,
  taskFiles,
  toPublicCourse,
  type LoadedCourse
} from '../../content/schema/loader';
import type { Task } from '../../content/schema/lesson.schema';
import { defaultState, type PersistedState } from './storage';

export interface IpcDependencies {
  state: PersistedState;
  persist: () => void;
  contentDir: string | null;
  companions: CompanionWindowManager;
  safeStorage: SafeStorageLike;
  /** Каталог userData для автобэкапов (userData/backups). */
  userDataDir: string;
  /** Применить настройки хоткеев (перерегистрация globalShortcut). */
  applyHotkeys: () => void;
  /** Текущий статус хоткеев (для hotkeys:status). */
  hotkeysStatus: () => import('@shared/domain').HotkeyStatus;
}

export interface IpcHandle {
  shutdown: () => Promise<void>;
  /** Запустить «Объяснить экран/буфер» (вызывается глобальным хоткеем). */
  explainScreen: () => Promise<void>;
}

let courseCache: LoadedCourse | null = null;
let courseError: string | null = null;
let toolchainCache: ToolchainStatus | null = null;

function ensureCourse(contentDir: string | null): LoadedCourse | null {
  if (!contentDir) {
    courseError = 'Каталог контента не задан.';
    return null;
  }
  if (!courseCache && !courseError) {
    try {
      courseCache = loadCourse(contentDir);
    } catch (error) {
      courseCache = null;
      courseError = error instanceof Error ? error.message : String(error);
    }
  }
  return courseCache;
}

/**
 * Захватывает скриншот основного экрана через desktopCapturer и возвращает PNG data URL.
 * Возвращает null при недоступности источника или пустом кадре.
 */
async function captureScreenDataUrl(): Promise<string | null> {
  try {
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1920, height: 1080 } });
    const source = sources[0];
    if (!source) return null;
    const thumbnail = source.thumbnail;
    if (!thumbnail || thumbnail.isEmpty()) return null;
    const size = thumbnail.getSize();
    if (size.width <= 0 || size.height <= 0) return null;
    return thumbnail.toDataURL();
  } catch {
    return null;
  }
}

async function toolchainStatus(state: PersistedState): Promise<ToolchainStatus> {
  if (toolchainCache) return toolchainCache;
  const res = await findCompiler(state.settings.compilerPath);
  let debuggerInfo = null;
  try {
    debuggerInfo = res.compiler && res.compiler.mode !== 'wsl' ? await findGdb(res.compiler.path) : await findGdb(null);
  } catch {
    debuggerInfo = null;
  }
  let clangTidy = null;
  let clangFormat = null;
  try {
    clangTidy = await findLintTool('clang-tidy', state.settings.clangTidyPath, res.compiler?.path);
    clangFormat = await findLintTool('clang-format', state.settings.clangFormatPath, res.compiler?.path);
  } catch {
    clangTidy = null;
    clangFormat = null;
  }
  toolchainCache = {
    compiler: res.compiler,
    debugger: debuggerInfo,
    clangTidy,
    clangFormat,
    candidates: res.candidates,
    searched: res.searched,
    message: res.compiler
      ? null
      : 'Компилятор C++ (g++ 13+ / clang++ 17+) не найден. Установите MSYS2/MinGW-w64 или укажите путь в настройках.',
    checkedAt: new Date().toISOString()
  };
  return toolchainCache;
}

async function validateCompilerPath(path: string): Promise<ToolchainValidation> {
  const info: CompilerInfo | null = await getCompilerInfo(path, 'msys');
  if (!info) {
    return { ok: false, error: 'Не удалось распознать версию по `--version`. Проверьте путь к g++/clang++.' };
  }
  if (!info.supportsCpp23) {
    return {
      ok: false,
      error: `Версия ${info.kind} ${info.version} не поддерживает C++23. Нужен gcc 13+ или clang 17+.`
    };
  }
  return { ok: true, compiler: info };
}

function spawnErrorRun(status: ToolchainStatus, message?: string): RunResult {
  return {
    status: 'spawn-error',
    error: message ?? status.message ?? 'Компилятор не найден.',
    compile: null,
    run: null
  };
}

/** Список санитайзеров, которые надо включить: настройка + реальная поддержка компилятора. */
async function enabledSanitizerKinds(
  state: PersistedState,
  compiler: CompilerInfo
): Promise<('address' | 'undefined')[]> {
  if (!state.settings.sanitizersEnabled) return [];
  try {
    const status = await detectSanitizerSupport(compiler);
    const kinds: ('address' | 'undefined')[] = [];
    if (status.address) kinds.push('address');
    if (status.undefined) kinds.push('undefined');
    return kinds;
  } catch {
    return [];
  }
}

function getLessonProgress(state: PersistedState, lessonId: string): LessonProgress {
  const existing = state.progress.lessons[lessonId];
  if (existing) return existing;
  const fresh: LessonProgress = {
    theoryRead: false,
    quizPassed: false,
    tasks: {} as Record<string, TaskProgress>,
    updatedAt: new Date().toISOString()
  };
  state.progress.lessons[lessonId] = fresh;
  return fresh;
}

function updateTaskProgress(
  state: PersistedState,
  lessonId: string,
  taskId: string,
  passed: boolean,
  error?: string
): void {
  const progress = getLessonProgress(state, lessonId);
  const previous = progress.tasks[taskId];
  const now = new Date().toISOString();
  const next: TaskProgress = {
    status: passed ? 'passed' : 'attempted',
    attempts: (previous?.attempts ?? 0) + 1,
    updatedAt: now
  };
  if (!passed && typeof error === 'string' && error.length > 0) {
    next.lastError = error.slice(0, 500);
  }
  progress.tasks[taskId] = next;
  progress.updatedAt = now;
}

function extractTaskFiles(course: LoadedCourse, lessonId: string, taskId: string): {
  task: Task;
  solutionFiles: { name: string; content: string }[];
  cases: { id: string; stdin: string; expectedStdout: string; timeLimitMs: number }[];
  visibleIds: Set<string>;
} | null {
  const task = findTask(course, lessonId, taskId);
  if (!task || (task.kind !== 'code' && task.kind !== 'bug-hunt')) return null;
  const tests = task.tests ?? [];
  return {
    task,
    solutionFiles: taskFiles(task).map((file) => ({ name: file.name, content: file.solution })),
    cases: tests.map((t) => ({
      id: t.id,
      stdin: t.stdin,
      expectedStdout: t.expectedStdout,
      timeLimitMs: t.timeLimitMs ?? task.timeLimitMs
    })),
    visibleIds: new Set(tests.filter((t) => t.visible).map((t) => t.id))
  };
}

const COMPANION_MODES: CompanionModeSetting[] = ['auto', 'overlay', 'widget'];
const COMPANION_PRESETS: CompanionPreset[] = ['cat', 'fox', 'owl', 'custom'];

function applyCompanionPatch(target: CompanionSettings, rawPatch: unknown): void {
  if (!rawPatch || typeof rawPatch !== 'object') return;
  const patch = rawPatch as Record<string, unknown>;
  if (typeof patch.enabled === 'boolean') target.enabled = patch.enabled;
  if (COMPANION_MODES.includes(patch.mode as CompanionModeSetting)) {
    target.mode = patch.mode as CompanionModeSetting;
  }
  if (typeof patch.alwaysOnTop === 'boolean') target.alwaysOnTop = patch.alwaysOnTop;
  if (typeof patch.scale === 'number' && Number.isFinite(patch.scale)) {
    target.scale = Math.round(Math.min(1.6, Math.max(0.7, patch.scale)) * 100) / 100;
  }
  if (typeof patch.compact === 'boolean') target.compact = patch.compact;
  if (COMPANION_PRESETS.includes(patch.preset as CompanionPreset)) target.preset = patch.preset as CompanionPreset;
  if (patch.customImage === null) {
    target.customImage = null;
  } else if (
    typeof patch.customImage === 'string' &&
    patch.customImage.startsWith('data:image/') &&
    patch.customImage.length < 500_000
  ) {
    target.customImage = patch.customImage;
  }
  if (patch.position === null) {
    target.position = null;
  } else if (patch.position && typeof patch.position === 'object') {
    const pos = patch.position as Record<string, unknown>;
    if (typeof pos.x === 'number' && Number.isFinite(pos.x) && typeof pos.y === 'number' && Number.isFinite(pos.y)) {
      target.position = { x: Math.round(pos.x), y: Math.round(pos.y) };
    }
  }
}

export function setupIpc(deps: IpcDependencies): IpcHandle {
  const { state, persist, contentDir, companions, safeStorage } = deps;
  const pendingQuizzes = new Map<string, BuiltQuiz>();

  const handle = (channel: string, fn: (...args: unknown[]) => unknown): void => {
    ipcMain.handle(channel, async (_event, ...args: unknown[]) => fn(...args));
  };

  const notifySettings = (): void => {
    companions.sync();
    companions.broadcastSettings();
  };

  /** Отмечает учебное действие за сегодняшний день (для серии дней в сводке обучения). */
  const touchActivity = (): void => {
    state.activity = bumpActivity(state.activity, localDateKey(new Date()));
  };

  /** Расшифрованный API-ключ (или null, если его нет/он повреждён). */
  const readApiKey = (): { key: string | null; error?: string } => {
    if (!state.aiKeyEncrypted) return { key: null };
    try {
      return { key: decryptSecret(state.aiKeyEncrypted, safeStorage) };
    } catch (error) {
      return {
        key: null,
        error: error instanceof SecretError ? error.message : 'Не удалось расшифровать API-ключ. Введите его заново.'
      };
    }
  };

  const chatConfig = (apiKey: string | null): ChatConfig => ({
    provider: state.settings.ai.provider,
    baseUrl: state.settings.ai.baseUrl,
    model: state.settings.ai.model,
    timeoutMs: state.settings.ai.timeoutMs,
    apiKey
  });

  const aiStatus = (): AiStatus => ({
    settings: state.settings.ai,
    hasApiKey: Boolean(state.aiKeyEncrypted),
    encryptionAvailable: safeStorage.isEncryptionAvailable()
  });

  const deckSnapshot = () => ({ cards: state.srs.cards, stats: deckStats(state.srs.cards) });

  const debugManager = new DebugManager(
    async () => (await toolchainStatus(state)).compiler,
    async (compiler) => {
      const status = await toolchainStatus(state);
      if (status.debugger) return status.debugger;
      return compiler && compiler.mode !== 'wsl' ? findGdb(compiler.path) : null;
    }
  );

  handle(IPC_CHANNELS.appInfo, () => ({
    name: app.getName(),
    version: app.getVersion(),
    platform: process.platform,
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node
  }));

  handle(IPC_CHANNELS.settingsGet, () => state.settings);

  handle(IPC_CHANNELS.settingsUpdate, (rawPatch) => {
    const patch = (rawPatch ?? {}) as Partial<AppSettings>;
    if (
      typeof patch.theme === 'string' &&
      ['dark', 'light', 'system', 'nord', 'dracula', 'monokai', 'forest'].includes(patch.theme)
    ) {
      state.settings.theme = patch.theme;
    }
    if (typeof patch.reducedMotion === 'boolean') state.settings.reducedMotion = patch.reducedMotion;
    if (patch.expandedModules === null) state.settings.expandedModules = null;
    if (Array.isArray(patch.expandedModules)) {
      state.settings.expandedModules = patch.expandedModules
        .filter((item): item is string => typeof item === 'string')
        .slice(0, 12);
    }
    if (patch.compilerPath === null || (typeof patch.compilerPath === 'string' && patch.compilerPath.length > 0)) {
      state.settings.compilerPath = patch.compilerPath;
      toolchainCache = null;
    }
    if (patch.clangTidyPath === null || (typeof patch.clangTidyPath === 'string' && patch.clangTidyPath.length > 0)) {
      state.settings.clangTidyPath = patch.clangTidyPath;
      toolchainCache = null;
    }
    if (patch.clangFormatPath === null || (typeof patch.clangFormatPath === 'string' && patch.clangFormatPath.length > 0)) {
      state.settings.clangFormatPath = patch.clangFormatPath;
      toolchainCache = null;
    }
    if (typeof patch.sanitizersEnabled === 'boolean') {
      state.settings.sanitizersEnabled = patch.sanitizersEnabled;
    }
    if (typeof patch.runTimeoutMs === 'number') {
      state.settings.runTimeoutMs = Math.max(500, Math.min(15000, Math.round(patch.runTimeoutMs)));
    }
    if (typeof patch.compileTimeoutMs === 'number') {
      state.settings.compileTimeoutMs = Math.max(5000, Math.min(120000, Math.round(patch.compileTimeoutMs)));
    }
    if (typeof patch.bookmarksOnly === 'boolean') {
      state.settings.bookmarksOnly = patch.bookmarksOnly;
    }
    if (patch.hotkeys && typeof patch.hotkeys === 'object') {
      const hk = patch.hotkeys as Partial<HotkeySettings>;
      const next: HotkeySettings = { ...state.settings.hotkeys };
      if (typeof hk.enabled === 'boolean') next.enabled = hk.enabled;
      if (typeof hk.toggleOverlay === 'string') next.toggleOverlay = hk.toggleOverlay.trim().slice(0, 80);
      if (typeof hk.explainScreen === 'string') next.explainScreen = hk.explainScreen.trim().slice(0, 80);
      state.settings.hotkeys = next;
      deps.applyHotkeys();
    }
    persist();
    notifySettings();
    return state.settings;
  });

  handle(IPC_CHANNELS.toolchainGet, () => toolchainStatus(state));
  handle(IPC_CHANNELS.toolchainRefresh, () => {
    toolchainCache = null;
    return toolchainStatus(state);
  });
  handle(IPC_CHANNELS.toolchainValidate, (rawPath) => {
    if (typeof rawPath !== 'string' || rawPath.trim().length === 0) {
      return { ok: false, error: 'Путь к компилятору пуст.' };
    }
    return validateCompilerPath(rawPath.trim());
  });

  handle(IPC_CHANNELS.toolchainSanitizers, async (): Promise<SanitizerStatus> => {
    const status = await toolchainStatus(state);
    const compiler = status.compiler;
    if (!compiler) {
      return { address: false, undefined: false, supported: false, checkedAt: new Date().toISOString() };
    }
    return detectSanitizerSupport(compiler);
  });

  handle(IPC_CHANNELS.courseGet, () => {
    const course = ensureCourse(contentDir);
    if (!course) throw new Error(courseError ?? 'Контент курса не загружен.');
    return toPublicCourse(course);
  });

  handle(IPC_CHANNELS.progressGet, () => state.progress);

  handle(IPC_CHANNELS.progressMarkTheory, (rawLessonId) => {
    if (typeof rawLessonId !== 'string' || rawLessonId.length === 0) throw new Error('Неверный lessonId');
    const progress = getLessonProgress(state, rawLessonId);
    progress.theoryRead = true;
    progress.updatedAt = new Date().toISOString();
    touchActivity();
    persist();
    return state.progress;
  });

  handle(IPC_CHANNELS.progressSubmitQuiz, (rawLessonId, rawAnswers) => {
    if (typeof rawLessonId !== 'string') throw new Error('Неверный lessonId');
    const course = ensureCourse(contentDir);
    if (!course) throw new Error(courseError ?? 'Контент курса не загружен.');
    const lesson = findLesson(course, rawLessonId);
    if (!lesson) throw new Error(`Урок не найден: ${rawLessonId}`);
    const answers: Record<string, number> = {};
    if (rawAnswers && typeof rawAnswers === 'object') {
      for (const [key, value] of Object.entries(rawAnswers as Record<string, unknown>)) {
        if (typeof value === 'number' && Number.isInteger(value)) answers[key] = value;
      }
    }
    const result = gradeQuiz(lesson, answers);
    const progress = getLessonProgress(state, rawLessonId);
    progress.quizPassed = result.passed;
    progress.updatedAt = new Date().toISOString();
    touchActivity();
    persist();
    if (result.passed) companions.broadcast({ type: 'happy', message: 'Квиз пройден!' });
    return { passed: result.passed, answers: result.answers, progress: state.progress };
  });

  handle(IPC_CHANNELS.progressRecordTask, (rawLessonId, rawTaskId, rawPassed, rawError) => {
    if (typeof rawLessonId !== 'string' || rawLessonId.length === 0) throw new Error('Неверный lessonId');
    if (typeof rawTaskId !== 'string' || rawTaskId.length === 0) throw new Error('Неверный taskId');
    updateTaskProgress(
      state,
      rawLessonId,
      rawTaskId,
      rawPassed === true,
      typeof rawError === 'string' ? rawError : undefined
    );
    touchActivity();
    persist();
    if (rawPassed === true) companions.broadcast({ type: 'happy', message: 'Задача решена!' });
    return state.progress;
  });

  handle(IPC_CHANNELS.draftsGetAll, () => state.drafts);

  handle(IPC_CHANNELS.draftsSave, (rawTaskId, rawCode) => {
    if (typeof rawTaskId !== 'string' || rawTaskId.length === 0) throw new Error('Неверный ключ черновика');
    if (typeof rawCode !== 'string') throw new Error('Неверный код');
    state.drafts[rawTaskId] = rawCode;
    persist();
  });

  handle(IPC_CHANNELS.codeRun, async (rawReq): Promise<RunResult> => {
    const status = await toolchainStatus(state);
    const compiler = status.compiler;
    if (!compiler) return spawnErrorRun(status);
    const req = (rawReq ?? {}) as { files?: unknown; stdin?: unknown; standard?: unknown; sanitizersEnabled?: unknown };
    const files = Array.isArray(req.files) ? (req.files as { name: string; content: string }[]) : [];
    const invalid = validateSourceFiles(files);
    if (invalid) return spawnErrorRun(status, invalid);
    const stdin = typeof req.stdin === 'string' ? req.stdin : '';
    const standard = req.standard === 'c++20' ? 'c++20' : 'c++23';
    // Санитайзеры: глобальная настройка или тумблер песочницы (любой включённый включает ASan/UBSan).
    const wantSanitizers =
      req.sanitizersEnabled === true || state.settings.sanitizersEnabled;
    try {
      const sanitizers = wantSanitizers
        ? await enabledSanitizerKinds(
            { ...state, settings: { ...state.settings, sanitizersEnabled: true } },
            compiler
          )
        : [];
      return await compileAndRun(files, stdin, { compiler, sanitizers, standard }, state.settings.runTimeoutMs);
    } catch (error) {
      return spawnErrorRun(status, error instanceof Error ? error.message : String(error));
    }
  });

  handle(IPC_CHANNELS.codeRunTests, async (rawReq): Promise<RunTestsResult> => {
    const status = await toolchainStatus(state);
    const compiler = status.compiler;
    const req = (rawReq ?? {}) as { lessonId?: unknown; taskId?: unknown; files?: unknown };
    if (!compiler) {
      return {
        status: 'spawn-error',
        error: status.message ?? 'Компилятор не найден.',
        compile: null,
        results: [],
        allPassed: false,
        timeLimitMs: 3000
      };
    }
    if (
      typeof req.lessonId !== 'string' ||
      typeof req.taskId !== 'string' ||
      !Array.isArray(req.files)
    ) {
      throw new Error('Неверный запрос проверки решения');
    }
    const files = req.files as { name: string; content: string }[];
    const invalid = validateSourceFiles(files);
    if (invalid) {
      return {
        status: 'spawn-error',
        error: invalid,
        compile: null,
        results: [],
        allPassed: false,
        timeLimitMs: 3000
      };
    }
    const course = ensureCourse(contentDir);
    if (!course) throw new Error(courseError ?? 'Контент курса не загружен.');
    const extracted = extractTaskFiles(course, req.lessonId, req.taskId);
    if (!extracted) throw new Error('Задача-программа не найдена в контенте.');
    try {
      const sanitizers = await enabledSanitizerKinds(state, compiler);
      return await runTestSuite(
        files,
        extracted.cases,
        extracted.visibleIds,
        { compiler, sanitizers },
        extracted.task.timeLimitMs
      );
    } catch (error) {
      return {
        status: 'spawn-error',
        error: error instanceof Error ? error.message : String(error),
        compile: null,
        results: [],
        allPassed: false,
        timeLimitMs: extracted.task.timeLimitMs
      };
    }
  });

  handle(IPC_CHANNELS.codeCheckReading, (rawReq): CodeReadingResult => {
    const req = (rawReq ?? {}) as Partial<CodeReadingRequest>;
    if (typeof req.lessonId !== 'string' || typeof req.taskId !== 'string') {
      throw new Error('Неверный запрос проверки ответа');
    }
    const course = ensureCourse(contentDir);
    if (!course) throw new Error(courseError ?? 'Контент курса не загружен.');
    const task = findTask(course, req.lessonId, req.taskId);
    if (!task || task.kind !== 'code-reading') {
      throw new Error('Задача Code Reading не найдена в контенте.');
    }
    const graded = gradeReadingAnswer(task, req.answer);
    updateTaskProgress(
      state,
      req.lessonId,
      req.taskId,
      graded.correct,
      graded.correct ? undefined : 'Неверный ответ'
    );
    persist();
    if (graded.correct) companions.broadcast({ type: 'happy', message: 'Верный ответ!' });
    return {
      correct: graded.correct,
      correctAnswer: graded.correctAnswer,
      explanation: task.explanation ?? '',
      progress: state.progress
    };
  });

  handle(IPC_CHANNELS.codeReview, async (rawReq): Promise<CodeReviewResult> => {
    const status = await toolchainStatus(state);
    const compiler = status.compiler;
    if (!compiler) {
      return {
        ok: false,
        error: status.message ?? 'Компилятор не найден.',
        findings: [],
        rawOutput: '',
        durationMs: 0,
        checkedAt: new Date().toISOString()
      };
    }
    const req = (rawReq ?? {}) as Partial<CodeReviewRequest>;
    const files = Array.isArray(req.files) ? (req.files as { name: string; content: string }[]) : [];
    const invalid = validateSourceFiles(files);
    if (invalid) {
      return {
        ok: false,
        error: invalid,
        findings: [],
        rawOutput: '',
        durationMs: 0,
        checkedAt: new Date().toISOString()
      };
    }
    return runClangTidy(files, compiler, {
      includeStyle: req.includeStyle === true,
      explicitPath: state.settings.clangTidyPath
    });
  });

  handle(IPC_CHANNELS.codeAssembly, async (rawReq): Promise<AssemblyResult> => {
    const status = await toolchainStatus(state);
    const compiler = status.compiler;
    if (!compiler) {
      return {
        ok: false,
        error: status.message ?? 'Компилятор не найден.',
        asm: '',
        asmLines: [],
        mappings: [],
        demangled: '',
        preprocessed: '',
        compiler: 'g++',
        durationMs: 0,
        exitCode: null
      };
    }
    const req = (rawReq ?? {}) as Partial<AssemblyRequest>;
    const files = Array.isArray(req.files) ? (req.files as { name: string; content: string }[]) : [];
    const invalid = validateSourceFiles(files);
    if (invalid) {
      return {
        ok: false,
        error: invalid,
        asm: '',
        asmLines: [],
        mappings: [],
        demangled: '',
        preprocessed: '',
        compiler: `${compiler.kind} ${compiler.version}`,
        durationMs: 0,
        exitCode: null
      };
    }
    return compileAssembly(files, compiler, {
      mainFile: typeof req.mainFile === 'string' ? req.mainFile : undefined,
      includePreprocessed: req.includePreprocessed === true,
      dialect: req.dialect === 'intel' ? 'intel' : 'att'
    });
  });

  handle(IPC_CHANNELS.codeFormat, async (rawReq): Promise<FormatResult> => {
    const req = (rawReq ?? {}) as Partial<FormatRequest>;
    const code = typeof req.code === 'string' ? req.code : '';
    if (typeof req.file !== 'string' || code.length > 200_000) {
      return { ok: false, error: 'Некорректный запрос форматирования' };
    }
    const status = await toolchainStatus(state);
    return formatSource(code, status.compiler, state.settings.clangFormatPath);
  });

  handle(IPC_CHANNELS.projectExport, async (rawReq) => {
    const req = (rawReq ?? {}) as Partial<ExportRequest>;
    const files = Array.isArray(req.files) ? (req.files as { name: string; content: string }[]) : [];
    const invalid = validateSourceFiles(files);
    if (invalid) return { ok: false, error: invalid };
    const projectName = typeof req.projectName === 'string' ? req.projectName : 'cpplearner-project';
    // E2E: нативные диалоги нельзя автоматизировать в Playwright, поэтому при заданном
    // CPPLEARNER_E2E_EXPORT_DIR экспорт сразу пишет в указанный каталог и не открывает проводник.
    const e2eExportDir = process.env.CPPLEARNER_E2E_EXPORT_DIR;
    const deps = {
      showSaveDialog: async (defaultName: string): Promise<string | null> => {
        if (e2eExportDir) return join(e2eExportDir, defaultName);
        const res = await dialog.showSaveDialog({
          title: 'Экспорт проекта в ZIP',
          defaultPath: defaultName,
          filters: [{ name: 'ZIP-архив', extensions: ['zip'] }]
        });
        return res.canceled || !res.filePath ? null : res.filePath;
      },
      showOpenDirectoryDialog: async (): Promise<string | null> => {
        if (e2eExportDir) return e2eExportDir;
        const res = await dialog.showOpenDialog({
          title: 'Куда экспортировать проект',
          properties: ['openDirectory', 'createDirectory']
        });
        return res.canceled || res.filePaths.length === 0 ? null : res.filePaths[0];
      },
      openPath: e2eExportDir ? async () => '' : (path: string) => shell.openPath(path)
    };
    if (req.mode === 'zip') {
      return exportProjectZip(
        { projectName, files: files as { name: string; content: string }[], mode: 'zip' },
        deps
      );
    }
    return exportProjectFolder(
      { projectName, files: files as { name: string; content: string }[], mode: 'folder' },
      deps
    );
  });

  handle(IPC_CHANNELS.debugStart, (rawReq) => {
    const req = (rawReq ?? {}) as Partial<DebugStartRequest>;
    if (
      typeof req.lessonId !== 'string' ||
      typeof req.taskId !== 'string' ||
      !Array.isArray(req.files)
    ) {
      return { ok: false, error: 'Неверный запрос запуска отладки' };
    }
    return debugManager.start({
      lessonId: req.lessonId,
      taskId: req.taskId,
      files: req.files,
      breakpoints: Array.isArray(req.breakpoints) ? req.breakpoints : [],
      watchExpressions: Array.isArray(req.watchExpressions) ? req.watchExpressions : []
    });
  });

  handle(IPC_CHANNELS.debugAction, (rawReq) => {
    const req = (rawReq ?? {}) as Partial<DebugActionRequest>;
    if (typeof req.sessionId !== 'string' || typeof req.action !== 'string') {
      return { ok: false, error: 'Неверный запрос действия отладчика' };
    }
    return debugManager.action(req as DebugActionRequest);
  });

  handle(IPC_CHANNELS.debugStop, async (rawSessionId) => {
    if (typeof rawSessionId !== 'string' || rawSessionId.length === 0) return { ok: false };
    return debugManager.stop(rawSessionId);
  });

  // --- ИИ-компаньон ---
  handle(IPC_CHANNELS.companionStatus, () => companions.status());

  handle(IPC_CHANNELS.companionUpdate, (rawPatch) => {
    applyCompanionPatch(state.settings.companion, rawPatch);
    persist();
    notifySettings();
    return companions.status();
  });

  handle(IPC_CHANNELS.companionNotifyState, (rawState) => {
    if (rawState === 'idle' || rawState === 'sleep') {
      companions.broadcast({ type: 'state', state: rawState });
    }
  });

  handle(IPC_CHANNELS.companionSetPanel, (rawOpen) => {
    if (typeof rawOpen === 'boolean') companions.setPanelOpen(rawOpen);
  });

  handle(IPC_CHANNELS.companionSetMenu, (rawOpen) => {
    if (typeof rawOpen === 'boolean') companions.setMenuOpen(rawOpen);
  });

  handle(IPC_CHANNELS.companionMoveBy, (rawDx, rawDy) => {
    if (typeof rawDx === 'number' && typeof rawDy === 'number') companions.moveBy(rawDx, rawDy);
  });

  handle(IPC_CHANNELS.companionExplainFromOverlay, () => {
    const clipboardText = clipboard.readText().slice(0, 2000);
    companions.requestExplain(clipboardText);
  });

  /**
   * «Объяснить экран/буфер»:
   * - если включён Vision — захватываем скриншот через desktopCapturer и отправляем как image_url;
   * - иначе используем текст из буфера обмена (Ctrl+C перед вызовом);
   * - если буфер пуст и Vision выключен — показываем понятную подсказку.
   * Возвращается наружу (IpcHandle.explainScreen), чтобы её мог вызывать глобальный хоткей.
   */
  const explainScreenHandler = async (): Promise<void> => {
    const vision = state.settings.ai.visionEnabled === true;
    if (vision) {
      const dataUrl = await captureScreenDataUrl();
      if (!dataUrl) {
        companions.broadcast({
          type: 'error',
          message: 'Не удалось захватить экран. Проверьте права на запись экрана для CppLearner (Windows: Параметры → Конфиденциальность → Запись экрана).'
        });
        return;
      }
      const request: AiExplainRequest = {
        context: 'screen',
        selectedText: 'Объясни, что показано на экране, и ответь, что здесь происходит.',
        imageDataUrl: dataUrl
      };
      const { key, error: keyError } = readApiKey();
      if (keyError) {
        companions.broadcast({ type: 'error', message: keyError });
        return;
      }
      if (key === null && state.settings.ai.provider === 'cloud') {
        companions.broadcast({ type: 'error', message: 'Не задан API-ключ для облачного ИИ — откройте настройки и введите ключ.' });
        return;
      }
      companions.broadcast({ type: 'thinking' });
      const response = await runExplain(request, chatConfig(key));
      if (response.ok && response.text) {
        const topic = deriveTopic(request);
        const added = addCard(state.srs.cards, {
          term: topic.term,
          question: topic.question,
          answer: shortenAnswer(response.text)
        });
        state.srs.cards = added.cards;
        persist();
        response.cardId = added.card.id;
        response.cardTerm = added.card.term;
        companions.broadcast({ type: 'talking', text: response.text });
      } else {
        companions.broadcast({ type: 'error', message: response.error ?? 'Не удалось получить ответ от ИИ.' });
      }
      return;
    }

    const clipboardText = clipboard.readText().trim().slice(0, 4000);
    if (!clipboardText) {
      companions.broadcast({
        type: 'info',
        message: 'Буфер обмена пуст. Скопируйте фрагмент текста или кода (Ctrl+C) и нажмите «Объяснить экран/буфер» снова. Чтобы объяснять скриншоты, включите в настройках ИИ опцию «Модель поддерживает изображения (Vision)».'
      });
      return;
    }
    companions.broadcast({ type: 'thinking' });
    const request: AiExplainRequest = {
      context: 'selection',
      selectedText: `Фрагмент из буфера обмена:\n${clipboardText}`
    };
    const { key, error: keyError } = readApiKey();
    if (keyError) {
      companions.broadcast({ type: 'error', message: keyError });
      return;
    }
    const response = await runExplain(request, chatConfig(key));
    if (response.ok && response.text) {
      const topic = deriveTopic(request);
      const added = addCard(state.srs.cards, {
        term: topic.term,
        question: topic.question,
        answer: shortenAnswer(response.text)
      });
      state.srs.cards = added.cards;
      persist();
      response.cardId = added.card.id;
      response.cardTerm = added.card.term;
      companions.broadcast({ type: 'talking', text: response.text });
    } else {
      companions.broadcast({ type: 'error', message: response.error ?? 'Не удалось получить ответ от ИИ.' });
    }
  };

  handle(IPC_CHANNELS.companionExplainScreen, () => explainScreenHandler());

  handle(IPC_CHANNELS.companionOpenMain, () => {
    companions.openMain();
  });

  // --- ИИ-клиент ---
  handle(IPC_CHANNELS.aiStatus, () => aiStatus());

  handle(IPC_CHANNELS.aiUpdate, (rawPatch) => {
    if (rawPatch && typeof rawPatch === 'object') {
      const patch = rawPatch as Record<string, unknown>;
      if (patch.provider === 'ollama' || patch.provider === 'lmstudio' || patch.provider === 'cloud') {
        state.settings.ai.provider = patch.provider;
      }
      if (typeof patch.baseUrl === 'string' && patch.baseUrl.trim().length > 0) {
        state.settings.ai.baseUrl = patch.baseUrl.trim().slice(0, 500);
      }
      if (typeof patch.model === 'string' && patch.model.trim().length > 0) {
        state.settings.ai.model = patch.model.trim().slice(0, 200);
      }
      if (typeof patch.timeoutMs === 'number' && Number.isFinite(patch.timeoutMs)) {
        state.settings.ai.timeoutMs = Math.min(120000, Math.max(3000, Math.round(patch.timeoutMs)));
      }
      if (typeof patch.visionEnabled === 'boolean') state.settings.ai.visionEnabled = patch.visionEnabled;
    }
    persist();
    notifySettings();
    return aiStatus();
  });

  handle(IPC_CHANNELS.aiSetKey, (rawKey) => {
    if (rawKey === null || rawKey === undefined) {
      state.aiKeyEncrypted = null;
      persist();
      return aiStatus();
    }
    if (typeof rawKey !== 'string' || rawKey.trim().length === 0) throw new Error('Пустой API-ключ.');
    state.aiKeyEncrypted = encryptSecret(rawKey.trim(), safeStorage);
    persist();
    return aiStatus();
  });

  handle(IPC_CHANNELS.aiExplain, async (rawReq): Promise<AiExplainResponse> => {
    const req = (rawReq ?? {}) as Partial<AiExplainRequest>;
    const context = ['task', 'theory', 'error', 'selection', 'free'].includes(req.context ?? '')
      ? (req.context as AiExplainRequest['context'])
      : 'free';
    const rawErrors = Array.isArray(req.compilerErrors) ? req.compilerErrors : [];
    const compilerErrors = rawErrors
      .filter((item) => item && typeof item.message === 'string')
      .slice(0, 5)
      .map((item) => ({
        message: item.message.slice(0, 600),
        ...(typeof item.line === 'number' ? { line: item.line } : {}),
        ...(typeof item.column === 'number' ? { column: item.column } : {}),
        ...(typeof item.file === 'string' ? { file: item.file } : {})
      }));
    const explainReq: AiExplainRequest = {
      context,
      ...(typeof req.selectedText === 'string' && req.selectedText.length > 0
        ? { selectedText: req.selectedText.slice(0, 4000) }
        : {}),
      ...(typeof req.code === 'string' && req.code.length > 0 ? { code: req.code.slice(0, 6000) } : {}),
      ...(typeof req.lessonId === 'string' ? { lessonId: req.lessonId } : {}),
      ...(typeof req.lessonTitle === 'string' ? { lessonTitle: req.lessonTitle } : {}),
      ...(typeof req.taskId === 'string' ? { taskId: req.taskId } : {}),
      ...(typeof req.taskTitle === 'string' ? { taskTitle: req.taskTitle } : {}),
      ...(req.taskKind === 'code' || req.taskKind === 'code-reading' ? { taskKind: req.taskKind } : {}),
      ...(typeof req.userLevel === 'string' ? { userLevel: req.userLevel } : {}),
      ...(compilerErrors.length > 0 ? { compilerErrors } : {})
    };

    companions.broadcast({ type: 'thinking' });
    const { key, error: keyError } = readApiKey();
    if (keyError) {
      companions.broadcast({ type: 'error', message: keyError });
      return { ok: false, error: keyError, errorCode: 'config' };
    }
    const response = await runExplain(explainReq, chatConfig(key));
    if (response.ok && response.text) {
      const topic = deriveTopic(explainReq);
      const added = addCard(state.srs.cards, {
        term: topic.term,
        question: topic.question,
        answer: shortenAnswer(response.text),
        ...(explainReq.lessonId !== undefined ? { lessonId: explainReq.lessonId } : {}),
        ...(explainReq.taskId !== undefined ? { taskId: explainReq.taskId } : {})
      });
      state.srs.cards = added.cards;
      persist();
      response.cardId = added.card.id;
      response.cardTerm = added.card.term;
      companions.broadcast({ type: 'talking', text: response.text });
    } else {
      companions.broadcast({ type: 'error', message: response.error ?? 'Не удалось получить ответ от ИИ.' });
    }
    return response;
  });

  handle(IPC_CHANNELS.aiTest, async (): Promise<AiTestResponse> => {
    const { key, error: keyError } = readApiKey();
    if (keyError) return { ok: false, message: keyError, errorCode: 'config' };
    const config = chatConfig(key);
    const configError = validateChatConfig(config);
    if (configError) return { ok: false, message: configError.message, errorCode: configError.code };
    try {
      const answer = await chatCompletion(
        { ...config, timeoutMs: Math.min(config.timeoutMs, 20000) },
        [
          { role: 'system', content: 'Ты — тест подключения. Отвечай кратко.' },
          { role: 'user', content: 'Ответь одним словом: ok' }
        ],
        { temperature: 0 }
      );
      return {
        ok: true,
        message: `Соединение установлено: модель «${config.model}» ответила «${answer.slice(0, 60)}».`
      };
    } catch (error) {
      if (error instanceof AiClientError) return { ok: false, message: error.message, errorCode: error.code };
      return { ok: false, message: error instanceof Error ? error.message : String(error), errorCode: 'http' };
    }
  });

  // --- SRS / колода ---
  handle(IPC_CHANNELS.deckGet, () => deckSnapshot());

  handle(IPC_CHANNELS.deckReview, (rawCardId, rawRating) => {
    if (typeof rawCardId !== 'string') throw new Error('Неверный id карточки');
    const rating = Number(rawRating);
    if (![1, 2, 3, 4].includes(rating)) throw new Error('Недопустимая оценка повторения');
    const card = state.srs.cards.find((item) => item.id === rawCardId);
    if (!card) throw new Error('Карточка не найдена');
    const updated = reviewCard(card, rating as SrsRating);
    state.srs.cards = state.srs.cards.map((item) => (item.id === updated.id ? updated : item));
    persist();
    return deckSnapshot();
  });

  handle(IPC_CHANNELS.deckRemove, (rawCardId) => {
    if (typeof rawCardId !== 'string') throw new Error('Неверный id карточки');
    state.srs.cards = state.srs.cards.filter((item) => item.id !== rawCardId);
    persist();
    return deckSnapshot();
  });

  handle(IPC_CHANNELS.quizGet, (): MiniQuizQuestion | null => {
    const built = makeQuizQuestion(state.srs.cards, randomUUID());
    if (!built) return null;
    pendingQuizzes.set(built.question.id, built);
    while (pendingQuizzes.size > 20) {
      const oldest = pendingQuizzes.keys().next().value;
      if (typeof oldest !== 'string') break;
      pendingQuizzes.delete(oldest);
    }
    companions.broadcast({ type: 'quiz', question: built.question });
    return built.question;
  });

  handle(IPC_CHANNELS.quizAnswer, (rawQuestionId, rawSelectedIndex): MiniQuizResult => {
    if (typeof rawQuestionId !== 'string') throw new Error('Неверный id вопроса');
    const pending = pendingQuizzes.get(rawQuestionId);
    if (!pending) throw new Error('Мини-квиз устарел — запросите новый.');
    const selectedIndex = Number(rawSelectedIndex);
    if (!Number.isInteger(selectedIndex) || selectedIndex < 0 || selectedIndex >= pending.question.options.length) {
      throw new Error('Недопустимый вариант ответа');
    }
    pendingQuizzes.delete(rawQuestionId);
    const graded = gradeQuizAnswer(state.srs.cards, pending.question.cardId, selectedIndex, pending.correctIndex);
    state.srs.cards = graded.cards;
    persist();
    companions.broadcast({ type: 'quiz-result', result: graded.result });
    return graded.result;
  });

  // --- Песочница (Scratchpad) ---
  handle(IPC_CHANNELS.scratchList, (): ScratchSnippet[] => state.snippets);

  handle(IPC_CHANNELS.scratchCreate, (rawTemplateId, rawName) => {
    const templateId = typeof rawTemplateId === 'string' ? rawTemplateId : 'empty';
    const name = typeof rawName === 'string' && rawName.trim().length > 0 ? rawName.trim().slice(0, 120) : undefined;
    const snippet = createSnippetFromTemplate(templateId, { id: `snip-${randomUUID()}`, ...(name ? { name } : {}) });
    state.snippets = [snippet, ...state.snippets];
    persist();
    return { snippets: state.snippets, snippet };
  });

  handle(IPC_CHANNELS.scratchSave, (rawReq) => {
    const req = (rawReq ?? {}) as Partial<ScratchSaveRequest>;
    if (typeof req.id !== 'string' || req.id.length === 0) throw new Error('Неверный id сниппета');
    if (!findSnippet(state.snippets, req.id)) throw new Error('Сниппет не найден');
    if (typeof req.name === 'string') {
      state.snippets = renameSnippet(state.snippets, req.id, req.name);
    }
    if (Array.isArray(req.files) && req.files.length > 0) {
      const current = findSnippet(state.snippets, req.id);
      if (current) {
        // Обновляем содержимое существующих файлов (или добавляем новые) — автосохранение.
        for (const file of req.files as { name: string; content: string }[]) {
          if (!file || typeof file.name !== 'string' || typeof file.content !== 'string') continue;
          if (!current.files.some((item) => item.name === file.name)) {
            state.snippets = updateSnippet(state.snippets, req.id, {
              files: [...current.files, { name: file.name, content: file.content }]
            });
          } else {
            state.snippets = setSnippetFileContent(state.snippets, req.id, file.name, file.content);
          }
        }
      }
    }
    if (req.standard === 'c++20' || req.standard === 'c++23') {
      state.snippets = updateSnippet(state.snippets, req.id, { standard: req.standard });
    }
    if (typeof req.stdin === 'string') {
      state.snippets = updateSnippet(state.snippets, req.id, { stdin: req.stdin });
    }
    if (typeof req.sanitizersEnabled === 'boolean') {
      state.snippets = updateSnippet(state.snippets, req.id, { sanitizersEnabled: req.sanitizersEnabled });
    }
    persist();
    return state.snippets;
  });

  handle(IPC_CHANNELS.scratchRename, (rawId, rawName) => {
    if (typeof rawId !== 'string' || typeof rawName !== 'string' || rawName.trim().length === 0) {
      throw new Error('Неверное имя сниппета');
    }
    state.snippets = renameSnippet(state.snippets, rawId, rawName);
    persist();
    return state.snippets;
  });

  handle(IPC_CHANNELS.scratchDuplicate, (rawId) => {
    if (typeof rawId !== 'string') throw new Error('Неверный id сниппета');
    const result = duplicateSnippet(state.snippets, rawId, { id: `snip-${randomUUID()}` });
    if (result.copy) {
      state.snippets = result.snippets;
      persist();
    }
    return { snippets: state.snippets, copy: result.copy };
  });

  handle(IPC_CHANNELS.scratchDelete, (rawId) => {
    if (typeof rawId !== 'string') throw new Error('Неверный id сниппета');
    state.snippets = deleteSnippet(state.snippets, rawId);
    persist();
    return state.snippets;
  });

  handle(IPC_CHANNELS.scratchRun, async (rawReq): Promise<RunResult> => {
    const status = await toolchainStatus(state);
    const compiler = status.compiler;
    if (!compiler) return spawnErrorRun(status);
    const req = (rawReq ?? {}) as Partial<ScratchRunRequest>;
    const files = Array.isArray(req.files) ? (req.files as { name: string; content: string }[]) : [];
    const invalid = validateSourceFiles(files);
    if (invalid) return spawnErrorRun(status, invalid);
    const stdin = typeof req.stdin === 'string' ? req.stdin : '';
    const standard = req.standard === 'c++20' ? 'c++20' : 'c++23';
    try {
      // Санитайзеры песочницы: тумблер сниппета И глобальная настройка (любой включённый включает).
      const sanitizers =
        req.sanitizersEnabled === true || state.settings.sanitizersEnabled
          ? await enabledSanitizerKinds({ ...state, settings: { ...state.settings, sanitizersEnabled: true } }, compiler)
          : [];
      return await compileAndRun(files, stdin, { compiler, sanitizers, standard }, state.settings.runTimeoutMs);
    } catch (error) {
      return spawnErrorRun(status, error instanceof Error ? error.message : String(error));
    }
  });

  // --- Бэкап и перенос ---
  const backupsDir = autoBackupDir(deps.userDataDir);
  const appVersion = app.getVersion();

  const autoSnapshot = (reason: string): void => {
    try {
      createAutoBackup(state, { dir: backupsDir, reason, appVersion });
    } catch (error) {
      console.warn('[CppLearner] Не удалось создать автобэкап:', error);
    }
  };

  handle(IPC_CHANNELS.backupExport, async (): Promise<BackupExportReport> => {
    const e2e = process.env.CPPLEARNER_E2E_EXPORT_DIR;
    const depsDialog = {
      showSaveDialog: async (defaultName: string): Promise<string | null> => {
        if (e2e) return join(e2e, defaultName);
        const res = await dialog.showSaveDialog({
          title: 'Экспорт бэкапа CppLearner',
          defaultPath: defaultName,
          filters: [{ name: 'Бэкап CppLearner', extensions: ['json'] }]
        });
        return res.canceled || !res.filePath ? null : res.filePath;
      }
    };
    return exportBackupToFile(state, appVersion, depsDialog);
  });

  handle(IPC_CHANNELS.backupPreview, (rawText): BackupImportPreviewResult => {
    return previewBackupText(typeof rawText === 'string' ? rawText : '');
  });

  handle(IPC_CHANNELS.backupImport, (rawReq): BackupImportResult => {
    const req = (rawReq ?? {}) as Partial<BackupImportRequest>;
    if (typeof req.text !== 'string' || req.text.length === 0) {
      return { ok: false, error: 'Файл бэкапа пуст.' };
    }
    const mode = req.mode === 'merge' ? 'merge' : 'replace';
    const keepToolchainPaths = req.keepToolchainPaths !== false;
    // Автоснимок перед каждым импортом — для отката в 1 клик.
    autoSnapshot('before-import');
    const { result, state: nextState } = importBackupText(state, req.text, { mode, keepToolchainPaths });
    if (result.ok && nextState) {
      Object.assign(state, nextState);
      persist();
      toolchainCache = null;
      notifySettings();
    }
    return result;
  });

  handle(IPC_CHANNELS.backupAutoList, (): AutoBackupInfo[] => listAutoBackups(backupsDir));

  handle(IPC_CHANNELS.backupAutoRestore, (rawReq): BackupImportResult => {
    const req = (rawReq ?? {}) as Partial<BackupAutoRestoreRequest>;
    if (typeof req.fileName !== 'string') return { ok: false, error: 'Не указан файл автобэкапа.' };
    let text: string;
    try {
      text = readAutoBackup(backupsDir, req.fileName);
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
    const mode = req.mode === 'merge' ? 'merge' : 'replace';
    const keepToolchainPaths = req.keepToolchainPaths !== false;
    autoSnapshot('before-restore');
    const { result, state: nextState } = importBackupText(state, text, { mode, keepToolchainPaths });
    if (result.ok && nextState) {
      Object.assign(state, nextState);
      persist();
      toolchainCache = null;
      notifySettings();
    }
    return result;
  });

  // --- Закладки и заметки к урокам ---
  handle(IPC_CHANNELS.lessonBookmarksGet, (): LessonBookmark[] => state.bookmarks);

  handle(IPC_CHANNELS.lessonBookmarksToggle, (rawLessonId): LessonBookmark[] => {
    if (typeof rawLessonId !== 'string' || rawLessonId.length === 0) throw new Error('Неверный lessonId');
    state.bookmarks = toggleBookmark(state.bookmarks, rawLessonId);
    persist();
    return state.bookmarks;
  });

  handle(IPC_CHANNELS.lessonNotesGet, (): LessonNote[] => state.notes);

  handle(IPC_CHANNELS.lessonNotesSave, (rawLessonId, rawText): LessonNote[] => {
    if (typeof rawLessonId !== 'string' || rawLessonId.length === 0) throw new Error('Неверный lessonId');
    if (typeof rawText !== 'string') throw new Error('Неверный текст заметки');
    state.notes = setLessonNote(state.notes, rawLessonId, rawText);
    persist();
    notifySettings();
    return state.notes;
  });

  // --- Сводка обучения ---
  handle(IPC_CHANNELS.studySummary, (): StudySummary => {
    const loaded = ensureCourse(contentDir);
    const course = loaded ? toPublicCourse(loaded) : null;
    return buildStudySummary({
      course,
      progress: state.progress,
      deck: { cards: state.srs.cards, stats: deckStats(state.srs.cards) },
      snippets: state.snippets,
      bookmarks: state.bookmarks.map((item) => item.lessonId),
      notes: Object.fromEntries(state.notes.map((note) => [note.lessonId, note.text])),
      activity: state.activity
    });
  });

  // --- Глобальные хоткеи ---
  handle(IPC_CHANNELS.hotkeysStatus, (): HotkeyStatus => deps.hotkeysStatus());

  handle(IPC_CHANNELS.hotkeysUpdate, (rawPatch): HotkeyStatus => {
    if (rawPatch && typeof rawPatch === 'object') {
      const patch = rawPatch as Partial<HotkeySettings>;
      const next: HotkeySettings = { ...state.settings.hotkeys };
      if (typeof patch.enabled === 'boolean') next.enabled = patch.enabled;
      if (typeof patch.toggleOverlay === 'string') next.toggleOverlay = patch.toggleOverlay.trim().slice(0, 80);
      if (typeof patch.explainScreen === 'string') next.explainScreen = patch.explainScreen.trim().slice(0, 80);
      state.settings.hotkeys = next;
      persist();
      deps.applyHotkeys();
      notifySettings();
    }
    return deps.hotkeysStatus();
  });

  // Сброс прогресса: автоснимок перед сбросом, чтобы можно было откатиться.
  handle(IPC_CHANNELS.progressReset, () => {
    autoSnapshot('before-reset');
    state.progress = defaultState().progress;
    persist();
    return state.progress;
  });

  // Импорт в режиме replace меняет ключ ИИ? Нет: aiKeyEncrypted никогда не меняется бэкапом.
  void isLessonBookmarked;

  return {
    explainScreen: () => explainScreenHandler(),
    shutdown: async () => {
      await debugManager.disposeAll();
      companions.dispose();
    }
  };
}

export type { UserProgress };