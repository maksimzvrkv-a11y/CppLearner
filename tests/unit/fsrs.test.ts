import { describe, expect, it } from 'vitest';
import {
  createCard,
  FSRS_WEIGHTS,
  initialDifficulty,
  intervalDaysForStability,
  nextDifficulty,
  nextStabilityForget,
  nextStabilityRecall,
  retrievability,
  reviewCard,
  type NewCardInput
} from '../../electron/srs/fsrs';
import type { SrsCard } from '../../electron/shared/domain';

const T0 = new Date('2026-01-01T12:00:00.000Z');
const input: NewCardInput = {
  id: 'card-1',
  term: 'Указатель',
  question: 'Что такое указатель?',
  answer: 'Переменная, хранящая адрес другой переменной.'
};

function minutesLater(base: Date, minutes: number): Date {
  return new Date(base.getTime() + minutes * 60_000);
}

function daysLater(base: Date, days: number): Date {
  return new Date(base.getTime() + days * 86_400_000);
}

describe('FSRS: создание карточки и первая оценка', () => {
  it('createCard создаёт новую карточку, готовую к повторению сейчас', () => {
    const card = createCard(input, T0);
    expect(card.state).toBe('new');
    expect(card.due).toBe(T0.toISOString());
    expect(card.createdAt).toBe(T0.toISOString());
    expect(card.lastReview).toBeNull();
    expect(card.reps).toBe(0);
    expect(card.lapses).toBe(0);
    expect(card.term).toBe('Указатель');
    expect(card.question).toBe(input.question);
    expect(card.answer).toBe(input.answer);
  });

  it('новая карточка с оценкой Good переходит в learning и назначается через 10 минут', () => {
    const card = createCard(input, T0);
    const next = reviewCard(card, 3, T0);
    expect(next.state).toBe('learning');
    expect(next.reps).toBe(1);
    expect(next.due).toBe(minutesLater(T0, 10).toISOString());
    expect(next.stability).toBeCloseTo(FSRS_WEIGHTS[2], 4);
    expect(next.difficulty).toBeCloseTo(initialDifficulty(3), 4);
    expect(next.scheduledDays).toBe(0);
  });

  it('Again и Hard для новой карточки дают более короткие шаги (1 и 5 минут)', () => {
    const card = createCard(input, T0);
    const again = reviewCard(card, 1, T0);
    expect(again.state).toBe('learning');
    expect(again.due).toBe(minutesLater(T0, 1).toISOString());
    expect(again.stability).toBeCloseTo(FSRS_WEIGHTS[0], 4);

    const hard = reviewCard(card, 2, T0);
    expect(hard.state).toBe('learning');
    expect(hard.due).toBe(minutesLater(T0, 5).toISOString());
    expect(hard.stability).toBeCloseTo(FSRS_WEIGHTS[1], 4);
  });

  it('Easy для новой карточки сразу переводит в review с интервалом по стабильности', () => {
    const card = createCard(input, T0);
    const easy = reviewCard(card, 4, T0);
    expect(easy.state).toBe('review');
    expect(easy.scheduledDays).toBe(intervalDaysForStability(FSRS_WEIGHTS[3]));
    expect(easy.scheduledDays).toBeGreaterThanOrEqual(10);
    expect(new Date(easy.due).getTime()).toBeGreaterThan(T0.getTime());
    expect(easy.reps).toBe(1);
  });
});

describe('FSRS: обучающие шаги и переход в review', () => {
  it('Good на шаге learning переводит карточку в review с интервалом не меньше дня', () => {
    const card = reviewCard(createCard(input, T0), 3, T0);
    const now = minutesLater(T0, 10);
    const graduated = reviewCard(card, 3, now);
    expect(graduated.state).toBe('review');
    expect(graduated.scheduledDays).toBeGreaterThanOrEqual(1);
    expect(graduated.due).toBe(daysLater(now, graduated.scheduledDays).toISOString());
    expect(graduated.reps).toBe(2);
  });

  it('Again на шаге learning оставляет карточку в learning и сокращает срок', () => {
    const card = reviewCard(createCard(input, T0), 3, T0);
    const now = minutesLater(T0, 10);
    const lapsed = reviewCard(card, 1, now);
    expect(lapsed.state).toBe('learning');
    expect(lapsed.due).toBe(minutesLater(now, 1).toISOString());
    expect(lapsed.lapses).toBe(0);
    expect(lapsed.reps).toBe(2);
  });
});

describe('FSRS: повторения в состоянии review', () => {
  function reviewCardAtStability(stability = 10): SrsCard {
    return {
      ...createCard(input, T0),
      state: 'review',
      stability,
      difficulty: 5,
      reps: 3,
      lapses: 0,
      lastReview: T0.toISOString(),
      due: daysLater(T0, 10).toISOString(),
      scheduledDays: 10
    };
  }

  it('Good повышает стабильность и отодвигает срок; карточка больше не due сразу', () => {
    const card = reviewCardAtStability(10);
    const now = daysLater(T0, 10);
    const reviewed = reviewCard(card, 3, now);
    expect(reviewed.state).toBe('review');
    expect(reviewed.stability).toBeGreaterThan(card.stability);
    expect(reviewed.scheduledDays).toBeGreaterThanOrEqual(10);
    expect(new Date(reviewed.due).getTime()).toBeGreaterThan(now.getTime());
    expect(reviewed.reps).toBe(card.reps + 1);
    expect(reviewed.lastReview).toBe(now.toISOString());
  });

  it('Easy даёт больший интервал, чем Good, а Hard — меньший', () => {
    const card = reviewCardAtStability(10);
    const now = daysLater(T0, 10);
    const hard = reviewCard(card, 2, now);
    const good = reviewCard(card, 3, now);
    const easy = reviewCard(card, 4, now);
    expect(hard.stability).toBeLessThan(good.stability);
    expect(good.stability).toBeLessThan(easy.stability);
    expect(hard.scheduledDays).toBeLessThanOrEqual(good.scheduledDays);
    expect(good.scheduledDays).toBeLessThan(easy.scheduledDays);
  });

  it('Again в review — забывание: lapses+1, состояние relearning, срок +10 минут, стабильность падает', () => {
    const card = reviewCardAtStability(10);
    const now = daysLater(T0, 10);
    const forgotten = reviewCard(card, 1, now);
    expect(forgotten.state).toBe('relearning');
    expect(forgotten.lapses).toBe(1);
    expect(forgotten.due).toBe(minutesLater(now, 10).toISOString());
    expect(forgotten.stability).toBeLessThan(card.stability);
    expect(forgotten.difficulty).toBeGreaterThan(card.difficulty);
    expect(forgotten.reps).toBe(card.reps + 1);
  });

  it('reviewCard — чистая функция: исходная карточка не мутирует', () => {
    const card = reviewCardAtStability(10);
    const snapshot = JSON.stringify(card);
    reviewCard(card, 4, daysLater(T0, 10));
    expect(JSON.stringify(card)).toBe(snapshot);
  });

  it('отклоняет недопустимую оценку', () => {
    const card = createCard(input, T0);
    expect(() => reviewCard(card, 0 as never, T0)).toThrow();
    expect(() => reviewCard(card, 5 as never, T0)).toThrow();
    expect(() => reviewCard(card, 2.5 as never, T0)).toThrow();
  });
});

describe('FSRS: память и формулы', () => {
  it('retrievability равна 1 в момент повторения и убывает со временем', () => {
    expect(retrievability(0, 10)).toBe(1);
    const day1 = retrievability(1, 10);
    const day5 = retrievability(5, 10);
    const day10 = retrievability(10, 10);
    expect(day1).toBeGreaterThan(day5);
    expect(day5).toBeGreaterThan(day10);
    expect(day10).toBeCloseTo(0.9, 2);
  });

  it('интервал растёт монотонно со стабильностью', () => {
    const intervals = [0.5, 1, 5, 10, 50, 365].map((s) => intervalDaysForStability(s));
    for (let i = 1; i < intervals.length; i++) {
      expect(intervals[i]).toBeGreaterThanOrEqual(intervals[i - 1]);
    }
    expect(intervals[0]).toBeGreaterThanOrEqual(1);
  });

  it('сложность: Hard повышает D, Easy понижает, значения в диапазоне [1, 10]', () => {
    const base = 5;
    expect(nextDifficulty(base, 2)).toBeGreaterThan(base);
    expect(nextDifficulty(base, 4)).toBeLessThan(base);
    expect(nextDifficulty(base, 3)).toBeLessThan(base);
    expect(initialDifficulty(1)).toBeGreaterThan(initialDifficulty(4));
    for (const rating of [1, 2, 3, 4] as const) {
      const d = initialDifficulty(rating);
      expect(d).toBeGreaterThanOrEqual(1);
      expect(d).toBeLessThanOrEqual(10);
    }
  });

  it('nextStabilityRecall: Easy > Good > Hard при одинаковых D, S, R', () => {
    const hard = nextStabilityRecall(5, 10, 0.9, 2);
    const good = nextStabilityRecall(5, 10, 0.9, 3);
    const easy = nextStabilityRecall(5, 10, 0.9, 4);
    expect(good).toBeGreaterThan(hard);
    expect(easy).toBeGreaterThan(good);
  });

  it('nextStabilityForget возвращает стабильность не больше исходной', () => {
    const s = nextStabilityForget(5, 10, 0.8);
    expect(s).toBeGreaterThan(0);
    expect(s).toBeLessThanOrEqual(10);
  });
});
