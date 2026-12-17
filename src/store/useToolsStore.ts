import { create } from 'zustand';
import type {
  AssemblyResult,
  CodeReviewResult,
  ProjectFileInput,
  SanitizerStatus,
  TaskPublic
} from '@shared/domain';
import { projectFilesInput, useRunnerStore } from './useRunnerStore';

export type ToolsModal = 'none' | 'assembly' | 'skilltree';

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function reviewError(message: string): CodeReviewResult {
  return { ok: false, error: message, findings: [], rawOutput: '', durationMs: 0, checkedAt: new Date().toISOString() };
}

function assemblyError(message: string): AssemblyResult {
  return {
    ok: false,
    error: message,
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

const EMPTY_SANITIZERS: SanitizerStatus = { address: false, undefined: false, supported: false, checkedAt: '' };

interface ToolsStoreState {
  reviewTaskId: string | null;
  review: CodeReviewResult | null;
  reviewing: boolean;

  assemblyTaskId: string | null;
  assembly: AssemblyResult | null;
  assembling: boolean;
  /** Диалект ассемблера, выбранный в панели. */
  asmDialect: 'att' | 'intel';
  /** Показывать ли препроцессированный исходник. */
  asmPreprocessed: boolean;

  sanitizers: SanitizerStatus;
  sanitizersChecked: boolean;

  activeModal: ToolsModal;

  runReview(task: TaskPublic, filesOverride?: ProjectFileInput[]): Promise<CodeReviewResult | null>;
  runAssembly(
    task: TaskPublic,
    dialect?: 'att' | 'intel',
    includePreprocessed?: boolean,
    filesOverride?: ProjectFileInput[]
  ): Promise<AssemblyResult | null>;
  checkSanitizers(): Promise<void>;
  setAsmDialect(dialect: 'att' | 'intel'): void;
  setAsmPreprocessed(show: boolean): void;
  openModal(modal: ToolsModal): void;
  clearReview(): void;
}

export const useToolsStore = create<ToolsStoreState>((set, get) => ({
  reviewTaskId: null,
  review: null,
  reviewing: false,

  assemblyTaskId: null,
  assembly: null,
  assembling: false,
  asmDialect: 'att',
  asmPreprocessed: false,

  sanitizers: EMPTY_SANITIZERS,
  sanitizersChecked: false,

  activeModal: 'none',

  runReview: async (task, filesOverride) => {
    if (get().reviewing) return null;
    const files = filesOverride ?? projectFilesInput(task, useRunnerStore.getState().sources);
    set({ reviewing: true, reviewTaskId: task.id });
    let res: CodeReviewResult;
    try {
      res = await window.api.code.review({ files });
    } catch (error) {
      res = reviewError(errorText(error));
    }
    set({ review: res, reviewing: false });
    return res;
  },

  runAssembly: async (task, dialect, includePreprocessed, filesOverride) => {
    if (get().assembling) return null;
    const files = filesOverride ?? projectFilesInput(task, useRunnerStore.getState().sources);
    const requestedDialect = dialect ?? get().asmDialect;
    const requestedPreprocessed = includePreprocessed ?? get().asmPreprocessed;
    set({ assembling: true, assemblyTaskId: task.id });
    let res: AssemblyResult;
    try {
      res = await window.api.code.assembly({
        files,
        dialect: requestedDialect,
        includePreprocessed: requestedPreprocessed
      });
    } catch (error) {
      res = assemblyError(errorText(error));
    }
    set({
      assembly: res,
      assembling: false,
      asmDialect: requestedDialect,
      asmPreprocessed: requestedPreprocessed
    });
    return res;
  },

  checkSanitizers: async () => {
    if (get().sanitizersChecked) return;
    try {
      const sanitizers = await window.api.toolchain.sanitizers();
      set({ sanitizers, sanitizersChecked: true });
    } catch {
      set({ sanitizers: EMPTY_SANITIZERS, sanitizersChecked: true });
    }
  },

  setAsmDialect: (dialect) => set({ asmDialect: dialect }),
  setAsmPreprocessed: (show) => set({ asmPreprocessed: show }),

  openModal: (modal) => set({ activeModal: modal }),

  clearReview: () => set({ review: null, reviewTaskId: null })
}));