import { describe, expect, it } from 'vitest';
import type { CoursePublic, DeckSnapshot, UserProgress } from '../../electron/shared/domain';
import {
  buildStudySummary,
  bumpActivity,
  computeStreak,
  countActiveDays,
  localDateKey,
  sanitizeActivity
} from '../../electron/shared/studyStats';

function makeCourse(): CoursePublic {
  return {
    version: 'test',
    modules: [
      {
        id: 'm1',
        title: 'Модуль 1',
        description: '',
        lessons: [
          { id: 'm1-l01', order: 1, title: 'Урок 1', estMinutes: 10 },
          { id: 'm1-l02', order: 2, title: 'Урок 2', estMinutes: 10 }
        ]
      },
      {
        id: 'm2',
        title: 'Модуль 2',
        description: '',
        lessons: [{ id: 'm2-l01', order: 1, title: 'Урок 3', estMinutes: 10 }]
      }
    ],
    lessons: {
      'm1-l01': {
        id: 'm1-l01',
        moduleId: 'm1',
        order: 1,
        title: 'Урок 1',
        estMinutes: 10,
        theory: [],
        quiz: [],
        tasks: [{ id: 'm1-l01-t1', kind: 'code', title: 'T1', timeLimitMs: 3000, tests: [], files: [] }]
      },
      'm1-l02': {
        id: 'm1-l02',
        moduleId: 'm1',
        order: 2,
        title: 'Урок 2',
        estMinutes: 10,
        theory: [],
        quiz: [],
        tasks: [{ id: 'm1-l02-t1', kind: 'code', title: 'T2', timeLimitMs: 3000, tests: [], files: [] }]
      },
      'm2-l01': {
        id: 'm2-l01',
        moduleId: 'm2',
        order: 1,
        title: 'Урок 3',
        estMinutes: 10,
        theory: [],
        quiz: [],
        tasks: [{ id: 'm2-l01-t1', kind: 'code', title: 'T3', timeLimitMs: 3000, tests: [], files: [] }]
      }
    } as unknown as CoursePublic['lessons'],
    visualizer: []
  };
}

describe('Серия дней (streak) и активность', () => {
  it('считает подряд идущие дни, заканчивающиеся сегодня', () => {
    const today = new Date(2026, 1, 10, 12, 0, 0);
    const activity = {
      '2026-02-08': 2,
      '2026-02-09': 1,
      '2026-02-10': 4
    };
    expect(computeStreak(activity, today)).toBe(3);
    expect(countActiveDays(activity)).toBe(3);
  });

  it('если сегодня ещё не занимались, но вчера — серия продолжается', () => {
    const today = new Date(2026, 1, 10, 12, 0, 0);
    expect(computeStreak({ '2026-02-08': 1, '2026-02-09': 1 }, today)).toBe(2);
  });

  it('разрыв в днях или устаревшая активность дают 0', () => {
    const today = new Date(2026, 1, 10, 12, 0, 0);
    expect(computeStreak({ '2026-02-07': 1, '2026-02-09': 1 }, today)).toBe(1);
    expect(computeStreak({ '2026-02-01': 5 }, today)).toBe(0);
    expect(computeStreak({}, today)).toBe(0);
  });

  it('bumpActivity увеличивает счётчик дня и сохраняет ключи формата YYYY-MM-DD', () => {
    const next = bumpActivity({ '2026-02-10': 2 }, '2026-02-10');
    expect(next['2026-02-10']).toBe(3);
    expect(localDateKey(new Date(2026, 1, 9))).toBe('2026-02-09');
  });

  it('санитизация активности отбрасывает неверные ключи и значения', () => {
    expect(sanitizeActivity({ '2026-01-01': 2, 'bad-key': 5, '2026-01-02': -1, '2026-01-03': 'x' })).toEqual({
      '2026-01-01': 2
    });
  });
});

describe('Сводка обучения', () => {
  it('считает прогресс по модулям, карточки, сниппеты, закладки и заметки', () => {
    const progress: UserProgress = {
      lessons: {
        'm1-l01': {
          theoryRead: true,
          quizPassed: true,
          tasks: { 'm1-l01-t1': { status: 'passed', attempts: 1, updatedAt: 'x' } },
          updatedAt: 'x'
        },
        'm1-l02': {
          theoryRead: true,
          quizPassed: false,
          tasks: { 'm1-l02-t1': { status: 'attempted', attempts: 2, updatedAt: 'x' } },
          updatedAt: 'x'
        },
        'm2-l01': {
          theoryRead: true,
          quizPassed: true,
          tasks: { 'm2-l01-t1': { status: 'passed', attempts: 1, updatedAt: 'x' } },
          updatedAt: 'x'
        }
      }
    };
    const deck = { cards: [], stats: { total: 10, due: 4, newCount: 2, learning: 1, review: 7, relearning: 0 } } as unknown as DeckSnapshot;
    const today = new Date(2026, 1, 10);
    const summary = buildStudySummary({
      course: makeCourse(),
      progress,
      deck,
      snippets: [{ id: 's1' } as never, { id: 's2' } as never],
      bookmarks: ['m1-l01'],
      notes: { 'm1-l01': 'заметка', 'm1-l02': '   ' },
      activity: { '2026-02-09': 1, '2026-02-10': 1 },
      today
    });
    expect(summary.totalLessons).toBe(3);
    expect(summary.completedLessons).toBe(2);
    expect(summary.totalTasks).toBe(3);
    expect(summary.passedTasks).toBe(2);
    expect(summary.streak).toBe(2);
    expect(summary.dueCards).toBe(4);
    expect(summary.totalCards).toBe(10);
    expect(summary.snippetsCount).toBe(2);
    expect(summary.bookmarksCount).toBe(1);
    expect(summary.notesCount).toBe(1);
    const m1 = summary.modules.find((m) => m.id === 'm1');
    expect(m1).toMatchObject({ completedLessons: 1, totalLessons: 2, passedTasks: 1, totalTasks: 2 });
    const m2 = summary.modules.find((m) => m.id === 'm2');
    expect(m2).toMatchObject({ completedLessons: 1, totalLessons: 1, passedTasks: 1, totalTasks: 1 });
  });

  it('без курса и колоды возвращает нули и пустой список модулей', () => {
    const summary = buildStudySummary({
      course: null,
      progress: { lessons: {} },
      deck: null,
      snippets: [],
      bookmarks: [],
      notes: {},
      activity: {},
      today: new Date(2026, 1, 10)
    });
    expect(summary.modules).toEqual([]);
    expect(summary.completedLessons).toBe(0);
    expect(summary.dueCards).toBe(0);
    expect(summary.streak).toBe(0);
  });
});
