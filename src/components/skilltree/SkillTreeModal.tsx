import React, { useMemo } from 'react';
import { Check, ChevronRight, Lock, Map, Star } from 'lucide-react';
import { useCourseStore } from '../../store/useCourseStore';
import { buildSkillTree, moduleDoneText, type SkillNodeState } from '../../lib/skillTree';
import { cn } from '../../lib/cn';
import { Modal } from '../ui/Modal';
import { ProgressBar } from '../ui/ProgressBar';

const NODE_STATE_STYLE: Record<string, { cls: string; icon: React.ReactNode }> = {
  done: {
    cls: 'border-success/50 bg-success/15 text-success',
    icon: <Check size={14} strokeWidth={3} />
  },
  open: {
    cls: 'border-accent/60 bg-accent/15 text-accent',
    icon: null
  },
  locked: {
    cls: 'border-border bg-surface-2/70 text-muted/50',
    icon: <Lock size={12} />
  }
};

export function SkillTreeModal({
  open,
  onOpenChange
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}): React.JSX.Element {
  const course = useCourseStore((s) => s.course);
  const progress = useCourseStore((s) => s.progress);
  const activeLessonId = useCourseStore((s) => s.activeLessonId);
  const selectLesson = useCourseStore((s) => s.selectLesson);

  const tree = useMemo(() => (course ? buildSkillTree(course, progress) : null), [course, progress]);

  if (!tree) {
    return (
      <Modal open={open} onOpenChange={onOpenChange} title="Дерево навыков" subtitle="Курс по модулям и урокам">
        <div className="p-4 text-center text-xs text-muted">Загрузка курса…</div>
      </Modal>
    );
  }

  const selectNode = (lessonId: string, state: SkillNodeState): void => {
    if (state !== 'locked') {
      selectLesson(lessonId);
      onOpenChange(false);
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Дерево навыков"
      subtitle="Все 5 модулей курса: уроки разблокируются последовательно — пройдите предыдущий, чтобы открыть следующий"
      className="w-[min(1080px,96vw)]"
    >
      <div className="space-y-4" data-testid="skill-tree-modal">
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface p-3">
          <Map size={16} className="text-accent" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between text-xs text-muted">
              <span>
                Прогресс курса: <span className="font-mono text-fg/80">{Math.round(tree.overall * 100)}%</span>
              </span>
              <span className="font-mono text-fg/80">
                {tree.modules.reduce((sum, m) => sum + m.doneCount, 0)}/
                {tree.modules.reduce((sum, m) => sum + m.totalCount, 0)} уроков
              </span>
            </div>
            <div className="mt-2">
              <ProgressBar value={Math.round(tree.overall * 100)} />
            </div>
          </div>
        </div>

        {tree.modules.map((module, moduleIndex) => (
          <section key={module.id} className="rounded-2xl border border-border bg-surface" data-testid={`skill-module-${module.id}`}>
            <header className="flex items-center gap-3 border-b border-border px-4 py-3">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-accent to-accent-2 font-mono text-[11px] font-bold text-slate-950">
                {moduleIndex + 1}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-fg">{module.title}</div>
                <div className="truncate text-[11px] text-muted">{module.description}</div>
              </div>
              <span className="shrink-0 font-mono text-[11px] text-muted" data-testid={`skill-module-progress-${module.id}`}>
                {moduleDoneText(module)}
              </span>
            </header>
            <ul className="space-y-2 px-4 py-3">
              {module.nodes.map((node, nodeIndex) => {
                const style = NODE_STATE_STYLE[node.state];
                const isCurrent = node.lessonId === activeLessonId;
                return (
                  <li key={node.lessonId} className="flex items-center gap-2.5">
                    {nodeIndex > 0 && (
                      <span className="w-4 shrink-0 border-t border-dashed border-border" aria-hidden />
                    )}
                    <button
                      type="button"
                      data-testid={`skill-node-${node.lessonId}`}
                      data-state={node.state}
                      data-current={isCurrent ? 'true' : 'false'}
                      disabled={node.state === 'locked'}
                      onClick={() => selectNode(node.lessonId, node.state)}
                      className={cn(
                        'group flex min-w-0 flex-1 items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors',
                        style.cls,
                        node.state === 'locked' ? 'cursor-not-allowed' : 'hover:brightness-110',
                        isCurrent && 'ring-2 ring-accent/50'
                      )}
                    >
                      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-current/30">
                        {style.icon ?? <span className="font-mono text-[10px]">{node.order}</span>}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-medium text-fg">{node.title}</span>
                        <span className="text-[10px] text-muted">{node.estMinutes} мин</span>
                      </span>
                      {node.state === 'done' && <Star size={13} className="shrink-0 text-success/70" aria-hidden />}
                      {node.state === 'open' && (
                        <ChevronRight size={14} className="shrink-0 text-muted transition-transform group-hover:translate-x-0.5" />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </Modal>
  );
}