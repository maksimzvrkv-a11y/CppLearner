import { describe, expect, it } from 'vitest';
import type { CoursePublic, UserProgress } from '../../electron/shared/domain';
import { moduleProgressStats } from '../../src/lib/progress';

function makeCourse(): CoursePublic {
  const lessons = {
    'm1-l01': {
      id: 'm1-l01',
      moduleId: 'm1',
      order: 1,
      title: 'Первый урок',
      estMinutes: 20,
      theory: [],
      quiz: [],
      tasks: [
        { id: 'm1-l01-t1', kind: 'code', title: 'Задача 1', timeLimitMs: 3000, tests: [], files: [] }
      ]
    },
    'm1-l02': {
      id: 'm1-l02',
      moduleId: 'm1',
      order: 2,
      title: 'Второй урок',
      estMinutes: 30,
      theory: [],
      quiz: [],
      tasks: [
        { id: 'm1-l02-t1', kind: 'code', title: 'Задача 2', timeLimitMs: 3000, tests: [], files: [] }
      ]
    },
    'm2-l01': {
      id: 'm2-l01',
      moduleId: 'm2',
      order: 1,
      title: 'Модуль 2 урок',
      estMinutes: 25,
      theory: [],
      quiz: [],
      tasks: [
        { id: 'm2-l01-t1', kind: 'code', title: 'Задача 3', timeLimitMs: 3000, tests: [], files: [] }
      ]
    }
  } as unknown as CoursePublic['lessons'];
  return {
    version: 'test',
    modules: [
      { id: 'm1', title: 'Модуль 1', description: '', lessons: [{ id: 'm1-l01', order: 1, title: 'Первый урок', estMinutes: 20 }, { id: 'm1-l02', order: 2, title: 'Второй урок', estMinutes: 30 }] },
      { id: 'm2', title: 'Модуль 2', description: '', lessons: [{ id: 'm2-l01', order: 1, title: 'Модуль 2 урок', estMinutes: 25 }] }
    ],
    lessons,
    visualizer: []
  };
}

const LESSON_COMPLETE: UserProgress = {
  lessons: {
    'm1-l01': {
      theoryRead: true,
      quizPassed: true,
      tasks: { 'm1-l01-t1': { status: 'passed', attempts: 1, updatedAt: 'x' } },
      updatedAt: 'x'
    },
    'm1-l02': {
      theoryRead: true,
      quizPassed: true,
      tasks: { 'm1-l02-t1': { status: 'passed', attempts: 2, updatedAt: 'x' } },
      updatedAt: 'x'
    }
  }
};

describe('moduleProgressStats (аккордеон в Sidebar)', () => {
  it('считает завершённые уроки и решённые задачи модуля', () => {
    const course = makeCourse();
    const stats = moduleProgressStats(course, LESSON_COMPLETE, ['m1-l01', 'm1-l02']);
    expect(stats.completedLessons).toBe(2);
    expect(stats.totalLessons).toBe(2);
    expect(stats.passedTasks).toBe(2);
    expect(stats.totalTasks).toBe(2);
  });

  it('не считает пройденным урок без теории/квиза, даже если задача решена', () => {
    const course = makeCourse();
    const progress: UserProgress = {
      lessons: {
        'm2-l01': {
          theoryRead: false,
          quizPassed: false,
          tasks: { 'm2-l01-t1': { status: 'passed', attempts: 1, updatedAt: 'x' } },
          updatedAt: 'x'
        }
      }
    };
    const stats = moduleProgressStats(course, progress, ['m2-l01']);
    expect(stats.completedLessons).toBe(0);
    expect(stats.passedTasks).toBe(1);
  });

  it('без курса возвращает нули', () => {
    expect(moduleProgressStats(null, LESSON_COMPLETE, ['m1-l01'])).toEqual({
      completedLessons: 0,
      totalLessons: 0,
      passedTasks: 0,
      totalTasks: 0
    });
  });
});