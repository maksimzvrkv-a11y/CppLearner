import { create } from 'zustand';
import type {
  AppSettings,
  CoursePublic,
  LessonBookmark,
  LessonNote,
  ThemeMode,
  UserProgress
} from '@shared/domain';
import type { ToolchainStatus, ToolchainValidation } from '@shared/ipc-contracts';
import { nextIncompleteLesson } from '../lib/progress';
import { useRunnerStore } from './useRunnerStore';
import { useCompanionStore } from './useCompanionStore';

export interface ToastMessage {
  id: number;
  text: string;
  kind: 'info' | 'success' | 'error';
}

const FALLBACK_SETTINGS: AppSettings = {
  theme: 'dark',
  reducedMotion: false,
  expandedModules: null,
  compilerPath: null,
  clangTidyPath: null,
  clangFormatPath: null,
  sanitizersEnabled: false,
  runTimeoutMs: 5000,
  compileTimeoutMs: 60000,
  companion: {
    enabled: true,
    mode: 'auto',
    alwaysOnTop: true,
    scale: 1,
    compact: false,
    preset: 'cat',
    customImage: null,
    position: null
  },
  ai: {
    provider: 'ollama',
    baseUrl: 'http://localhost:11434/v1',
    model: 'qwen2.5-coder:7b',
    timeoutMs: 30000,
    visionEnabled: false
  },
  hotkeys: {
    enabled: true,
    toggleOverlay: 'CommandOrControl+Shift+Space',
    explainScreen: 'CommandOrControl+Shift+E'
  },
  bookmarksOnly: false
};

let settingsUnsubscribe: (() => void) | null = null;

interface CourseStoreState {
  booting: boolean;
  ready: boolean;
  bootError: string | null;
  settings: AppSettings;
  toolchain: ToolchainStatus | null;
  course: CoursePublic | null;
  progress: UserProgress;
  drafts: Record<string, string>;
  bookmarks: LessonBookmark[];
  notes: LessonNote[];
  activeLessonId: string | null;
  activeTaskId: string | null;
  activeTab: 'theory' | 'practice';
  sidebarCollapsed: boolean;
  toast: ToastMessage | null;
  /** Открыта ли вкладка «Песочница» (заменяет содержимое основной области). */
  scratchpadOpen: boolean;
  /** Фильтр «Только закладки» в боковой панели. */
  bookmarksOnly: boolean;

  boot(): Promise<void>;
  updateSettings(patch: Partial<AppSettings>): Promise<void>;
  setTheme(theme: ThemeMode): Promise<void>;
  toggleSidebar(): void;
  selectLesson(lessonId: string): void;
  setTab(tab: 'theory' | 'practice'): void;
  selectTask(taskId: string): void;
  markTheoryRead(): Promise<void>;
  recordTaskResult(lessonId: string, taskId: string, passed: boolean, error?: string): Promise<void>;
  resetProgress(): Promise<void>;
  refreshToolchain(): Promise<void>;
  setCompilerPath(path: string | null): Promise<void>;
  setToolPath(key: 'clangTidyPath' | 'clangFormatPath', path: string | null): Promise<void>;
  validateCompilerPath(path: string): Promise<ToolchainValidation>;
  toggleBookmark(lessonId: string): Promise<void>;
  saveNote(lessonId: string, text: string): Promise<void>;
  setScratchpadOpen(open: boolean): void;
  setBookmarksOnly(value: boolean): Promise<void>;
  /** Перезагрузить состояние после импорта/отката бэкапа (прогресс, черновики, настройки). */
  reloadAfterImport(): Promise<void>;
  showToast(text: string, kind?: ToastMessage['kind']): void;
  dismissToast(): void;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function pickTaskId(course: CoursePublic | null, progress: UserProgress, lessonId: string | null): string | null {
  if (!course || !lessonId) return null;
  const lesson = course.lessons[lessonId];
  if (!lesson) return null;
  const lessonProgress = progress.lessons[lessonId];
  const unpassed = lesson.tasks.find((task) => lessonProgress?.tasks[task.id]?.status !== 'passed');
  return (unpassed ?? lesson.tasks[0])?.id ?? null;
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;

export const useCourseStore = create<CourseStoreState>((set, get) => ({
  booting: false,
  ready: false,
  bootError: null,
  settings: FALLBACK_SETTINGS,
  toolchain: null,
  course: null,
  progress: { lessons: {} },
  drafts: {},
  bookmarks: [],
  notes: [],
  activeLessonId: null,
  activeTaskId: null,
  activeTab: 'theory',
  sidebarCollapsed: false,
  toast: null,
  scratchpadOpen: false,
  bookmarksOnly: false,

  boot: async () => {
    if (get().booting || get().ready) return;
    set({ booting: true, bootError: null });
    try {
      const [settings, course, progress, drafts, bookmarks, notes] = await Promise.all([
        window.api.settings.get(),
        window.api.course.get(),
        window.api.progress.get(),
        window.api.drafts.getAll(),
        window.api.lessons.bookmarks(),
        window.api.lessons.notes()
      ]);
      useRunnerStore.getState().hydrate(course, drafts);
      // Главный процесс рассылает settings:changed при изменении настроек из любого окна
      // (например, из окна-оверлея компаньона) — держим стор в актуальном состоянии.
      if (!settingsUnsubscribe) {
        settingsUnsubscribe = window.api.settings.onChanged((nextSettings) =>
          set({ settings: nextSettings, bookmarksOnly: nextSettings.bookmarksOnly ?? false })
        );
      }
      const lessonId = nextIncompleteLesson(course, progress);
      const lesson = lessonId ? course.lessons[lessonId] : null;
      const lessonProgress = lessonId ? progress.lessons[lessonId] : undefined;
      set({
        settings,
        course,
        progress,
        drafts,
        bookmarks,
        notes,
        bookmarksOnly: settings.bookmarksOnly ?? false,
        activeLessonId: lessonId,
        activeTaskId: pickTaskId(course, progress, lessonId),
        activeTab: lessonProgress?.theoryRead && lessonProgress?.quizPassed ? 'practice' : 'theory',
        ready: true,
        booting: false,
        bootError: lesson ? null : 'В курсе нет ни одного урока.'
      });
      void get().refreshToolchain();
    } catch (error) {
      set({ ready: true, booting: false, bootError: errorText(error) });
    }
  },

  updateSettings: async (patch) => {
    try {
      const settings = await window.api.settings.update(patch);
      set({ settings });
    } catch (error) {
      get().showToast(`Не удалось сохранить настройки: ${errorText(error)}`, 'error');
    }
  },

  setTheme: async (theme) => {
    await get().updateSettings({ theme });
  },

  toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),

  selectLesson: (lessonId) => {
    const { course, progress } = get();
    const lesson = course?.lessons[lessonId];
    if (!lesson) return;
    const lessonProgress = progress.lessons[lessonId];
    set({
      activeLessonId: lessonId,
      activeTaskId: pickTaskId(course, progress, lessonId),
      activeTab: lessonProgress?.theoryRead && lessonProgress?.quizPassed ? 'practice' : 'theory'
    });
  },

  setTab: (tab) => set({ activeTab: tab }),
  selectTask: (taskId) => set({ activeTaskId: taskId }),

  markTheoryRead: async () => {
    const lessonId = get().activeLessonId;
    if (!lessonId) return;
    try {
      const progress = await window.api.progress.markTheoryRead(lessonId);
      set({ progress });
      // Спокойная пауза после теории: компаньон мягко предложит 10-секундный мини-квиз.
      useCompanionStore.getState().schedulePauseQuiz();
    } catch (error) {
      get().showToast(`Не удалось сохранить прогресс: ${errorText(error)}`, 'error');
    }
  },

  recordTaskResult: async (lessonId, taskId, passed, error) => {
    try {
      const progress = await window.api.progress.recordTask(lessonId, taskId, passed, error);
      set({ progress });
      if (passed) useCompanionStore.getState().schedulePauseQuiz();
    } catch (err) {
      get().showToast(`Не удалось сохранить результат: ${errorText(err)}`, 'error');
    }
  },

  resetProgress: async () => {
    try {
      const progress = await window.api.progress.reset();
      set({ progress });
      get().showToast('Прогресс сброшен', 'info');
    } catch (error) {
      get().showToast(`Не удалось сбросить прогресс: ${errorText(error)}`, 'error');
    }
  },

  refreshToolchain: async () => {
    try {
      const toolchain = await window.api.toolchain.refresh();
      set({ toolchain });
    } catch (error) {
      set({
        toolchain: {
          compiler: null,
          debugger: null,
          clangTidy: null,
          clangFormat: null,
          candidates: [],
          searched: [],
          message: `Ошибка поиска компилятора: ${errorText(error)}`,
          checkedAt: new Date().toISOString()
        }
      });
    }
  },

  setCompilerPath: async (path) => {
    await get().updateSettings({ compilerPath: path });
    await get().refreshToolchain();
  },

  setToolPath: async (key, path) => {
    await get().updateSettings({ [key]: path } as Partial<AppSettings>);
    await get().refreshToolchain();
  },

  validateCompilerPath: async (path) => {
    try {
      return await window.api.toolchain.validate(path);
    } catch (error) {
      return { ok: false, error: errorText(error) };
    }
  },

  toggleBookmark: async (lessonId) => {
    try {
      const bookmarks = await window.api.lessons.toggleBookmark(lessonId);
      set({ bookmarks });
    } catch (error) {
      get().showToast(`Не удалось сохранить закладку: ${errorText(error)}`, 'error');
    }
  },

  saveNote: async (lessonId, text) => {
    try {
      const notes = await window.api.lessons.saveNote(lessonId, text);
      set({ notes });
    } catch (error) {
      get().showToast(`Не удалось сохранить заметку: ${errorText(error)}`, 'error');
    }
  },

  reloadAfterImport: async () => {
    try {
      const [settings, progress, drafts, bookmarks, notes] = await Promise.all([
        window.api.settings.get(),
        window.api.progress.get(),
        window.api.drafts.getAll(),
        window.api.lessons.bookmarks(),
        window.api.lessons.notes()
      ]);
      const course = get().course;
      if (course) useRunnerStore.getState().hydrate(course, drafts);
      set({ settings, progress, drafts, bookmarks, notes, bookmarksOnly: settings.bookmarksOnly ?? false });
      void get().refreshToolchain();
    } catch (error) {
      get().showToast(`Не удалось обновить данные после импорта: ${errorText(error)}`, 'error');
    }
  },

  setScratchpadOpen: (open) => set({ scratchpadOpen: open }),

  setBookmarksOnly: async (value) => {
    set({ bookmarksOnly: value });
    await get().updateSettings({ bookmarksOnly: value });
  },

  showToast: (text, kind = 'info') => {
    const id = Date.now();
    set({ toast: { id, text, kind } });
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (get().toast?.id === id) set({ toast: null });
    }, 3200);
  },

  dismissToast: () => set({ toast: null })
}));