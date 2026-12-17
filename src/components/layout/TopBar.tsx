import React from 'react';
import { motion } from 'framer-motion';
import {
  BarChart3,
  BookMarked,
  BookOpen,
  Cpu,
  FlaskConical,
  Map,
  Moon,
  Settings,
  SquareTerminal,
  Sun
} from 'lucide-react';
import { useCourseStore } from '../../store/useCourseStore';
import { useCompanionStore } from '../../store/useCompanionStore';
import { useToolsStore } from '../../store/useToolsStore';
import { cn } from '../../lib/cn';
import { springSnappy } from '../../animations/variants';

interface TopBarProps {
  onOpenSettings: () => void;
  onOpenVisualizer: () => void;
  onOpenSummary: () => void;
  resolvedTheme: import('@shared/domain').ResolvedTheme;
}

const TABS = [
  { id: 'theory', label: 'Теория', icon: BookOpen },
  { id: 'practice', label: 'Практика', icon: SquareTerminal }
] as const;

export function TopBar({ onOpenSettings, onOpenVisualizer, onOpenSummary, resolvedTheme }: TopBarProps): React.JSX.Element {
  const course = useCourseStore((s) => s.course);
  const activeLessonId = useCourseStore((s) => s.activeLessonId);
  const activeTab = useCourseStore((s) => s.activeTab);
  const scratchOpen = useCourseStore((s) => s.scratchpadOpen);
  const setTab = useCourseStore((s) => s.setTab);
  const setScratchpadOpen = useCourseStore((s) => s.setScratchpadOpen);
  const toolchain = useCourseStore((s) => s.toolchain);
  const setTheme = useCourseStore((s) => s.setTheme);
  const openDeck = useCompanionStore((s) => s.openDeck);
  const deckStats = useCompanionStore((s) => s.deck?.stats);
  const openModal = useToolsStore((s) => s.openModal);

  const lesson = activeLessonId && course ? course.lessons[activeLessonId] : null;

  return (
    <header className="flex h-16 shrink-0 items-center gap-3 border-b border-border bg-surface/80 px-5 backdrop-blur">
      <div className="min-w-0 flex-1">
        {scratchOpen ? (
          <>
            <div className="truncate text-sm font-semibold text-fg" data-testid="current-lesson-title">
              Песочница
            </div>
            <div className="text-[11px] text-muted">Свободная среда экспериментов · C++20/23</div>
          </>
        ) : lesson ? (
          <>
            <div className="truncate text-sm font-semibold text-fg" data-testid="current-lesson-title">
              {lesson.title}
            </div>
            <div className="text-[11px] text-muted">
              Урок {lesson.order} · {lesson.estMinutes} мин
            </div>
          </>
        ) : (
          <div className="text-sm text-muted">Загрузка урока…</div>
        )}
      </div>

      <div
        className="relative flex items-center gap-1 rounded-xl border border-border bg-surface-2/70 p-1"
        role="tablist"
        aria-label="Разделы урока"
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = !scratchOpen && activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`tab-${tab.id}`}
              onClick={() => {
                if (scratchOpen) setScratchpadOpen(false);
                setTab(tab.id);
              }}
              className={cn(
                'relative rounded-lg px-4 py-1.5 text-sm font-medium transition-colors',
                active ? 'text-fg' : 'text-muted hover:text-fg'
              )}
            >
              {active && (
                <motion.span
                  layoutId="topbar-tab-indicator"
                  className="absolute inset-0 rounded-lg bg-surface shadow-sm ring-1 ring-border"
                  transition={springSnappy}
                />
              )}
              <span className="relative z-10 flex items-center gap-1.5">
                <Icon size={15} />
                {tab.label}
              </span>
            </button>
          );
        })}
        <button
          type="button"
          role="tab"
          aria-selected={scratchOpen}
          data-testid="tab-scratchpad"
          onClick={() => setScratchpadOpen(true)}
          title="Песочница: свободные эксперименты с C++ без привязки к урокам"
          className={cn(
            'relative rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
            scratchOpen ? 'text-fg' : 'text-muted hover:text-fg'
          )}
        >
          {scratchOpen && (
            <motion.span
              layoutId="topbar-tab-indicator"
              className="absolute inset-0 rounded-lg bg-surface shadow-sm ring-1 ring-border"
              transition={springSnappy}
            />
          )}
          <span className="relative z-10 flex items-center gap-1.5">
            <FlaskConical size={15} />
            Песочница
          </span>
        </button>
      </div>

      <button
        type="button"
        data-testid="open-summary"
        onClick={onOpenSummary}
        title="Сводка обучения: серия дней, прогресс по модулям, повторения"
        aria-label="Сводка обучения"
        className="grid h-9 w-9 place-items-center rounded-xl border border-border bg-surface-2/70 text-muted transition-colors hover:text-fg"
      >
        <BarChart3 size={17} />
      </button>

      <button
        type="button"
        data-testid="toolchain-chip"
        onClick={onOpenSettings}
        title="Настройки компилятора"
        className={cn(
          'flex h-9 items-center gap-2 rounded-xl border px-3 text-xs font-medium transition-colors',
          toolchain?.compiler
            ? 'border-success/30 bg-success/10 text-success hover:bg-success/15'
            : toolchain
              ? 'border-danger/40 bg-danger/10 text-danger hover:bg-danger/15'
              : 'border-border bg-surface-2 text-muted'
        )}
      >
        <span
          className={cn(
            'h-2 w-2 rounded-full',
            toolchain?.compiler ? 'bg-success' : toolchain ? 'animate-pulse-soft bg-danger' : 'animate-pulse-soft bg-muted'
          )}
        />
        <span data-testid="toolchain-label">
          {toolchain
            ? toolchain.compiler
              ? `${toolchain.compiler.kind} ${toolchain.compiler.version}`
              : 'Компилятор не найден'
            : 'Проверка компилятора…'}
        </span>
      </button>

      <button
        type="button"
        data-testid="open-skill-tree"
        onClick={() => openModal('skilltree')}
        title="Дерево навыков: карта модулей и уроков с прогрессом"
        aria-label="Дерево навыков"
        className="grid h-9 w-9 place-items-center rounded-xl border border-border bg-surface-2/70 text-muted transition-colors hover:text-fg"
      >
        <Map size={17} />
      </button>

      <button
        type="button"
        data-testid="open-visualizer"
        onClick={onOpenVisualizer}
        title="Визуализатор памяти C++"
        aria-label="Визуализатор памяти C++"
        className="grid h-9 w-9 place-items-center rounded-xl border border-border bg-surface-2/70 text-muted transition-colors hover:text-fg"
      >
        <Cpu size={17} />
      </button>

      <button
        type="button"
        data-testid="open-deck"
        onClick={() => void openDeck()}
        title="Словарь и колода повторения (SRS)"
        aria-label="Словарь и колода повторения"
        className="relative grid h-9 w-9 place-items-center rounded-xl border border-border bg-surface-2/70 text-muted transition-colors hover:text-fg"
      >
        <BookMarked size={17} />
        {(deckStats?.due ?? 0) > 0 && (
          <span className="absolute -right-1 -top-1 rounded-full bg-accent px-1 font-mono text-[9px] font-bold text-slate-950">
            {deckStats?.due}
          </span>
        )}
      </button>

      <button
        type="button"
        onClick={() => void setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
        className="grid h-9 w-9 place-items-center rounded-xl border border-border bg-surface-2/70 text-muted transition-colors hover:text-fg"
        aria-label="Переключить тему"
        title={resolvedTheme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему'}
        data-testid="theme-toggle"
      >
        {resolvedTheme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
      </button>
      <button
        type="button"
        onClick={onOpenSettings}
        className="grid h-9 w-9 place-items-center rounded-xl border border-border bg-surface-2/70 text-muted transition-colors hover:text-fg"
        aria-label="Настройки"
        title="Настройки"
        data-testid="open-settings"
      >
        <Settings size={17} />
      </button>
    </header>
  );
}