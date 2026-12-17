// Чистый расчёт статистики обучения: серия дней (streak), прогресс по модулям,
// число карточек к повторению, сниппетов и закладок.

import type { CoursePublic, DeckSnapshot, ScratchSnippet, StudySummary, UserProgress } from '@shared/domain';

/** Локальная дата в формате YYYY-MM-DD. */
export function localDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Серия подряд идущих дней активности, заканчивающаяся сегодня или вчера (иначе 0). */
export function computeStreak(activity: Record<string, number>, today = new Date()): number {
  const active = (offsetDays: number): boolean => {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    d.setDate(d.getDate() - offsetDays);
    return (activity[localDateKey(d)] ?? 0) > 0;
  };
  if (!active(0) && !active(1)) return 0;
  let streak = 0;
  let offset = active(0) ? 0 : 1;
  while (active(offset)) {
    streak += 1;
    offset += 1;
  }
  return streak;
}

export function countActiveDays(activity: Record<string, number>): number {
  return Object.values(activity).filter((count) => count > 0).length;
}

export interface StudySummaryInput {
  course: CoursePublic | null;
  progress: UserProgress;
  deck: DeckSnapshot | null;
  snippets: ScratchSnippet[];
  bookmarks: string[];
  notes: Record<string, string>;
  activity: Record<string, number>;
  today?: Date;
}

export function buildStudySummary(input: StudySummaryInput): StudySummary {
  const { course, progress, deck, snippets, bookmarks, notes, activity } = input;
  const modules: StudySummary['modules'] = [];
  let completedLessons = 0;
  let totalLessons = 0;
  let passedTasks = 0;
  let totalTasks = 0;
  if (course) {
    for (const module of course.modules) {
      let mCompleted = 0;
      let mPassed = 0;
      let mTotalTasks = 0;
      for (const summary of module.lessons) {
        const lesson = course.lessons[summary.id];
        if (!lesson) continue;
        const lp = progress.lessons[summary.id];
        if (lp?.theoryRead && lp?.quizPassed) mCompleted += 1;
        for (const task of lesson.tasks) {
          mTotalTasks += 1;
          if (lp?.tasks?.[task.id]?.status === 'passed') mPassed += 1;
        }
      }
      modules.push({
        id: module.id,
        title: module.title,
        completedLessons: mCompleted,
        totalLessons: module.lessons.length,
        passedTasks: mPassed,
        totalTasks: mTotalTasks
      });
      completedLessons += mCompleted;
      totalLessons += module.lessons.length;
      passedTasks += mPassed;
      totalTasks += mTotalTasks;
    }
  }
  return {
    totalLessons,
    completedLessons,
    totalTasks,
    passedTasks,
    streak: computeStreak(activity, input.today ?? new Date()),
    activeDays: countActiveDays(activity),
    modules,
    dueCards: deck?.stats.due ?? 0,
    totalCards: deck?.stats.total ?? 0,
    snippetsCount: snippets.length,
    bookmarksCount: bookmarks.length,
    notesCount: Object.values(notes).filter((text) => text.trim().length > 0).length
  };
}

/** Добавляет одно действие в карту активности за указанный день. */
export function bumpActivity(activity: Record<string, number>, dayKey: string, amount = 1): Record<string, number> {
  const next: Record<string, number> = { ...activity };
  const prev = next[dayKey] ?? 0;
  next[dayKey] = prev + amount;
  // Ограничиваем историю последними 400 днями, чтобы state.json не разрастался.
  const keys = Object.keys(next).sort();
  if (keys.length > 400) {
    for (const key of keys.slice(0, keys.length - 400)) delete next[key];
  }
  return next;
}

const DAY_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function sanitizeActivity(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, number> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!DAY_KEY_RE.test(key)) continue;
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) continue;
    result[key] = Math.min(100000, Math.round(value));
  }
  return result;
}
