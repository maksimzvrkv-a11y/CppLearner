// Общие доменные типы приложения CppLearner (main + preload + renderer).
// Здесь нет зависимостей от Node/Electron/DOM — только чистые типы данных.

export type ThemeMode = 'dark' | 'light' | 'system' | 'nord' | 'dracula' | 'monokai' | 'forest';

/** Тема без системного разрешения: конкретная схема (dark/light или цветная для разработчиков). */
export type ResolvedTheme = 'dark' | 'light' | 'nord' | 'dracula' | 'monokai' | 'forest';

export interface AppSettings {
  theme: ThemeMode;
  reducedMotion: boolean;
  /** Состояние аккордеона модулей: список развёрнутых moduleId. null — авто (только активный). */
  expandedModules: string[] | null;
  /** Явный путь к компилятору, если пользователь указал его в настройках (null — автоопределение). */
  compilerPath: string | null;
  /** Явный путь к clang-tidy (null — автоопределение). */
  clangTidyPath: string | null;
  /** Явный путь к clang-format (null — автоопределение). */
  clangFormatPath: string | null;
  /** Включать ли санитайзеры ASan/UBSan при запуске и прогоне тестов. */
  sanitizersEnabled: boolean;
  /** Таймаут выполнения пользовательской программы, мс. */
  runTimeoutMs: number;
  /** Таймаут компиляции, мс. */
  compileTimeoutMs: number;
  companion: CompanionSettings;
  ai: AiSettings;
  /** Глобальные горячие клавиши (globalShortcut). */
  hotkeys: HotkeySettings;
  /** Фильтр боковой панели «Только закладки». */
  bookmarksOnly: boolean;
}

// --- Глобальные горячие клавиши ---

export interface HotkeySettings {
  /** Включены ли глобальные хоткеи. */
  enabled: boolean;
  /** Вызов/скрытие оверлея компаньона (по умолчанию Ctrl+Shift+Space). */
  toggleOverlay: string;
  /** Мгновенное «Объяснить экран / буфер» (по умолчанию Ctrl+Shift+E). */
  explainScreen: string;
}

// --- Песочница (Scratchpad) ---

export type ScratchFileKind = 'cmake' | 'module' | 'header' | 'source';
export type ScratchStandard = 'c++20' | 'c++23';

export interface ScratchFile {
  name: string;
  content: string;
}

export interface ScratchSnippet {
  id: string;
  name: string;
  templateId: string;
  files: ScratchFile[];
  /** Тип проекта: cpp | multi-file | cmake | module | threads. */
  projectType: string;
  standard: ScratchStandard;
  stdin: string;
  /** Пользовательский тумблер ASan/UBSan поверх глобальной настройки. */
  sanitizersEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ScratchTemplate {
  id: string;
  title: string;
  description: string;
  projectType: string;
  files: ScratchFile[];
  stdin: string;
}

// --- Закладки и заметки к урокам ---

export interface LessonBookmark {
  lessonId: string;
  createdAt: string;
}

export interface LessonNote {
  lessonId: string;
  text: string;
  updatedAt: string;
}

// --- Сводка обучения ---

export interface StudySummary {
  totalLessons: number;
  completedLessons: number;
  totalTasks: number;
  passedTasks: number;
  streak: number;
  activeDays: number;
  modules: { id: string; title: string; completedLessons: number; totalLessons: number; passedTasks: number; totalTasks: number }[];
  dueCards: number;
  totalCards: number;
  snippetsCount: number;
  bookmarksCount: number;
  notesCount: number;
}

// --- Бэкап и перенос прогресса ---

export const BACKUP_FORMAT = 'cpplearner-backup' as const;
export const BACKUP_FORMAT_VERSION = 1 as const;

export interface BackupSettings {
  theme: AppSettings['theme'];
  reducedMotion: boolean;
  expandedModules: string[] | null;
  sanitizersEnabled: boolean;
  runTimeoutMs: number;
  compileTimeoutMs: number;
  companion: AppSettings['companion'];
  /** Настройки ИИ без секретов (API-ключ в бэкап не входит никогда). */
  ai: AppSettings['ai'];
  hotkeys: HotkeySettings;
  bookmarksOnly: boolean;
  compilerPath: string | null;
  clangTidyPath: string | null;
  clangFormatPath: string | null;
}

export interface BackupPayload {
  progress: UserProgress;
  drafts: Record<string, string>;
  srs: { cards: SrsCard[] };
  snippets: ScratchSnippet[];
  bookmarks: LessonBookmark[];
  notes: LessonNote[];
  /** Активность по дням (YYYY-MM-DD → число действий) для серии дней обучения. */
  activity: Record<string, number>;
  /** UI-настройки без секретов (API-ключи сюда не входят). */
  settings: BackupSettings;
}

export interface BackupFile {
  format: 'cpplearner-backup';
  formatVersion: 1;
  appVersion: string;
  exportedAt: string;
  /** SHA-256 (hex) от канонического JSON полезной нагрузки. */
  checksum: string;
  checksumAlgorithm: 'sha256';
  payload: BackupPayload;
}

export interface BackupPreview {
  appVersion: string;
  exportedAt: string;
  progressLessons: number;
  progressTasks: number;
  drafts: number;
  cards: number;
  snippets: number;
  bookmarks: number;
  notes: number;
}

export interface BackupExportReport {
  ok: boolean;
  canceled?: boolean;
  path?: string;
  fileName?: string;
  checksum?: string;
  counts?: BackupPreview;
  error?: string;
}

export interface BackupImportPreviewResult {
  ok: boolean;
  error?: string;
  preview?: BackupPreview;
  checksumValid?: boolean;
  /** Путь самопроверки: SHA-256 не совпал. */
  checksumMismatch?: boolean;
}

export type BackupImportMode = 'replace' | 'merge';

export interface BackupImportOptions {
  mode: BackupImportMode;
  /** Не перезаписывать пути к тулчейну (по умолчанию true). */
  keepToolchainPaths: boolean;
}

export interface BackupImportResult {
  ok: boolean;
  error?: string;
  preview?: BackupPreview;
  mode?: BackupImportMode;
  /** Итоговые счётчики после импорта. */
  applied?: BackupPreview;
}

export interface AutoBackupInfo {
  fileName: string;
  path: string;
  createdAt: string;
  sizeBytes: number;
  reason: string;
}

export interface HotkeyStatus {
  enabled: boolean;
  toggleOverlay: string;
  explainScreen: string;
  /** Результат регистрации: 'ok' | 'conflict' | 'invalid' | 'disabled'. */
  toggleOverlayState: HotkeyRegistrationState;
  explainScreenState: HotkeyRegistrationState;
  /** Человекочитаемое предупреждение, если хоткей не зарегистрирован. */
  warning: string | null;
}

export type HotkeyRegistrationState = 'ok' | 'conflict' | 'invalid' | 'disabled';

// --- Пиксельный ИИ-компаньон ---

export type CompanionPreset = 'cat' | 'fox' | 'owl' | 'custom';
export type CompanionModeSetting = 'auto' | 'overlay' | 'widget';
export type CompanionResolvedMode = 'overlay' | 'widget';
export type CompanionVisualState = 'idle' | 'sleep' | 'thinking' | 'talking' | 'happy';

export interface CompanionSettings {
  enabled: boolean;
  /** auto — оверлей, если ОС поддерживает прозрачные окна, иначе встроенный виджет. */
  mode: CompanionModeSetting;
  alwaysOnTop: boolean;
  /** Масштаб персонажа: 0.7 … 1.6. */
  scale: number;
  compact: boolean;
  preset: CompanionPreset;
  /** Пикселизированная картинка пользователя (data URL небольшого разрешения). */
  customImage: string | null;
  /** Позиция окна-оверлея на экране. */
  position: { x: number; y: number } | null;
}

export type AiProviderKind = 'ollama' | 'lmstudio' | 'cloud';

export interface AiProviderDefaults {
  baseUrl: string;
  model: string;
}

/** Значения по умолчанию для каждого провайдера (редактируются пользователем в настройках). */
export const AI_PROVIDER_DEFAULTS: Record<AiProviderKind, AiProviderDefaults> = {
  ollama: { baseUrl: 'http://localhost:11434/v1', model: 'qwen2.5-coder:7b' },
  lmstudio: { baseUrl: 'http://127.0.0.1:1234/v1', model: 'qwen2.5-coder-7b-instruct' },
  cloud: { baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' }
};

export interface AiSettings {
  provider: AiProviderKind;
  baseUrl: string;
  model: string;
  timeoutMs: number;
  /** Модель поддерживает изображения (vision): скриншот экрана отправляется как image_url. */
  visionEnabled: boolean;
}

export interface AiStatus {
  settings: AiSettings;
  hasApiKey: boolean;
  /** Доступно ли шифрование ОС (safeStorage). Без него ключ не сохраняется. */
  encryptionAvailable: boolean;
}

export type AiErrorCode =
  | 'config'
  | 'network'
  | 'timeout'
  | 'auth'
  | 'not-found'
  | 'http'
  | 'parse'
  | 'empty';

export type ExplainContext = 'task' | 'theory' | 'error' | 'selection' | 'free' | 'screen';

export interface ExplainErrorInfo {
  message: string;
  line?: number | null;
  column?: number | null;
  file?: string | null;
}

export interface AiExplainRequest {
  context: ExplainContext;
  selectedText?: string;
  code?: string;
  lessonId?: string;
  lessonTitle?: string;
  taskId?: string;
  taskTitle?: string;
  taskKind?: TaskKind;
  compilerErrors?: ExplainErrorInfo[];
  userLevel?: string;
  /** Скриншот экрана как data URL (для режима «Объяснить экран» с vision-моделью). */
  imageDataUrl?: string;
}

export interface AiExplainResponse {
  ok: boolean;
  text?: string;
  error?: string;
  errorCode?: AiErrorCode;
  socratic?: boolean;
  /** Карточка SRS, автоматически добавленная после разбора. */
  cardId?: string;
  cardTerm?: string;
}

export interface AiTestResponse {
  ok: boolean;
  message: string;
  errorCode?: AiErrorCode;
}

// --- SRS (FSRS) ---

export type SrsCardState = 'new' | 'learning' | 'review' | 'relearning';
/** Оценка повторения: 1 — Again, 2 — Hard, 3 — Good, 4 — Easy. */
export type SrsRating = 1 | 2 | 3 | 4;

export interface SrsCard {
  id: string;
  term: string;
  question: string;
  answer: string;
  lessonId?: string;
  taskId?: string;
  createdAt: string;
  due: string;
  lastReview: string | null;
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  state: SrsCardState;
}

export interface DeckStats {
  total: number;
  due: number;
  newCount: number;
  learning: number;
  review: number;
  relearning: number;
}

export interface DeckSnapshot {
  cards: SrsCard[];
  stats: DeckStats;
}

export interface MiniQuizQuestion {
  id: string;
  cardId: string;
  term: string;
  question: string;
  options: string[];
  timeLimitMs: number;
}

export interface MiniQuizResult {
  correct: boolean;
  correctIndex: number;
  explanation: string;
  cardId: string;
  card: SrsCard | null;
  stats?: DeckStats;
}

export type CompanionEvent =
  | { type: 'thinking' }
  | { type: 'talking'; text: string }
  | { type: 'error'; message: string }
  | { type: 'info'; message: string }
  | { type: 'happy'; message: string }
  | { type: 'state'; state: 'idle' | 'sleep' }
  | { type: 'quiz'; question: MiniQuizQuestion }
  | { type: 'quiz-result'; result: MiniQuizResult }
  | { type: 'dismiss' }
  | { type: 'explain-request'; clipboardText?: string }
  | { type: 'open-settings' };

export interface CompanionStatus {
  settings: CompanionSettings;
  overlaySupported: boolean;
  resolvedMode: CompanionResolvedMode;
  overlayActive: boolean;
  platform: string;
}

export type CompilerKind = 'gcc' | 'clang';

export interface CompilerInfo {
  path: string;
  kind: CompilerKind;
  version: string;
  major: number;
  /** Поддержка C++23: gcc >= 13, clang >= 17. */
  supportsCpp23: boolean;
  mode: 'native' | 'wsl' | 'msys';
  /** Имя дистрибутива WSL (только для mode === 'wsl'). */
  distro?: string;
}

// --- Статические анализаторы и форматирование (clang-tidy / clang-format) ---

export interface LintToolInfo {
  path: string;
  version: string;
}

// --- Санитайзеры (ASan / UBSan) ---

export interface SanitizerStatus {
  /** Поддерживает ли текущий компилятор AddressSanitizer (-fsanitize=address). */
  address: boolean;
  /** Поддерживает ли текущий компилятор UndefinedBehaviorSanitizer (-fsanitize=undefined). */
  undefined: boolean;
  /** Хотя бы один санитайзер доступен. */
  supported: boolean;
  checkedAt: string;
}

// --- Код-ревью через clang-tidy ---

export interface ClangTidyFinding {
  file: string | null;
  line: number | null;
  column: number | null;
  severity: 'warning' | 'error';
  /** Текст замечания (первая строка). */
  message: string;
  /** Имя чека clang-tidy, например cppcoreguidelines-init-variables. */
  checkName: string | null;
  /** Правило C++ Core Guidelines (например, ES.20), если чек удалось сопоставить. */
  guideline?: string;
  /** URL раздела C++ Core Guidelines (для правила или группы). */
  guidelineUrl?: string;
  raw: string;
}

export interface CodeReviewResult {
  ok: boolean;
  /** Пояснение, если clang-tidy не удалось запустить. */
  error?: string;
  findings: ClangTidyFinding[];
  rawOutput: string;
  durationMs: number;
  checkedAt: string;
}

// --- Режим «Под капотом» (ассемблер) ---

export interface AssemblySourceLine {
  /** Номер строки исходника (1-based). */
  line: number;
  text: string;
}

export interface AssemblyResult {
  ok: boolean;
  error?: string;
  /** Полный ассемблерный вывод g++ -S. */
  asm: string;
  /** Строки asm (для построчного рендера). */
  asmLines: string[];
  /** Сопоставление .loc-директив: строка исходника -> индекс строки asm (0-based). */
  mappings: { sourceLine: number; asmLine: number }[];
  /** Ассемблер с демангированными именами шаблонов (через c++filt). */
  demangled: string;
  /** Результат препроцессора (g++ -E) — раскрытие макросов; пусто, если не запрошен. */
  preprocessed: string;
  /** Имя компилятора, которым получен asm. */
  compiler: string;
  durationMs: number;
  exitCode: number | null;
}

export type CompileStatus = 'ok' | 'compile-error' | 'run-error' | 'timeout';

export type DiagnosticSeverity = 'error' | 'warning' | 'note' | 'fatal' | 'linker';

export interface DiagnosisExplanation {
  headline: string;
  detail: string;
  hint?: string;
  rule?: string;
}

export interface Diagnostic {
  file: string | null;
  line: number | null;
  column: number | null;
  severity: DiagnosticSeverity;
  message: string;
  raw: string;
  translated?: DiagnosisExplanation;
}

export interface CompileResult {
  ok: boolean;
  status: 'ok' | 'compile-error' | 'timeout' | 'spawn-error';
  error?: string;
  diagnostics: Diagnostic[];
  rawOutput: string;
  durationMs: number;
  timedOut: boolean;
}

export interface RunResult {
  status: 'ok' | 'compile-error' | 'run-error' | 'timeout' | 'spawn-error';
  /** Пояснение для spawn-error (компилятор не найден, ошибка запуска процесса). */
  error?: string;
  compile: CompileResult | null;
  run: {
    ok: boolean;
    exitCode: number | null;
    timedOut: boolean;
    durationMs: number;
    stdout: string;
    stderr: string;
    memoryKb: number | null;
  } | null;
}

export interface TestCaseResult {
  id: string;
  visible: boolean;
  passed: boolean;
  timedOut: boolean;
  exitCode: number | null;
  durationMs: number;
  memoryKb: number | null;
  stdout: string;
  stderr: string;
  /** Заполняется только для видимых тестов. */
  expectedStdout?: string;
  stderrAfterTrim?: string;
}

export interface RunTestsResult {
  status: 'ok' | 'compile-error' | 'spawn-error';
  /** Пояснение для spawn-error (компилятор не найден и т.п.). */
  error?: string;
  compile: CompileResult | null;
  results: TestCaseResult[];
  allPassed: boolean;
  timeLimitMs: number;
}

// --- Прогресс пользователя ---

export type TaskStatus = 'none' | 'attempted' | 'passed';

export interface TaskProgress {
  status: TaskStatus;
  attempts: number;
  lastError?: string;
  updatedAt: string;
}

export interface QuizAnswer {
  correct: boolean;
  correctIndex: number;
  explanation: string;
}

export interface LessonProgress {
  theoryRead: boolean;
  quizPassed: boolean;
  tasks: Record<string, TaskProgress>;
  updatedAt: string;
}

export interface UserProgress {
  lessons: Record<string, LessonProgress>;
}

// --- Контент уроков (публичная часть, без reference-решений и без скрытых тестов) ---

export type SourceKind =
  | 'learncpp'
  | 'cppreference'
  | 'coreguidelines'
  | 'isocpp'
  | 'standard'
  | 'book';

export interface SourceRef {
  kind: SourceKind;
  title: string;
  url: string;
}

// --- Визуализатор памяти C++ ---

export type MemoryObjectState = 'normal' | 'new' | 'changed' | 'freed' | 'leaked' | 'moved-from' | 'dangling';

/** Переменная/ячейка на стеке или поле объекта. */
export interface MemoryVariable {
  name: string;
  type?: string;
  value: string;
  /** Адрес самой переменной (шестнадцатеричный, например 0x7ffd01). */
  address?: string;
  /** Куда ссылается указатель/ссылка: id блока кучи или stack:<frameId>:<varName>. */
  pointsTo?: string;
  state?: MemoryObjectState;
}

export interface MemoryStackFrame {
  id: string;
  func: string;
  vars: MemoryVariable[];
}

export interface MemoryHeapBlock {
  id: string;
  address: string;
  label: string;
  type?: string;
  values?: string[];
  state?: MemoryObjectState;
  /** Счётчик сильных ссылок (для std::shared_ptr). */
  refCount?: number;
  note?: string;
}

export interface MemoryStep {
  /** Номер исполняемой строки кода (1-based). */
  line: number;
  title: string;
  note: string;
  stack: MemoryStackFrame[];
  heap: MemoryHeapBlock[];
}

export interface MemoryScenario {
  id: string;
  title: string;
  description: string;
  /** C++-код сценария; компилируется в validate-content с -Werror. */
  code: string;
  /** Ожидаемый stdout, если программа запускается (необязательно). */
  expectedStdout?: string;
  steps: MemoryStep[];
}

export type TheoryBlock =
  | { type: 'paragraph'; markdown: string }
  | {
      type: 'code';
      id: string;
      title: string;
      expect: 'ok' | 'compile-fail';
      compileFailNote?: string;
      code: string;
      stdin?: string;
      expectedStdout?: string;
      outputNote?: string;
    }
  | { type: 'callout'; variant: 'info' | 'warning' | 'success' | 'danger'; title?: string; markdown: string }
  | { type: 'sources'; references: SourceRef[] }
  | { type: 'visualizer'; scenarioId: string; title?: string };

export interface QuizQuestion {
  id: string;
  question: string;
  options: string[];
}

export interface VisibleTestCase {
  id: string;
  visible: true;
  stdin: string;
  expectedStdout: string;
  timeLimitMs: number;
}

export type TaskKind = 'code' | 'code-reading' | 'bug-hunt';
export type ReadingQuestionType = 'output' | 'ub';

/** Файл многофайлового проекта, доступный пользователю (без эталонного решения). */
export interface ProjectFile {
  name: string;
  starter: string;
}

/** Файл, отправляемый в главный процесс для сборки/отладки. */
export interface ProjectFileInput {
  name: string;
  content: string;
}

export interface TaskPublic {
  id: string;
  kind: TaskKind;
  title: string;
  statement: string;
  outputFormat?: string;
  hints?: string[];
  timeLimitMs: number;
  /** Для kind === 'code': файлы проекта (минимум один). */
  files: ProjectFile[];
  /** Для kind === 'code' и 'bug-hunt': открытые тесты (скрытые остаются в главном процессе). */
  tests: VisibleTestCase[];
  /** Для kind === 'code-reading': фиксированный код и вопрос без запуска компилятора. */
  code?: string;
  questionType?: ReadingQuestionType;
  /** Варианты ответа для questionType === 'ub' (без указания правильного). */
  options?: string[];
  /** Для kind === 'bug-hunt': краткое описание скрытой ошибки (без готового ответа). */
  bugHint?: string;
  /** Для kind === 'bug-hunt': подсказка, где искать (категория: память/арифметика/логика/UB). */
  bugCategory?: string;
}

export interface LessonPublic {
  id: string;
  moduleId: string;
  order: number;
  title: string;
  estMinutes: number;
  theory: TheoryBlock[];
  quiz: QuizQuestion[];
  tasks: TaskPublic[];
}

export interface LessonSummary {
  id: string;
  order: number;
  title: string;
  estMinutes: number;
}

export interface ModulePublic {
  id: string;
  title: string;
  description: string;
  lessons: LessonSummary[];
}

export interface CoursePublic {
  version: string;
  modules: ModulePublic[];
  lessons: Record<string, LessonPublic>;
  visualizer: MemoryScenario[];
}

// --- Отладчик GDB ---

export interface GdbInfo {
  path: string;
  version: string;
}

export interface DebugBreakpoint {
  file: string;
  line: number;
}

export interface DebugFrame {
  level: number;
  func: string;
  file: string | null;
  line: number | null;
}

export interface DebugVariable {
  name: string;
  type?: string;
  value: string;
  isArg?: boolean;
}

export interface DebugWatchValue {
  expression: string;
  value: string;
  error?: boolean;
}

export interface DebugState {
  sessionId: string;
  status: 'paused' | 'exited' | 'error';
  reason?: string;
  exitCode?: number | null;
  /** Текущая позиция останова (вершина стека). */
  current?: { file: string | null; line: number | null; func: string };
  frames: DebugFrame[];
  selectedFrame: number;
  variables: DebugVariable[];
  watch: DebugWatchValue[];
  breakpoints: DebugBreakpoint[];
  output: string;
  error?: string;
}