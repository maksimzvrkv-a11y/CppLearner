// Планировщик интервального повторения на модели памяти FSRS (адаптация FSRS-4.5).
// Чистый модуль без зависимостей от Electron/Node — полностью покрывается unit-тестами.
//
// Модель памяти: сложность D (1..10), стабильность S (дни), вероятность припоминания
// R(t, S) = (1 + FACTOR * t / S)^DECAY. Плюс короткие обучающие шаги для состояний
// new / learning / relearning (в минутах), как в практических планировщиках FSRS.

import type { SrsCard, SrsRating } from '@shared/domain';

/** Веса FSRS-4.5 (17 параметров по умолчанию). */
export const FSRS_WEIGHTS: readonly number[] = [
  0.4872, 1.4003, 3.7145, 13.8206, 5.1618, 1.2298, 0.8975, 0.031, 1.6474, 0.1367, 1.0461, 2.1072, 0.0793, 0.3246,
  1.587, 0.2272, 2.8755
];

const DECAY = -0.5;
const FACTOR = 19 / 81;
export const REQUEST_RETENTION = 0.9;
const MIN_STABILITY = 0.1;
const MAX_STABILITY = 36500;
const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function assertRating(rating: number): asserts rating is SrsRating {
  if (![1, 2, 3, 4].includes(rating)) {
    throw new Error(`Недопустимая оценка повторения: ${rating}. Ожидается 1–4.`);
  }
}

/** Начальная сложность D0(G) для первой оценки. */
export function initialDifficulty(rating: SrsRating): number {
  const w = FSRS_WEIGHTS;
  return clamp(w[4] - Math.exp(w[5] * (rating - 1)) + 1, 1, 10);
}

/** Следующая сложность D' с возвратом к среднему. */
export function nextDifficulty(difficulty: number, rating: SrsRating): number {
  const w = FSRS_WEIGHTS;
  const delta = difficulty - w[6] * (rating - 3);
  return clamp(w[7] * initialDifficulty(4) + (1 - w[7]) * delta, 1, 10);
}

/** Вероятность припоминания через t дней при стабильности S. */
export function retrievability(elapsedDays: number, stability: number): number {
  if (stability <= 0) return 0;
  return Math.pow(1 + (FACTOR * Math.max(0, elapsedDays)) / stability, DECAY);
}

/** Стабильность после успешного повторения (Hard / Good / Easy). */
export function nextStabilityRecall(
  difficulty: number,
  stability: number,
  r: number,
  rating: Exclude<SrsRating, 1>
): number {
  const w = FSRS_WEIGHTS;
  const hardPenalty = rating === 2 ? w[15] : 1;
  const easyBonus = rating === 4 ? w[16] : 1;
  const growth =
    Math.exp(w[8]) *
    (11 - difficulty) *
    Math.pow(stability, -w[9]) *
    (Math.exp((1 - r) * w[10]) - 1) *
    hardPenalty *
    easyBonus;
  return clamp(stability * (1 + growth), MIN_STABILITY, MAX_STABILITY);
}

/** Стабильность после забывания (Again). */
export function nextStabilityForget(difficulty: number, stability: number, r: number): number {
  const w = FSRS_WEIGHTS;
  const candidate =
    w[11] *
    Math.pow(difficulty, -w[12]) *
    (Math.pow(stability + 1, w[13]) - 1) *
    Math.exp((1 - r) * w[14]);
  return clamp(Math.min(candidate, stability), MIN_STABILITY, MAX_STABILITY);
}

/** Интервал в днях, при котором вероятность припоминания равна retention. */
export function intervalDaysForStability(stability: number, retention: number = REQUEST_RETENTION): number {
  const days = (stability / FACTOR) * (Math.pow(retention, 1 / DECAY) - 1);
  return clamp(Math.round(days), 1, MAX_STABILITY);
}

function addDays(base: Date, days: number): Date {
  return new Date(base.getTime() + days * DAY_MS);
}

function addMinutes(base: Date, minutes: number): Date {
  return new Date(base.getTime() + minutes * MINUTE_MS);
}

export interface NewCardInput {
  id: string;
  term: string;
  question: string;
  answer: string;
  lessonId?: string;
  taskId?: string;
}

/** Создаёт новую карточку SRS (состояние new, к повторению прямо сейчас). */
export function createCard(input: NewCardInput, now: Date = new Date()): SrsCard {
  return {
    id: input.id,
    term: input.term,
    question: input.question,
    answer: input.answer,
    ...(input.lessonId !== undefined ? { lessonId: input.lessonId } : {}),
    ...(input.taskId !== undefined ? { taskId: input.taskId } : {}),
    createdAt: now.toISOString(),
    due: now.toISOString(),
    lastReview: null,
    stability: 0.5,
    difficulty: 5,
    elapsedDays: 0,
    scheduledDays: 0,
    reps: 0,
    lapses: 0,
    state: 'new'
  };
}

/**
 * Применяет оценку пользователя к карточке и возвращает новую карточку с обновлённым
 * сроком повторения. Чистая функция: исходная карточка не изменяется.
 */
export function reviewCard(card: SrsCard, rating: SrsRating, now: Date = new Date()): SrsCard {
  assertRating(rating);
  const previousReview = card.lastReview ? new Date(card.lastReview) : null;
  const elapsedDays = previousReview
    ? Math.max(0, (now.getTime() - previousReview.getTime()) / DAY_MS)
    : 0;

  let state = card.state;
  let stability = card.stability;
  let difficulty = card.difficulty;
  let lapses = card.lapses;
  let scheduledDays = 0;
  let due: Date;

  if (state === 'new') {
    difficulty = initialDifficulty(rating);
    stability = clamp(FSRS_WEIGHTS[rating - 1], MIN_STABILITY, MAX_STABILITY);
    if (rating === 4) {
      scheduledDays = intervalDaysForStability(stability);
      due = addDays(now, scheduledDays);
      state = 'review';
    } else {
      const minutes = rating === 1 ? 1 : rating === 2 ? 5 : 10;
      due = addMinutes(now, minutes);
      state = 'learning';
    }
  } else if (state === 'learning' || state === 'relearning') {
    const r = retrievability(elapsedDays, stability);
    difficulty = nextDifficulty(difficulty, rating);
    if (rating === 1) {
      stability = nextStabilityForget(difficulty, stability, r);
      due = addMinutes(now, state === 'learning' ? 1 : 10);
    } else if (rating === 2) {
      stability = nextStabilityRecall(difficulty, stability, r, rating);
      due = addMinutes(now, 5);
    } else {
      stability = nextStabilityRecall(difficulty, stability, r, rating);
      scheduledDays = intervalDaysForStability(stability);
      due = addDays(now, Math.max(1, scheduledDays));
      state = 'review';
    }
  } else {
    // review
    const r = retrievability(elapsedDays, stability);
    if (rating === 1) {
      lapses += 1;
      difficulty = nextDifficulty(difficulty, rating);
      stability = nextStabilityForget(difficulty, stability, r);
      due = addMinutes(now, 10);
      state = 'relearning';
    } else {
      difficulty = nextDifficulty(difficulty, rating);
      stability = nextStabilityRecall(difficulty, stability, r, rating);
      scheduledDays = intervalDaysForStability(stability);
      due = addDays(now, Math.max(1, scheduledDays));
      state = 'review';
    }
  }

  return {
    ...card,
    state,
    stability: round4(stability),
    difficulty: round4(difficulty),
    due: due.toISOString(),
    lastReview: now.toISOString(),
    elapsedDays: round4(elapsedDays),
    scheduledDays,
    reps: card.reps + 1,
    lapses
  };
}
