import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import {
  conceptSchema,
  lessonSchema,
  quizQuestionSchema,
  sourceRefSchema,
  taskSchema
} from '../../content/schema/lesson.schema';
import {
  gradeQuiz,
  gradeReadingAnswer,
  loadCourse,
  taskFiles,
  toPublicCourse,
  toPublicLesson
} from '../../content/schema/loader';

const contentDir = resolve(process.cwd(), 'content');

function validTheory() {
  return [
    { type: 'paragraph', markdown: 'Достаточно длинный абзац теории для проверки схемы урока.' },
    {
      type: 'sources',
      references: [
        { kind: 'learncpp', title: 'LearnCpp — тестовый урок', url: 'https://www.learncpp.com/cpp-tutorial/test/' },
        { kind: 'cppreference', title: 'cppreference — Declarations', url: 'https://en.cppreference.com/w/cpp/language/declarations' },
        { kind: 'coreguidelines', title: 'C++ Core Guidelines — ES.20', url: 'https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines#es20-always-initialize-an-object' }
      ]
    },
    { type: 'paragraph', markdown: 'Ещё один абзац теории, чтобы выполнить минимум по блокам.' }
  ];
}

function validLesson(): Record<string, unknown> {
  return {
    id: 'test-l01',
    moduleId: 'm1',
    order: 1,
    title: 'Тестовый урок схемы',
    estMinutes: 10,
    theory: validTheory(),
    quiz: [
      { id: 'q1', question: 'Верный вариант?', options: ['A', 'B'], correct: 0, explanation: 'Потому что A — верный.' }
    ],
    tasks: [
      {
        id: 'test-t01',
        title: 'Тестовая задача',
        statement: 'Достаточно длинная формулировка тестовой задачи.',
        starter: '#include <iostream>\nint main()\n{\n    return 0;\n}\n',
        solution: '#include <iostream>\nint main()\n{\n    std::cout << 1 << \'\\n\';\n    return 0;\n}\n',
        timeLimitMs: 3000,
        tests: [{ id: 't1', stdin: '', expectedStdout: '1\n', visible: true }]
      }
    ],
    internal: { introducedConcepts: [], requiredConcepts: [], forbiddenTokens: [] }
  };
}

describe('Zod-схемы контента', () => {
  it('принимает корректный минимальный урок', () => {
    const result = lessonSchema.safeParse(validLesson());
    expect(result.success).toBe(true);
  });

  it('отклоняет урок без блока первоисточников', () => {
    const lesson = validLesson();
    lesson.theory = (lesson.theory as unknown[]).filter((b) => (b as { type: string }).type !== 'sources');
    const result = lessonSchema.safeParse(lesson);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.message.includes('Первоисточники'))).toBe(true);
    }
  });

  it('требует ссылки learncpp, cppreference и coreguidelines', () => {
    const lesson = validLesson();
    const theory = lesson.theory as { type: string; references?: { kind: string }[] }[];
    const sources = theory.find((b) => b.type === 'sources');
    if (sources) sources.references = (sources.references ?? []).filter((r) => r.kind !== 'coreguidelines');
    const result = lessonSchema.safeParse(lesson);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.message.includes('coreguidelines'))).toBe(true);
    }
  });

  it('отклоняет вопрос квиза с correct вне диапазона вариантов', () => {
    const bad = quizQuestionSchema.safeParse({
      id: 'q1',
      question: 'Вопрос?',
      options: ['A', 'B'],
      correct: 2,
      explanation: 'Пояснение.'
    });
    expect(bad.success).toBe(false);
  });

  it('требует хотя бы один открытый тест в задаче', () => {
    const lesson = validLesson();
    const tasks = lesson.tasks as { tests: { id: string; stdin: string; expectedStdout: string; visible: boolean }[] }[];
    tasks[0].tests = [{ id: 't1', stdin: '', expectedStdout: '1\n', visible: false }];
    const result = lessonSchema.safeParse(lesson);
    expect(result.success).toBe(false);
  });

  it('запрещает совпадение стартового кода и эталонного решения', () => {
    const lesson = validLesson();
    const tasks = lesson.tasks as { starter: string; solution: string }[];
    tasks[0].solution = tasks[0].starter;
    const result = lessonSchema.safeParse(lesson);
    expect(result.success).toBe(false);
  });

  it('требует https для ссылок на источники', () => {
    const result = sourceRefSchema.safeParse({ kind: 'learncpp', title: 'Источник', url: 'http://example.com/page' });
    expect(result.success).toBe(false);
  });

  it('требует compileFailNote для примера compile-fail', () => {
    const lesson = validLesson();
    (lesson.theory as unknown[]).push({
      type: 'code',
      id: 'ex-fail',
      title: 'Ошибочный пример',
      expect: 'compile-fail',
      code: 'int main() { return 0 }'
    });
    const result = lessonSchema.safeParse(lesson);
    expect(result.success).toBe(false);
  });

  it('отклоняет концепт с некорректным регулярным выражением', () => {
    const result = conceptSchema.safeParse({
      id: 'syntax:broken',
      title: 'Сломанный концепт',
      kind: 'regex',
      pattern: '([',
      introducedIn: null
    });
    expect(result.success).toBe(false);
  });
});

describe('Загрузчик реального курса', () => {
  it('загружает все пять модулей: 20 + 12 + 10 + 12 + 10 уроков и 144 задачи, у каждого урока есть первоисточники', () => {
    const course = loadCourse(contentDir);
    expect(course.modules).toHaveLength(5);
    expect(course.modules.map((m) => m.meta.id)).toEqual(['m1', 'm2', 'm3', 'm4', 'm5']);
    expect(course.lessons).toHaveLength(64);
    expect(course.lessons.filter((l) => l.moduleId === 'm1')).toHaveLength(20);
    expect(course.lessons.filter((l) => l.moduleId === 'm2')).toHaveLength(12);
    expect(course.lessons.filter((l) => l.moduleId === 'm3')).toHaveLength(10);
    expect(course.lessons.filter((l) => l.moduleId === 'm4')).toHaveLength(12);
    expect(course.lessons.filter((l) => l.moduleId === 'm5')).toHaveLength(10);
    const taskCount = course.lessons.reduce((sum, l) => sum + l.tasks.length, 0);
    expect(taskCount).toBe(144);
    expect(course.visualizer).toHaveLength(6);
    for (const lesson of course.lessons) {
      const sourceBlock = lesson.theory.find((b) => b.type === 'sources');
      expect(sourceBlock).toBeDefined();
      if (sourceBlock && sourceBlock.type === 'sources') {
        const kinds = new Set(sourceBlock.references.map((r) => r.kind));
        expect(kinds.has('learncpp')).toBe(true);
        expect(kinds.has('cppreference')).toBe(true);
        expect(kinds.has('coreguidelines')).toBe(true);
      }
    }
  });

  it('публичная версия не содержит internal-метаданных, решений, скрытых тестов и ответов квиза', () => {
    const course = loadCourse(contentDir);
    const publicCourse = toPublicCourse(course);
    const json = JSON.stringify(publicCourse);
    expect(json).not.toContain('"internal"');
    expect(json).not.toContain('introducedConcepts');
    expect(json).not.toContain('requiredConcepts');
    expect(json).not.toContain('forbiddenTokens');
    expect(json).not.toContain('"solution"');
    expect(json).not.toContain('"correct"');
    expect(json).not.toContain('"explanation"');
    expect(json).not.toContain('"visible":false');

    for (const lesson of course.lessons) {
      const publicLesson = publicCourse.lessons[lesson.id];
      expect(publicLesson).toBeDefined();
      for (const task of lesson.tasks) {
        const publicTask = publicLesson.tasks.find((t) => t.id === task.id);
        expect(publicTask).toBeDefined();
        const publicTaskJson = JSON.stringify(publicTask);
        expect(publicTaskJson).not.toContain('"solution"');
        if (task.kind !== 'code') {
          expect(publicTaskJson).not.toContain('"correct"');
          expect(publicTaskJson).not.toContain('"acceptedAnswers"');
          expect(publicTaskJson).not.toContain('"explanation"');
          continue;
        }
        const tests = task.tests ?? [];
        const hiddenCount = tests.filter((t) => !t.visible).length;
        const visibleCount = tests.filter((t) => t.visible).length;
        expect(publicTask?.tests).toHaveLength(visibleCount);
        expect(publicTaskJson).not.toContain('visible":false');
        if (hiddenCount > 0) {
          // скрытые тесты существуют только в полном уроке
          expect(publicTask?.tests.length).toBeLessThan(tests.length);
        }
      }
      for (const q of lesson.quiz) {
        const publicQuestion = publicLesson.quiz.find((item) => item.id === q.id);
        expect(publicQuestion).toBeDefined();
        expect(Object.keys(publicQuestion ?? {}).sort()).toEqual(['id', 'options', 'question']);
      }
    }
  });

  it('toPublicLesson сохраняет теорию и открытые тесты', () => {
    const course = loadCourse(contentDir);
    const lesson = course.lessons[3];
    const publicLesson = toPublicLesson(lesson);
    expect(publicLesson.id).toBe(lesson.id);
    expect(publicLesson.theory.length).toBe(lesson.theory.length);
    expect(publicLesson.tasks.length).toBe(lesson.tasks.length);
    expect(publicLesson.tasks[0].tests.every((t) => t.visible)).toBe(true);
  });

  it('gradeQuiz: верные ответы засчитываются, неверные — нет', () => {
    const course = loadCourse(contentDir);
    for (const lesson of course.lessons) {
      const correctAnswers = Object.fromEntries(lesson.quiz.map((q) => [q.id, q.correct]));
      const good = gradeQuiz(lesson, correctAnswers);
      expect(good.passed).toBe(true);
      for (const q of lesson.quiz) {
        expect(good.answers[q.id].correct).toBe(true);
        expect(good.answers[q.id].correctIndex).toBe(q.correct);
        expect(good.answers[q.id].explanation).toBe(q.explanation);
      }
      const wrongAnswers = Object.fromEntries(
        lesson.quiz.map((q) => [q.id, (q.correct + 1) % q.options.length])
      );
      expect(gradeQuiz(lesson, wrongAnswers).passed).toBe(false);
    }
  });
});

function multiFileTask(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'multi-t01',
    kind: 'code',
    title: 'Многофайловая задача',
    statement: 'Достаточно длинная формулировка многофайловой задачи.',
    files: [
      {
        name: 'main.cpp',
        starter: '#include <iostream>\nint main()\n{\n    return 0;\n}\n',
        solution: '#include <iostream>\n#include "answer.hpp"\nint main()\n{\n    std::cout << answer() << \'\\n\';\n    return 0;\n}\n'
      },
      {
        name: 'answer.hpp',
        starter: '#pragma once\n\nint answer();\n',
        solution: '#pragma once\n\nint answer();\n'
      },
      {
        name: 'answer.cpp',
        starter: '#include "answer.hpp"\n\nint answer()\n{\n    return 0;\n}\n',
        solution: '#include "answer.hpp"\n\nint answer()\n{\n    return 42;\n}\n'
      }
    ],
    tests: [{ id: 't1', stdin: '', expectedStdout: '42\n', visible: true }],
    ...overrides
  };
}

function readingTask(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'read-t01',
    kind: 'code-reading',
    title: 'Что выведет программа?',
    statement: 'Определите, что выведет программа, не запуская компилятор.',
    code: '#include <iostream>\n\nint main()\n{\n    std::cout << 2 + 3 * 4 << \'\\n\';\n    return 0;\n}\n',
    questionType: 'output',
    acceptedAnswers: ['14'],
    explanation: 'Умножение выполняется раньше сложения: 2 + 12 = 14.',
    ...overrides
  };
}

describe('Задачи 2A: многофайловость и Code Reading', () => {
  it('принимает многофайловую задачу (заголовок может совпадать в старте и решении)', () => {
    const parsed = taskSchema.safeParse(multiFileTask());
    expect(parsed.success).toBe(true);
    if (parsed.success && parsed.data.kind === 'code') {
      expect(taskFiles(parsed.data).map((f) => f.name)).toEqual(['main.cpp', 'answer.hpp', 'answer.cpp']);
      expect(taskFiles(parsed.data)[2].solution).toContain('return 42;');
    }
  });

  it('отклоняет многофайловую задачу с дубликатами файлов, без .cpp или со смешанным форматом', () => {
    const duplicate = multiFileTask({
      files: [
        { name: 'main.cpp', starter: 'int main(){return 0;}', solution: 'int main(){return 1;}' },
        { name: 'main.cpp', starter: '// a', solution: '// b' }
      ]
    });
    expect(taskSchema.safeParse(duplicate).success).toBe(false);

    const noCpp = multiFileTask({
      files: [{ name: 'only.hpp', starter: '// a', solution: '// b' }]
    });
    expect(taskSchema.safeParse(noCpp).success).toBe(false);

    const mixed = multiFileTask({ starter: '#include <iostream>\nint main(){return 0;}', solution: '#include <iostream>\nint main(){return 1;}' });
    expect(taskSchema.safeParse(mixed).success).toBe(false);

    const solved = multiFileTask({
      files: [
        { name: 'main.cpp', starter: '#include <iostream>\nint main(){return 0;}', solution: '#include <iostream>\nint main(){return 0;}' },
        { name: 'answer.hpp', starter: '#pragma once', solution: '#pragma once' }
      ]
    });
    expect(taskSchema.safeParse(solved).success).toBe(false);
  });

  it('принимает многофайловые проекты с CMakeLists.txt и интерфейсными единицами модулей', () => {
    const cmakeTask = multiFileTask({
      files: [
        {
          name: 'CMakeLists.txt',
          starter: 'cmake_minimum_required(VERSION 3.28)\nproject(p LANGUAGES CXX)\n\nadd_executable(main main.cpp)\n',
          solution: 'cmake_minimum_required(VERSION 3.28)\nproject(p LANGUAGES CXX)\n\nadd_executable(main main.cpp)\n'
        },
        {
          name: 'main.cpp',
          starter: '#include <iostream>\n#include "answer.hpp"\nint main()\n{\n    std::cout << answer() << \'\\n\';\n    return 0;\n}\n',
          solution: '#include <iostream>\n#include "answer.hpp"\nint main()\n{\n    std::cout << answer() << \'\\n\';\n    return 0;\n}\n'
        },
        {
          name: 'answer.hpp',
          starter: '#pragma once\n\nint answer();\n',
          solution: '#pragma once\n\nint answer();\n'
        },
        {
          name: 'answer.cpp',
          starter: '#include "answer.hpp"\n\nint answer()\n{\n    return 0;\n}\n',
          solution: '#include "answer.hpp"\n\nint answer()\n{\n    return 42;\n}\n'
        }
      ]
    });
    const parsedCmake = taskSchema.safeParse(cmakeTask);
    expect(parsedCmake.success).toBe(true);
    if (parsedCmake.success && parsedCmake.data.kind === 'code') {
      expect(taskFiles(parsedCmake.data).map((f) => f.name)).toEqual([
        'CMakeLists.txt',
        'main.cpp',
        'answer.hpp',
        'answer.cpp'
      ]);
    }

    const moduleTask = multiFileTask({
      files: [
        {
          name: 'math.ixx',
          starter: 'export module math;\n\nexport int answer();\n',
          solution: 'export module math;\n\nexport int answer()\n{\n    return 42;\n}\n'
        },
        {
          name: 'main.cpp',
          starter: 'import math;\n\nint main()\n{\n    return 0;\n}\n',
          solution: '#include <iostream>\nimport math;\n\nint main()\n{\n    std::cout << answer() << \'\\n\';\n    return 0;\n}\n'
        }
      ]
    });
    expect(taskSchema.safeParse(moduleTask).success).toBe(true);
  });

  it('отклоняет файлы проекта с недопустимыми расширениями CMake/модулей', () => {
    const badCmakeTail = multiFileTask({
      files: [
        { name: 'main.cpp', starter: 'int main(){return 0;}', solution: 'int main(){return 1;}' },
        { name: 'CMakeLists.txt.bak', starter: 'project(p CXX)', solution: 'project(p CXX)' }
      ]
    });
    expect(taskSchema.safeParse(badCmakeTail).success).toBe(false);

    const badModuleExt = multiFileTask({
      files: [
        { name: 'main.cpp', starter: 'int main(){return 0;}', solution: 'int main(){return 1;}' },
        { name: 'math.unit', starter: 'export module math;', solution: 'export module math;' }
      ]
    });
    expect(taskSchema.safeParse(badModuleExt).success).toBe(false);
  });

  it('принимает Code Reading «Что выведет код?» и отклоняет неполный вариант', () => {
    expect(taskSchema.safeParse(readingTask()).success).toBe(true);
    expect(taskSchema.safeParse(readingTask({ acceptedAnswers: undefined })).success).toBe(false);
    expect(taskSchema.safeParse(readingTask({ acceptedAnswers: [] })).success).toBe(false);
    expect(taskSchema.safeParse(readingTask({ options: ['A', 'B', 'C'], correct: 1 })).success).toBe(false);
    expect(taskSchema.safeParse(readingTask({ starter: '#include <iostream>\nint main(){return 0;}' })).success).toBe(false);
  });

  it('принимает Code Reading «Найди UB» и проверяет диапазон правильного варианта', () => {
    const ub = readingTask({
      questionType: 'ub',
      acceptedAnswers: undefined,
      code: '#include <iostream>\n\nint main()\n{\n    int value;\n    std::cout << value << \'\\n\';\n    return 0;\n}\n',
      options: ['Чтение неинициализированной переменной value', 'Нет UB — всё корректно', 'Деление на ноль'],
      correct: 0,
      explanation: 'Переменная value не инициализирована — чтение её значения является UB.'
    });
    expect(taskSchema.safeParse(ub).success).toBe(true);
    expect(taskSchema.safeParse({ ...ub, correct: 5 }).success).toBe(false);
    expect(taskSchema.safeParse({ ...ub, options: ['A', 'B'] }).success).toBe(false);
    expect(taskSchema.safeParse({ ...ub, acceptedAnswers: ['0'] }).success).toBe(false);
  });

  it('gradeReadingAnswer проверяет ответы «output» (с нормализацией пробелов) и «ub»', () => {
    const outputTask = taskSchema.parse(readingTask({ acceptedAnswers: ['14', '14\n'] }));
    expect(gradeReadingAnswer(outputTask, '14').correct).toBe(true);
    expect(gradeReadingAnswer(outputTask, ' 14 \r\n').correct).toBe(true);
    expect(gradeReadingAnswer(outputTask, '13').correct).toBe(false);
    expect(gradeReadingAnswer(outputTask, 14).correct).toBe(false);
    expect(gradeReadingAnswer(outputTask, '14').correctAnswer).toBe('14');

    const ubTask = taskSchema.parse(
      readingTask({
        questionType: 'ub',
        acceptedAnswers: undefined,
        options: ['Вариант A', 'Вариант B', 'Вариант C'],
        correct: 2
      })
    );
    expect(gradeReadingAnswer(ubTask, 2).correct).toBe(true);
    expect(gradeReadingAnswer(ubTask, 2).correctAnswer).toBe('Вариант C');
    expect(gradeReadingAnswer(ubTask, 0).correct).toBe(false);
    expect(gradeReadingAnswer(ubTask, '2').correct).toBe(false);
  });

  it('публичный урок скрывает решения и правильные ответы многофайловых и Code Reading задач', () => {
    const lesson = lessonSchema.parse({
      ...(validLesson() as Record<string, unknown>),
      tasks: [multiFileTask(), readingTask(), readingTask({ id: 'read-t02', questionType: 'ub', acceptedAnswers: undefined, options: ['A', 'B', 'C'], correct: 1 })]
    });
    const publicLesson = toPublicLesson(lesson);
    const json = JSON.stringify(publicLesson);
    expect(json).not.toContain('"solution"');
    expect(json).not.toContain('"internal"');
    expect(json).not.toContain('"acceptedAnswers"');
    expect(json).not.toContain('"correct"');
    expect(json).not.toContain('"explanation"');

    const multi = publicLesson.tasks.find((t) => t.id === 'multi-t01');
    expect(multi?.kind).toBe('code');
    expect(multi?.files.map((f) => f.name)).toEqual(['main.cpp', 'answer.hpp', 'answer.cpp']);
    expect(JSON.stringify(multi)).not.toContain('return 42');

    const reading = publicLesson.tasks.find((t) => t.id === 'read-t01');
    expect(reading?.kind).toBe('code-reading');
    expect(reading?.questionType).toBe('output');
    expect(reading?.options).toBeUndefined();
    expect(reading?.code).toContain('2 + 3 * 4');

    const ub = publicLesson.tasks.find((t) => t.id === 'read-t02');
    expect(ub?.questionType).toBe('ub');
    expect(ub?.options).toEqual(['A', 'B', 'C']);
  });
});