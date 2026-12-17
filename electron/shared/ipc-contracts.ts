import type {
  AiExplainRequest,
  AiExplainResponse,
  AiSettings,
  AiStatus,
  AiTestResponse,
  AppSettings,
  AssemblyResult,
  AutoBackupInfo,
  BackupExportReport,
  BackupImportOptions,
  BackupImportPreviewResult,
  BackupImportResult,
  CodeReviewResult,
  CompanionSettings,
  CompanionStatus,
  CompileResult,
  CompilerInfo,
  CoursePublic,
  DebugBreakpoint,
  DebugState,
  DeckSnapshot,
  GdbInfo,
  HotkeySettings,
  HotkeyStatus,
  LessonBookmark,
  LessonNote,
  LessonProgress,
  LintToolInfo,
  MiniQuizQuestion,
  MiniQuizResult,
  ProjectFileInput,
  QuizAnswer,
  RunResult,
  RunTestsResult,
  SanitizerStatus,
  ScratchSnippet,
  SrsRating,
  StudySummary,
  UserProgress
} from './domain';

export const IPC_CHANNELS = {
  appInfo: 'app:info',
  settingsGet: 'settings:get',
  settingsUpdate: 'settings:update',
  toolchainGet: 'toolchain:get',
  toolchainRefresh: 'toolchain:refresh',
  toolchainValidate: 'toolchain:validate',
  courseGet: 'course:get',
  progressGet: 'progress:get',
  progressMarkTheory: 'progress:mark-theory',
  progressSubmitQuiz: 'progress:submit-quiz',
  progressRecordTask: 'progress:record-task',
  progressReset: 'progress:reset',
  draftsGetAll: 'drafts:get-all',
  draftsSave: 'drafts:save',
  codeRun: 'code:run',
  codeRunTests: 'code:run-tests',
  codeCheckReading: 'code:check-reading',
  codeReview: 'code:review',
  codeAssembly: 'code:assembly',
  codeFormat: 'code:format',
  projectExport: 'project:export',
  toolchainSanitizers: 'toolchain:sanitizers',
  debugStart: 'debug:start',
  debugAction: 'debug:action',
  debugStop: 'debug:stop',
  companionStatus: 'companion:status',
  companionUpdate: 'companion:update',
  companionNotifyState: 'companion:notify-state',
  companionSetPanel: 'companion:set-panel',
  companionSetMenu: 'companion:set-menu',
  companionMoveBy: 'companion:move-by',
  companionExplainFromOverlay: 'companion:explain-from-overlay',
  companionExplainScreen: 'companion:explain-screen',
  companionOpenMain: 'companion:open-main',
  aiStatus: 'ai:status',
  aiUpdate: 'ai:update',
  aiSetKey: 'ai:set-key',
  aiExplain: 'ai:explain',
  aiTest: 'ai:test',
  deckGet: 'srs:get-deck',
  deckReview: 'srs:review',
  deckRemove: 'srs:remove',
  quizGet: 'srs:get-quiz',
  quizAnswer: 'srs:answer-quiz',
  scratchList: 'scratch:list',
  scratchCreate: 'scratch:create',
  scratchSave: 'scratch:save',
  scratchRename: 'scratch:rename',
  scratchDuplicate: 'scratch:duplicate',
  scratchDelete: 'scratch:delete',
  scratchRun: 'scratch:run',
  backupExport: 'backup:export',
  backupPreview: 'backup:preview',
  backupImport: 'backup:import',
  backupAutoList: 'backup:auto-list',
  backupAutoRestore: 'backup:auto-restore',
  lessonBookmarksGet: 'lesson:bookmarks-get',
  lessonBookmarksToggle: 'lesson:bookmarks-toggle',
  lessonNotesGet: 'lesson:notes-get',
  lessonNotesSave: 'lesson:notes-save',
  studySummary: 'study:summary',
  hotkeysStatus: 'hotkeys:status',
  hotkeysUpdate: 'hotkeys:update'
} as const;

/** События, которые главный процесс шлёт рендереру (main → renderer). */
export const IPC_EVENTS = {
  companionEvent: 'companion:event',
  settingsChanged: 'settings:changed'
} as const;

export interface AppInfo {
  name: string;
  version: string;
  platform: string;
  electron: string;
  chrome: string;
  node: string;
}

export interface ToolchainStatus {
  compiler: CompilerInfo | null;
  debugger: GdbInfo | null;
  clangTidy: LintToolInfo | null;
  clangFormat: LintToolInfo | null;
  candidates: CompilerInfo[];
  searched: string[];
  /** Человекочитаемое пояснение, если компилятор не найден. */
  message: string | null;
  checkedAt: string;
}

export interface ToolchainValidation {
  ok: boolean;
  compiler?: CompilerInfo;
  error?: string;
}

export interface QuizSubmitResult {
  passed: boolean;
  answers: Record<string, QuizAnswer>;
  progress: UserProgress;
}

export interface RunRequest {
  files: ProjectFileInput[];
  stdin: string;
  /** Стандарт C++ (по умолчанию c++23; песочница позволяет выбрать c++20). */
  standard?: 'c++20' | 'c++23';
  /** Переопределить санитайзеры для конкретного запуска (песочница). */
  sanitizersEnabled?: boolean;
}

export interface RunTestsRequest {
  lessonId: string;
  taskId: string;
  files: ProjectFileInput[];
}

export interface CodeReadingRequest {
  lessonId: string;
  taskId: string;
  /** Для questionType='output' — текст ответа, для 'ub' — индекс выбранного варианта. */
  answer: string | number;
}

export interface CodeReviewRequest {
  files: ProjectFileInput[];
  /** Включить проверку правил производительности/стиля (default: false — только корректность). */
  includeStyle?: boolean;
}

export interface FormatRequest {
  file: string;
  code: string;
}

export interface FormatResult {
  ok: boolean;
  /** Отформатированный код (только при ok). */
  code?: string;
  error?: string;
}

export interface ExportRequest {
  /** Название проекта (для папки/архива). */
  projectName: string;
  files: ProjectFileInput[];
  /** 'zip' — сохранить архив через диалог; 'folder' — извлечь в папку и открыть её. */
  mode: 'zip' | 'folder';
}

export interface ExportResult {
  ok: boolean;
  /** Путь к созданному zip или папке. */
  path?: string;
  /** Для zip: имя сохранённого файла (для UI-подсказки). */
  fileName?: string;
  error?: string;
}

export interface AssemblyRequest {
  files: ProjectFileInput[];
  /** Имя файла, для которого строить ассемблер (по умолчанию первый .cpp). */
  mainFile?: string;
  /** Вернуть препроцессированный исходник (раскрытие макросов). */
  includePreprocessed?: boolean;
  /** Стиль ассемблера: 'att' (по умолчанию) или 'intel'. */
  dialect?: 'att' | 'intel';
}

export interface CodeReadingResult {
  correct: boolean;
  /** Правильный ответ (показывается после проверки). */
  correctAnswer: string;
  explanation: string;
  progress: UserProgress;
}

export interface DebugStartRequest {
  lessonId: string;
  taskId: string;
  files: ProjectFileInput[];
  breakpoints: DebugBreakpoint[];
  watchExpressions: string[];
}

export interface DebugStartResponse {
  ok: boolean;
  error?: string;
  compile?: CompileResult;
  state?: DebugState;
}

export type DebugActionName =
  | 'continue'
  | 'next'
  | 'step'
  | 'finish'
  | 'restart'
  | 'set-breakpoints'
  | 'set-watch'
  | 'select-frame';

export interface DebugActionRequest {
  sessionId: string;
  action: DebugActionName;
  breakpoints?: DebugBreakpoint[];
  watchExpressions?: string[];
  frameLevel?: number;
}

export interface DebugActionResponse {
  ok: boolean;
  error?: string;
  state?: DebugState;
}

export interface LessonCompletionInfo {
  completed: boolean;
  progress: LessonProgress;
}

// --- Песочница (Scratchpad) ---

export interface ScratchRunRequest {
  files: ProjectFileInput[];
  stdin: string;
  standard: 'c++20' | 'c++23';
  sanitizersEnabled: boolean;
}

export interface ScratchState {
  snippets: ScratchSnippet[];
}

export interface ScratchSaveRequest {
  id: string;
  files?: ProjectFileInput[];
  name?: string;
  standard?: 'c++20' | 'c++23';
  stdin?: string;
  sanitizersEnabled?: boolean;
}

// --- Бэкап ---

export interface BackupImportRequest extends BackupImportOptions {
  text: string;
}

export interface BackupPreviewRequest {
  text: string;
}

export interface BackupAutoRestoreRequest {
  fileName: string;
  mode: BackupImportOptions['mode'];
  keepToolchainPaths: boolean;
}

export interface LessonExtrasState {
  bookmarks: LessonBookmark[];
  notes: LessonNote[];
}

export interface CppLearnerApi {
  app: {
    info(): Promise<AppInfo>;
  };
  settings: {
    get(): Promise<AppSettings>;
    update(patch: Partial<AppSettings>): Promise<AppSettings>;
    onChanged(cb: (settings: AppSettings) => void): () => void;
  };
  toolchain: {
    get(): Promise<ToolchainStatus>;
    refresh(): Promise<ToolchainStatus>;
    validate(path: string): Promise<ToolchainValidation>;
    sanitizers(): Promise<SanitizerStatus>;
  };
  course: {
    get(): Promise<CoursePublic>;
  };
  progress: {
    get(): Promise<UserProgress>;
    markTheoryRead(lessonId: string): Promise<UserProgress>;
    submitQuiz(lessonId: string, answers: Record<string, number>): Promise<QuizSubmitResult>;
    recordTask(lessonId: string, taskId: string, passed: boolean, error?: string): Promise<UserProgress>;
    reset(): Promise<UserProgress>;
  };
  drafts: {
    getAll(): Promise<Record<string, string>>;
    save(taskId: string, code: string): Promise<void>;
  };
  code: {
    run(req: RunRequest): Promise<RunResult>;
    runTests(req: RunTestsRequest): Promise<RunTestsResult>;
    checkReading(req: CodeReadingRequest): Promise<CodeReadingResult>;
    review(req: CodeReviewRequest): Promise<CodeReviewResult>;
    assembly(req: AssemblyRequest): Promise<AssemblyResult>;
    format(req: FormatRequest): Promise<FormatResult>;
  };
  project: {
    export(req: ExportRequest): Promise<ExportResult>;
  };
  debug: {
    start(req: DebugStartRequest): Promise<DebugStartResponse>;
    action(req: DebugActionRequest): Promise<DebugActionResponse>;
    stop(sessionId: string): Promise<{ ok: boolean }>;
  };
  companion: {
    status(): Promise<CompanionStatus>;
    update(patch: Partial<CompanionSettings>): Promise<CompanionStatus>;
    notifyState(state: 'idle' | 'sleep'): Promise<void>;
    /** Из окна-оверлея: сообщить, открыта ли панель (облачко/квиз), чтобы окно изменило высоту. */
    setPanelOpen(open: boolean): Promise<void>;
    /** Из окна-оверлея: сообщить, открыто ли контекстное меню (ПКМ), чтобы окно изменило высоту. */
    setMenuOpen(open: boolean): Promise<void>;
    /** Переместить окно-оверлей на (dx, dy) — drag мышью за персонажа. */
    moveBy(dx: number, dy: number): Promise<void>;
    /** Из окна-оверлея: попросить главное окно собрать контекст и запустить «Объясни». */
    explainFromOverlay(): Promise<void>;
    /** «Объяснить экран/буфер»: при vision-модели — скриншот, иначе текст из буфера обмена. */
    explainScreen(): Promise<void>;
    openMain(): Promise<void>;
    onEvent(cb: (event: import('./domain').CompanionEvent) => void): () => void;
  };
  ai: {
    status(): Promise<AiStatus>;
    update(patch: Partial<AiSettings>): Promise<AiStatus>;
    /** Сохраняет ключ в зашифрованном виде через safeStorage; null — удалить ключ. */
    setApiKey(key: string | null): Promise<AiStatus>;
    explain(req: AiExplainRequest): Promise<AiExplainResponse>;
    testConnection(): Promise<AiTestResponse>;
  };
  srs: {
    deck(): Promise<DeckSnapshot>;
    review(cardId: string, rating: SrsRating): Promise<DeckSnapshot>;
    remove(cardId: string): Promise<DeckSnapshot>;
    getQuiz(): Promise<MiniQuizQuestion | null>;
    answerQuiz(questionId: string, selectedIndex: number): Promise<MiniQuizResult>;
  };
  scratch: {
    list(): Promise<ScratchSnippet[]>;
    create(templateId: string, name?: string): Promise<{ snippets: ScratchSnippet[]; snippet: ScratchSnippet }>;
    save(req: ScratchSaveRequest): Promise<ScratchSnippet[]>;
    rename(id: string, name: string): Promise<ScratchSnippet[]>;
    duplicate(id: string): Promise<{ snippets: ScratchSnippet[]; copy: ScratchSnippet | null }>;
    remove(id: string): Promise<ScratchSnippet[]>;
    run(req: ScratchRunRequest): Promise<RunResult>;
  };
  backup: {
    export(): Promise<BackupExportReport>;
    preview(text: string): Promise<BackupImportPreviewResult>;
    import(req: BackupImportRequest): Promise<BackupImportResult>;
    listAuto(): Promise<AutoBackupInfo[]>;
    restoreAuto(req: BackupAutoRestoreRequest): Promise<BackupImportResult>;
  };
  lessons: {
    bookmarks(): Promise<LessonBookmark[]>;
    toggleBookmark(lessonId: string): Promise<LessonBookmark[]>;
    notes(): Promise<LessonNote[]>;
    saveNote(lessonId: string, text: string): Promise<LessonNote[]>;
  };
  study: {
    summary(): Promise<StudySummary>;
  };
  hotkeys: {
    status(): Promise<HotkeyStatus>;
    update(patch: Partial<HotkeySettings>): Promise<HotkeyStatus>;
  };
}

/** Типизированный вызов обработчиков IPC по имени канала. */
export type IpcHandlerMap = {
  [IPC_CHANNELS.appInfo]: () => Promise<AppInfo>;
  [IPC_CHANNELS.settingsGet]: () => Promise<AppSettings>;
  [IPC_CHANNELS.settingsUpdate]: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  [IPC_CHANNELS.toolchainGet]: () => Promise<ToolchainStatus>;
  [IPC_CHANNELS.toolchainRefresh]: () => Promise<ToolchainStatus>;
  [IPC_CHANNELS.toolchainValidate]: (path: string) => Promise<ToolchainValidation>;
  [IPC_CHANNELS.courseGet]: () => Promise<CoursePublic>;
  [IPC_CHANNELS.progressGet]: () => Promise<UserProgress>;
  [IPC_CHANNELS.progressMarkTheory]: (lessonId: string) => Promise<UserProgress>;
  [IPC_CHANNELS.progressSubmitQuiz]: (
    lessonId: string,
    answers: Record<string, number>
  ) => Promise<QuizSubmitResult>;
  [IPC_CHANNELS.progressRecordTask]: (
    lessonId: string,
    taskId: string,
    passed: boolean,
    error?: string
  ) => Promise<UserProgress>;
  [IPC_CHANNELS.progressReset]: () => Promise<UserProgress>;
  [IPC_CHANNELS.draftsGetAll]: () => Promise<Record<string, string>>;
  [IPC_CHANNELS.draftsSave]: (taskId: string, code: string) => Promise<void>;
  [IPC_CHANNELS.codeRun]: (req: RunRequest) => Promise<RunResult>;
  [IPC_CHANNELS.codeRunTests]: (req: RunTestsRequest) => Promise<RunTestsResult>;
  [IPC_CHANNELS.codeCheckReading]: (req: CodeReadingRequest) => Promise<CodeReadingResult>;
  [IPC_CHANNELS.codeReview]: (req: CodeReviewRequest) => Promise<CodeReviewResult>;
  [IPC_CHANNELS.codeAssembly]: (req: AssemblyRequest) => Promise<AssemblyResult>;
  [IPC_CHANNELS.codeFormat]: (req: FormatRequest) => Promise<FormatResult>;
  [IPC_CHANNELS.projectExport]: (req: ExportRequest) => Promise<ExportResult>;
  [IPC_CHANNELS.toolchainSanitizers]: () => Promise<SanitizerStatus>;
  [IPC_CHANNELS.debugStart]: (req: DebugStartRequest) => Promise<DebugStartResponse>;
  [IPC_CHANNELS.debugAction]: (req: DebugActionRequest) => Promise<DebugActionResponse>;
  [IPC_CHANNELS.debugStop]: (sessionId: string) => Promise<{ ok: boolean }>;
  [IPC_CHANNELS.companionStatus]: () => Promise<CompanionStatus>;
  [IPC_CHANNELS.companionUpdate]: (patch: Partial<CompanionSettings>) => Promise<CompanionStatus>;
  [IPC_CHANNELS.companionNotifyState]: (state: 'idle' | 'sleep') => Promise<void>;
  [IPC_CHANNELS.companionSetPanel]: (open: boolean) => Promise<void>;
  [IPC_CHANNELS.companionSetMenu]: (open: boolean) => Promise<void>;
  [IPC_CHANNELS.companionMoveBy]: (dx: number, dy: number) => Promise<void>;
  [IPC_CHANNELS.companionExplainFromOverlay]: () => Promise<void>;
  [IPC_CHANNELS.companionExplainScreen]: () => Promise<void>;
  [IPC_CHANNELS.companionOpenMain]: () => Promise<void>;
  [IPC_CHANNELS.aiStatus]: () => Promise<AiStatus>;
  [IPC_CHANNELS.aiUpdate]: (patch: Partial<AiSettings>) => Promise<AiStatus>;
  [IPC_CHANNELS.aiSetKey]: (key: string | null) => Promise<AiStatus>;
  [IPC_CHANNELS.aiExplain]: (req: AiExplainRequest) => Promise<AiExplainResponse>;
  [IPC_CHANNELS.aiTest]: () => Promise<AiTestResponse>;
  [IPC_CHANNELS.deckGet]: () => Promise<DeckSnapshot>;
  [IPC_CHANNELS.deckReview]: (cardId: string, rating: SrsRating) => Promise<DeckSnapshot>;
  [IPC_CHANNELS.deckRemove]: (cardId: string) => Promise<DeckSnapshot>;
  [IPC_CHANNELS.quizGet]: () => Promise<MiniQuizQuestion | null>;
  [IPC_CHANNELS.quizAnswer]: (questionId: string, selectedIndex: number) => Promise<MiniQuizResult>;
  [IPC_CHANNELS.scratchList]: () => Promise<ScratchSnippet[]>;
  [IPC_CHANNELS.scratchCreate]: (templateId: string, name?: string) => Promise<{ snippets: ScratchSnippet[]; snippet: ScratchSnippet }>;
  [IPC_CHANNELS.scratchSave]: (req: ScratchSaveRequest) => Promise<ScratchSnippet[]>;
  [IPC_CHANNELS.scratchRename]: (id: string, name: string) => Promise<ScratchSnippet[]>;
  [IPC_CHANNELS.scratchDuplicate]: (id: string) => Promise<{ snippets: ScratchSnippet[]; copy: ScratchSnippet | null }>;
  [IPC_CHANNELS.scratchDelete]: (id: string) => Promise<ScratchSnippet[]>;
  [IPC_CHANNELS.scratchRun]: (req: ScratchRunRequest) => Promise<RunResult>;
  [IPC_CHANNELS.backupExport]: () => Promise<BackupExportReport>;
  [IPC_CHANNELS.backupPreview]: (text: string) => Promise<BackupImportPreviewResult>;
  [IPC_CHANNELS.backupImport]: (req: BackupImportRequest) => Promise<BackupImportResult>;
  [IPC_CHANNELS.backupAutoList]: () => Promise<AutoBackupInfo[]>;
  [IPC_CHANNELS.backupAutoRestore]: (req: BackupAutoRestoreRequest) => Promise<BackupImportResult>;
  [IPC_CHANNELS.lessonBookmarksGet]: () => Promise<LessonBookmark[]>;
  [IPC_CHANNELS.lessonBookmarksToggle]: (lessonId: string) => Promise<LessonBookmark[]>;
  [IPC_CHANNELS.lessonNotesGet]: () => Promise<LessonNote[]>;
  [IPC_CHANNELS.lessonNotesSave]: (lessonId: string, text: string) => Promise<LessonNote[]>;
  [IPC_CHANNELS.studySummary]: () => Promise<StudySummary>;
  [IPC_CHANNELS.hotkeysStatus]: () => Promise<HotkeyStatus>;
  [IPC_CHANNELS.hotkeysUpdate]: (patch: Partial<HotkeySettings>) => Promise<HotkeyStatus>;
};