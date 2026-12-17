import { create } from 'zustand';
import type { ProjectFileInput, ScratchSnippet, ScratchStandard } from '@shared/domain';
import { findSnippet, updateSnippet } from '@shared/scratchpad';

interface ScratchpadStoreState {
  snippets: ScratchSnippet[];
  activeId: string | null;
  loaded: boolean;
  busy: boolean;
  load(): Promise<void>;
  createFromTemplate(templateId: string, name?: string): Promise<ScratchSnippet | null>;
  select(id: string): void;
  rename(id: string, name: string): Promise<void>;
  duplicate(id: string): Promise<void>;
  remove(id: string): Promise<void>;
  updateFile(id: string, fileName: string, content: string): Promise<void>;
  updateFileLocal(id: string, fileName: string, content: string): void;
  updateStandard(id: string, standard: ScratchStandard): Promise<void>;
  updateStdin(id: string, stdin: string): void;
  updateSanitizers(id: string, enabled: boolean): Promise<void>;
  setSnippets(snippets: ScratchSnippet[]): void;
}

let saveTimers = new Map<string, ReturnType<typeof setTimeout>>();

function scheduleSave(id: string, fileName: string, content: string): void {
  const key = `${id}::${fileName}`;
  const existing = saveTimers.get(key);
  if (existing) clearTimeout(existing);
  saveTimers.set(
    key,
    setTimeout(() => {
      saveTimers.delete(key);
      void window.api.scratch.save({ id, files: [{ name: fileName, content }] }).catch(() => undefined);
    }, 300)
  );
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export const useScratchpadStore = create<ScratchpadStoreState>((set, get) => ({
  snippets: [],
  activeId: null,
  loaded: false,
  busy: false,

  load: async () => {
    try {
      const snippets = await window.api.scratch.list();
      set((state) => ({
        snippets,
        loaded: true,
        activeId: state.activeId && snippets.some((s) => s.id === state.activeId) ? state.activeId : (snippets[0]?.id ?? null)
      }));
    } catch (error) {
      set({ loaded: true });
      throw new Error(errorText(error));
    }
  },

  createFromTemplate: async (templateId, name) => {
    try {
      const res = await window.api.scratch.create(templateId, name);
      set({ snippets: res.snippets, activeId: res.snippet.id });
      return res.snippet;
    } catch {
      // Fallback для offline/ошибочного IPC — не плодим иллюзию сохранения.
      return null;
    }
  },

  select: (id) => set({ activeId: id }),

  rename: async (id, name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    try {
      const snippets = await window.api.scratch.rename(id, trimmed);
      set({ snippets });
    } catch (error) {
      set((state) => ({ snippets: state.snippets.map((s) => (s.id === id ? { ...s, name: trimmed } : s)) }));
      void error;
    }
  },

  duplicate: async (id) => {
    try {
      const res = await window.api.scratch.duplicate(id);
      set({ snippets: res.snippets, activeId: res.copy?.id ?? get().activeId });
    } catch {
      /* оставляем текущее состояние */
    }
  },

  remove: async (id) => {
    try {
      const snippets = await window.api.scratch.remove(id);
      set((state) => ({
        snippets,
        activeId: state.activeId === id ? (snippets[0]?.id ?? null) : state.activeId
      }));
    } catch {
      /* оставляем текущее состояние */
    }
  },

  updateFile: async (id, fileName, content) => {
    get().updateFileLocal(id, fileName, content);
    const current = findSnippet(get().snippets, id);
    if (!current) return;
    const files: ProjectFileInput[] = current.files.map((f) => ({ name: f.name, content: f.name === fileName ? content : f.content }));
    try {
      const snippets = await window.api.scratch.save({ id, files });
      // Не перетираем локально более свежий ввод: берём только метаданные.
      set((state) => ({
        snippets: state.snippets.map((s) => {
          const remote = snippets.find((r) => r.id === s.id);
          return remote ? { ...s, updatedAt: remote.updatedAt } : s;
        })
      }));
    } catch {
      /* ошибка автосохранения не ломает редактор */
    }
  },

  updateFileLocal: (id, fileName, content) => {
    set((state) => ({
      snippets: state.snippets.map((s) =>
        s.id === id
          ? {
              ...s,
              files: s.files.some((f) => f.name === fileName)
                ? s.files.map((f) => (f.name === fileName ? { ...f, content } : f))
                : [...s.files, { name: fileName, content }],
              updatedAt: new Date().toISOString()
            }
          : s
      )
    }));
    scheduleSave(id, fileName, content);
  },

  updateStandard: async (id, standard) => {
    set((state) => ({ snippets: updateSnippet(state.snippets, id, { standard }) }));
    try {
      const snippets = await window.api.scratch.save({ id, standard });
      set({ snippets: snippets.map((s) => ({ ...s })) });
    } catch {
      /* остаётся локальное значение */
    }
  },

  updateStdin: (id, stdin) => {
    set((state) => ({ snippets: state.snippets.map((s) => (s.id === id ? { ...s, stdin } : s)) }));
    void window.api.scratch.save({ id, stdin }).catch(() => undefined);
  },

  updateSanitizers: async (id, enabled) => {
    set((state) => ({ snippets: state.snippets.map((s) => (s.id === id ? { ...s, sanitizersEnabled: enabled } : s)) }));
    try {
      const snippets = await window.api.scratch.save({ id, sanitizersEnabled: enabled });
      set({ snippets });
    } catch {
      /* остаётся локальное значение */
    }
  },

  setSnippets: (snippets) => set({ snippets })
}));
