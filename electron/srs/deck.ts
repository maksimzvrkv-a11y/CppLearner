// Колода SRS: добавление карточек, статистика, выбор карточки для мини-квиза
// и формирование вариантов ответа. Чистые функции — покрываются unit-тестами.

import { randomUUID } from 'node:crypto';
import type { DeckStats, MiniQuizQuestion, MiniQuizResult, SrsCard } from '@shared/domain';
import { createCard, reviewCard } from './fsrs';

export function normalizeTerm(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').trim();
}

export function deckStats(cards: SrsCard[], now: Date = new Date()): DeckStats {
  const due = cards.filter((card) => new Date(card.due).getTime() <= now.getTime()).length;
  return {
    total: cards.length,
    due,
    newCount: cards.filter((card) => card.state === 'new').length,
    learning: cards.filter((card) => card.state === 'learning').length,
    review: cards.filter((card) => card.state === 'review').length,
    relearning: cards.filter((card) => card.state === 'relearning').length
  };
}

export interface AddCardInput {
  term: string;
  question: string;
  answer: string;
  lessonId?: string;
  taskId?: string;
  id?: string;
}

export interface AddCardResult {
  cards: SrsCard[];
  card: SrsCard;
  created: boolean;
}

/**
 * Добавляет карточку в колоду. Если термин уже есть (без учёта регистра и пробелов),
 * обновляет определение и возвращает карточку в повторение (due = now).
 */
export function addCard(cards: SrsCard[], input: AddCardInput, now: Date = new Date()): AddCardResult {
  const term = input.term.replace(/\s+/g, ' ').trim();
  const answer = input.answer.replace(/\s+/g, ' ').trim();
  if (term.length === 0 || answer.length === 0) {
    throw new Error('Карточка SRS должна содержать термин и ответ.');
  }
  const existing = cards.find((card) => normalizeTerm(card.term) === normalizeTerm(term));
  if (existing) {
    const updated: SrsCard = {
      ...existing,
      answer,
      question: input.question,
      due: now.toISOString(),
      ...(input.lessonId !== undefined ? { lessonId: input.lessonId } : {}),
      ...(input.taskId !== undefined ? { taskId: input.taskId } : {})
    };
    return {
      cards: cards.map((card) => (card.id === existing.id ? updated : card)),
      card: updated,
      created: false
    };
  }
  const card = createCard(
    {
      id: input.id ?? randomUUID(),
      term,
      question: input.question,
      answer,
      ...(input.lessonId !== undefined ? { lessonId: input.lessonId } : {}),
      ...(input.taskId !== undefined ? { taskId: input.taskId } : {})
    },
    now
  );
  return { cards: [...cards, card], card, created: true };
}

/** Выбирает карточку для мини-квиза: сначала просроченные/готовые, затем самые ранние по сроку. */
export function pickQuizCard(cards: SrsCard[], now: Date = new Date()): SrsCard | null {
  if (cards.length === 0) return null;
  const sorted = [...cards].sort((a, b) => {
    const aTime = new Date(a.due).getTime();
    const bTime = new Date(b.due).getTime();
    const aReady = aTime <= now.getTime() ? 0 : 1;
    const bReady = bTime <= now.getTime() ? 0 : 1;
    if (aReady !== bReady) return aReady - bReady;
    if (aTime !== bTime) return aTime - bTime;
    return a.id.localeCompare(b.id);
  });
  return sorted[0] ?? null;
}

function shuffle<T>(items: T[], rng: () => number): T[] {
  const array = [...items];
  for (let i = array.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [array[i], array[j]] = [array[j], array[i]];
  }
  return array;
}

const GENERIC_DISTRACTORS: readonly string[] = [
  'Это синтаксическая ошибка, которую компилятор исправляет автоматически — запоминать нечего.',
  'Это поведение не определено стандартом, поэтому полагаться на него нельзя.',
  'Это особенность конкретной операционной системы, а не языка C++.'
];

export interface BuiltQuizOptions {
  options: string[];
  correctIndex: number;
}

/**
 * Строит 4 варианта ответа: правильное определение карточки + до 3 дистракторов
 * из других карточек колоды (при нехватке — из общего набора).
 */
export function buildQuizOptions(card: SrsCard, pool: SrsCard[], rng: () => number = Math.random): BuiltQuizOptions {
  const correct = card.answer.trim();
  const wrongPool: string[] = [];
  for (const other of shuffle(
    pool.filter((item) => item.id !== card.id),
    rng
  )) {
    const answer = other.answer.trim();
    if (answer.length > 0 && answer !== correct && !wrongPool.includes(answer)) wrongPool.push(answer);
    if (wrongPool.length >= 3) break;
  }
  const distractors: string[] = [];
  for (const candidate of wrongPool) {
    if (distractors.length >= 3) break;
    distractors.push(candidate);
  }
  for (const generic of GENERIC_DISTRACTORS) {
    if (distractors.length >= 3) break;
    if (!distractors.includes(generic) && generic !== correct) distractors.push(generic);
  }
  const options = shuffle([correct, ...distractors.slice(0, 3)], rng);
  return { options, correctIndex: options.indexOf(correct) };
}

export interface BuiltQuiz {
  question: MiniQuizQuestion;
  correctIndex: number;
}

export const MINI_QUIZ_TIME_LIMIT_MS = 10_000;

/** Готовит мини-квиз по карточке из колоды (или null, если колода пуста). */
export function makeQuizQuestion(
  cards: SrsCard[],
  questionId: string = randomUUID(),
  now: Date = new Date(),
  rng: () => number = Math.random
): BuiltQuiz | null {
  const card = pickQuizCard(cards, now);
  if (!card) return null;
  const { options, correctIndex } = buildQuizOptions(card, cards, rng);
  return {
    correctIndex,
    question: {
      id: questionId,
      cardId: card.id,
      term: card.term,
      question: card.question,
      options,
      timeLimitMs: MINI_QUIZ_TIME_LIMIT_MS
    }
  };
}

export interface GradedQuiz {
  cards: SrsCard[];
  result: MiniQuizResult;
}

/**
 * Проверяет ответ мини-квиза и обновляет карточку в колоде:
 * верный ответ — оценка Good (3), неверный — Again (1).
 */
export function gradeQuizAnswer(
  cards: SrsCard[],
  cardId: string,
  selectedIndex: number,
  correctIndex: number,
  now: Date = new Date()
): GradedQuiz {
  const card = cards.find((item) => item.id === cardId) ?? null;
  if (!card) {
    return {
      cards,
      result: {
        correct: false,
        correctIndex,
        explanation: 'Карточка уже удалена из колоды.',
        cardId,
        card: null
      }
    };
  }
  const correct = selectedIndex === correctIndex;
  const updated = reviewCard(card, correct ? 3 : 1, now);
  const nextCards = cards.map((item) => (item.id === card.id ? updated : item));
  return {
    cards: nextCards,
    result: {
      correct,
      correctIndex,
      explanation: correct ? `Верно! ${card.answer}` : `Правильный ответ: ${card.answer}`,
      cardId,
      card: updated,
      stats: deckStats(nextCards, now)
    }
  };
}
