import React, { useEffect, useState } from 'react';
import { BarChart3, Bookmark, FileText, Flame, Layers, RotateCw, ShieldCheck, Sparkles, type LucideIcon } from 'lucide-react';
import type { StudySummary } from '@shared/domain';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { ProgressBar } from '../ui/ProgressBar';

interface StudySummaryModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenBackup: () => void;
}

export function StudySummaryModal({ open, onOpenChange, onOpenBackup }: StudySummaryModalProps): React.JSX.Element {
  const [summary, setSummary] = useState<StudySummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    void window.api.study
      .summary()
      .then((res) => {
        if (!cancelled) setSummary(res);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const percent =
    summary && summary.totalLessons > 0 ? Math.round((summary.completedLessons / summary.totalLessons) * 100) : 0;

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Сводка обучения"
      subtitle="Локальная статистика по прогрессу, серии дней и карточкам повторения"
      className="w-[min(640px,94vw)]"
    >
      <div className="space-y-4" data-testid="study-summary">
        {loading && !summary && <div className="text-xs text-muted">Считаем статистику…</div>}
        {error && <div className="text-xs text-danger">{error}</div>}

        {summary && (
          <>
            <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4" data-testid="study-summary-cards">
              <StatCard
                icon={Flame}
                label="Серия дней"
                value={`${summary.streak}`}
                hint={`активных дней: ${summary.activeDays}`}
                testId="summary-streak"
                accent="text-warning"
              />
              <StatCard
                icon={BarChart3}
                label="Уроков пройдено"
                value={`${summary.completedLessons}/${summary.totalLessons}`}
                hint={percent > 0 ? `${percent}% курса` : 'начните первый урок'}
                testId="summary-lessons"
              />
              <StatCard
                icon={RotateCw}
                label="Карточек к повторению"
                value={`${summary.dueCards}`}
                hint={`всего в колоде: ${summary.totalCards}`}
                testId="summary-due"
              />
              <StatCard
                icon={Sparkles}
                label="Сниппетов и закладок"
                value={`${summary.snippetsCount + summary.bookmarksCount}`}
                hint={`сниппетов: ${summary.snippetsCount} · закладок: ${summary.bookmarksCount}`}
                testId="summary-extras"
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between text-[11px] uppercase tracking-wider text-muted">
                <span>Прогресс по модулям</span>
                <span className="font-mono text-fg/80">
                  задач: {summary.passedTasks}/{summary.totalTasks}
                </span>
              </div>
              <ProgressBar value={percent} />
              <div className="mt-3 space-y-2" data-testid="summary-modules">
                {summary.modules.map((module) => {
                  const pct = module.totalLessons > 0 ? Math.round((module.completedLessons / module.totalLessons) * 100) : 0;
                  return (
                    <div key={module.id} className="rounded-xl border border-border bg-surface p-2.5" data-testid={`summary-module-${module.id}`}>
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="min-w-0 truncate font-medium text-fg">{module.title}</span>
                        <span className="shrink-0 font-mono text-[11px] text-muted">
                          {module.completedLessons}/{module.totalLessons} · {module.passedTasks}/{module.totalTasks}
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
                        <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface p-3 text-xs text-muted" data-testid="summary-notes-count">
              <FileText size={14} className="text-accent" />
              Заметок к урокам: <span className="font-mono text-fg/80">{summary.notesCount}</span>
              <span className="mx-1 opacity-40">·</span>
              <Bookmark size={14} className="text-accent" />
              Закладок: <span className="font-mono text-fg/80">{summary.bookmarksCount}</span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent/30 bg-accent/5 p-3">
              <div className="flex items-center gap-2 text-xs text-muted">
                <ShieldCheck size={15} className="text-accent" />
                Данные хранятся локально. Регулярно делайте бэкап.
              </div>
              <Button variant="secondary" size="sm" data-testid="summary-open-backup" onClick={onOpenBackup}>
                <Layers size={14} /> Бэкап и перенос
              </Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
  hint,
  testId,
  accent
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  hint: string;
  testId: string;
  accent?: string;
}): React.JSX.Element {
  return (
    <div className="rounded-xl border border-border bg-surface p-3" data-testid={testId}>
      <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-muted">
        <Icon size={13} className={accent ?? 'text-accent'} />
        {label}
      </div>
      <div className="mt-1.5 font-mono text-xl font-semibold text-fg">{value}</div>
      <div className="mt-0.5 text-[10px] text-muted">{hint}</div>
    </div>
  );
}
