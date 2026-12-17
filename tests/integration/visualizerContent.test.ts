import { beforeAll, describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { loadCourse } from '../../content/schema/loader';
import { validateScenarioStructure } from '../../content/schema/visualizer';
import { findCompiler } from '../../electron/toolchain/findCompiler';
import {
  compileAndRun,
  compileOnly,
  normalizeOutput,
  type SourceFile
} from '../../electron/toolchain/compilerRunner';
import type { CompilerInfo } from '../../electron/shared/domain';

const contentDir = resolve(process.cwd(), 'content');

describe('Контент визуализатора памяти: структура и компиляция сценариев', () => {
  const course = loadCourse(contentDir);
  let compiler: CompilerInfo | null = null;

  beforeAll(async () => {
    const found = await findCompiler();
    compiler = found.compiler;
  });

  it('все 6 сценариев структурно валидны, а блоки visualizer ссылаются на существующие сценарии', () => {
    expect(course.visualizer).toHaveLength(6);
    const scenarioIds = new Set(course.visualizer.map((scenario) => scenario.id));
    for (const scenario of course.visualizer) {
      expect(validateScenarioStructure(scenario), scenario.id).toEqual([]);
    }
    const visualizerBlocks = course.lessons.flatMap((lesson) =>
      lesson.theory
        .filter((block): block is Extract<(typeof lesson.theory)[number], { type: 'visualizer' }> => block.type === 'visualizer')
        .map((block) => ({ lessonId: lesson.id, scenarioId: block.scenarioId }))
    );
    expect(visualizerBlocks.length).toBeGreaterThanOrEqual(4);
    for (const block of visualizerBlocks) {
      expect(scenarioIds.has(block.scenarioId), `${block.lessonId} → ${block.scenarioId}`).toBe(true);
    }
  });

  it('код каждого сценария компилируется через g++ с -Werror, а expectedStdout совпадает с запуском', async () => {
    if (!compiler) return;
    const options = { compiler, werror: true } as const;
    for (const scenario of course.visualizer) {
      const files: SourceFile[] = [{ name: 'main.cpp', content: scenario.code }];
      if (scenario.expectedStdout === undefined) {
        const compiled = await compileOnly(files, options);
        expect(compiled.ok, `${scenario.id}: ${compiled.rawOutput.slice(0, 400)}`).toBe(true);
        continue;
      }
      const res = await compileAndRun(files, '', options, 5000);
      expect(res.compile?.ok, `${scenario.id}: ${res.compile?.rawOutput?.slice(0, 400) ?? res.error ?? ''}`).toBe(true);
      expect(res.run?.exitCode, scenario.id).toBe(0);
      expect(normalizeOutput(res.run?.stdout ?? ''), scenario.id).toBe(normalizeOutput(scenario.expectedStdout));
    }
  });

  it('модули 1–5 загружены с ожидаемым числом уроков и итоговыми проектами', () => {
    expect(course.modules.map((module) => module.meta.id)).toEqual(['m1', 'm2', 'm3', 'm4', 'm5']);
    const counts = Object.fromEntries(course.modules.map((module) => [module.meta.id, module.lessons.length]));
    expect(counts).toEqual({ m1: 20, m2: 12, m3: 10, m4: 12, m5: 10 });
    const m2Last = course.lessons.find((lesson) => lesson.id === 'm2-l12');
    const m3Last = course.lessons.find((lesson) => lesson.id === 'm3-l10');
    const m4Last = course.lessons.find((lesson) => lesson.id === 'm4-l12');
    const m5Last = course.lessons.find((lesson) => lesson.id === 'm5-l10');
    expect(m2Last?.tasks.some((task) => task.kind === 'code' && (task.files?.length ?? 0) >= 3)).toBe(true);
    expect(m3Last?.tasks.some((task) => task.kind === 'code' && (task.files?.length ?? 0) >= 3)).toBe(true);
    expect(m4Last?.tasks.some((task) => task.kind === 'code' && task.files?.some((f) => f.name === 'CMakeLists.txt'))).toBe(true);
    expect(m5Last?.tasks.some((task) => task.kind === 'code' && task.files?.some((f) => f.name === 'CMakeLists.txt'))).toBe(true);
    const readingTasks = course.lessons.flatMap((lesson) => lesson.tasks).filter((task) => task.kind === 'code-reading');
    expect(readingTasks.length).toBeGreaterThanOrEqual(10);
  });
});
