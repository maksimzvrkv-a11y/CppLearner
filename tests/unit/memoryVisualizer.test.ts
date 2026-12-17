import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import type { MemoryScenario, MemoryStep } from '../../electron/shared/domain';
import {
  memoryScenarioSchema,
  stepHasDangling,
  stepHasLeak,
  validateScenarioStructure
} from '../../content/schema/visualizer';
import { loadCourse } from '../../content/schema/loader';
import { clampStepIndex, layoutMemoryStep, memoryStepFlags } from '../../src/lib/memoryLayout';

const contentDir = resolve(process.cwd(), 'content');

function minimalScenario(overrides: Partial<MemoryScenario> = {}): MemoryScenario {
  return {
    id: 'demo',
    title: 'Демо-сценарий',
    description: 'Короткое описание тестового сценария памяти.',
    code: 'int main()\n{\n    int x = 1;\n    return 0;\n}\n',
    steps: [
      {
        line: 3,
        title: 'Шаг первый',
        note: 'Переменная x создана на стеке.',
        stack: [{ id: 'main', func: 'main', vars: [{ name: 'x', type: 'int', value: '1', address: '0x7ffd00' }] }],
        heap: []
      },
      {
        line: 4,
        title: 'Шаг второй',
        note: 'Функция завершается, стек очищается.',
        stack: [],
        heap: []
      }
    ],
    ...overrides
  };
}

describe('validateScenarioStructure', () => {
  it('принимает корректный минимальный сценарий', () => {
    expect(validateScenarioStructure(minimalScenario())).toEqual([]);
  });

  it('находит строку вне диапазона кода, дубли id и висячую ссылку без freed-блока', () => {
    const broken: MemoryScenario = minimalScenario({
      steps: [
        {
          line: 99,
          title: 'Шаг',
          note: 'Слишком далеко от кода программы.',
          stack: [
            {
              id: 'main',
              func: 'main',
              vars: [
                { name: 'p', value: '0x1000', pointsTo: 'h-missing', state: 'dangling' },
                { name: 'p', value: 'dup' }
              ]
            },
            { id: 'main', func: 'main', vars: [] }
          ],
          heap: [
            { id: 'h-a', address: '0x1000', label: 'a', refCount: -1 },
            { id: 'h-a', address: 'not-hex', label: 'b' }
          ]
        },
        {
          line: 4,
          title: 'Шаг два',
          note: 'Второй шаг для минимума схемы.',
          stack: [],
          heap: []
        }
      ]
    });
    const problems = validateScenarioStructure(broken).join('\n');
    expect(problems).toContain('вне диапазона');
    expect(problems).toContain('дублирующийся id фрейма');
    expect(problems).toContain('дублирующееся имя переменной');
    expect(problems).toContain('не найден среди блоков кучи');
    expect(problems).toContain('дублирующийся id блока кучи');
    expect(problems).toContain('некорректный адрес блока');
    expect(problems).toContain('refCount');
  });

  it('требует, чтобы dangling-переменная ссылалась на блок со state="freed"', () => {
    const scenario = minimalScenario();
    scenario.steps[0].heap = [{ id: 'h-live', address: '0x1000', label: 'int', state: 'normal' }];
    scenario.steps[0].stack[0].vars = [
      { name: 'p', value: '0x1000', pointsTo: 'h-live', state: 'dangling' }
    ];
    const problems = validateScenarioStructure(scenario);
    expect(problems.some((p) => p.includes('state="freed"'))).toBe(true);
  });

  it('memoryScenarioSchema отклоняет сценарий с одним шагом и некорректным id', () => {
    const single = minimalScenario({ steps: [minimalScenario().steps[0]] });
    expect(memoryScenarioSchema.safeParse(single).success).toBe(false);
    const badId = minimalScenario({ id: 'Bad_ID' });
    expect(memoryScenarioSchema.safeParse(badId).success).toBe(false);
  });
});

describe('Реальные сценарии визуализатора из content/visualizer', () => {
  const course = loadCourse(contentDir);
  const byId = new Map(course.visualizer.map((scenario) => [scenario.id, scenario]));

  it('содержит все обязательные сценарии и валидные шаги', () => {
    for (const required of [
      'stack-frames',
      'dangling-pointer',
      'heap-leak',
      'vector-reallocation',
      'copy-vs-move',
      'shared-ptr-refcount'
    ]) {
      const scenario = byId.get(required);
      expect(scenario, required).toBeDefined();
      expect(validateScenarioStructure(scenario!)).toEqual([]);
      expect(scenario!.steps.length).toBeGreaterThanOrEqual(4);
    }
  });

  it('демонстрирует висячий указатель и утечку в отдельных шагах', () => {
    const dangling = byId.get('dangling-pointer')!;
    expect(dangling.steps.some((step) => stepHasDangling(step))).toBe(true);
    expect(memoryStepFlags(dangling.steps.find((step) => stepHasDangling(step))!).dangling).toBe(true);

    const leak = byId.get('heap-leak')!;
    expect(leak.steps.some((step) => stepHasLeak(step))).toBe(true);
    expect(memoryStepFlags(leak.steps.find((step) => stepHasLeak(step))!).leak).toBe(true);
  });
});

describe('layoutMemoryStep и флаги', () => {
  const course = loadCourse(contentDir);
  const scenario = (id: string): MemoryScenario => course.visualizer.find((s) => s.id === id)!;

  it('stack-frames: ссылка даёт стрелку kind=reference внутри стека', () => {
    const step = scenario('stack-frames').steps[1];
    const layout = layoutMemoryStep(step);
    const refArrow = layout.arrows.find((arrow) => arrow.fromKey === 'main.ref');
    expect(refArrow?.kind).toBe('reference');
    expect(refArrow?.state).toBe('normal');
    const valueCell = layout.frames[0].varCells.find((cell) => cell.key === 'main.value');
    expect(refArrow?.toX).toBe(valueCell?.rect.x);
  });

  it('строит фреймы, блоки кучи и стрелки для шага с dangling-указателем', () => {
    const vector = scenario('vector-reallocation');
    const step = vector.steps.find((item) => item.stack.some((frame) => frame.vars.some((v) => v.state === 'dangling')))!;
    const layout = layoutMemoryStep(step);
    const pointerArrow = layout.arrows.find((arrow) => arrow.fromKey === 'main.p');
    expect(pointerArrow).toBeDefined();
    expect(pointerArrow?.kind).toBe('pointer');
    expect(pointerArrow?.state).toBe('dangling');
    expect(pointerArrow?.path).toContain('M ');
    expect(layout.blocks.map((block) => block.block.id)).toContain('h-buf2');
    expect(layout.frames.every((frame) => frame.rect.x + frame.rect.width <= layout.stackPanel.x + layout.stackPanel.width)).toBe(true);
    const flags = memoryStepFlags(step);
    expect(flags.dangling).toBe(true);
    expect(flags.leak).toBe(false);
  });

  it('для heap-leak помечает блок state=leaked и выставляет флаг утечки', () => {
    const leak = scenario('heap-leak');
    const leakStep = leak.steps.find((step) => step.heap.some((block) => block.state === 'leaked'))!;
    const layout = layoutMemoryStep(leakStep);
    const leakedBlock = layout.blocks.find((block) => block.block.id === 'h-7');
    expect(leakedBlock?.block.state).toBe('leaked');
    expect(memoryStepFlags(leakStep).leak).toBe(true);
  });

  it('copy-vs-move: moved-from источник без стрелки, moved владеет буфером', () => {
    const move = scenario('copy-vs-move');
    const step = move.steps.find((item) => item.stack.some((frame) => frame.vars.some((v) => v.state === 'moved-from')))!;
    const layout = layoutMemoryStep(step);
    const movedArrow = layout.arrows.find((arrow) => arrow.fromKey === 'main.moved');
    expect(movedArrow?.state).toBe('normal');
    expect(layout.arrows.some((arrow) => arrow.fromKey === 'main.source')).toBe(false);
    expect(memoryStepFlags(step).movedFrom).toBe(true);
  });

  it('shared-ptr-refcount: обе стрелки ведут к блоку управления, refCount отображается', () => {
    const shared = scenario('shared-ptr-refcount');
    const step = shared.steps.find(
      (item) => item.heap.some((block) => block.refCount === 2) && item.stack.length === 2
    )!;
    const layout = layoutMemoryStep(step);
    const toControl = layout.arrows.filter((arrow) => arrow.toX === layout.blocks.find((b) => b.block.id === 'h-ctrl')!.rect.x);
    expect(toControl).toHaveLength(2);
    const control = layout.blocks.find((block) => block.block.id === 'h-ctrl');
    expect(control?.block.refCount).toBe(2);
  });

  it('clampStepIndex ограничивает индекс диапазоном шагов', () => {
    expect(clampStepIndex(-5, 4)).toBe(0);
    expect(clampStepIndex(10, 4)).toBe(3);
    expect(clampStepIndex(2.9, 4)).toBe(2);
    expect(clampStepIndex(Number.NaN, 4)).toBe(0);
    expect(clampStepIndex(0, 0)).toBe(0);
  });

  it('высота холста растёт вместе с числом блоков кучи', () => {
    const emptyStep: MemoryStep = { line: 1, title: 'Пусто', note: 'Пустое состояние схемы.', stack: [], heap: [] };
    const small = layoutMemoryStep(emptyStep);
    const shared = scenario('shared-ptr-refcount');
    const big = layoutMemoryStep(shared.steps[0]);
    expect(big.height).toBeGreaterThanOrEqual(small.height);
    expect(big.width).toBe(920);
  });
});
