import { describe, expect, it } from 'vitest';
import type { CoursePublic, LessonPublic, UserProgress } from '@shared/domain';
import { buildSkillTree, moduleDoneText } from '../../src/lib/skillTree';
import { isLessonComplete } from '../../src/lib/progress';

function lesson(id: string, moduleId: string, order: number): LessonPublic {
  return {
    id,
    moduleId,
    order,
    title: `Урок ${id}`,
    estMinutes: 30,
    theory: [],
    quiz: [],
    tasks: []
  };
}

function course(modules: { id: string; title: string; lessons: LessonPublic[] }[]): CoursePublic {
  const lessonsRecord: Record<string, LessonPublic> = {};
  for (const module of modules) {
    for (const l of module.lessons) lessonsRecord[l.id] = l;
  }
  return {
    version: 'test',
    modules: modules.map((m) => ({
      id: m.id,
      title: m.title,
      description: `Модуль ${m.id}`,
      lessons: m.lessons.map((l, index) => ({ id: l.id, order: l.order ?? index + 1, title: l.title, estMinutes: l.estMinutes }))
    })),
    lessons: lessonsRecord,
    visualizer: []
  };
}

function completeLesson(progress: UserProgress, lessonId: string): void {
  progress.lessons[lessonId] = {
    theoryRead: true,
    quizPassed: true,
    tasks: {},
    updatedAt: new Date().toISOString()
  };
}

const m1: LessonPublic[] = [lesson('m1-l01', 'm1', 1), lesson('m1-l02', 'm1', 2), lesson('m1-l03', 'm1', 3)];
const m2: LessonPublic[] = [lesson('m2-l01', 'm2', 1), lesson('m2-l02', 'm2', 2)];

describe('Дерево навыков', () => {
  it('строит полное дерево с прогрессом и последовательной разблокировкой', () => {
    const courseData = course([
      { id: 'm1', title: 'Фундамент', lessons: m1 },
      { id: 'm2', title: 'Память', lessons: m2 }
    ]);
    const progress: UserProgress = { lessons: {} };
    completeLesson(progress, 'm1-l01');

    const tree = buildSkillTree(courseData, progress);
    expect(tree.modules).toHaveLength(2);
    expect(tree.overall).toBeCloseTo(1 / 5, 5);

    const [mod1, mod2] = tree.modules;
    expect(mod1.nodes.map((n) => n.state)).toEqual(['done', 'open', 'locked']);
    expect(mod2.nodes.map((n) => n.state)).toEqual(['locked', 'locked']);
    expect(tree.nextLessonId).toBe('m1-l02');
    expect(mod1.doneCount).toBe(1);
    expect(moduleDoneText(mod1)).toBe('1/3');
    expect(moduleDoneText(mod2)).toBe('0/2');
  });

  it('разблокирует следующий модуль после завершения предыдущего урока', () => {
    const courseData = course([
      { id: 'm1', title: 'Фундамент', lessons: [m1[0]] },
      { id: 'm2', title: 'Память', lessons: m2 }
    ]);
    const progress: UserProgress = { lessons: {} };
    completeLesson(progress, 'm1-l01');
    const tree = buildSkillTree(courseData, progress);
    expect(tree.modules[0].nodes[0].state).toBe('done');
    expect(tree.modules[1].nodes[0].state).toBe('open');
  });

  it('все уроки открыты, когда всё пройдено; nextLessonId = null', () => {
    const courseData = course([{ id: 'm1', title: 'Фундамент', lessons: m1 }]);
    const progress: UserProgress = { lessons: {} };
    for (const l of m1) completeLesson(progress, l.id);
    const tree = buildSkillTree(courseData, progress);
    expect(tree.overall).toBe(1);
    expect(tree.nextLessonId).toBeNull();
    expect(tree.modules[0].nodes.every((n) => n.state === 'done')).toBe(true);
  });

  it('isLessonComplete используется как критерий завершённости', () => {
    const courseData = course([{ id: 'm1', title: 'Фундамент', lessons: m1 }]);
    const progress: UserProgress = { lessons: {} };
    // Только теория прочитана — урок ещё не завершён.
    progress.lessons['m1-l01'] = { theoryRead: true, quizPassed: false, tasks: {}, updatedAt: '' };
    expect(isLessonComplete(m1[0], progress)).toBe(false);
    const tree = buildSkillTree(courseData, progress);
    expect(tree.modules[0].nodes[0].state).toBe('open');
  });

  it('работает с пустым курсом', () => {
    const courseData = course([]);
    const tree = buildSkillTree(courseData, { lessons: {} });
    expect(tree.modules).toEqual([]);
    expect(tree.overall).toBe(0);
    expect(tree.nextLessonId).toBeNull();
  });
});