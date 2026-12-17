import React, { useEffect, useId, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  TriangleAlert
} from 'lucide-react';
import type { MemoryHeapBlock, MemoryObjectState, MemoryScenario, MemoryVariable } from '@shared/domain';
import { useCourseStore } from '../../store/useCourseStore';
import { clampStepIndex, layoutMemoryStep, memoryStepFlags } from '../../lib/memoryLayout';
import { cn } from '../../lib/cn';

interface MemoryVisualizerProps {
  /** Сценарий для встроенного режима (блок visualizer в теории). Без него доступен выбор сценария. */
  scenarioId?: string;
  embedded?: boolean;
  className?: string;
}

const COLORS = {
  panel: '#0d1420',
  panelStroke: '#223148',
  frame: '#101a2b',
  frameStroke: '#2c3d56',
  cell: '#0b1322',
  text: '#e2e8f0',
  muted: '#8ea0b8',
  accent: '#58a6ff',
  accent2: '#7fe0ce',
  green: '#4ade80',
  red: '#f87171',
  amber: '#fbbf24'
};

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function cellStyle(state?: MemoryObjectState): { fill: string; stroke: string; dash?: string } {
  switch (state) {
    case 'dangling':
    case 'leaked':
      return { fill: '#3a151a', stroke: COLORS.red };
    case 'new':
      return { fill: '#102a22', stroke: COLORS.green };
    case 'changed':
      return { fill: '#13243d', stroke: COLORS.accent };
    case 'moved-from':
      return { fill: '#171f2e', stroke: '#64748b', dash: '4 3' };
    default:
      return { fill: COLORS.cell, stroke: '#243044' };
  }
}

function blockStyle(state?: MemoryObjectState): { fill: string; stroke: string; dash?: string } {
  switch (state) {
    case 'leaked':
      return { fill: '#3a151a', stroke: COLORS.red };
    case 'freed':
      return { fill: '#1c1216', stroke: '#b91c1c', dash: '5 4' };
    case 'new':
      return { fill: '#102a22', stroke: COLORS.green };
    case 'changed':
      return { fill: '#13243d', stroke: COLORS.accent };
    case 'moved-from':
      return { fill: '#171f2e', stroke: '#64748b', dash: '4 3' };
    default:
      return { fill: COLORS.cell, stroke: '#243044' };
  }
}

function arrowColor(kind: 'pointer' | 'reference', state: 'normal' | 'dangling' | 'moved' | 'freed'): string {
  if (state === 'dangling' || state === 'freed') return COLORS.red;
  if (state === 'moved') return '#94a3b8';
  if (kind === 'reference') return COLORS.accent2;
  return COLORS.accent;
}

const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

function VarCell({
  cell
}: {
  cell: { key: string; frameId: string; variable: MemoryVariable; rect: { x: number; y: number; width: number; height: number } };
}): React.JSX.Element {
  const { variable, rect, frameId } = cell;
  const state = variable.state ?? 'normal';
  const style = cellStyle(variable.state);
  const name = truncate(variable.name, 12);
  const value = truncate(variable.value, 18);
  return (
    <g
      data-testid={`memory-var-${frameId}-${variable.name}`}
      data-state={state}
      data-points-to={variable.pointsTo ?? ''}
    >
      <rect
        x={rect.x}
        y={rect.y}
        width={rect.width}
        height={rect.height}
        rx={5}
        fill={style.fill}
        stroke={style.stroke}
        strokeWidth={state === 'dangling' ? 1.6 : 1}
        strokeDasharray={style.dash}
      />
      <text x={rect.x + 8} y={rect.y + 15} fontSize={11} fontWeight={700} fill={COLORS.text} fontFamily={MONO}>
        {name}
      </text>
      <text
        x={rect.x + 112}
        y={rect.y + 15}
        fontSize={11}
        fill={state === 'dangling' ? COLORS.red : COLORS.accent2}
        fontFamily={MONO}
      >
        {value}
      </text>
      {variable.address && (
        <text
          x={rect.x + rect.width - 8}
          y={rect.y + 15}
          fontSize={9.5}
          fill={COLORS.muted}
          textAnchor="end"
          fontFamily={MONO}
        >
          {variable.address}
        </text>
      )}
    </g>
  );
}

function HeapBlock({ block, rect }: { block: MemoryHeapBlock; rect: { x: number; y: number; width: number; height: number } }): React.JSX.Element {
  const state = block.state ?? 'normal';
  const style = blockStyle(block.state);
  const values = block.values ?? [];
  const cellsWidth = rect.width - 16;
  const cellW = values.length > 0 ? Math.min(64, cellsWidth / values.length) : 0;
  let cursorY = rect.y + 26;
  const valuesY = cursorY;
  if (values.length > 0) cursorY += 26;
  const refY = cursorY;
  if (block.refCount !== undefined) cursorY += 20;
  return (
    <g data-testid={`memory-heap-${block.id}`} data-state={state} data-address={block.address}>
      <rect
        x={rect.x}
        y={rect.y}
        width={rect.width}
        height={rect.height}
        rx={9}
        fill={style.fill}
        stroke={style.stroke}
        strokeWidth={state === 'leaked' || state === 'freed' ? 1.7 : 1}
        strokeDasharray={style.dash}
      />
      <text x={rect.x + 10} y={rect.y + 14} fontSize={10.5} fontWeight={700} fill={COLORS.text} fontFamily={MONO}>
        {truncate(block.label, 42)}
      </text>
      <text x={rect.x + rect.width - 10} y={rect.y + 14} fontSize={9.5} fill={COLORS.muted} textAnchor="end" fontFamily={MONO}>
        {block.address}
      </text>
      {values.length > 0 && (
        <g>
          {values.map((value, index) => (
            <g key={index}>
              <rect
                x={rect.x + 8 + index * cellW + 1}
                y={valuesY}
                width={cellW - 2}
                height={20}
                rx={4}
                fill="#0a111d"
                stroke="#243044"
              />
              <text
                x={rect.x + 8 + index * cellW + cellW / 2}
                y={valuesY + 14}
                fontSize={10}
                fill={COLORS.text}
                textAnchor="middle"
                fontFamily={MONO}
              >
                {truncate(value, 6)}
              </text>
            </g>
          ))}
        </g>
      )}
      {block.refCount !== undefined && (
        <g data-testid={`memory-refcount-${block.id}`} data-refcount={block.refCount}>
          <rect
            x={rect.x + 8}
            y={refY}
            width={128}
            height={17}
            rx={8}
            fill={block.refCount === 0 ? '#3a151a' : '#13243d'}
            stroke={block.refCount === 0 ? COLORS.red : COLORS.accent}
          />
          <text x={rect.x + 16} y={refY + 12} fontSize={10} fill={COLORS.text} fontFamily={MONO}>
            use_count = {block.refCount}
          </text>
        </g>
      )}
      {block.note && (
        <text x={rect.x + 10} y={rect.y + rect.height - 7} fontSize={9.5} fill={COLORS.muted} fontFamily={MONO}>
          {truncate(block.note, 56)}
        </text>
      )}
    </g>
  );
}

/**
 * Интерактивный пошаговый SVG-визуализатор памяти C++.
 * Используется и в модальном окне (с выбором сценария), и встроенно в теории урока.
 */
export function MemoryVisualizer({ scenarioId, embedded = false, className }: MemoryVisualizerProps): React.JSX.Element {
  const course = useCourseStore((s) => s.course);
  const scenarios = useMemo<MemoryScenario[]>(() => course?.visualizer ?? [], [course]);
  const [selectedId, setSelectedId] = useState(scenarioId ?? '');
  const [stepIndex, setStepIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const markerPrefix = `mem${useId().replace(/[^a-zA-Z0-9]/g, '')}`;

  useEffect(() => {
    if (scenarios.length === 0) return;
    if (scenarioId && scenarios.some((s) => s.id === scenarioId)) {
      setSelectedId((current) => (current === scenarioId ? current : scenarioId));
      return;
    }
    setSelectedId((current) => (scenarios.some((s) => s.id === current) ? current : scenarios[0].id));
  }, [scenarioId, scenarios]);

  useEffect(() => {
    setStepIndex(0);
    setPlaying(false);
  }, [selectedId]);

  const scenario = scenarios.find((s) => s.id === selectedId) ?? scenarios[0];
  const steps = scenario?.steps ?? [];
  const safeIndex = clampStepIndex(stepIndex, steps.length);
  const step = steps[safeIndex];
  const layout = useMemo(() => (step ? layoutMemoryStep(step) : null), [step]);

  useEffect(() => {
    if (!playing || steps.length < 2) return;
    const timer = setInterval(() => {
      setStepIndex((prev) => (prev >= steps.length - 1 ? prev : prev + 1));
    }, 1200);
    return () => clearInterval(timer);
  }, [playing, steps.length]);

  useEffect(() => {
    if (playing && steps.length > 0 && stepIndex >= steps.length - 1) setPlaying(false);
  }, [playing, stepIndex, steps.length]);

  if (!scenario || !step || !layout) {
    return (
      <div data-testid="memory-visualizer-empty" className="rounded-2xl border border-border bg-surface p-5 text-sm text-muted">
        Сценарии визуализатора памяти ещё не загружены.
      </div>
    );
  }

  const flags = memoryStepFlags(step);
  const codeLines = scenario.code.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
  const isLast = safeIndex >= steps.length - 1;

  const togglePlay = (): void => {
    if (playing) {
      setPlaying(false);
      return;
    }
    if (isLast) setStepIndex(0);
    setPlaying(true);
  };

  const svg = (
    <div className="overflow-x-auto rounded-xl border border-border bg-[#0d1420]">
      <svg
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        className="block h-auto w-full min-w-[640px]"
        role="img"
        aria-label={`Схема памяти: ${step.title}`}
        data-testid="memory-svg"
        data-step={safeIndex + 1}
      >
        <defs>
          {(['normal', 'dangling', 'moved', 'reference'] as const).map((kind) => {
            const color =
              kind === 'dangling'
                ? COLORS.red
                : kind === 'moved'
                  ? '#94a3b8'
                  : kind === 'reference'
                    ? COLORS.accent2
                    : COLORS.accent;
            return (
              <marker
                key={kind}
                id={`${markerPrefix}-${kind}`}
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="7"
                markerHeight="7"
                orient="auto-start-reverse"
              >
                <path d="M 0 0 L 10 5 L 0 10 z" fill={color} />
              </marker>
            );
          })}
        </defs>

        <rect x={layout.stackPanel.x} y={layout.stackPanel.y} width={layout.stackPanel.width} height={layout.stackPanel.height} rx={14} fill={COLORS.panel} stroke={COLORS.panelStroke} />
        <rect x={layout.heapPanel.x} y={layout.heapPanel.y} width={layout.heapPanel.width} height={layout.heapPanel.height} rx={14} fill={COLORS.panel} stroke={COLORS.panelStroke} />
        <text x={layout.stackPanel.x + 14} y={layout.stackPanel.y + 25} fontSize={11} fontWeight={700} letterSpacing="0.08em" fill={COLORS.muted}>
          СТЕК (Stack)
        </text>
        <text x={layout.heapPanel.x + 14} y={layout.heapPanel.y + 25} fontSize={11} fontWeight={700} letterSpacing="0.08em" fill={COLORS.muted}>
          КУЧА (Heap)
        </text>

        {layout.frames.length === 0 && (
          <text x={layout.stackPanel.x + layout.stackPanel.width / 2} y={layout.stackPanel.y + 110} fontSize={11} fill={COLORS.muted} textAnchor="middle">
            (стек пуст)
          </text>
        )}
        {layout.blocks.length === 0 && (
          <text x={layout.heapPanel.x + layout.heapPanel.width / 2} y={layout.heapPanel.y + 110} fontSize={11} fill={COLORS.muted} textAnchor="middle">
            (куча пуста)
          </text>
        )}

        {layout.frames.map((frameLayout) => (
          <g key={frameLayout.frame.id} data-testid={`memory-frame-${frameLayout.frame.id}`}>
            <rect x={frameLayout.rect.x} y={frameLayout.rect.y} width={frameLayout.rect.width} height={frameLayout.rect.height} rx={10} fill={COLORS.frame} stroke={COLORS.frameStroke} />
            <text x={frameLayout.rect.x + 10} y={frameLayout.rect.y + 17} fontSize={11} fontWeight={700} fill={COLORS.accent} fontFamily={MONO}>
              {truncate(frameLayout.frame.func, 24)}()
            </text>
            {frameLayout.varCells.length === 0 && (
              <text x={frameLayout.rect.x + 10} y={frameLayout.rect.y + 42} fontSize={10} fill={COLORS.muted} fontFamily={MONO}>
                (нет локальных переменных)
              </text>
            )}
            {frameLayout.varCells.map((cell) => (
              <VarCell key={cell.key} cell={cell} />
            ))}
          </g>
        ))}

        {layout.blocks.map((blockLayout) => (
          <HeapBlock key={blockLayout.block.id} block={blockLayout.block} rect={blockLayout.rect} />
        ))}

        {layout.arrows.map((arrow) => (
          <path
            key={arrow.id}
            data-testid={`memory-arrow-${arrow.id.replace(/\./g, '-')}`}
            data-kind={arrow.kind}
            data-state={arrow.state}
            d={arrow.path}
            fill="none"
            stroke={arrowColor(arrow.kind, arrow.state)}
            strokeWidth={arrow.state === 'dangling' ? 2 : 1.6}
            strokeDasharray={arrow.kind === 'reference' || arrow.state === 'moved' ? '5 4' : undefined}
            markerEnd={`url(#${markerPrefix}-${arrow.state === 'dangling' ? 'dangling' : arrow.kind === 'reference' ? 'reference' : arrow.state === 'moved' ? 'moved' : 'normal'})`}
          />
        ))}
      </svg>
    </div>
  );

  const codePanel = (
    <div className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-[#101722]" data-testid="memory-code">
      <div className="flex items-center justify-between gap-2 border-b border-white/5 bg-white/[0.03] px-3 py-2 text-[11px] text-slate-300">
        <span className="font-medium">Код сценария</span>
        <span className="font-mono text-[10px] text-slate-500">C++23</span>
      </div>
      <div className="max-h-[420px] overflow-auto py-2 font-mono text-[12px] leading-5">
        {codeLines.map((line, index) => {
          const lineNo = index + 1;
          const active = lineNo === step.line;
          return (
            <div
              key={lineNo}
              data-testid={`memory-code-line-${lineNo}`}
              data-active={active ? 'true' : 'false'}
              className={cn(
                'flex gap-3 border-l-2 border-transparent px-2',
                active ? 'border-accent bg-accent/15 text-slate-100' : 'text-slate-300'
              )}
            >
              <span className={cn('w-6 shrink-0 select-none text-right text-[10px] leading-5', active ? 'text-accent' : 'text-slate-600')}>
                {lineNo}
              </span>
              <span className="whitespace-pre">{line.length > 0 ? line : ' '}</span>
            </div>
          );
        })}
      </div>
    </div>
  );

  const controls = (
    <div className="flex flex-wrap items-center gap-2" data-testid="memory-controls">
      <button
        type="button"
        data-testid="memory-step-reset"
        onClick={() => {
          setPlaying(false);
          setStepIndex(0);
        }}
        disabled={safeIndex === 0}
        title="В начало"
        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-surface-2 px-2.5 text-xs font-medium text-fg transition-colors hover:bg-surface-2/70 disabled:opacity-40"
      >
        <RotateCcw size={13} /> Сначала
      </button>
      <button
        type="button"
        data-testid="memory-step-prev"
        onClick={() => setStepIndex(clampStepIndex(safeIndex - 1, steps.length))}
        disabled={safeIndex === 0}
        title="Шаг назад"
        className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-surface-2 px-2.5 text-xs font-medium text-fg transition-colors hover:bg-surface-2/70 disabled:opacity-40"
      >
        <ChevronLeft size={14} /> Назад
      </button>
      <button
        type="button"
        data-testid="memory-step-toggle"
        data-playing={playing ? 'true' : 'false'}
        onClick={togglePlay}
        title={playing ? 'Пауза' : 'Автоплей'}
        aria-pressed={playing}
        className={cn(
          'inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors',
          playing
            ? 'border-warning/50 bg-warning/15 text-warning hover:bg-warning/20'
            : 'border-accent/50 bg-accent/15 text-accent hover:bg-accent/20'
        )}
      >
        {playing ? <Pause size={13} /> : <Play size={13} />}
        {playing ? 'Пауза' : 'Автоплей'}
      </button>
      <button
        type="button"
        data-testid="memory-step-next"
        onClick={() => setStepIndex(clampStepIndex(safeIndex + 1, steps.length))}
        disabled={isLast}
        title="Шаг вперёд"
        className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-surface-2 px-2.5 text-xs font-medium text-fg transition-colors hover:bg-surface-2/70 disabled:opacity-40"
      >
        Вперёд <ChevronRight size={14} />
      </button>
      <span
        data-testid="memory-step-counter"
        data-step={safeIndex + 1}
        data-total={steps.length}
        className="ml-auto font-mono text-[11px] text-muted"
      >
        Шаг {safeIndex + 1} из {steps.length}
      </span>
    </div>
  );

  return (
    <div
      data-testid="memory-visualizer"
      data-scenario={scenario.id}
      data-embedded={embedded ? 'true' : 'false'}
      className={cn('flex min-w-0 flex-col gap-3', className)}
    >
      {!embedded && (
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Сценарии визуализатора памяти">
          {scenarios.map((item) => {
            const active = item.id === scenario.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`memory-scenario-${item.id}`}
                onClick={() => setSelectedId(item.id)}
                className={cn(
                  'rounded-lg border px-2.5 py-1.5 text-left text-[11px] font-medium transition-colors',
                  active
                    ? 'border-accent/60 bg-accent/15 text-fg'
                    : 'border-border bg-surface-2/60 text-muted hover:border-accent/30 hover:text-fg'
                )}
              >
                {item.title}
              </button>
            );
          })}
        </div>
      )}

      <div>
        <div className="text-sm font-semibold text-fg">{scenario.title}</div>
        <p className="mt-0.5 text-xs leading-relaxed text-muted">{scenario.description}</p>
      </div>

      <div className={cn(embedded ? 'flex flex-col gap-4' : 'grid gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]')}>
        <div className="flex min-w-0 flex-col gap-2.5">
          {(flags.dangling || flags.leak || flags.freed || flags.movedFrom) && (
            <div className="flex flex-wrap gap-1.5">
              {flags.dangling && (
                <span
                  data-testid="memory-dangling-chip"
                  className="inline-flex items-center gap-1 rounded-full border border-danger/50 bg-danger/15 px-2 py-0.5 text-[11px] font-semibold text-danger"
                >
                  <ShieldAlert size={12} /> Висячий указатель (dangling)
                </span>
              )}
              {flags.leak && (
                <span
                  data-testid="memory-leak-chip"
                  className="inline-flex items-center gap-1 rounded-full border border-danger/50 bg-danger/15 px-2 py-0.5 text-[11px] font-semibold text-danger"
                >
                  <TriangleAlert size={12} /> Утечка памяти (leak)
                </span>
              )}
              {flags.freed && !flags.dangling && !flags.leak && (
                <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-muted">
                  Память освобождена
                </span>
              )}
              {flags.movedFrom && (
                <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-muted">
                  Источник в состоянии moved-from
                </span>
              )}
            </div>
          )}
          {svg}
          {controls}
          <div
            data-testid="memory-step-note"
            className="rounded-xl border border-border bg-surface p-3 text-xs leading-relaxed text-fg/85"
          >
            <div className="mb-0.5 font-semibold text-fg">{step.title}</div>
            <div>{step.note}</div>
          </div>
        </div>
        {codePanel}
      </div>
    </div>
  );
}
