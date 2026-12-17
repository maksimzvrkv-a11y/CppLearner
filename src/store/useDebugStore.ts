import { create } from 'zustand';
import type { DebugBreakpoint, DebugState, DebugVariable, TaskPublic } from '@shared/domain';
import type { DebugActionName } from '@shared/ipc-contracts';
import { projectFilesInput, useRunnerStore } from './useRunnerStore';

export function breakpointKey(taskId: string, file: string): string {
  return `${taskId}::${file}`;
}

interface CompileFailure {
  message: string;
  raw: string;
}

interface DebugStoreState {
  sessionId: string | null;
  sessionTaskId: string | null;
  state: DebugState | null;
  starting: boolean;
  busy: boolean;
  error: string | null;
  compileFailure: CompileFailure | null;
  /** taskId::file -> отсортированные номера строк с точками останова. */
  breakpoints: Record<string, number[]>;
  watchExpressions: string[];
  /** Значения переменных на предыдущей остановке — для подсветки изменений. */
  prevVariables: Record<string, string>;

  toggleBreakpoint(taskId: string, task: TaskPublic, file: string, line: number): void;
  clearBreakpoints(taskId: string, task: TaskPublic): void;
  startDebug(lessonId: string, task: TaskPublic): Promise<void>;
  sendAction(action: DebugActionName): Promise<void>;
  selectFrame(level: number): Promise<void>;
  addWatch(expression: string): Promise<void>;
  removeWatch(expression: string): Promise<void>;
  stopDebug(): Promise<void>;
  clearError(): void;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function variablesMap(variables: DebugVariable[] | undefined): Record<string, string> {
  const map: Record<string, string> = {};
  for (const variable of variables ?? []) map[variable.name] = variable.value;
  return map;
}

/** Все точки останова задачи в формате, который понимает GDB-сессия. */
export function collectBreakpoints(task: TaskPublic, breakpoints: Record<string, number[]>): DebugBreakpoint[] {
  const result: DebugBreakpoint[] = [];
  for (const file of task.files) {
    const lines = breakpoints[breakpointKey(task.id, file.name)] ?? [];
    for (const line of lines) result.push({ file: file.name, line });
  }
  return result;
}

export const useDebugStore = create<DebugStoreState>((set, get) => ({
  sessionId: null,
  sessionTaskId: null,
  state: null,
  starting: false,
  busy: false,
  error: null,
  compileFailure: null,
  breakpoints: {},
  watchExpressions: [],
  prevVariables: {},

  toggleBreakpoint: (taskId, task, file, line) => {
    const key = breakpointKey(taskId, file);
    const current = get().breakpoints[key] ?? [];
    const nextLines = current.includes(line)
      ? current.filter((item) => item !== line)
      : [...current, line].sort((a, b) => a - b);
    const breakpoints = { ...get().breakpoints, [key]: nextLines };
    set({ breakpoints });
    // Если для этой задачи открыта активная сессия — синхронизируем точки с GDB.
    const sessionId = get().sessionId;
    if (sessionId && get().sessionTaskId === taskId) {
      const specs = collectBreakpoints(task, breakpoints);
      void window.api.debug
        .action({ sessionId, action: 'set-breakpoints', breakpoints: specs })
        .then((res) => {
          if (res.ok && res.state) {
            set({ state: res.state, prevVariables: variablesMap(res.state.variables) });
          }
        })
        .catch(() => undefined);
    }
  },

  clearBreakpoints: (taskId, task) => {
    const breakpoints = { ...get().breakpoints };
    for (const file of task.files) breakpoints[breakpointKey(taskId, file.name)] = [];
    set({ breakpoints });
    const sessionId = get().sessionId;
    if (sessionId && get().sessionTaskId === taskId) {
      void window.api.debug
        .action({ sessionId, action: 'set-breakpoints', breakpoints: [] })
        .then((res) => {
          if (res.ok && res.state) set({ state: res.state });
        })
        .catch(() => undefined);
    }
  },

  startDebug: async (lessonId, task) => {
    if (get().starting || get().busy) return;
    // Останавливаем сессию от другой задачи, если она осталась активной.
    const oldSession = get().sessionId;
    if (oldSession && get().sessionTaskId !== task.id) {
      await get().stopDebug();
    }
    set({ starting: true, error: null, compileFailure: null });
    try {
      const sources = useRunnerStore.getState().sources;
      const files = projectFilesInput(task, sources);
      const breakpoints = collectBreakpoints(task, get().breakpoints);
      const res = await window.api.debug.start({
        lessonId,
        taskId: task.id,
        files,
        breakpoints,
        watchExpressions: get().watchExpressions
      });
      if (!res.ok || !res.state) {
        set({
          starting: false,
          error: res.error ?? 'Не удалось запустить отладчик',
          compileFailure: res.compile ? { message: res.error ?? 'Ошибка компиляции', raw: res.compile.rawOutput } : null
        });
        if (res.compile) useRunnerStore.getState().setConsoleTab('debug');
        return;
      }
      const previous = get().state;
      set({
        sessionId: res.state.sessionId,
        sessionTaskId: task.id,
        state: res.state,
        prevVariables: variablesMap(previous?.variables),
        starting: false,
        error: null,
        compileFailure: null
      });
    } catch (error) {
      set({ starting: false, error: errorText(error) });
    }
  },

  sendAction: async (action) => {
    const sessionId = get().sessionId;
    if (!sessionId || get().busy) return;
    set({ busy: true, error: null });
    try {
      const res = await window.api.debug.action({ sessionId, action });
      if (!res.ok || !res.state) {
        set({ error: res.error ?? 'Ошибка отладчика' });
        return;
      }
      const previous = get().state;
      set({ state: res.state, prevVariables: variablesMap(previous?.variables) });
    } catch (error) {
      set({ error: errorText(error) });
    } finally {
      set({ busy: false });
    }
  },

  selectFrame: async (level) => {
    const sessionId = get().sessionId;
    if (!sessionId) return;
    try {
      const res = await window.api.debug.action({ sessionId, action: 'select-frame', frameLevel: level });
      if (res.ok && res.state) {
        set({ state: res.state, prevVariables: variablesMap(res.state.variables) });
      } else if (res.error) {
        set({ error: res.error });
      }
    } catch (error) {
      set({ error: errorText(error) });
    }
  },

  addWatch: async (expression) => {
    const value = expression.trim();
    if (!value || get().watchExpressions.includes(value)) return;
    const watchExpressions = [...get().watchExpressions, value];
    set({ watchExpressions });
    const sessionId = get().sessionId;
    if (sessionId) {
      try {
        const res = await window.api.debug.action({ sessionId, action: 'set-watch', watchExpressions });
        if (res.ok && res.state) set({ state: res.state });
      } catch (error) {
        set({ error: errorText(error) });
      }
    }
  },

  removeWatch: async (expression) => {
    const watchExpressions = get().watchExpressions.filter((item) => item !== expression);
    set({ watchExpressions });
    const sessionId = get().sessionId;
    if (sessionId) {
      try {
        const res = await window.api.debug.action({ sessionId, action: 'set-watch', watchExpressions });
        if (res.ok && res.state) set({ state: res.state });
      } catch (error) {
        set({ error: errorText(error) });
      }
    }
  },

  stopDebug: async () => {
    const sessionId = get().sessionId;
    set({ sessionId: null, sessionTaskId: null, state: null, error: null, compileFailure: null, prevVariables: {} });
    if (sessionId) {
      try {
        await window.api.debug.stop(sessionId);
      } catch {
        /* сессия уже завершена */
      }
    }
  },

  clearError: () => set({ error: null, compileFailure: null })
}));