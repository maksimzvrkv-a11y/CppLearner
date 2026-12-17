import { z } from 'zod';
import type { MemoryScenario, MemoryStep } from '../../electron/shared/domain';

export const memoryStateSchema = z.enum([
  'normal',
  'new',
  'changed',
  'freed',
  'leaked',
  'moved-from',
  'dangling'
]);

const addressSchema = z.string().regex(/^0x[0-9a-fA-F]+$/, 'Адрес должен быть шестнадцатеричным: 0x…');

export const memoryVariableSchema = z.object({
  name: z.string().min(1, 'Имя переменной не может быть пустым'),
  type: z.string().min(1).optional(),
  value: z.string(),
  address: addressSchema.optional(),
  pointsTo: z.string().min(1).optional(),
  state: memoryStateSchema.optional()
});

export const memoryStackFrameSchema = z.object({
  id: z.string().min(1, 'У фрейма должен быть id'),
  func: z.string().min(1, 'Укажите имя функции фрейма'),
  vars: z.array(memoryVariableSchema)
});

export const memoryHeapBlockSchema = z.object({
  id: z.string().min(1, 'У блока кучи должен быть id'),
  address: addressSchema,
  label: z.string().min(1, 'Укажите подпись блока кучи'),
  type: z.string().min(1).optional(),
  values: z.array(z.string()).optional(),
  state: memoryStateSchema.optional(),
  refCount: z.number().int().min(0).optional(),
  note: z.string().optional()
});

export const memoryStepSchema = z.object({
  line: z.number().int().positive(),
  title: z.string().min(3, 'Заголовок шага слишком короткий'),
  note: z.string().min(10, 'Пояснение к шагу слишком короткое'),
  stack: z.array(memoryStackFrameSchema),
  heap: z.array(memoryHeapBlockSchema)
});

export const memoryScenarioSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/, 'id сценария: только строчные латинские буквы, цифры и дефис'),
    title: z.string().min(3),
    description: z.string().min(10),
    code: z.string().min(10),
    expectedStdout: z.string().optional(),
    steps: z.array(memoryStepSchema).min(2, 'В сценарии должно быть минимум 2 шага')
  })
  .superRefine((scenario, ctx) => {
    for (const problem of validateScenarioStructure(scenario)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: problem, path: ['steps'] });
    }
  });

export const visualizerFileSchema = z.object({
  scenarios: z.array(memoryScenarioSchema).min(1)
});

const ADDRESS_RE = /^0x[0-9a-fA-F]+$/;
const STACK_TARGET_RE = /^stack:([A-Za-z0-9_-]+):([A-Za-z0-9_]+)$/;

/** Возвращает список проблем структуры шагов сценария (пустой — всё корректно). */
export function validateScenarioStructure(scenario: Pick<MemoryScenario, 'title' | 'code' | 'steps'>): string[] {
  const problems: string[] = [];
  const lineCount = scenario.code.replace(/\r\n?/g, '\n').split('\n').length;
  if (scenario.steps.length < 2) {
    problems.push(`сценарий «${scenario.title}»: нужно минимум 2 шага (сейчас ${scenario.steps.length})`);
  }

  scenario.steps.forEach((step, stepIndex) => {
    const where = `шаг ${stepIndex + 1}`;
    if (!Number.isInteger(step.line) || step.line < 1 || step.line > lineCount) {
      problems.push(`${where}: строка ${step.line} вне диапазона кода 1…${lineCount}`);
    }
    if (step.title.trim().length < 3) problems.push(`${where}: пустой заголовок`);
    if (step.note.trim().length < 10) problems.push(`${where}: слишком короткое пояснение`);

    const frameIds = new Set<string>();
    const stackTargets = new Set<string>();
    for (const frame of step.stack) {
      if (frameIds.has(frame.id)) problems.push(`${where}: дублирующийся id фрейма «${frame.id}»`);
      frameIds.add(frame.id);
      const varNames = new Set<string>();
      for (const variable of frame.vars) {
        const place = `${where}, фрейм ${frame.id}`;
        if (varNames.has(variable.name)) {
          problems.push(`${place}: дублирующееся имя переменной «${variable.name}»`);
        }
        varNames.add(variable.name);
        stackTargets.add(`stack:${frame.id}:${variable.name}`);
        if (variable.address !== undefined && !ADDRESS_RE.test(variable.address)) {
          problems.push(`${place}: некорректный адрес переменной «${variable.name}»: ${variable.address}`);
        }
        if (variable.state === 'dangling' && !variable.pointsTo) {
          problems.push(`${place}: висячий указатель «${variable.name}» должен иметь pointsTo на освобождённый блок`);
        }
      }
    }

    const heapById = new Map<string, MemoryStep['heap'][number]>();
    for (const block of step.heap) {
      if (heapById.has(block.id)) problems.push(`${where}: дублирующийся id блока кучи «${block.id}»`);
      heapById.set(block.id, block);
      if (!ADDRESS_RE.test(block.address)) {
        problems.push(`${where}: некорректный адрес блока «${block.id}»: ${block.address}`);
      }
      if (block.refCount !== undefined && (!Number.isInteger(block.refCount) || block.refCount < 0)) {
        problems.push(`${where}: refCount блока «${block.id}» должен быть неотрицательным целым`);
      }
    }

    for (const frame of step.stack) {
      for (const variable of frame.vars) {
        if (!variable.pointsTo) continue;
        const place = `${where}, переменная ${frame.id}.${variable.name}`;
        const stackMatch = STACK_TARGET_RE.exec(variable.pointsTo);
        if (stackMatch) {
          const targetKey = `stack:${stackMatch[1]}:${stackMatch[2]}`;
          if (!stackTargets.has(targetKey)) {
            problems.push(`${place}: ссылка на несуществующую переменную стека ${variable.pointsTo}`);
          }
          continue;
        }
        const target = heapById.get(variable.pointsTo);
        if (!target) {
          problems.push(`${place}: pointsTo="${variable.pointsTo}" не найден среди блоков кучи или переменных стека`);
          continue;
        }
        if (variable.state === 'dangling' && target.state !== 'freed') {
          problems.push(`${place}: состояние dangling требует, чтобы целевой блок «${target.id}» имел state="freed"`);
        }
      }
    }
  });

  return problems;
}

/** Есть ли в шаге висячий указатель (переменная dangling или указатель на освобождённый блок). */
export function stepHasDangling(step: MemoryStep): boolean {
  const freed = new Set(step.heap.filter((block) => block.state === 'freed').map((block) => block.id));
  return step.stack.some((frame) =>
    frame.vars.some(
      (variable) =>
        variable.state === 'dangling' ||
        (variable.pointsTo !== undefined && freed.has(variable.pointsTo) && variable.state !== 'moved-from')
    )
  );
}

export function stepHasLeak(step: MemoryStep): boolean {
  return step.heap.some((block) => block.state === 'leaked');
}
