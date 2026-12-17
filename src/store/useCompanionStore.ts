import { create } from 'zustand';
import type {
  AiExplainRequest,
  CompanionEvent,
  CompanionStatus,
  CompanionVisualState,
  DeckSnapshot,
  MiniQuizQuestion,
  MiniQuizResult,
  SrsRating
} from '@shared/domain';
import { useCourseStore } from './useCourseStore';
import { useRunnerStore } from './useRunnerStore';
import { useScratchpadStore } from './useScratchpadStore';
import { getSelectedEditorCode } from '../lib/editorSelection';
import { baseName } from '../lib/format';

/** Окно-оверлей открывается с query-параметром ?overlay=1. */
export const IS_OVERLAY_WINDOW =
  typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('overlay') === '1';

export interface CompanionBubble {
  kind: 'answer' | 'error' | 'happy' | 'info';
  text: string;
}

interface CompanionStoreState {
  status: CompanionStatus | null;
  visualState: CompanionVisualState;
  bubble: CompanionBubble | null;
  quiz: MiniQuizQuestion | null;
  quizResult: MiniQuizResult | null;
  quizRemainingMs: number | null;
  deckOpen: boolean;
  deck: DeckSnapshot | null;
  error: string | null;

  boot(): Promise<void>;
  notifyTyping(): void;
  triggerExplain(): Promise<void>;
  /** Запускает «Объясни» с контекстом, собранным в главном окне (в т.ч. с текстом из буфера обмена). */
  triggerExplainWithClipboard(clipboardText?: string): Promise<void>;
  /** «Объяснить экран/буфер»: скриншот (vision) или текст буфера обмена. */
  explainScreen(): Promise<void>;
  triggerMiniQuiz(manual?: boolean): Promise<void>;
  answerQuiz(selectedIndex: number): Promise<void>;
  closeQuiz(): void;
  dismissBubble(): void;
  openDeck(): Promise<void>;
  closeDeck(): void;
  refreshDeck(): Promise<void>;
  reviewCard(cardId: string, rating: SrsRating): Promise<void>;
  removeCard(cardId: string): Promise<void>;
  updateCompanionSettings(patch: Partial<CompanionStatus['settings']>): Promise<void>;
  openSettings(): void;
  schedulePauseQuiz(delayMs?: number): void;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Собирает контекст «Объясни» из текущего состояния приложения (только главное окно). */
export function buildExplainRequest(clipboardText?: string): AiExplainRequest | null {
  const courseState = useCourseStore.getState();
  const runner = useRunnerStore.getState();
  const course = courseState.course;
  const scratchOpen = courseState.scratchpadOpen;
  const scratchState = useScratchpadStore.getState();
  const activeSnippet = scratchState.snippets.find((item) => item.id === scratchState.activeId) ?? null;
  const lesson =
    courseState.activeLessonId && course ? course.lessons[courseState.activeLessonId] : undefined;
  const task = lesson?.tasks.find((item) => item.id === courseState.activeTaskId) ?? lesson?.tasks[0];
  const tab = courseState.activeTab;

  const domSelection = (typeof window !== 'undefined' ? (window.getSelection()?.toString() ?? '') : '').trim();
  const editorSelection = getSelectedEditorCode().trim();
  const clipboard = (clipboardText ?? '').trim();
  let selectedText = domSelection || editorSelection || clipboard;

  // Песочница: компаньон видит активный код и ошибки запуска текущего сниппета.
  if (scratchOpen && activeSnippet) {
    const syntheticId = `scratch:${activeSnippet.id}`;
    const mine = runner.resultTaskId === syntheticId;
    const compile = mine ? (runner.runResult?.compile ?? null) : null;
    const compilerErrors = (compile?.diagnostics ?? [])
      .filter((d) => d.severity === 'error' || d.severity === 'fatal' || d.severity === 'linker')
      .slice(0, 4)
      .map((d) => ({
        message: d.translated ? `${d.translated.headline}: ${d.translated.detail}` : d.message,
        ...(d.line !== null ? { line: d.line } : {}),
        ...(d.column !== null ? { column: d.column } : {}),
        ...(d.file ? { file: baseName(d.file) ?? d.file } : {})
      }));
    const main = activeSnippet.files.find((f) => f.name === 'main.cpp') ?? activeSnippet.files[0];
    const code = main?.content ?? '';
    if (!selectedText) selectedText = `Объясни код из песочницы «${activeSnippet.name}»`;
    return {
      context: compilerErrors.length > 0 ? 'error' : 'task',
      selectedText: selectedText.slice(0, 4000),
      code: code.slice(0, 6000),
      taskTitle: `Песочница: ${activeSnippet.name}`,
      ...(compilerErrors.length > 0 ? { compilerErrors } : {}),
      userLevel: 'Песочница (Scratchpad)'
    };
  }

  let compilerErrors: NonNullable<AiExplainRequest['compilerErrors']> = [];
  let code: string | undefined;

  if (tab === 'practice' && task) {
    if (task.kind === 'code') {
      const mine = runner.resultTaskId === task.id;
      const compile = mine ? (runner.testResult?.compile ?? runner.runResult?.compile ?? null) : null;
      if (compile && !compile.ok) {
        compilerErrors = compile.diagnostics
          .filter((d) => d.severity === 'error' || d.severity === 'fatal' || d.severity === 'linker')
          .slice(0, 4)
          .map((d) => ({
            message: d.translated ? `${d.translated.headline}: ${d.translated.detail}` : d.message,
            ...(d.line !== null ? { line: d.line } : {}),
            ...(d.column !== null ? { column: d.column } : {}),
            ...(d.file ? { file: baseName(d.file) ?? d.file } : {})
          }));
      }
      const taskSources = runner.sources[task.id] ?? {};
      const firstFile = task.files.find((f) => f.name === 'main.cpp') ?? task.files[0];
      if (firstFile) code = taskSources[firstFile.name] ?? firstFile.starter;
    } else if (task.code) {
      code = task.code;
    }
  } else if (tab === 'theory' && lesson) {
    if (!selectedText) {
      selectedText = `Ключевая идея урока «${lesson.title}»`;
    }
  } else if (!selectedText) {
    // Ни выделения, ни активного урока — объяснять нечего.
    if (!clipboard) return null;
  }

  const context: AiExplainRequest['context'] =
    tab === 'practice' ? (compilerErrors.length > 0 ? 'error' : 'task') : 'theory';

  const lessons = course ? Object.values(course.lessons) : [];
  const completed = Object.values(courseState.progress.lessons).filter(
    (item) => item.theoryRead && item.quizPassed
  ).length;
  const userLevel = lessons.length > 0 ? `Пройдено уроков: ${completed} из ${lessons.length}` : 'Начинающий';

  if (!selectedText && compilerErrors.length === 0 && !code && !task && !lesson) return null;

  return {
    context,
    ...(selectedText ? { selectedText: selectedText.slice(0, 4000) } : {}),
    ...(tab === 'practice' && code ? { code: code.slice(0, 6000) } : {}),
    ...(courseState.activeLessonId ? { lessonId: courseState.activeLessonId } : {}),
    ...(lesson ? { lessonTitle: lesson.title } : {}),
    ...(task ? { taskId: task.id, taskTitle: task.title, taskKind: task.kind } : {}),
    ...(compilerErrors.length > 0 ? { compilerErrors } : {}),
    userLevel
  };
}

let booted = false;
let keydownHandler: ((event: KeyboardEvent) => void) | null = null;
let happyTimer: ReturnType<typeof setTimeout> | null = null;
let quizTimer: ReturnType<typeof setInterval> | null = null;
let quizQuestionId = '';
let quizDeadline = 0;
let typingTimer: ReturnType<typeof setTimeout> | null = null;
let typingAsleep = false;
let pauseTimer: ReturnType<typeof setTimeout> | null = null;
let explainGuard = 0;

export const useCompanionStore = create<CompanionStoreState>((set, get) => {
  const stopQuizTimer = (): void => {
    if (quizTimer) {
      clearInterval(quizTimer);
      quizTimer = null;
    }
  };

  const armHappyReset = (ms = 2600): void => {
    if (happyTimer) clearTimeout(happyTimer);
    happyTimer = setTimeout(() => {
      happyTimer = null;
      const current = get();
      if (current.visualState === 'happy') set({ visualState: 'idle' });
      if (current.bubble?.kind === 'happy') set({ bubble: null });
    }, ms);
  };

  const handleEvent = (event: CompanionEvent): void => {
    switch (event.type) {
      case 'thinking': {
        stopQuizTimer();
        set({ visualState: 'thinking', bubble: null, quiz: null, quizResult: null, quizRemainingMs: null });
        return;
      }
      case 'talking': {
        set({ visualState: 'talking', bubble: { kind: 'answer', text: event.text } });
        return;
      }
      case 'error': {
        set({ visualState: 'talking', bubble: { kind: 'error', text: event.message } });
        return;
      }
      case 'info': {
        set({ visualState: 'talking', bubble: { kind: 'info', text: event.message } });
        return;
      }
      case 'happy': {
        armHappyReset();
        set({ visualState: 'happy', bubble: { kind: 'happy', text: event.message } });
        return;
      }
      case 'state': {
        const current = get().visualState;
        if (event.state === 'sleep') {
          if (current === 'idle' || current === 'happy' || current === 'sleep') set({ visualState: 'sleep' });
        } else if (current === 'sleep' || current === 'idle' || current === 'happy') {
          set({ visualState: 'idle' });
        }
        return;
      }
      case 'quiz': {
        stopQuizTimer();
        quizQuestionId = event.question.id;
        quizDeadline = Date.now() + event.question.timeLimitMs;
        set({
          quiz: event.question,
          quizResult: null,
          quizRemainingMs: event.question.timeLimitMs,
          bubble: null
        });
        quizTimer = setInterval(() => {
          const remaining = Math.max(0, quizDeadline - Date.now());
          set({ quizRemainingMs: remaining });
          if (remaining <= 0) {
            stopQuizTimer();
            const state = get();
            if (state.quiz && state.quiz.id === quizQuestionId && !state.quizResult) {
              set({
                quiz: null,
                quizResult: null,
                quizRemainingMs: null,
                bubble: { kind: 'info', text: 'Время мини-квиза вышло — вернёмся к этой теме позже.' }
              });
            }
          }
        }, 200);
        return;
      }
      case 'quiz-result': {
        stopQuizTimer();
        const result = event.result;
        set({
          quizResult: result,
          quizRemainingMs: null,
          bubble: null,
          visualState: result.correct ? 'happy' : 'talking'
        });
        if (result.correct) armHappyReset();
        void get().refreshDeck();
        return;
      }
      case 'dismiss': {
        stopQuizTimer();
        set({ bubble: null, quiz: null, quizResult: null, quizRemainingMs: null });
        const current = get().visualState;
        if (current === 'talking' || current === 'happy' || current === 'thinking') set({ visualState: 'idle' });
        return;
      }
      case 'explain-request': {
        if (!IS_OVERLAY_WINDOW) void get().triggerExplainWithClipboard(event.clipboardText);
        return;
      }
      case 'open-settings': {
        if (IS_OVERLAY_WINDOW) void window.api.companion.openMain();
        else window.dispatchEvent(new CustomEvent('cpplearner:open-settings'));
        return;
      }
      default:
        return;
    }
  };

  const explainFromMain = async (clipboardText?: string): Promise<void> => {
    const now = Date.now();
    if (now - explainGuard < 900) return;
    const request = buildExplainRequest(clipboardText);
    if (!request) {
      set({
        visualState: 'talking',
        bubble: {
          kind: 'info',
          text: 'Выделите текст или код (или откройте задачу), чтобы я объяснил. Можно также скопировать фрагмент в буфер обмена и нажать Ctrl+Shift+E.'
        }
      });
      return;
    }
    explainGuard = now;
    try {
      await window.api.ai.explain(request);
    } catch (error) {
      set({ visualState: 'talking', bubble: { kind: 'error', text: errorText(error) } });
    }
  };

  return {
    status: null,
    visualState: 'idle',
    bubble: null,
    quiz: null,
    quizResult: null,
    quizRemainingMs: null,
    deckOpen: false,
    deck: null,
    error: null,

    boot: async () => {
      if (booted) return;
      booted = true;
      try {
        const status = await window.api.companion.status();
        set({ status });
        window.api.companion.onEvent(handleEvent);
        window.api.settings.onChanged(() => {
          void window.api.companion
            .status()
            .then((next) => set({ status: next }))
            .catch(() => undefined);
        });
        keydownHandler = (event: KeyboardEvent): void => {
          if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'e') {
            event.preventDefault();
            void get().triggerExplain();
          } else if (event.key === 'Escape') {
            if (get().quiz && !get().quizResult) get().closeQuiz();
            else if (get().bubble || get().quizResult) set({ bubble: null, quizResult: null });
          }
        };
        window.addEventListener('keydown', keydownHandler);
        void get().refreshDeck();
      } catch (error) {
        set({ error: errorText(error) });
      }
    },

    notifyTyping: () => {
      if (typingTimer) clearTimeout(typingTimer);
      if (!typingAsleep) {
        typingAsleep = true;
        void window.api.companion.notifyState('sleep').catch(() => undefined);
      }
      typingTimer = setTimeout(() => {
        typingTimer = null;
        typingAsleep = false;
        void window.api.companion.notifyState('idle').catch(() => undefined);
      }, 3500);
    },

    triggerExplain: async () => {
      if (IS_OVERLAY_WINDOW) {
        try {
          await window.api.companion.explainFromOverlay();
        } catch (error) {
          set({ bubble: { kind: 'error', text: errorText(error) }, visualState: 'talking' });
        }
        return;
      }
      await explainFromMain();
    },

    triggerExplainWithClipboard: async (clipboardText) => {
      await explainFromMain(clipboardText);
    },

    explainScreen: async () => {
      try {
        await window.api.companion.explainScreen();
      } catch (error) {
        set({ visualState: 'talking', bubble: { kind: 'error', text: errorText(error) } });
      }
    },

    triggerMiniQuiz: async (manual = false) => {
      try {
        const question = await window.api.srs.getQuiz();
        if (!question && manual) {
          set({
            visualState: 'talking',
            bubble: {
              kind: 'info',
              text: 'Колода пока пуста. Нажмите на компаньона или Ctrl+Shift+E, чтобы разобрать тему — она автоматически попадёт в словарь.'
            }
          });
        }
      } catch (error) {
        set({ visualState: 'talking', bubble: { kind: 'error', text: errorText(error) } });
      }
    },

    answerQuiz: async (selectedIndex) => {
      const quiz = get().quiz;
      if (!quiz || get().quizResult) return;
      try {
        const result = await window.api.srs.answerQuiz(quiz.id, selectedIndex);
        // Основной путь обновления — событие quiz-result из main; дублируем, если событие ещё не пришло.
        if (!get().quizResult) {
          stopQuizTimer();
          set({
            quizResult: result,
            quizRemainingMs: null,
            visualState: result.correct ? 'happy' : 'talking'
          });
          if (result.correct) armHappyReset();
          void get().refreshDeck();
        }
      } catch (error) {
        stopQuizTimer();
        set({
          quiz: null,
          quizResult: null,
          quizRemainingMs: null,
          visualState: 'talking',
          bubble: { kind: 'error', text: errorText(error) }
        });
      }
    },

    closeQuiz: () => {
      stopQuizTimer();
      set({ quiz: null, quizResult: null, quizRemainingMs: null });
    },

    dismissBubble: () => {
      set({ bubble: null });
      const current = get().visualState;
      if (current === 'talking' || current === 'happy') set({ visualState: 'idle' });
    },

    openDeck: async () => {
      set({ deckOpen: true });
      await get().refreshDeck();
    },

    closeDeck: () => set({ deckOpen: false }),

    refreshDeck: async () => {
      try {
        const deck = await window.api.srs.deck();
        set({ deck });
      } catch {
        /* колода — необязательный виджет; ошибка хранилища не должна ломать UI */
      }
    },

    reviewCard: async (cardId, rating) => {
      try {
        const deck = await window.api.srs.review(cardId, rating);
        set({ deck });
      } catch (error) {
        set({ error: errorText(error) });
      }
    },

    removeCard: async (cardId) => {
      try {
        const deck = await window.api.srs.remove(cardId);
        set({ deck });
      } catch (error) {
        set({ error: errorText(error) });
      }
    },

    updateCompanionSettings: async (patch) => {
      try {
        const status = await window.api.companion.update(patch);
        set({ status });
        if (!IS_OVERLAY_WINDOW) {
          useCourseStore.setState((state) => ({ settings: { ...state.settings, companion: status.settings } }));
        }
      } catch (error) {
        set({ visualState: 'talking', bubble: { kind: 'error', text: errorText(error) } });
      }
    },

    openSettings: () => {
      if (IS_OVERLAY_WINDOW) {
        void window.api.companion.openMain();
      } else {
        window.dispatchEvent(new CustomEvent('cpplearner:open-settings'));
      }
    },

    schedulePauseQuiz: (delayMs = 25000) => {
      if (IS_OVERLAY_WINDOW) return;
      if (!get().status?.settings.enabled) return;
      if (pauseTimer) clearTimeout(pauseTimer);
      pauseTimer = setTimeout(() => {
        pauseTimer = null;
        const state = get();
        if (!state.status?.settings.enabled) return;
        if (typingAsleep || state.visualState === 'sleep') {
          get().schedulePauseQuiz(15000);
          return;
        }
        if (
          state.quiz ||
          state.quizResult ||
          state.visualState === 'thinking' ||
          state.bubble?.kind === 'answer' ||
          state.bubble?.kind === 'error'
        ) {
          return;
        }
        void get().triggerMiniQuiz(false);
      }, delayMs);
    }
  };
});
