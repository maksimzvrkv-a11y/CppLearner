import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ZodError } from 'zod';
import type {
  CoursePublic,
  LessonPublic,
  MemoryScenario,
  QuizAnswer,
  SourceRef,
  TheoryBlock,
  VisibleTestCase
} from '../../electron/shared/domain';
import {
  conceptsFileSchema,
  curriculumSchema,
  lessonSchema,
  moduleSchema,
  type Concept,
  type Lesson,
  type ModuleMeta,
  type Task
} from './lesson.schema';
import { visualizerFileSchema } from './visualizer';

export class ContentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ContentError';
  }
}

export interface LoadedModule {
  meta: ModuleMeta;
  lessons: Lesson[];
}

export interface LoadedCourse {
  version: string;
  modules: LoadedModule[];
  lessons: Lesson[];
  concepts: Concept[];
  visualizer: MemoryScenario[];
}

export function formatZodError(error: ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.length > 0 ? issue.path.join('.') : '(корень)'}: ${issue.message}`)
    .join('; ');
}

function readJsonFile(filePath: string): unknown {
  if (!existsSync(filePath)) {
    throw new ContentError(`Файл не найден: ${filePath}`);
  }
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch (error) {
    throw new ContentError(
      `Некорректный JSON в ${filePath}: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

function parseWith<T extends import('zod').ZodTypeAny>(schema: T, data: unknown, label: string): import('zod').infer<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new ContentError(`Ошибка схемы (${label}): ${formatZodError(result.error)}`);
  }
  return result.data;
}

/** Загружает и валидирует весь курс из каталога content/. */
export function loadCourse(contentDir: string): LoadedCourse {
  const curriculum = parseWith(curriculumSchema, readJsonFile(join(contentDir, 'curriculum.json')), 'curriculum.json');
  const conceptsFile = parseWith(conceptsFileSchema, readJsonFile(join(contentDir, 'concepts.json')), 'concepts.json');
  const visualizerFile = parseWith(
    visualizerFileSchema,
    readJsonFile(join(contentDir, 'visualizer', 'scenarios.json')),
    'visualizer/scenarios.json'
  );
  const visualizerSeen = new Set<string>();
  for (const scenario of visualizerFile.scenarios) {
    if (visualizerSeen.has(scenario.id)) {
      throw new ContentError(`Дублирующийся id сценария визуализатора: ${scenario.id}`);
    }
    visualizerSeen.add(scenario.id);
  }
  const visualizer: MemoryScenario[] = visualizerFile.scenarios;
  const modules: LoadedModule[] = [];
  const lessons: Lesson[] = [];
  const seenLessonIds = new Set<string>();

  for (const moduleDir of curriculum.modules) {
    const modulePath = join(contentDir, 'modules', moduleDir);
    const meta = parseWith(moduleSchema, readJsonFile(join(modulePath, 'module.json')), `${moduleDir}/module.json`);
    const moduleLessons: Lesson[] = [];

    meta.lessonIds.forEach((lessonId, index) => {
      const lessonPath = join(modulePath, 'lessons', lessonId, 'lesson.json');
      const lesson = parseWith(lessonSchema, readJsonFile(lessonPath), `${lessonId}/lesson.json`);
      if (lesson.id !== lessonId) {
        throw new ContentError(`Урок ${lessonPath}: id="${lesson.id}" не совпадает с именем каталога "${lessonId}"`);
      }
      if (lesson.moduleId !== meta.id) {
        throw new ContentError(`Урок ${lesson.id}: moduleId="${lesson.moduleId}" не совпадает с модулем "${meta.id}"`);
      }
      if (lesson.order !== index + 1) {
        throw new ContentError(`Урок ${lesson.id}: order=${lesson.order}, ожидается ${index + 1} (порядок в module.json)`);
      }
      if (seenLessonIds.has(lesson.id)) {
        throw new ContentError(`Дублирующийся id урока: ${lesson.id}`);
      }
      seenLessonIds.add(lesson.id);
      for (const block of lesson.theory) {
        if (block.type === 'visualizer' && !visualizerSeen.has(block.scenarioId)) {
          throw new ContentError(
            `Урок ${lesson.id}: блок visualizer ссылается на неизвестный сценарий «${block.scenarioId}»`
          );
        }
      }
      moduleLessons.push(lesson);
    });

    if (moduleLessons.length !== meta.lessonIds.length) {
      throw new ContentError(`Модуль ${meta.id}: не все уроки из lessonIds загружены`);
    }

    modules.push({ meta, lessons: moduleLessons });
    lessons.push(...moduleLessons);
  }

  return { version: curriculum.version, modules, lessons, concepts: conceptsFile.concepts, visualizer };
}

/** Публичная версия урока: без internal-метаданных, эталонных решений и скрытых тестов. */
export function toPublicLesson(lesson: Lesson): LessonPublic {
  const theory: TheoryBlock[] = lesson.theory.map((block) => {
    if (block.type === 'code') {
      const copy: TheoryBlock = {
        type: 'code',
        id: block.id,
        title: block.title,
        expect: block.expect,
        code: block.code
      };
      if (block.compileFailNote !== undefined) copy.compileFailNote = block.compileFailNote;
      if (block.stdin !== undefined) copy.stdin = block.stdin;
      if (block.expectedStdout !== undefined) copy.expectedStdout = block.expectedStdout;
      if (block.outputNote !== undefined) copy.outputNote = block.outputNote;
      return copy;
    }
    if (block.type === 'sources') {
      const references: SourceRef[] = block.references.map((r) => ({ kind: r.kind, title: r.title, url: r.url }));
      return { type: 'sources', references };
    }
    return { ...block };
  });

  return {
    id: lesson.id,
    moduleId: lesson.moduleId,
    order: lesson.order,
    title: lesson.title,
    estMinutes: lesson.estMinutes,
    theory,
    quiz: lesson.quiz.map((q) => ({ id: q.id, question: q.question, options: [...q.options] })),
    tasks: lesson.tasks.map((task) => {
      const base = {
        id: task.id,
        kind: task.kind,
        title: task.title,
        statement: task.statement,
        ...(task.outputFormat !== undefined ? { outputFormat: task.outputFormat } : {}),
        ...(task.hints !== undefined ? { hints: [...task.hints] } : {}),
        timeLimitMs: task.timeLimitMs
      };
      if (task.kind === 'code-reading') {
        return {
          ...base,
          files: [],
          tests: [],
          code: task.code ?? '',
          ...(task.questionType !== undefined ? { questionType: task.questionType } : {}),
          ...(task.questionType === 'ub' && task.options ? { options: [...task.options] } : {})
        };
      }
      const tests = task.tests ?? [];
      const visibleTests: VisibleTestCase[] = tests
        .filter((t) => t.visible)
        .map((t) => ({
          id: t.id,
          visible: true as const,
          stdin: t.stdin,
          expectedStdout: t.expectedStdout,
          timeLimitMs: t.timeLimitMs ?? task.timeLimitMs
        }));
      return {
        ...base,
        files: taskFiles(task).map((file) => ({ name: file.name, starter: file.starter })),
        tests: visibleTests,
        ...(task.kind === 'bug-hunt' && task.bugHint !== undefined ? { bugHint: task.bugHint } : {}),
        ...(task.kind === 'bug-hunt' && task.bugCategory !== undefined ? { bugCategory: task.bugCategory } : {})
      };
    })
  };
}

/** Публичная версия всего курса для renderer (без служебных данных). */
export function toPublicCourse(course: LoadedCourse): CoursePublic {
  return {
    version: course.version,
    modules: course.modules.map((m) => ({
      id: m.meta.id,
      title: m.meta.title,
      description: m.meta.description,
      lessons: m.lessons.map((l) => ({ id: l.id, order: l.order, title: l.title, estMinutes: l.estMinutes }))
    })),
    lessons: Object.fromEntries(course.lessons.map((l) => [l.id, toPublicLesson(l)])),
    visualizer: course.visualizer.map((scenario) => ({
      ...scenario,
      steps: scenario.steps.map((step) => ({
        ...step,
        stack: step.stack.map((frame) => ({ ...frame, vars: frame.vars.map((v) => ({ ...v })) })),
        heap: step.heap.map((block) => ({ ...block, ...(block.values ? { values: [...block.values] } : {}) }))
      }))
    }))
  };
}

export interface TaskFileSpec {
  name: string;
  starter: string;
  solution: string;
}

/**
 * Файлы задачи-программы: либо явные files (многофайловый проект), либо
 * синтетический main.cpp из классических starter/solution.
 */
export function taskFiles(task: Task): TaskFileSpec[] {
  if (task.kind !== 'code' && task.kind !== 'bug-hunt') return [];
  if (task.files && task.files.length > 0) {
    return task.files.map((file) => ({ name: file.name, starter: file.starter, solution: file.solution }));
  }
  if (task.starter === undefined || task.solution === undefined) return [];
  return [{ name: 'main.cpp', starter: task.starter, solution: task.solution }];
}

export function findLesson(course: LoadedCourse, lessonId: string): Lesson | undefined {
  return course.lessons.find((l) => l.id === lessonId);
}

export function findTask(course: LoadedCourse, lessonId: string, taskId: string): Task | undefined {
  return findLesson(course, lessonId)?.tasks.find((t) => t.id === taskId);
}

function normalizeAnswerText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n+$/g, '')
    .trim();
}

/**
 * Проверяет ответ задачи Code Reading (без запуска компилятора).
 * Для questionType='output' сравнивает нормализованный текст с acceptedAnswers,
 * для questionType='ub' — индекс выбранного варианта с correct.
 */
export function gradeReadingAnswer(task: Task, answer: unknown): { correct: boolean; correctAnswer: string } {
  if (task.questionType === 'ub') {
    const options = task.options ?? [];
    const correctIndex = task.correct ?? 0;
    const correct =
      typeof answer === 'number' && Number.isInteger(answer) && answer === correctIndex;
    return { correct, correctAnswer: options[correctIndex] ?? '' };
  }
  const accepted = (task.acceptedAnswers ?? []).map((value) => normalizeAnswerText(value));
  const given = typeof answer === 'string' ? normalizeAnswerText(answer) : '';
  const correct = given.length > 0 && accepted.includes(given);
  return { correct, correctAnswer: task.acceptedAnswers?.[0] ?? '' };
}

/** Проверяет ответы квиза и возвращает разбор по каждому вопросу. */
export function gradeQuiz(lesson: Lesson, answers: Record<string, number>): {
  passed: boolean;
  answers: Record<string, QuizAnswer>;
} {
  const result: Record<string, QuizAnswer> = {};
  let passed = true;
  for (const question of lesson.quiz) {
    const given = answers[question.id];
    const correct = given === question.correct;
    if (!correct) passed = false;
    result[question.id] = {
      correct,
      correctIndex: question.correct,
      explanation: question.explanation
    };
  }
  return { passed, answers: result };
}