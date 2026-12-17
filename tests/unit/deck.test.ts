import { describe, expect, it } from 'vitest';
import {
  addCard,
  buildQuizOptions,
  deckStats,
  gradeQuizAnswer,
  makeQuizQuestion,
  MINI_QUIZ_TIME_LIMIT_MS,
  normalizeTerm,
  pickQuizCard
} from '../../electron/srs/deck';
import { createCard } from '../../electron/srs/fsrs';
import type { SrsCard } from '../../electron/shared/domain';

const NOW = new Date('2026-02-01T10:00:00.000Z');

function card(partial: Partial<SrsCard> & Pick<SrsCard, 'id' | 'term' | 'answer'>): SrsCard {
  return {
    ...createCard(
      {
        id: partial.id,
        term: partial.term,
        question: partial.question ?? `Что такое ${partial.term}?`,
        answer: partial.answer
      },
      NOW
    ),
    ...partial
  };
}

function seededRng(seed = 42): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe('Колода SRS: добавление и статистика', () => {
  it('normalizeTerm приводит регистр и пробелы', () => {
    expect(normalizeTerm('  Указатель   на  int ')).toBe('указатель на int');
  });

  it('addCard создаёт новую карточку и возвращает created=true', () => {
    const res = addCard([], { id: 'c1', term: 'Указатель', question: 'Что такое указатель?', answer: 'Адрес переменной.' }, NOW);
    expect(res.created).toBe(true);
    expect(res.cards).toHaveLength(1);
    expect(res.card.id).toBe('c1');
    expect(res.card.state).toBe('new');
    expect(res.card.due).toBe(NOW.toISOString());
  });

  it('addCard обновляет существующую карточку с тем же термином (без учёта регистра) и не плодит дубли', () => {
    const first = addCard([], { id: 'c1', term: 'Указатель', question: 'q', answer: 'старый ответ' }, NOW);
    const later = new Date(NOW.getTime() + 86_400_000);
    const second = addCard(first.cards, { term: '  указатель ', question: 'q2', answer: 'новый ответ' }, later);
    expect(second.created).toBe(false);
    expect(second.cards).toHaveLength(1);
    expect(second.card.id).toBe('c1');
    expect(second.card.answer).toBe('новый ответ');
    expect(second.card.due).toBe(later.toISOString());
  });

  it('addCard отклоняет пустой термин или ответ', () => {
    expect(() => addCard([], { term: '', question: 'q', answer: 'a' }, NOW)).toThrow();
    expect(() => addCard([], { term: 't', question: 'q', answer: '   ' }, NOW)).toThrow();
  });

  it('deckStats считает due, new, learning, review, relearning', () => {
    const past = new Date(NOW.getTime() - 60_000).toISOString();
    const future = new Date(NOW.getTime() + 86_400_000).toISOString();
    const cards: SrsCard[] = [
      card({ id: 'a', term: 'A', answer: 'a', state: 'new', due: past }),
      card({ id: 'b', term: 'B', answer: 'b', state: 'learning', due: future }),
      card({ id: 'c', term: 'C', answer: 'c', state: 'review', due: past }),
      card({ id: 'd', term: 'D', answer: 'd', state: 'review', due: future }),
      card({ id: 'e', term: 'E', answer: 'e', state: 'relearning', due: past })
    ];
    expect(deckStats(cards, NOW)).toEqual({
      total: 5,
      due: 3,
      newCount: 1,
      learning: 1,
      review: 2,
      relearning: 1
    });
  });
});

describe('Мини-квиз по колоде', () => {
  it('pickQuizCard сначала берёт готовые к повторению (due <= now), затем самые ранние по сроку', () => {
    const past = new Date(NOW.getTime() - 120_000).toISOString();
    const pastRecent = new Date(NOW.getTime() - 60_000).toISOString();
    const future = new Date(NOW.getTime() + 60_000).toISOString();
    const cards: SrsCard[] = [
      card({ id: 'future', term: 'F', answer: 'f', due: future }),
      card({ id: 'recent', term: 'R', answer: 'r', due: pastRecent }),
      card({ id: 'old', term: 'O', answer: 'o', due: past })
    ];
    expect(pickQuizCard(cards, NOW)?.id).toBe('old');
    expect(pickQuizCard([card({ id: 'future', term: 'F', answer: 'f', due: future })], NOW)?.id).toBe('future');
    expect(pickQuizCard([], NOW)).toBeNull();
  });

  it('buildQuizOptions даёт 4 варианта с правильным ответом ровно один раз', () => {
    const target = card({ id: 'c1', term: 'Ссылка', answer: 'Псевдоним для существующей переменной.' });
    const pool = [
      target,
      card({ id: 'c2', term: 'Указатель', answer: 'Хранит адрес другой переменной.' }),
      card({ id: 'c3', term: 'Массив', answer: 'Набор однотипных элементов.' }),
      card({ id: 'c4', term: 'Функция', answer: 'Именованный блок кода.' })
    ];
    const { options, correctIndex } = buildQuizOptions(target, pool, seededRng(7));
    expect(options).toHaveLength(4);
    expect(new Set(options).size).toBe(4);
    expect(options[correctIndex]).toBe(target.answer);
    expect(options.filter((o) => o === target.answer)).toHaveLength(1);
  });

  it('buildQuizOptions добирает дистракторы из общего набора, если других карточек нет', () => {
    const target = card({ id: 'c1', term: 'Ссылка', answer: 'Псевдоним для существующей переменной.' });
    const { options, correctIndex } = buildQuizOptions(target, [target], seededRng(1));
    expect(options).toHaveLength(4);
    expect(new Set(options).size).toBe(4);
    expect(options[correctIndex]).toBe(target.answer);
    for (const option of options) {
      if (option !== target.answer) expect(option.length).toBeGreaterThan(5);
    }
  });

  it('makeQuizQuestion возвращает null для пустой колоды и вопрос с лимитом 10 секунд для непустой', () => {
    expect(makeQuizQuestion([], 'q1', NOW, seededRng(1))).toBeNull();
    const cards = [
      card({ id: 'c1', term: 'Ссылка', answer: 'Псевдоним переменной.' }),
      card({ id: 'c2', term: 'Указатель', answer: 'Хранит адрес.' })
    ];
    const built = makeQuizQuestion(cards, 'q-confirm', NOW, seededRng(3));
    expect(built).not.toBeNull();
    expect(built?.question.id).toBe('q-confirm');
    expect(built?.question.cardId).toBe('c1');
    expect(built?.question.timeLimitMs).toBe(MINI_QUIZ_TIME_LIMIT_MS);
    expect(MINI_QUIZ_TIME_LIMIT_MS).toBe(10_000);
    expect(built?.question.options).toHaveLength(4);
    expect(built?.question.options[built?.correctIndex ?? -1]).toBe('Псевдоним переменной.');
  });

  it('gradeQuizAnswer: верный ответ — Good, неверный — Again, колода обновляется', () => {
    const cards = [
      card({ id: 'c1', term: 'Ссылка', answer: 'Псевдоним переменной.' }),
      card({ id: 'c2', term: 'Указатель', answer: 'Хранит адрес.' })
    ];
    const built = makeQuizQuestion(cards, 'q1', NOW, seededRng(5));
    expect(built).not.toBeNull();
    if (!built) return;

    const correctAnswer = gradeQuizAnswer(cards, 'c1', built.correctIndex, built.correctIndex, NOW);
    expect(correctAnswer.result.correct).toBe(true);
    expect(correctAnswer.result.explanation).toContain('Верно!');
    expect(correctAnswer.result.card?.reps).toBe(1);
    expect(correctAnswer.result.card?.state).toBe('learning');
    expect(correctAnswer.cards[0].reps).toBe(1);
    expect(correctAnswer.result.stats?.total).toBe(2);

    const wrongIndex = (built.correctIndex + 1) % built.question.options.length;
    const wrongAnswer = gradeQuizAnswer(cards, 'c1', wrongIndex, built.correctIndex, NOW);
    expect(wrongAnswer.result.correct).toBe(false);
    expect(wrongAnswer.result.explanation).toContain('Правильный ответ:');
    expect(wrongAnswer.result.card?.state).toBe('learning');
    expect(wrongAnswer.result.card?.reps).toBe(1);
  });

  it('gradeQuizAnswer для удалённой карточки не падает и возвращает card=null', () => {
    const res = gradeQuizAnswer([], 'missing', 0, 0, NOW);
    expect(res.result.card).toBeNull();
    expect(res.result.correct).toBe(false);
    expect(res.cards).toEqual([]);
  });
});
