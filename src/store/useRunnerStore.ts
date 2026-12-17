import { create } from 'zustand';
import type {
  CoursePublic,
  ProjectFileInput,
  RunResult,
  RunTestsResult,
  TaskPublic
} from '@shared/domain';

export type ConsoleTab = 'output' | 'compiler' | 'tests' | 'debug' | 'review';

export interface RunOptions {
  standard?: 'c++20' | 'c++23';
  sanitizersEnabled?: boolean;
}

interface RunnerStoreState {
  /** taskId -> fileName -> исходный код. */
  sources: Record<string, Record<string, string>>;
  stdins: Record<string, string>;
  busy: 'run' | 'tests' | null;
  resultTaskId: string | null;
  runResult: RunResult | null;
  testResult: RunTestsResult | null;
  consoleTab: ConsoleTab;
  consoleOpen: boolean;
  hydrate(course: CoursePublic, drafts: Record<string, string>): void;
  setFileSource(taskId: string, fileName: string, code: string): void;
  setStdin(taskId: string, stdin: string): void;
  run(task: TaskPublic, options?: RunOptions): Promise<void>;
  runTests(lessonId: string, task: TaskPublic): Promise<RunTestsResult | null>;
  setConsoleTab(tab: ConsoleTab): void;
  setConsoleOpen(open: boolean): void;
  clearResults(): void;
  /** Песочница: зарегистрировать/обновить исходники синтетической задачи без сохранения черновиков. */
  setSyntheticSources(taskId: string, files: Record<string, string>): void;
  /** Песочница: тихо обновить один файл (автосохранение идёт в сниппет, а не в черновики). */
  setSyntheticFile(taskId: string, fileName: string, code: string): void;
}

const draftTimers = new Map<string, ReturnType<typeof setTimeout>>();

export function draftKey(taskId: string, fileName: string): string {
  return `${taskId}::${fileName}`;
}

function scheduleDraftSave(key: string, code: string): void {
  const existing = draftTimers.get(key);
  if (existing) clearTimeout(existing);
  draftTimers.set(
    key,
    setTimeout(() => {
      draftTimers.delete(key);
      void window.api.drafts.save(key, code).catch(() => {
        /* черновик сохранится при следующем вводе; ошибка хранилища не должна ломать редактор */
      });
    }, 350)
  );
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function spawnErrorRun(message: string): RunResult {
  return { status: 'spawn-error', error: message, compile: null, run: null };
}

function spawnErrorTests(message: string): RunTestsResult {
  return {
    status: 'spawn-error',
    error: message,
    compile: null,
    results: [],
    allPassed: false,
    timeLimitMs: 0
  };
}

/** Собирает актуальные исходники всех файлов задачи для отправки в главный процесс. */
export function projectFilesInput(
  task: TaskPublic,
  sources: Record<string, Record<string, string>>
): ProjectFileInput[] {
  const taskSources = sources[task.id] ?? {};
  return task.files.map((file) => ({
    name: file.name,
    content: taskSources[file.name] ?? file.starter
  }));
}

export const useRunnerStore = create<RunnerStoreState>((set, get) => ({
  sources: {},
  stdins: {},
  busy: null,
  resultTaskId: null,
  runResult: null,
  testResult: null,
  consoleTab: 'output',
  consoleOpen: true,

  hydrate: (course, drafts) => {
    const sources: Record<string, Record<string, string>> = {};
    for (const lesson of Object.values(course.lessons)) {
      for (const task of lesson.tasks) {
        if (task.kind !== 'code') continue;
        const files: Record<string, string> = {};
        for (const file of task.files) {
          const key = draftKey(task.id, file.name);
          // Обратная совместимость: старые черновики хранились по ключу taskId (только main.cpp).
          const legacy = file.name === 'main.cpp' ? drafts[task.id] : undefined;
          files[file.name] = drafts[key] ?? legacy ?? file.starter;
        }
        sources[task.id] = files;
      }
    }
    set({ sources });
  },

  setFileSource: (taskId, fileName, code) => {
    set((state) => ({
      sources: {
        ...state.sources,
        [taskId]: { ...(state.sources[taskId] ?? {}), [fileName]: code }
      }
    }));
    scheduleDraftSave(draftKey(taskId, fileName), code);
  },

  setStdin: (taskId, stdin) => {
    set((state) => ({ stdins: { ...state.stdins, [taskId]: stdin } }));
  },

  run: async (task, options) => {
    if (get().busy) return;
    const files = projectFilesInput(task, get().sources);
    const stdin = get().stdins[task.id] ?? '';
    set({ busy: 'run', resultTaskId: task.id, testResult: null });
    try {
      const res = await window.api.code.run({
        files,
        stdin,
        ...(options?.standard ? { standard: options.standard } : {}),
        ...(options?.sanitizersEnabled !== undefined ? { sanitizersEnabled: options.sanitizersEnabled } : {})
      });
      set({
        runResult: res,
        consoleOpen: true,
        consoleTab: res.status === 'compile-error' || res.status === 'spawn-error' ? 'compiler' : 'output'
      });
    } catch (error) {
      set({
        runResult: spawnErrorRun(errorText(error)),
        consoleOpen: true,
        consoleTab: 'compiler'
      });
    } finally {
      set({ busy: null });
    }
  },

  runTests: async (lessonId, task) => {
    if (get().busy) return null;
    const files = projectFilesInput(task, get().sources);
    set({ busy: 'tests', resultTaskId: task.id, runResult: null });
    let res: RunTestsResult;
    try {
      res = await window.api.code.runTests({ lessonId, taskId: task.id, files });
    } catch (error) {
      res = spawnErrorTests(errorText(error));
    }
    set({
      testResult: res,
      busy: null,
      consoleOpen: true,
      consoleTab: res.status === 'ok' ? 'tests' : 'compiler'
    });
    return res;
  },

  setConsoleTab: (tab) => set({ consoleTab: tab }),
  setConsoleOpen: (open) => set({ consoleOpen: open }),
  clearResults: () => set({ runResult: null, testResult: null, resultTaskId: null }),

  setSyntheticSources: (taskId, files) => {
    set((state) => ({ sources: { ...state.sources, [taskId]: { ...files } } }));
  },

  setSyntheticFile: (taskId, fileName, code) => {
    set((state) => ({
      sources: {
        ...state.sources,
        [taskId]: { ...(state.sources[taskId] ?? {}), [fileName]: code }
      }
    }));
  }
}));