import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Bookmark, Check, ChevronDown, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useCourseStore } from '../../store/useCourseStore';
import { useReducedMotionPreference } from '../../lib/theme';
import { courseStats, isLessonComplete, moduleProgressStats } from '../../lib/progress';
import { cn } from '../../lib/cn';
import { ProgressBar } from '../ui/ProgressBar';
import { springSoft, springSnappy } from '../../animations/variants';

export function Sidebar(): React.JSX.Element {
  const course = useCourseStore((s) => s.course);
  const progress = useCourseStore((s) => s.progress);
  const settings = useCourseStore((s) => s.settings);
  const bookmarks = useCourseStore((s) => s.bookmarks);
  const bookmarksOnly = useCourseStore((s) => s.bookmarksOnly);
  const setBookmarksOnly = useCourseStore((s) => s.setBookmarksOnly);
  const activeLessonId = useCourseStore((s) => s.activeLessonId);
  const collapsed = useCourseStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useCourseStore((s) => s.toggleSidebar);
  const selectLesson = useCourseStore((s) => s.selectLesson);
  const updateSettings = useCourseStore((s) => s.updateSettings);
  const reducedMotion = useReducedMotionPreference();

  const bookmarkedIds = useMemo(() => new Set(bookmarks.map((item) => item.lessonId)), [bookmarks]);
  const filteredModules = useMemo(() => {
    if (!course) return [];
    if (!bookmarksOnly) return course.modules;
    return course.modules
      .map((module) => ({ ...module, lessons: module.lessons.filter((lesson) => bookmarkedIds.has(lesson.id)) }))
      .filter((module) => module.lessons.length > 0);
  }, [course, bookmarksOnly, bookmarkedIds]);

  const stats = courseStats(course, progress);
  const percent = stats.totalLessons > 0 ? Math.round((stats.completedLessons / stats.totalLessons) * 100) : 0;

  // Модули: id → список id уроков в порядке следования.
  const moduleLessonIds = useMemo(() => {
    const map = new Map<string, string[]>();
    if (!course) return map;
    for (const module of course.modules) {
      map.set(module.id, module.lessons.map((l) => l.id));
    }
    return map;
  }, [course]);

  const activeModuleId = useMemo(() => {
    if (!course || !activeLessonId) return null;
    return course.lessons[activeLessonId]?.moduleId ?? null;
  }, [course, activeLessonId]);

  // Локальное развёрнутое состояние. Персистится в settings.expandedModules;
  // если null — «авто»: развёрнут только модуль активного урока.
  const [expanded, setExpanded] = useState<Set<string>>(() => {
    if (settings.expandedModules !== null) return new Set(settings.expandedModules);
    return new Set(activeModuleId ? [activeModuleId] : []);
  });

  useEffect(() => {
    // Авто-режим: при смене активного урока держим его модуль раскрытым единственным.
    if (settings.expandedModules !== null) return;
    if (activeModuleId) setExpanded(new Set([activeModuleId]));
  }, [activeModuleId, settings.expandedModules]);

  const persistExpanded = (next: Set<string>): void => {
    setExpanded(next);
    const list = [...next];
    // [] — явное «всё свёрнуто»; null — авто (только активный модуль).
    void updateSettings({ expandedModules: list.length > 0 ? list : [] }).catch(() => undefined);
  };

  const toggleModule = (moduleId: string): void => {
    const next = new Set(expanded);
    if (next.has(moduleId)) {
      next.delete(moduleId);
    } else {
      next.add(moduleId);
    }
    persistExpanded(next);
  };

  const collapseAll = (): void => {
    setExpanded(new Set());
    void updateSettings({ expandedModules: [] }).catch(() => undefined);
  };

  const allCollapsed = expanded.size === 0;

  const expandAll = (): void => {
    if (!course) return;
    const next = new Set(course.modules.map((m) => m.id));
    persistExpanded(next);
  };

  const handleLessonSelect = (lessonId: string, moduleId: string): void => {
    // При выборе урока гарантируем, что его модуль виден.
    if (!expanded.has(moduleId)) {
      const next = new Set(expanded);
      next.add(moduleId);
      setExpanded(next);
    }
    selectLesson(lessonId);
  };

  return (
    <motion.aside
      data-testid="sidebar"
      animate={{ width: collapsed ? 68 : 304 }}
      transition={springSoft}
      className="relative z-10 flex h-full shrink-0 flex-col overflow-hidden border-r border-border bg-surface"
    >
      {collapsed ? (
        <div className="flex h-full w-[68px] flex-col items-center gap-4 py-5">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-accent to-accent-2 font-mono text-[10px] font-bold text-slate-900 shadow-lg shadow-accent/20">
            C++
          </div>
          <button
            type="button"
            onClick={toggleSidebar}
            data-testid="sidebar-toggle"
            aria-label="Развернуть список уроков"
            title="Развернуть список уроков"
            className="grid h-9 w-9 place-items-center rounded-xl text-muted transition-colors hover:bg-surface-2 hover:text-fg"
          >
            <PanelLeftOpen size={18} />
          </button>
          <div className="mt-auto flex flex-col items-center gap-2 pb-2">
            <span className="font-mono text-[11px] text-muted">{percent}%</span>
            <div className="h-16 w-1.5 overflow-hidden rounded-full bg-surface-2">
              <motion.div
                className="w-full rounded-full bg-accent"
                initial={{ height: 0 }}
                animate={{ height: `${percent}%` }}
                style={{ marginTop: 'auto' }}
              />
            </div>
          </div>
        </div>
      ) : (
        <div className="flex h-full w-[304px] flex-col">
          <div className="flex items-center gap-3 px-5 pb-4 pt-5">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-accent to-accent-2 font-mono text-[11px] font-bold text-slate-900 shadow-lg shadow-accent/20">
              C++
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold leading-tight text-fg">CppLearner</div>
              <div className="text-[11px] text-muted">Современный C++ · C++23</div>
            </div>
            <button
              type="button"
              onClick={toggleSidebar}
              data-testid="sidebar-toggle"
              aria-label="Свернуть список уроков"
              title="Свернуть список уроков"
              className="ml-auto grid h-8 w-8 place-items-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-fg"
            >
              <PanelLeftClose size={18} />
            </button>
          </div>

          <div className="px-5 pb-4">
            <div className="mb-1.5 flex items-center justify-between text-[11px] uppercase tracking-wider text-muted">
              <span>Прогресс курса</span>
              <span className="font-mono text-fg/80">
                {stats.completedLessons}/{stats.totalLessons}
              </span>
            </div>
            <ProgressBar value={percent} />
            <div className="mt-1.5 text-[11px] text-muted">
              Задач решено: <span className="font-mono text-fg/70">{stats.passedTasks}/{stats.totalTasks}</span>
            </div>
          </div>

          <div className="flex items-center justify-between px-5 pb-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">Модули</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                data-testid="bookmarks-filter-toggle"
                data-active={bookmarksOnly ? 'true' : 'false'}
                aria-pressed={bookmarksOnly}
                onClick={() => void setBookmarksOnly(!bookmarksOnly)}
                title="Показать только уроки из закладок"
                className={cn(
                  'flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-medium transition-colors',
                  bookmarksOnly ? 'bg-accent/15 text-accent' : 'text-muted hover:bg-surface-2 hover:text-fg'
                )}
              >
                <Bookmark size={11} /> Только закладки
                {bookmarks.length > 0 && <span className="font-mono text-[10px] opacity-80">{bookmarks.length}</span>}
              </button>
              {!bookmarksOnly && (
                <button
                  type="button"
                  data-testid="modules-collapse-all"
                  onClick={allCollapsed ? expandAll : collapseAll}
                  className="rounded-lg px-2 py-0.5 text-[11px] font-medium text-muted transition-colors hover:bg-surface-2 hover:text-fg"
                >
                  {allCollapsed ? 'Развернуть все' : 'Свернуть все'}
                </button>
              )}
            </div>
          </div>

          <nav className="flex-1 overflow-y-auto px-3 pb-4" aria-label="Список уроков">
            {bookmarksOnly && filteredModules.length === 0 && (
              <div className="px-2 py-6 text-center text-[11px] leading-relaxed text-muted" data-testid="bookmarks-empty">
                Закладок пока нет. Откройте урок и нажмите «Закладка» в шапке урока.
              </div>
            )}
            {filteredModules.map((module) => {
              const lessonIds = moduleLessonIds.get(module.id) ?? [];
              const moduleStats = moduleProgressStats(course, progress, lessonIds);
              const isOpen = bookmarksOnly ? true : expanded.has(module.id);
              const isActiveModule = module.id === activeModuleId;
              const modulePercent =
                moduleStats.totalLessons > 0
                  ? Math.round((moduleStats.completedLessons / moduleStats.totalLessons) * 100)
                  : 0;
              return (
                <div key={module.id} className="mb-2" data-testid={`module-${module.id}`} data-open={isOpen ? 'true' : 'false'}>
                  <button
                    type="button"
                    data-testid={`module-toggle-${module.id}`}
                    aria-expanded={isOpen}
                    onClick={() => toggleModule(module.id)}
                    className={cn(
                      'flex w-full items-center gap-2 rounded-xl px-2 py-2 text-left transition-colors',
                      isActiveModule ? 'bg-surface-2/70' : 'hover:bg-surface-2/50'
                    )}
                    title={module.title}
                  >
                    <motion.span
                      animate={{ rotate: isOpen ? 0 : -90 }}
                      transition={springSnappy}
                      className="grid h-4 w-4 shrink-0 place-items-center text-muted"
                    >
                      <ChevronDown size={14} />
                    </motion.span>
                    <span className="min-w-0 flex-1 truncate text-[11px] font-semibold uppercase tracking-wider text-muted">
                      {module.title}
                    </span>
                    <span
                      className="shrink-0 font-mono text-[10px] text-muted"
                      data-testid={`module-progress-${module.id}`}
                    >
                      {moduleStats.completedLessons}/{moduleStats.totalLessons} ·{' '}
                      {moduleStats.passedTasks}/{moduleStats.totalTasks}
                    </span>
                    <span className="h-1 w-10 shrink-0 overflow-hidden rounded-full bg-surface-2">
                      <span
                        className="block h-full rounded-full bg-accent transition-[width] duration-300"
                        style={{ width: `${modulePercent}%` }}
                      />
                    </span>
                  </button>

                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        key="lessons"
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: reducedMotion ? 0.01 : 0.2, ease: 'easeOut' }}
                        className="overflow-hidden"
                      >
                        <ul className="mt-1 space-y-1">
                          {module.lessons.map((summary) => {
                            const lesson = course?.lessons[summary.id];
                            const done = lesson ? isLessonComplete(lesson, progress) : false;
                            const active = summary.id === activeLessonId;
                            return (
                              <li key={summary.id}>
                                <button
                                  type="button"
                                  data-testid={`lesson-link-${summary.id}`}
                                  data-completed={done ? 'true' : 'false'}
                                  title={summary.title}
                                  onClick={() => handleLessonSelect(summary.id, module.id)}
                                  className={cn(
                                    'group relative flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left text-sm transition-colors',
                                    active ? 'bg-surface-2 text-fg' : 'text-muted hover:bg-surface-2/60 hover:text-fg'
                                  )}
                                >
                                  {active && (
                                    <motion.span
                                      layoutId="active-lesson-indicator"
                                      className="absolute inset-y-2 left-0 w-1 rounded-full bg-accent"
                                      transition={springSnappy}
                                    />
                                  )}
                                  <span
                                    className={cn(
                                      'grid h-6 w-6 shrink-0 place-items-center rounded-full border text-[11px] font-mono transition-colors',
                                      done
                                        ? 'border-success/40 bg-success/15 text-success'
                                        : active
                                          ? 'border-accent/60 bg-accent/15 text-accent'
                                          : 'border-border text-muted'
                                    )}
                                  >
                                    {done ? <Check size={13} strokeWidth={3} /> : summary.order}
                                  </span>
                                  <span className="min-w-0 flex-1">
                                    <span className="block truncate leading-snug">{summary.title}</span>
                                    <span className="text-[11px] text-muted">{summary.estMinutes} мин</span>
                                  </span>
                                  {bookmarkedIds.has(summary.id) && (
                                    <Bookmark
                                      size={12}
                                      className="shrink-0 text-accent"
                                      aria-label="в закладках"
                                      data-testid={`lesson-bookmark-${summary.id}`}
                                    />
                                  )}
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </nav>

          <div className="border-t border-border px-5 py-3 text-[11px] text-muted">
            Курс {course?.version ?? '…'} · по материалам LearnCpp
          </div>
        </div>
      )}
    </motion.aside>
  );
}