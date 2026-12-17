import type { CoursePublic, LessonPublic, UserProgress } from '@shared/domain';
import { isLessonComplete } from './progress';

export type SkillNodeState = 'done' | 'open' | 'locked';

export interface SkillNode {
  lessonId: string;
  moduleId: string;
  order: number;
  title: string;
  estMinutes: number;
  state: SkillNodeState;
}

export interface SkillModule {
  id: string;
  title: string;
  description: string;
  nodes: SkillNode[];
  /** Сколько уроков модуля завершено. */
  doneCount: number;
  totalCount: number;
}

export interface SkillTreeData {
  modules: SkillModule[];
  /** Общий прогресс по курсу (0..1). */
  overall: number;
  /** Первый незаблокированный урок (для кнопки «Продолжить»). */
  nextLessonId: string | null;
}

/**
 * Строит дерево навыков: уроки разблокируются строго последовательно.
 * Выполненным считается урок со всеми решёнными задачами, пройденным квизом и прочитанной теорией.
 */
export function buildSkillTree(course: CoursePublic, progress: UserProgress): SkillTreeData {
  const modules: SkillModule[] = [];
  let doneTotal = 0;
  let totalTotal = 0;
  let prevDone = true;
  let nextLessonId: string | null = null;

  for (const moduleSummary of course.modules) {
    const nodes: SkillNode[] = [];
    let doneCount = 0;
    for (const summary of moduleSummary.lessons) {
      const lesson: LessonPublic | undefined = course.lessons[summary.id];
      if (!lesson) continue;
      const done = isLessonComplete(lesson, progress);
      const open = prevDone || done;
      nodes.push({
        lessonId: lesson.id,
        moduleId: lesson.moduleId,
        order: lesson.order,
        title: lesson.title,
        estMinutes: lesson.estMinutes,
        state: done ? 'done' : open ? 'open' : 'locked'
      });
      if (done) {
        doneCount++;
        doneTotal++;
      } else if (open && nextLessonId === null) {
        nextLessonId = lesson.id;
      }
      prevDone = done;
      totalTotal++;
    }
    modules.push({
      id: moduleSummary.id,
      title: moduleSummary.title,
      description: moduleSummary.description,
      nodes,
      doneCount,
      totalCount: moduleSummary.lessons.length
    });
  }

  return {
    modules,
    overall: totalTotal > 0 ? doneTotal / totalTotal : 0,
    nextLessonId
  };
}

/** Кол-во завершённых уроков модуля (для заголовка). */
export function moduleDoneText(module: SkillModule): string {
  return `${module.doneCount}/${module.totalCount}`;
}