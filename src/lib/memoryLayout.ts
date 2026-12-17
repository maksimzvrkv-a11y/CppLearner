import type { MemoryHeapBlock, MemoryStackFrame, MemoryStep, MemoryVariable } from '@shared/domain';

export const MEMORY_CANVAS_WIDTH = 920;

const PANEL_TOP = 12;
const CONTENT_TOP = 48;
const STACK_PANEL_X = 16;
const STACK_PANEL_W = 430;
const STACK_X = 84;
const STACK_W = 350;
const HEAP_PANEL_X = 464;
const HEAP_PANEL_W = 440;
const HEAP_X = 480;
const HEAP_W = 408;

const FRAME_HEADER = 26;
const VAR_ROW = 24;
const VAR_HEIGHT = 22;
const FRAME_GAP = 12;
const BLOCK_GAP = 12;

export interface MemoryRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type MemoryArrowState = 'normal' | 'dangling' | 'moved' | 'freed';
export type MemoryArrowKind = 'pointer' | 'reference';

export interface MemoryArrowLayout {
  id: string;
  fromKey: string;
  kind: MemoryArrowKind;
  state: MemoryArrowState;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  path: string;
}

export interface MemoryVarCellLayout {
  key: string;
  frameId: string;
  variable: MemoryVariable;
  rect: MemoryRect;
}

export interface MemoryFrameLayout {
  frame: MemoryStackFrame;
  rect: MemoryRect;
  varCells: MemoryVarCellLayout[];
}

export interface MemoryBlockLayout {
  block: MemoryHeapBlock;
  rect: MemoryRect;
}

export interface MemoryLayoutResult {
  width: number;
  height: number;
  stackPanel: MemoryRect;
  heapPanel: MemoryRect;
  frames: MemoryFrameLayout[];
  blocks: MemoryBlockLayout[];
  arrows: MemoryArrowLayout[];
}

export interface MemoryStepFlags {
  dangling: boolean;
  leak: boolean;
  freed: boolean;
  movedFrom: boolean;
}

const STACK_TARGET_RE = /^stack:([A-Za-z0-9_-]+):([A-Za-z0-9_]+)$/;

function heapBlockHeight(block: MemoryHeapBlock): number {
  let height = 28;
  if (block.values && block.values.length > 0) height += 26;
  if (block.refCount !== undefined) height += 20;
  if (block.note) height += 16;
  return Math.max(50, height);
}

/**
 * Раскладывает шаг визуализатора в координаты SVG: фреймы стека слева,
 * блоки кучи справа, стрелки указателей и ссылок между ними.
 */
export function layoutMemoryStep(step: MemoryStep): MemoryLayoutResult {
  const frames: MemoryFrameLayout[] = [];
  let stackCursor = CONTENT_TOP;
  for (const frame of step.stack) {
    const rows = Math.max(1, frame.vars.length);
    const frameHeight = FRAME_HEADER + rows * VAR_ROW + 8;
    const rect: MemoryRect = { x: STACK_X, y: stackCursor, width: STACK_W, height: frameHeight };
    const varCells: MemoryVarCellLayout[] = frame.vars.map((variable, index) => ({
      key: `${frame.id}.${variable.name}`,
      frameId: frame.id,
      variable,
      rect: {
        x: STACK_X + 6,
        y: stackCursor + FRAME_HEADER + 4 + index * VAR_ROW,
        width: STACK_W - 12,
        height: VAR_HEIGHT
      }
    }));
    frames.push({ frame, rect, varCells });
    stackCursor += frameHeight + FRAME_GAP;
  }

  const blocks: MemoryBlockLayout[] = [];
  let heapCursor = CONTENT_TOP;
  for (const block of step.heap) {
    const height = heapBlockHeight(block);
    blocks.push({ block, rect: { x: HEAP_X, y: heapCursor, width: HEAP_W, height } });
    heapCursor += height + BLOCK_GAP;
  }

  const contentBottom = Math.max(stackCursor - FRAME_GAP, heapCursor - BLOCK_GAP, 240) + 14;
  const height = Math.max(260, contentBottom + 38);
  const panelHeight = height - PANEL_TOP - 12;

  const blockById = new Map(blocks.map((item) => [item.block.id, item]));
  const cellByKey = new Map<string, MemoryVarCellLayout>();
  for (const frame of frames) {
    for (const cell of frame.varCells) cellByKey.set(cell.key, cell);
  }

  const arrows: MemoryArrowLayout[] = [];
  for (const frame of frames) {
    for (const cell of frame.varCells) {
      const target = cell.variable.pointsTo;
      if (!target) continue;
      const stackMatch = STACK_TARGET_RE.exec(target);
      if (stackMatch) {
        const targetCell = cellByKey.get(`${stackMatch[1]}.${stackMatch[2]}`);
        if (!targetCell) continue;
        const fromX = cell.rect.x;
        const fromY = cell.rect.y + cell.rect.height / 2;
        const toX = targetCell.rect.x;
        const toY = targetCell.rect.y + targetCell.rect.height / 2;
        arrows.push({
          id: cell.key,
          fromKey: cell.key,
          kind: 'reference',
          state: 'normal',
          fromX,
          fromY,
          toX,
          toY,
          path: `M ${fromX} ${fromY} C ${fromX - 38} ${fromY}, ${toX - 38} ${toY}, ${toX} ${toY}`
        });
        continue;
      }
      const targetBlock = blockById.get(target);
      if (!targetBlock) continue;
      const fromX = cell.rect.x + cell.rect.width;
      const fromY = cell.rect.y + cell.rect.height / 2;
      const toX = targetBlock.rect.x;
      const toY = targetBlock.rect.y + targetBlock.rect.height / 2;
      let state: MemoryArrowState = 'normal';
      if (cell.variable.state === 'dangling' || targetBlock.block.state === 'freed') state = 'dangling';
      else if (cell.variable.state === 'moved-from' || targetBlock.block.state === 'moved-from') state = 'moved';
      arrows.push({
        id: cell.key,
        fromKey: cell.key,
        kind: 'pointer',
        state,
        fromX,
        fromY,
        toX,
        toY,
        path: `M ${fromX} ${fromY} C ${fromX + 42} ${fromY}, ${toX - 42} ${toY}, ${toX} ${toY}`
      });
    }
  }

  return {
    width: MEMORY_CANVAS_WIDTH,
    height,
    stackPanel: { x: STACK_PANEL_X, y: PANEL_TOP, width: STACK_PANEL_W, height: panelHeight },
    heapPanel: { x: HEAP_PANEL_X, y: PANEL_TOP, width: HEAP_PANEL_W, height: panelHeight },
    frames,
    blocks,
    arrows
  };
}

/** Флаги шага для подсветки проблем: висячий указатель, утечка, освобождённая память, moved-from. */
export function memoryStepFlags(step: MemoryStep): MemoryStepFlags {
  const freed = new Set(step.heap.filter((block) => block.state === 'freed').map((block) => block.id));
  let dangling = false;
  let movedFrom = false;
  for (const frame of step.stack) {
    for (const variable of frame.vars) {
      if (variable.state === 'dangling') dangling = true;
      if (variable.state === 'moved-from') movedFrom = true;
      if (
        variable.pointsTo !== undefined &&
        freed.has(variable.pointsTo) &&
        variable.state !== 'moved-from'
      ) {
        dangling = true;
      }
    }
  }
  return {
    dangling,
    leak: step.heap.some((block) => block.state === 'leaked'),
    freed: freed.size > 0,
    movedFrom
  };
}

export function clampStepIndex(index: number, stepCount: number): number {
  if (stepCount <= 0) return 0;
  if (!Number.isFinite(index)) return 0;
  return Math.min(Math.max(0, Math.trunc(index)), stepCount - 1);
}
