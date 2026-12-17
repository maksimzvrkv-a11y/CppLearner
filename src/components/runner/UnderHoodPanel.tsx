import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Braces,
  ChevronDown,
  ChevronUp,
  Copy,
  FileCode2,
  RefreshCw,
  TerminalSquare
} from 'lucide-react';
import type { TaskPublic } from '@shared/domain';
import { useToolsStore } from '../../store/useToolsStore';
import { useCourseStore } from '../../store/useCourseStore';
import { useRunnerStore } from '../../store/useRunnerStore';
import { cn } from '../../lib/cn';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

interface UnderHoodPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  task: TaskPublic | null;
  /** Исходники для синтетической задачи песочницы (если заданы, берутся оттуда). */
  filesOverride?: { name: string; content: string }[];
}

export function UnderHoodPanel({ open, onOpenChange, task, filesOverride }: UnderHoodPanelProps): React.JSX.Element {
  const assembling = useToolsStore((s) => s.assembling);
  const assembly = useToolsStore((s) => s.assembly);
  const assemblyTaskId = useToolsStore((s) => s.assemblyTaskId);
  const asmDialect = useToolsStore((s) => s.asmDialect);
  const asmPreprocessed = useToolsStore((s) => s.asmPreprocessed);
  const runAssembly = useToolsStore((s) => s.runAssembly);
  const setAsmDialect = useToolsStore((s) => s.setAsmDialect);
  const setAsmPreprocessed = useToolsStore((s) => s.setAsmPreprocessed);

  const sources = useRunnerStore((s) => s.sources);
  const showToast = useCourseStore((s) => s.showToast);

  const [showMappings, setShowMappings] = useState(true);
  const [copied, setCopied] = useState(false);

  // При первом открытии — строим ассемблер текущей задачи.
  useEffect(() => {
    if (!open || !task) return;
    if (assemblyTaskId === task.id && assembly) return;
    void runAssembly(task, asmDialect, asmPreprocessed, filesOverride);
  }, [open, task?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const sourceLines = useMemo(() => {
    if (!task || task.kind === 'code-reading') return [];
    const mainFile = task.files[0]?.name ?? 'main.cpp';
    const code =
      filesOverride?.find((file) => file.name === mainFile)?.content ??
      (sources[task.id] ?? {})[mainFile] ??
      task.files[0]?.starter ??
      '';
    return code.split(/\r?\n/);
  }, [task, sources, filesOverride]);

  const mappingByAsmLine = useMemo(() => {
    const map = new Map<number, number>();
    for (const m of assembly?.mappings ?? []) map.set(m.asmLine, m.sourceLine);
    return map;
  }, [assembly]);

  const handleCopy = async (): Promise<void> => {
    if (!assembly) return;
    try {
      await navigator.clipboard.writeText(assembly.asm);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      showToast('Не удалось скопировать вывод', 'error');
    }
  };

  const taskIsCpp = task && task.kind !== 'code-reading' && task.files.length > 0;

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Под капотом — ассемблер"
      subtitle="Реальный вывод g++ -S: сопоставьте инструкции с исходником, посмотрите демангированные имена и раскрытие макросов"
      className="w-[min(1180px,96vw)]"
    >
      <div className="space-y-3" data-testid="under-hood-panel">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            data-testid="asm-refresh"
            loading={assembling}
            disabled={!taskIsCpp}
            onClick={() => {
              if (task) void runAssembly(task, asmDialect, asmPreprocessed);
            }}
          >
            {!assembling && <RefreshCw size={13} />} Собрать заново
          </Button>
          <div className="flex items-center gap-1 rounded-xl border border-border bg-surface p-1 text-xs" role="group" aria-label="Диалект ассемблера">
            {(['att', 'intel'] as const).map((dialect) => (
              <button
                key={dialect}
                type="button"
                data-testid={`asm-dialect-${dialect}`}
                onClick={() => setAsmDialect(dialect)}
                className={cn(
                  'rounded-lg px-2.5 py-1 font-medium transition-colors',
                  asmDialect === dialect ? 'bg-surface-2 text-fg' : 'text-muted hover:text-fg'
                )}
              >
                {dialect === 'att' ? 'AT&T' : 'Intel'}
              </button>
            ))}
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={asmPreprocessed}
            aria-label="Показать раскрытие макросов"
            data-testid="asm-preprocessed-toggle"
            onClick={() => setAsmPreprocessed(!asmPreprocessed)}
            className={cn(
              'flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors',
              asmPreprocessed ? 'border-accent/50 bg-accent/10 text-fg' : 'border-border bg-surface text-muted'
            )}
          >
            <Braces size={13} /> Препроцессор (раскрытие макросов)
          </button>
          <button
            type="button"
            onClick={() => setShowMappings((value) => !value)}
            className={cn(
              'flex items-center gap-1.5 rounded-xl border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-muted transition-colors hover:text-fg'
            )}
            data-testid="asm-mappings-toggle"
          >
            {showMappings ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
            Привязка к строкам C++ ({assembly?.mappings.length ?? 0})
          </button>
          {assembly?.ok && (
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="flex items-center gap-1.5 rounded-xl border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-muted transition-colors hover:text-fg"
              data-testid="asm-copy"
            >
              <Copy size={13} /> {copied ? 'Скопировано' : 'Копировать'}
            </button>
          )}
          <span className="ml-auto font-mono text-[11px] text-muted">
            {assembly ? `${assembly.compiler} · ${formatAsmTime(assembly.durationMs)}` : ''}
          </span>
        </div>

        {!taskIsCpp && (
          <div className="rounded-xl border border-border bg-surface p-3 text-xs text-muted">
            Для этой задачи ассемблер недоступен.
          </div>
        )}

        {taskIsCpp && !assembly && !assembling && (
          <div className="flex h-40 items-center justify-center text-xs text-muted">Собираем ассемблер…</div>
        )}

        {taskIsCpp && assembly && !assembly.ok && (
          <div className="rounded-xl border border-danger/40 bg-danger/10 p-3 text-xs text-danger" data-testid="asm-error">
            <AlertTriangle size={13} className="mr-1.5 inline" />
            {assembly.error ?? 'Не удалось получить ассемблер'}
            {assembly.asm.trim().length > 0 && (
              <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap font-mono text-[11px]">{assembly.asm}</pre>
            )}
          </div>
        )}

        {assembly && assembly.ok && asmPreprocessed && assembly.preprocessed.length > 0 && (
          <details className="rounded-xl border border-border bg-surface" data-testid="asm-preprocessed">
            <summary className="cursor-pointer select-none px-3 py-2 text-xs font-medium text-muted hover:text-fg">
              Раскрытие макросов и заголовков (g++ -E) — {assembly.preprocessed.split(/\r?\n/).length} строк
            </summary>
            <pre className="selectable max-h-64 overflow-auto whitespace-pre-wrap px-3 pb-3 font-mono text-[11px] text-fg/75">
              {assembly.preprocessed}
            </pre>
          </details>
        )}

        {assembly && assembly.ok && (
          <div className="grid min-h-0 gap-3 lg:grid-cols-[minmax(240px,360px)_1fr]">
            <div className="overflow-hidden rounded-xl border border-border bg-surface" data-testid="asm-source-pane">
              <div className="flex items-center gap-1.5 border-b border-border px-3 py-2 text-[11px] font-medium uppercase tracking-wider text-muted">
                <FileCode2 size={12} /> Исходник
              </div>
              <div className="max-h-[480px] overflow-auto px-2 py-2 font-mono text-[11px] leading-relaxed">
                {sourceLines.map((line, index) => {
                  const used = [...mappingByAsmLine.values()].includes(index + 1);
                  return (
                    <div
                      key={index}
                      data-testid="asm-source-line"
                      data-line={index + 1}
                      data-used={used ? 'true' : 'false'}
                      className={cn('flex gap-2 rounded px-1.5', used && 'bg-accent/10')}
                    >
                      <span className="w-7 shrink-0 select-none text-right text-muted/50">{index + 1}</span>
                      <span className="whitespace-pre-wrap text-fg/80">{line.length > 0 ? line : ' '}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-border bg-surface" data-testid="asm-output-pane">
              <div className="flex items-center gap-1.5 border-b border-border px-3 py-2 text-[11px] font-medium uppercase tracking-wider text-muted">
                <TerminalSquare size={12} /> Ассемблер (g++ -S)
              </div>
              <div className="max-h-[520px] overflow-auto px-2 py-2 font-mono text-[11px] leading-relaxed">
                {assembly.asmLines.map((line, index) => {
                  const mapped = mappingByAsmLine.get(index);
                  const instruction = /^\s*[a-zA-Z.][a-zA-Z0-9]*\s/m.test(line) && !line.trim().startsWith('.');
                  return (
                    <div
                      key={index}
                      data-testid="asm-line"
                      data-line-index={index}
                      data-mapped={mapped !== undefined ? 'true' : 'false'}
                      className={cn('flex gap-2 rounded px-1.5', mapped !== undefined && 'bg-accent/10')}
                    >
                      <span className="w-7 shrink-0 select-none text-right text-muted/50">{index + 1}</span>
                      <span className="w-9 shrink-0 select-none font-mono text-[10px] text-accent">
                        {mapped !== undefined ? `L${mapped}` : ''}
                      </span>
                      <span
                        className={cn(
                          'whitespace-pre-wrap',
                          instruction ? 'text-fg/85' : line.trim().startsWith('.') ? 'text-blue-300/70' : 'text-muted/60'
                        )}
                      >
                        {line.length > 0 ? line : ' '}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {assembly && assembly.ok && assembly.demangled && assembly.demangled !== assembly.asm && (
          <details className="rounded-xl border border-border bg-surface" data-testid="asm-demangled">
            <summary className="cursor-pointer select-none px-3 py-2 text-xs font-medium text-muted hover:text-fg">
              Демангированные имена шаблонов (c++filt)
            </summary>
            <pre className="selectable max-h-48 overflow-auto whitespace-pre-wrap px-3 pb-3 font-mono text-[11px] text-fg/75">
              {assembly.demangled}
            </pre>
          </details>
        )}
      </div>
    </Modal>
  );
}

function formatAsmTime(ms: number): string {
  if (ms < 1000) return `${ms} мс`;
  return `${(ms / 1000).toFixed(1)} с`;
}