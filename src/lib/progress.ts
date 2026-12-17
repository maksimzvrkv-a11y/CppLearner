import type { CoursePublic, LessonPublic, UserProgress } from '@shared/domain';

export function isTaskPassed(progress: UserProgress, lessonId: string, taskId: string): boolean {
  return progress.lessons[lessonId]?.tasks[taskId]?.status === 'passed';
}

export function isLessonComplete(lesson: LessonPublic, progress: UserProgress): boolean {
  const lessonProgress = progress.lessons[lesson.id];
  if (!lessonProgress) return false;
  if (!lessonProgress.theoryRead || !lessonProgress.quizPassed) return false;
  return lesson.tasks.every((task) => lessonProgress.tasks[task.id]?.status === 'passed');
}

export interface CourseStats {
  totalLessons: number;
  completedLessons: number;
  totalTasks: number;
  passedTasks: number;
}

export function courseStats(course: CoursePublic | null, progress: UserProgress): CourseStats {
  if (!course) return { totalLessons: 0, completedLessons: 0, totalTasks: 0, passedTasks: 0 };
  let totalTasks = 0;
  let passedTasks = 0;
  let completedLessons = 0;
  const allLessons = Object.values(course.lessons);
  for (const lesson of allLessons) {
    if (isLessonComplete(lesson, progress)) completedLessons++;
    for (const task of lesson.tasks) {
      totalTasks++;
      if (isTaskPassed(progress, lesson.id, task.id)) passedTasks++;
    }
  }
  return { totalLessons: allLessons.length, completedLessons, totalTasks, passedTasks };
}

/** Возвращает id первого незавершённого урока (или первого урока курса). */
export function nextIncompleteLesson(course: CoursePublic, progress: UserProgress): string | null {
  for (const module of course.modules) {
    for (const summary of module.lessons) {
      const lesson = course.lessons[summary.id];
      if (lesson && !isLessonComplete(lesson, progress)) return lesson.id;
    }
  }
  return course.modules[0]?.lessons[0]?.id ?? null;
}

export function lessonTitle(course: CoursePublic, lessonId: string): string {
  return course.lessons[lessonId]?.title ?? lessonId;
}

/** Прогресс модуля для аккордеона в Sidebar: пройденные уроки и решённые задачи. */
export function moduleProgressStats(
  course: CoursePublic | null,
  progress: UserProgress,
  moduleLessons: string[]
): { completedLessons: number; totalLessons: number; passedTasks: number; totalTasks: number } {
  if (!course) return { completedLessons: 0, totalLessons: 0, passedTasks: 0, totalTasks: 0 };
  let completedLessons = 0;
  let passedTasks = 0;
  let totalTasks = 0;
  for (const lessonId of moduleLessons) {
    const lesson = course.lessons[lessonId];
    if (!lesson) continue;
    if (isLessonComplete(lesson, progress)) completedLessons++;
    for (const task of lesson.tasks) {
      totalTasks++;
      if (isTaskPassed(progress, lesson.id, task.id)) passedTasks++;
    }
  }
  return { completedLessons, totalLessons: moduleLessons.length, passedTasks, totalTasks };
}