import { z } from 'zod';

export const sourceKindSchema = z.enum([
  'learncpp',
  'cppreference',
  'coreguidelines',
  'isocpp',
  'standard',
  'book'
]);

export const sourceRefSchema = z
  .object({
    kind: sourceKindSchema,
    title: z.string().min(3, 'Название источника слишком короткое'),
    url: z.string().url('Источник должен быть корректным URL')
  })
  .superRefine((ref, ctx) => {
    if (!ref.url.startsWith('https://')) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `URL источника должен начинаться с https:// (${ref.url})`, path: ['url'] });
    }
  });

const paragraphBlockSchema = z.object({
  type: z.literal('paragraph'),
  markdown: z.string().min(10, 'Абзац теории слишком короткий')
});

const codeBlockSchema = z.object({
  type: z.literal('code'),
  id: z.string().min(2),
  title: z.string().min(3),
  expect: z.enum(['ok', 'compile-fail']),
  compileFailNote: z.string().optional(),
  /** Подстрока, которая обязана встретиться в выводе компилятора для compile-fail. */
  expectError: z.string().optional(),
  /** Концепты, явно разрешённые в этом примере (например, ключевое слово в дидактическом compile-fail). */
  forwardRefExempt: z.array(z.string()).optional(),
  code: z.string().min(10, 'Пример кода слишком короткий'),
  stdin: z.string().optional(),
  expectedStdout: z.string().optional(),
  outputNote: z.string().optional()
});

const calloutBlockSchema = z.object({
  type: z.literal('callout'),
  variant: z.enum(['info', 'warning', 'success', 'danger']),
  title: z.string().optional(),
  markdown: z.string().min(5)
});

const sourcesBlockSchema = z.object({
  type: z.literal('sources'),
  references: z.array(sourceRefSchema).min(1, 'Блок первоисточников не может быть пустым')
});

const visualizerBlockSchema = z.object({
  type: z.literal('visualizer'),
  scenarioId: z.string().min(2),
  title: z.string().min(3).optional()
});

export const theoryBlockSchema = z.discriminatedUnion('type', [
  paragraphBlockSchema,
  codeBlockSchema,
  calloutBlockSchema,
  sourcesBlockSchema,
  visualizerBlockSchema
]);

export const quizQuestionSchema = z
  .object({
    id: z.string().min(2),
    question: z.string().min(5),
    options: z.array(z.string().min(1)).min(2).max(5),
    correct: z.number().int().nonnegative(),
    explanation: z.string().min(5)
  })
  .superRefine((q, ctx) => {
    if (q.correct >= q.options.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `correct=${q.correct} выходит за пределы списка вариантов (${q.options.length})`,
        path: ['correct']
      });
    }
  });

export const testCaseSchema = z.object({
  id: z.string().min(1),
  stdin: z.string(),
  expectedStdout: z.string(),
  visible: z.boolean(),
  timeLimitMs: z.number().int().min(300).max(15000).optional()
});

export const projectFileSchema = z.object({
  name: z
    .string()
    .regex(
      /^(?:CMakeLists\.txt|[A-Za-z0-9_.-]+\.(cpp|cc|hpp|h|ixx|cppm))$/,
      'Имя файла проекта: плоское имя с расширением .cpp/.cc/.hpp/.h/.ixx/.cppm или CMakeLists.txt'
    ),
  starter: z.string().min(1, 'Стартовый код файла не может быть пустым'),
  solution: z.string().min(1, 'Эталонное решение файла не может быть пустым')
});

export const taskKindSchema = z.enum(['code', 'code-reading', 'bug-hunt']);
export const readingQuestionTypeSchema = z.enum(['output', 'ub']);

export const taskSchema = z
  .object({
    id: z.string().min(3),
    kind: taskKindSchema.default('code'),
    title: z.string().min(3),
    statement: z.string().min(15),
    outputFormat: z.string().optional(),
    hints: z.array(z.string()).optional(),
    // --- задачи-программы (kind = 'code' | 'bug-hunt') ---
    starter: z.string().min(10).optional(),
    solution: z.string().min(10).optional(),
    files: z.array(projectFileSchema).min(1).optional(),
    timeLimitMs: z.number().int().min(300).max(15000).default(3000),
    tests: z.array(testCaseSchema).optional(),
    // --- Охота на баги (kind = 'bug-hunt') ---
    bugHint: z.string().min(5).optional(),
    bugCategory: z.enum(['memory', 'arithmetic', 'logic', 'ub', 'concurrency']).optional(),
    // --- Code Reading (kind = 'code-reading') ---
    code: z.string().min(20).optional(),
    stdin: z.string().optional(),
    questionType: readingQuestionTypeSchema.optional(),
    acceptedAnswers: z.array(z.string().min(1)).min(1).optional(),
    options: z.array(z.string().min(1)).min(3).max(5).optional(),
    correct: z.number().int().nonnegative().optional(),
    explanation: z.string().min(10).optional()
  })
  .superRefine((task, ctx) => {
    const add = (message: string, path: (string | number)[]): void => {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message, path });
    };

    if (task.kind === 'code' || task.kind === 'bug-hunt') {
      if (
        task.code !== undefined ||
        task.questionType !== undefined ||
        task.options !== undefined ||
        task.correct !== undefined ||
        task.acceptedAnswers !== undefined ||
        task.explanation !== undefined ||
        task.stdin !== undefined
      ) {
        add('У задачи kind="code"/"bug-hunt" не должно быть полей Code Reading (code/stdin/questionType/options/correct/acceptedAnswers/explanation)', ['kind']);
      }
      if (task.files === undefined) {
        if (task.starter === undefined || task.solution === undefined) {
          add('Задача kind="code"/"bug-hunt" должна содержать либо starter и solution, либо files', ['starter']);
        } else if (task.starter.trim() === task.solution.trim()) {
          add('Стартовый код не должен совпадать с эталонным решением', ['starter']);
        }
      } else {
        if (task.starter !== undefined || task.solution !== undefined) {
          add('Нельзя одновременно задавать files и starter/solution верхнего уровня', ['files']);
        }
        const names = new Set<string>();
        for (const file of task.files) {
          if (names.has(file.name)) add(`Дублирующееся имя файла: ${file.name}`, ['files']);
          names.add(file.name);
        }
        if (!task.files.some((f) => f.name.endsWith('.cpp'))) {
          add('В многофайловом проекте нужен хотя бы один .cpp файл', ['files']);
        }
        // Заголовки в старте и решении могут совпадать (они выдаются готовыми),
        // но весь проект целиком не должен быть уже решён.
        const starterAll = task.files.map((f) => f.starter.trim()).join('\n---\n');
        const solutionAll = task.files.map((f) => f.solution.trim()).join('\n---\n');
        if (starterAll === solutionAll) {
          add('Стартовый код проекта совпадает с эталонным решением', ['files']);
        }
      }
      if (!task.tests || task.tests.length === 0) {
        add('Нужен хотя бы один тест', ['tests']);
      } else {
        if (!task.tests.some((t) => t.visible)) {
          add('Нужен хотя бы один открытый тест', ['tests']);
        }
        const ids = new Set<string>();
        for (const t of task.tests) {
          if (ids.has(t.id)) add(`Дублирующийся id теста: ${t.id}`, ['tests']);
          ids.add(t.id);
        }
      }
      if (task.kind === 'bug-hunt') {
        if (task.bugCategory !== undefined && !['memory', 'arithmetic', 'logic', 'ub', 'concurrency'].includes(task.bugCategory)) {
          add('bugCategory должна быть одной из: memory, arithmetic, logic, ub, concurrency', ['bugCategory']);
        }
      } else if (task.bugHint !== undefined || task.bugCategory !== undefined) {
        add('Поля bugHint/bugCategory разрешены только задачам kind="bug-hunt"', ['kind']);
      }
      return;
    }

    // kind === 'code-reading'
    if (task.starter !== undefined || task.solution !== undefined || task.files !== undefined || task.tests !== undefined) {
      add('У задачи kind="code-reading" не должно быть полей задачи-программы (starter/solution/files/tests)', ['kind']);
    }
    if (task.bugHint !== undefined || task.bugCategory !== undefined) {
      add('У задачи kind="code-reading" не должно быть полей bugHint/bugCategory', ['kind']);
    }
    if (!task.code) add('Для Code Reading нужен фиксированный код (code)', ['code']);
    if (!task.questionType) add('Для Code Reading нужен questionType: output или ub', ['questionType']);
    if (!task.explanation) add('Для Code Reading нужно explanation', ['explanation']);
    if (task.questionType === 'output') {
      if (!task.acceptedAnswers || task.acceptedAnswers.length === 0) {
        add('Для вопроса «Что выведет код?» нужны acceptedAnswers', ['acceptedAnswers']);
      }
      if (task.options !== undefined || task.correct !== undefined) {
        add('Для questionType="output" не нужны options/correct', ['options']);
      }
    }
    if (task.questionType === 'ub') {
      if (!task.options || task.options.length < 3) {
        add('Для вопроса «Найди UB» нужно 3–5 вариантов (options)', ['options']);
      }
      if (task.correct === undefined) {
        add('Для questionType="ub" нужен correct', ['correct']);
      } else if (task.options && task.correct >= task.options.length) {
        add('correct выходит за пределы options', ['correct']);
      }
      if (task.acceptedAnswers !== undefined) {
        add('Для questionType="ub" не нужны acceptedAnswers', ['acceptedAnswers']);
      }
    }
  });

export const internalSchema = z.object({
  introducedConcepts: z.array(z.string()).default([]),
  requiredConcepts: z.array(z.string()).default([]),
  forbiddenTokens: z.array(z.string()).default([]),
  notes: z.string().optional()
});

export const lessonSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/, 'id урока: только строчные латинские буквы, цифры и дефис'),
    moduleId: z.string().min(2),
    order: z.number().int().positive(),
    title: z.string().min(5),
    estMinutes: z.number().int().min(5).max(180),
    theory: z.array(theoryBlockSchema).min(3),
    quiz: z.array(quizQuestionSchema).min(1),
    tasks: z.array(taskSchema).min(1),
    internal: internalSchema
  })
  .superRefine((lesson, ctx) => {
    const sourcesBlocks = lesson.theory.filter((b) => b.type === 'sources');
    if (sourcesBlocks.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'В уроке отсутствует обязательный блок «Первоисточники и стандарт» (type: "sources")',
        path: ['theory']
      });
    }
    const kinds = new Set<string>();
    for (const block of sourcesBlocks) {
      for (const ref of block.references) kinds.add(ref.kind);
    }
    for (const required of ['learncpp', 'cppreference', 'coreguidelines'] as const) {
      if (!kinds.has(required)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `В блоке первоисточников нет ссылки вида "${required}"`,
          path: ['theory']
        });
      }
    }
    const codeIds = new Set<string>();
    for (const block of lesson.theory) {
      if (block.type === 'code') {
        if (codeIds.has(block.id)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Дублирующийся id примера кода: ${block.id}`, path: ['theory'] });
        }
        codeIds.add(block.id);
        if (block.expect === 'compile-fail' && !block.compileFailNote) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Для примера ${block.id} с expect=compile-fail нужен compileFailNote`,
            path: ['theory']
          });
        }
      }
    }
    const taskIds = new Set<string>();
    for (const task of lesson.tasks) {
      if (taskIds.has(task.id)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Дублирующийся id задачи: ${task.id}`, path: ['tasks'] });
      }
      taskIds.add(task.id);
    }
    const quizIds = new Set<string>();
    for (const q of lesson.quiz) {
      if (quizIds.has(q.id)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Дублирующийся id вопроса квиза: ${q.id}`, path: ['quiz'] });
      }
      quizIds.add(q.id);
    }
  });

export const moduleSchema = z.object({
  id: z.string().min(2),
  title: z.string().min(3),
  description: z.string().min(10),
  lessonIds: z.array(z.string()).min(1)
});

export const curriculumSchema = z.object({
  version: z.string().min(1),
  modules: z.array(z.string()).min(1)
});

export const conceptSchema = z
  .object({
    id: z.string().min(3),
    title: z.string().min(3),
    kind: z.enum(['header', 'regex']),
    pattern: z.string().min(1),
    introducedIn: z.string().nullable()
  })
  .superRefine((concept, ctx) => {
    if (concept.kind === 'regex') {
      try {
        new RegExp(concept.pattern);
      } catch (error) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Некорректное регулярное выражение у концепта ${concept.id}: ${error instanceof Error ? error.message : String(error)}`,
          path: ['pattern']
        });
      }
    }
  });

export const conceptsFileSchema = z.object({
  concepts: z.array(conceptSchema).min(1)
});

export type SourceKind = z.infer<typeof sourceKindSchema>;
export type SourceRef = z.infer<typeof sourceRefSchema>;
export type TheoryBlock = z.infer<typeof theoryBlockSchema>;
export type QuizQuestion = z.infer<typeof quizQuestionSchema>;
export type TestCase = z.infer<typeof testCaseSchema>;
export type Task = z.infer<typeof taskSchema>;
export type LessonInternal = z.infer<typeof internalSchema>;
export type Lesson = z.infer<typeof lessonSchema>;
export type ModuleMeta = z.infer<typeof moduleSchema>;
export type Curriculum = z.infer<typeof curriculumSchema>;
export type Concept = z.infer<typeof conceptSchema>;
export type ConceptsFile = z.infer<typeof conceptsFileSchema>;