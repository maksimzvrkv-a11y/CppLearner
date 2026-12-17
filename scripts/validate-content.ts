import { resolve } from 'node:path';
import { loadCourse, ContentError, taskFiles, type LoadedCourse } from '../content/schema/loader';
import { checkForwardReferences } from '../content/schema/forwardRef';
import { validateScenarioStructure } from '../content/schema/visualizer';
import type { Lesson, Task } from '../content/schema/lesson.schema';
import { findCompiler } from '../electron/toolchain/findCompiler';
import {
  compileAndRun,
  compileOnly,
  normalizeOutput,
  runTestSuite,
  type SourceFile
} from '../electron/toolchain/compilerRunner';
import type { CompileResult, CompilerInfo } from '../electron/shared/domain';

const contentDir = resolve(process.cwd(), 'content');

// Последовательно: на Windows параллельная компиляция g++ + проверка антивирусом
// новых exe может задерживать запуск программ и давать ложные таймауты.
// Для ускорения локальной проверки можно задать VALIDATE_CONCURRENCY=2..4.
const CONCURRENCY = (() => {
  const raw = Number(process.env.VALIDATE_CONCURRENCY);
  return Number.isInteger(raw) && raw >= 1 && raw <= 4 ? raw : 1;
})();

interface CheckResult {
  ok: boolean;
  message?: string;
}

type JobGroup = 'theory' | 'starter' | 'solution';

interface Job {
  lessonId: string;
  group: JobGroup;
  label: string;
  run: () => Promise<CheckResult>;
}

interface GroupOutcome {
  label: string;
  ok: boolean;
  message?: string;
}

interface LessonOutcome {
  lesson: Lesson;
  forwardViolations: string[];
  theory: GroupOutcome[];
  starters: GroupOutcome[];
  solutions: GroupOutcome[];
  exampleCount: number;
  failExampleCount: number;
  testCount: number;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function compileMessage(compile: CompileResult): string {
  if (compile.error) return compile.error;
  if (compile.timedOut) return 'компиляция превысила таймаут';
  const lines = compile.rawOutput
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  const relevant = lines.filter((l) => /error:|undefined reference|multiple definition/i.test(l)).slice(0, 4);
  const excerpt = (relevant.length > 0 ? relevant : lines).slice(0, 4).join(' | ');
  return excerpt.length > 500 ? `${excerpt.slice(0, 500)}…` : excerpt || 'компиляция завершилась с ошибкой';
}

function tail(text: string, max = 120): string {
  const single = text.replace(/\s+/g, ' ').trim();
  return single.length > max ? `${single.slice(0, max)}…` : single;
}

async function runPool(jobs: Job[], limit: number, worker: (job: Job) => Promise<void>): Promise<void> {
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, jobs.length) }, async () => {
    for (;;) {
      const index = next++;
      if (index >= jobs.length) return;
      await worker(jobs[index]);
    }
  });
  await Promise.all(runners);
}

/** Проверки каталога концептов (не требуют компилятора). */
function validateConceptCatalog(course: LoadedCourse): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  const lessonIds = new Set(course.lessons.map((l) => l.id));

  for (const concept of course.concepts) {
    if (ids.has(concept.id)) problems.push(`Дублирующийся id концепта: ${concept.id}`);
    ids.add(concept.id);
    if (concept.introducedIn !== null && !lessonIds.has(concept.introducedIn)) {
      problems.push(`Концепт ${concept.id}: introducedIn="${concept.introducedIn}" — урок не найден`);
    }
  }

  for (const lesson of course.lessons) {
    for (const id of lesson.internal.introducedConcepts) {
      const concept = course.concepts.find((c) => c.id === id);
      if (!concept) {
        problems.push(`Урок ${lesson.id}: introducedConcepts содержит неизвестный концепт "${id}"`);
      } else if (concept.introducedIn !== lesson.id) {
        problems.push(
          `Урок ${lesson.id}: концепт "${id}" в concepts.json закреплён за уроком ${concept.introducedIn ?? '—'}, а не за ${lesson.id}`
        );
      }
    }
    for (const id of lesson.internal.requiredConcepts) {
      if (!course.concepts.some((c) => c.id === id)) {
        problems.push(`Урок ${lesson.id}: requiredConcepts содержит неизвестный концепт "${id}"`);
      }
    }
  }

  for (const concept of course.concepts) {
    if (concept.introducedIn === null) continue;
    const lesson = course.lessons.find((l) => l.id === concept.introducedIn);
    if (lesson && !lesson.internal.introducedConcepts.includes(concept.id)) {
      problems.push(
        `Концепт ${concept.id} закреплён за уроком ${lesson.id}, но не указан в его internal.introducedConcepts`
      );
    }
  }
  return problems;
}

/** Исходники задачи во всех файлах проекта (для проверки forward-ref и сборки). */
function taskFileVariants(task: Task, variant: 'starter' | 'solution'): { name: string; content: string }[] {
  return taskFiles(task).map((file) => ({ name: file.name, content: file[variant] }));
}

function forwardRefViolations(
  code: string,
  concepts: LoadedCourse['concepts'],
  allowed: Set<string>,
  forbiddenTokens: string[],
  allowedLocalHeaders: string[] = []
): string[] {
  return checkForwardReferences(code, concepts, allowed, forbiddenTokens, allowedLocalHeaders).violations;
}

async function main(): Promise<number> {
  const startedAt = Date.now();
  console.log('CppLearner — validate-content');
  console.log('='.repeat(72));

  const found = await findCompiler();
  const compiler: CompilerInfo | null = found.compiler;
  if (!compiler) {
    console.error('✗ Компилятор C++23 не найден (нужен g++ 13+ или clang++ 17+).');
    console.error('  Windows: установите MSYS2 и mingw-w64-ucrt-x86_64-gcc; Linux: sudo pacman -S base-devel clang.');
    return 1;
  }
  console.log(`Компилятор: ${compiler.kind} ${compiler.version} — ${compiler.path}`);
  console.log('Флаги: -std=c++23 -Wall -Wextra -Wpedantic -Werror');

  let course: LoadedCourse;
  try {
    course = loadCourse(contentDir);
  } catch (error) {
    console.error('✗ Ошибка загрузки/валидации схемы контента:');
    console.error(error instanceof ContentError ? error.message : errorMessage(error));
    return 1;
  }

  const taskCount = course.lessons.reduce((sum, lesson) => sum + lesson.tasks.length, 0);
  console.log(
    `Курс: ${course.version} · модулей: ${course.modules.length} · уроков: ${course.lessons.length} · задач: ${taskCount} · концептов: ${course.concepts.length} · сценариев визуализатора: ${course.visualizer.length}`
  );
  console.log('');

  const catalogProblems = validateConceptCatalog(course);
  if (catalogProblems.length > 0) {
    console.error('✗ Ошибки каталога концептов (concepts.json / internal):');
    for (const problem of catalogProblems) console.error(`  • ${problem}`);
    return 1;
  }

  const runOptions = { compiler, werror: true } as const;

  // --- Визуализатор памяти: обязательные сценарии, валидность шагов, компиляция кода ---
  const requiredScenarios = [
    'stack-frames',
    'dangling-pointer',
    'heap-leak',
    'vector-reallocation',
    'copy-vs-move',
    'shared-ptr-refcount'
  ];
  const scenarioIds = new Set(course.visualizer.map((scenario) => scenario.id));
  let visualizerChecks = 0;
  let visualizerFailures = 0;
  console.log('Визуализатор памяти:');
  for (const requiredId of requiredScenarios) {
    visualizerChecks++;
    if (!scenarioIds.has(requiredId)) {
      visualizerFailures++;
      console.log(`  ✗ обязательный сценарий «${requiredId}» отсутствует`);
    }
  }
  for (const scenario of course.visualizer) {
    visualizerChecks++;
    let result: CheckResult;
    const problems = validateScenarioStructure(scenario);
    if (problems.length > 0) {
      result = { ok: false, message: `невалидные шаги: ${problems.join('; ')}` };
    } else {
      const files: SourceFile[] = [{ name: 'main.cpp', content: scenario.code }];
      try {
        if (scenario.expectedStdout !== undefined) {
          const res = await compileAndRun(files, '', runOptions, 5000);
          if (!res.compile?.ok) result = { ok: false, message: compileMessage(res.compile!) };
          else if (!res.run) result = { ok: false, message: 'программа сценария не была запущена' };
          else if (res.run.timedOut) result = { ok: false, message: 'таймаут выполнения сценария' };
          else if (res.run.exitCode !== 0) result = { ok: false, message: `код возврата ${res.run.exitCode}: ${tail(res.run.stderr)}` };
          else if (normalizeOutput(res.run.stdout) !== normalizeOutput(scenario.expectedStdout)) {
            result = {
              ok: false,
              message: `ожидался вывод «${tail(scenario.expectedStdout, 120)}», получен «${tail(res.run.stdout, 120)}»`
            };
          } else result = { ok: true };
        } else {
          const compile = await compileOnly(files, runOptions);
          result = compile.ok ? { ok: true } : { ok: false, message: compileMessage(compile) };
        }
      } catch (error) {
        result = { ok: false, message: errorMessage(error) };
      }
    }
    if (!result.ok) visualizerFailures++;
    console.log(
      `  ${result.ok ? '✓' : '✗'} [${scenario.id}] ${scenario.title} — шагов ${scenario.steps.length}${result.ok ? '' : `: ${result.message ?? 'ошибка'}`}`
    );
  }
  console.log('');

  const outcomes = new Map<string, LessonOutcome>();
  const jobs: Job[] = [];
  const allowed = new Set<string>();
  let forwardCheckedSources = 0;

  for (const lesson of course.lessons) {
    for (const id of lesson.internal.introducedConcepts) allowed.add(id);
    const allowedAt = new Set(allowed);
    const outcome: LessonOutcome = {
      lesson,
      forwardViolations: [],
      theory: [],
      starters: [],
      solutions: [],
      exampleCount: 0,
      failExampleCount: 0,
      testCount: 0
    };
    outcomes.set(lesson.id, outcome);

    // --- Zero Forward-Referencing ---
    for (const conceptId of lesson.internal.requiredConcepts) {
      if (!allowedAt.has(conceptId)) {
        outcome.forwardViolations.push(`requiredConcepts: концепт "${conceptId}" ещё не введён к уроку ${lesson.id}`);
      }
    }

    for (const block of lesson.theory) {
      if (block.type !== 'code') continue;
      forwardCheckedSources++;
      const blockAllowed = block.forwardRefExempt
        ? new Set([...allowedAt, ...block.forwardRefExempt])
        : allowedAt;
      const violations = forwardRefViolations(
        block.code,
        course.concepts,
        blockAllowed,
        lesson.internal.forbiddenTokens
      );
      for (const violation of violations) outcome.forwardViolations.push(`пример ${block.id}: ${violation}`);
    }

    for (const task of lesson.tasks) {
      if (task.kind === 'code-reading') {
        forwardCheckedSources++;
        for (const violation of forwardRefViolations(
          task.code ?? '',
          course.concepts,
          allowedAt,
          lesson.internal.forbiddenTokens
        )) {
          outcome.forwardViolations.push(`code-reading ${task.id}: ${violation}`);
        }
        continue;
      }
      const files = taskFiles(task);
      if (files.length === 0) {
        outcome.forwardViolations.push(`задача ${task.id}: не удалось получить файлы проекта`);
        continue;
      }
      const projectHeaders = files.map((f) => f.name);
      for (const file of files) {
        if (!/\.(?:cpp|cc|hpp|h|ixx|cppm)$/i.test(file.name)) continue;
        forwardCheckedSources += 2;
        for (const violation of forwardRefViolations(
          file.starter,
          course.concepts,
          allowedAt,
          lesson.internal.forbiddenTokens,
          projectHeaders
        )) {
          outcome.forwardViolations.push(`стартовый код ${task.id}/${file.name}: ${violation}`);
        }
        for (const violation of forwardRefViolations(
          file.solution,
          course.concepts,
          allowedAt,
          lesson.internal.forbiddenTokens,
          projectHeaders
        )) {
          outcome.forwardViolations.push(`решение ${task.id}/${file.name}: ${violation}`);
        }
      }
      if (files.length > 1) {
        if (!files.some((f) => f.name.toLowerCase() === 'main.cpp')) {
          outcome.forwardViolations.push(`задача ${task.id}: в многофайловом проекте нет main.cpp`);
        }
      }
    }

    // --- Задачи компиляции и запуска ---
    for (const block of lesson.theory) {
      if (block.type !== 'code') continue;
      outcome.exampleCount++;
      if (block.expect === 'compile-fail') outcome.failExampleCount++;
      const label = `${block.id} — ${block.title}`;
      const exampleFiles: SourceFile[] = [{ name: 'main.cpp', content: block.code }];
      if (block.expect === 'compile-fail') {
        jobs.push({
          lessonId: lesson.id,
          group: 'theory',
          label,
          run: async () => {
            const compile = await compileOnly(exampleFiles, runOptions);
            if (compile.ok) {
              return { ok: false, message: 'пример помечен как compile-fail, но успешно скомпилирован' };
            }
            if (block.expectError && !compile.rawOutput.includes(block.expectError)) {
              return {
                ok: false,
                message: `в выводе компилятора нет ожидаемой подстроки "${block.expectError}": ${tail(compile.rawOutput)}`
              };
            }
            return { ok: true };
          }
        });
      } else if (block.expectedStdout !== undefined) {
        const expected = block.expectedStdout;
        jobs.push({
          lessonId: lesson.id,
          group: 'theory',
          label: `${label} (запуск)`,
          run: async () => {
            const res = await compileAndRun(exampleFiles, block.stdin ?? '', runOptions, 5000);
            if (!res.compile?.ok) return { ok: false, message: compileMessage(res.compile!) };
            if (!res.run) return { ok: false, message: 'программа не была запущена' };
            if (res.run.timedOut) return { ok: false, message: 'таймаут выполнения примера' };
            if (res.run.exitCode !== 0) return { ok: false, message: `код возврата ${res.run.exitCode}: ${tail(res.run.stderr)}` };
            if (normalizeOutput(res.run.stdout) !== normalizeOutput(expected)) {
              return {
                ok: false,
                message: `ожидался вывод «${tail(expected, 200)}», получен «${tail(res.run.stdout, 200)}»`
              };
            }
            return { ok: true };
          }
        });
      } else {
        jobs.push({
          lessonId: lesson.id,
          group: 'theory',
          label,
          run: async () => {
            const compile = await compileOnly(exampleFiles, runOptions);
            return compile.ok ? { ok: true } : { ok: false, message: compileMessage(compile) };
          }
        });
      }
    }

    for (const task of lesson.tasks) {
      if (task.kind === 'code-reading') {
        const codeFiles: SourceFile[] = [{ name: 'main.cpp', content: task.code ?? '' }];
        if (task.questionType === 'output') {
          const accepted = (task.acceptedAnswers ?? []).map((value) => normalizeOutput(value));
          jobs.push({
            lessonId: lesson.id,
            group: 'solution',
            label: `code-reading ${task.id} (${task.questionType})`,
            run: async () => {
              const res = await compileAndRun(codeFiles, task.stdin ?? '', runOptions, 5000);
              if (!res.compile?.ok) return { ok: false, message: compileMessage(res.compile!) };
              if (!res.run) return { ok: false, message: 'программа не была запущена' };
              if (res.run.timedOut) return { ok: false, message: 'таймаут выполнения программы из Code Reading' };
              if (res.run.exitCode !== 0) return { ok: false, message: `код возврата ${res.run.exitCode}` };
              const actual = normalizeOutput(res.run.stdout);
              if (!accepted.includes(actual)) {
                return {
                  ok: false,
                  message: `реальный вывод «${tail(actual, 120)}» не входит в acceptedAnswers [${accepted.map((a) => `«${tail(a, 40)}»`).join(', ')}]`
                };
              }
              return { ok: true };
            }
          });
        } else {
          jobs.push({
            lessonId: lesson.id,
            group: 'solution',
            label: `code-reading ${task.id} (${task.questionType ?? '—'})`,
            run: async () => {
              const compile = await compileOnly(codeFiles, runOptions);
              return compile.ok ? { ok: true } : { ok: false, message: compileMessage(compile) };
            }
          });
        }
        continue;
      }

      const tests = task.tests ?? [];
      outcome.testCount += tests.length;
      const starterFiles = taskFileVariants(task, 'starter');
      const solutionFiles = taskFileVariants(task, 'solution');

      jobs.push({
        lessonId: lesson.id,
        group: 'starter',
        label: `старт ${task.id}`,
        run: async () => {
          const compile = await compileOnly(starterFiles, runOptions);
          return compile.ok ? { ok: true } : { ok: false, message: compileMessage(compile) };
        }
      });

      const cases = tests.map((t) => ({
        id: t.id,
        stdin: t.stdin,
        expectedStdout: t.expectedStdout,
        timeLimitMs: t.timeLimitMs ?? task.timeLimitMs
      }));
      const allIds = new Set(tests.map((t) => t.id));
      jobs.push({
        lessonId: lesson.id,
        group: 'solution',
        label: `решение ${task.id} (${tests.length} тест.)`,
        run: async () => {
          const res = await runTestSuite(solutionFiles, cases, allIds, runOptions, task.timeLimitMs);
          if (res.status === 'spawn-error') return { ok: false, message: res.error ?? 'ошибка запуска компилятора' };
          if (!res.compile?.ok) return { ok: false, message: compileMessage(res.compile!) };
          if (!res.allPassed) {
            const failed = res.results.filter((r) => !r.passed).slice(0, 2);
            const details = failed
              .map((r) => {
                const why = r.timedOut
                  ? 'таймаут'
                  : `ожидалось «${tail(r.expectedStdout ?? '', 80)}», получено «${tail(r.stdout, 80)}»`;
                return `${r.id}: ${why}`;
              })
              .join('; ');
            return { ok: false, message: `не пройдены тесты: ${details}` };
          }
          return { ok: true };
        }
      });
    }
  }

  // Если где-то уже есть нарушения «без забеганий вперёд», всё равно прогоняем
  // компиляцию, чтобы отчёт был полным.
  await runPool(jobs, CONCURRENCY, async (job) => {
    const outcome = outcomes.get(job.lessonId)!;
    let result: CheckResult;
    try {
      result = await job.run();
    } catch (error) {
      result = { ok: false, message: errorMessage(error) };
    }
    const entry: GroupOutcome = { label: job.label, ok: result.ok, ...(result.message ? { message: result.message } : {}) };
    if (job.group === 'theory') outcome.theory.push(entry);
    else if (job.group === 'starter') outcome.starters.push(entry);
    else outcome.solutions.push(entry);
  });

  // --- Отчёт ---
  let failedLessons = 0;
  let totalTasks = 0;
  let totalTests = 0;
  let totalExamples = 0;
  let totalChecks = 0;
  let totalFailedChecks = 0;

  for (const lesson of course.lessons) {
    const outcome = outcomes.get(lesson.id)!;
    const checks = [...outcome.theory, ...outcome.starters, ...outcome.solutions];
    const failed = checks.filter((c) => !c.ok);
    const ok = failed.length === 0 && outcome.forwardViolations.length === 0;
    totalTasks += lesson.tasks.length;
    totalTests += outcome.testCount;
    totalExamples += outcome.exampleCount;
    totalChecks += checks.length + outcome.forwardViolations.length;
    totalFailedChecks += failed.length + outcome.forwardViolations.length;
    if (!ok) failedLessons++;

    const theoryOk = outcome.theory.filter((c) => c.ok).length;
    const startersOk = outcome.starters.filter((c) => c.ok).length;
    const solutionsOk = outcome.solutions.filter((c) => c.ok).length;

    console.log(`${ok ? '✓' : '✗'} [${lesson.id}] ${lesson.title}`);
    console.log(
      `    теория: ${theoryOk}/${outcome.theory.length} · стартовый код: ${startersOk}/${outcome.starters.length} · решения/Code Reading: ${solutionsOk}/${outcome.solutions.length} · тестов: ${outcome.testCount}`
    );
    console.log(
      `    забегания вперёд: ${outcome.forwardViolations.length === 0 ? 'нарушений нет' : `${outcome.forwardViolations.length} наруш.`}`
    );
    for (const violation of outcome.forwardViolations) console.log(`      ✗ ${violation}`);
    for (const failure of failed) console.log(`      ✗ ${failure.label}: ${failure.message ?? 'ошибка'}`);
  }

  console.log('');
  console.log('-'.repeat(72));
  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
  totalChecks += visualizerChecks;
  totalFailedChecks += visualizerFailures;
  console.log(
    `Итог: уроков ${course.lessons.length}, задач ${totalTasks}, тестов ${totalTests}, примеров теории ${totalExamples}, источников проверено ${forwardCheckedSources}, сценариев визуализатора ${course.visualizer.length} (шагов ${course.visualizer.reduce((sum, s) => sum + s.steps.length, 0)})`
  );
  console.log(`Проверок: ${totalChecks}, провалено: ${totalFailedChecks}, время: ${elapsed} с`);

  if (failedLessons > 0 || totalFailedChecks > 0) {
    console.error(`\n✗ validate-content: ОБНАРУЖЕНЫ ОШИБКИ в ${failedLessons} урок(ах).`);
    return 1;
  }
  console.log('\n✓ validate-content: все проверки пройдены.');
  return 0;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    console.error('✗ Непредвиденная ошибка validate-content:', error);
    process.exitCode = 1;
  });