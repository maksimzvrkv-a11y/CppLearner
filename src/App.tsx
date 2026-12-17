import React, { useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { useCourseStore } from './store/useCourseStore';
import { useReducedMotionPreference, useResolvedTheme } from './lib/theme';
import { SplashScreen } from './components/splash/SplashScreen';
import { Sidebar } from './components/layout/Sidebar';
import { TopBar } from './components/layout/TopBar';
import { TheoryView } from './components/lessons/TheoryView';
import { PracticeView } from './components/lessons/PracticeView';
import { SettingsModal } from './components/settings/SettingsModal';
import { Toast } from './components/ui/Toast';
import { Button } from './components/ui/Button';
import { Companion } from './components/companion/Companion';
import { DeckModal } from './components/companion/DeckModal';
import { MemoryVisualizerModal } from './components/visualizer/MemoryVisualizerModal';
import { SkillTreeModal } from './components/skilltree/SkillTreeModal';
import { ScratchpadView } from './components/scratchpad/ScratchpadView';
import { StudySummaryModal } from './components/study/StudySummaryModal';
import { useCompanionStore } from './store/useCompanionStore';
import { useToolsStore } from './store/useToolsStore';
import { springSoft } from './animations/variants';

export default function App(): React.JSX.Element {
  const ready = useCourseStore((s) => s.ready);
  const bootError = useCourseStore((s) => s.bootError);
  const activeTab = useCourseStore((s) => s.activeTab);
  const activeLessonId = useCourseStore((s) => s.activeLessonId);
  const scratchpadOpen = useCourseStore((s) => s.scratchpadOpen);

  const reducedMotion = useReducedMotionPreference();
  const resolvedTheme = useResolvedTheme();
  const [minElapsed, setMinElapsed] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [visualizerOpen, setVisualizerOpen] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const activeModal = useToolsStore((s) => s.activeModal);
  const openModal = useToolsStore((s) => s.openModal);
  const skillTreeOpen = activeModal === 'skilltree';

  // Загрузка данных курса + минимальная длительность заставки (0.8–1.2 с).
  useEffect(() => {
    void useCourseStore.getState().boot();
    void useCompanionStore.getState().boot();
  }, []);

  // Компаньон (кнопка «Настройки» в виджете/оверлее или меню) может попросить открыть настройки.
  useEffect(() => {
    const onOpenSettings = (): void => setSettingsOpen(true);
    window.addEventListener('cpplearner:open-settings', onOpenSettings);
    return () => window.removeEventListener('cpplearner:open-settings', onOpenSettings);
  }, []);

  useEffect(() => {
    const delay = reducedMotion ? 120 : 950;
    const timer = setTimeout(() => setMinElapsed(true), delay);
    return () => clearTimeout(timer);
  }, [reducedMotion]);

  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme;
  }, [resolvedTheme]);

  useEffect(() => {
    document.documentElement.classList.toggle('reduced-motion', reducedMotion);
  }, [reducedMotion]);

  const showSplash = !bootError && !(minElapsed && ready);

  return (
    <MotionConfig reducedMotion={reducedMotion ? 'always' : 'user'}>
      <div className="h-full w-full overflow-hidden bg-bg text-fg">
        <AnimatePresence>{showSplash && <SplashScreen key="splash" reduced={reducedMotion} />}</AnimatePresence>

        {!showSplash && bootError && (
          <div className="flex h-full items-center justify-center p-8" data-testid="boot-error">
            <div className="max-w-xl rounded-2xl border border-danger/40 bg-surface p-6">
              <div className="text-lg font-semibold text-fg">Не удалось загрузить курс</div>
              <p className="selectable mt-2 whitespace-pre-wrap text-sm text-muted">{bootError}</p>
              <Button className="mt-4" variant="primary" onClick={() => window.location.reload()}>
                Повторить
              </Button>
            </div>
          </div>
        )}

        {!showSplash && !bootError && (
          <motion.div
            key="app"
            data-testid="app-shell"
            initial={{ opacity: 0, scale: reducedMotion ? 1 : 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={springSoft}
            className="flex h-full flex-col overflow-hidden"
          >
            <div className="flex min-h-0 flex-1">
              <Sidebar />
              <div className="flex min-w-0 flex-1 flex-col">
                <TopBar
                  onOpenSettings={() => setSettingsOpen(true)}
                  onOpenVisualizer={() => setVisualizerOpen(true)}
                  onOpenSummary={() => setSummaryOpen(true)}
                  resolvedTheme={resolvedTheme}
                />
                <main className="relative min-h-0 flex-1 overflow-hidden bg-bg">
                  {/* Переключение вкладок/уроков: новый экран въезжает с slide + fade.
                      Намеренно без AnimatePresence mode="wait": тяжёлое поддерево практики
                      (Monaco + консоль) не должно задерживать монтирование следующего экрана. */}
                  <motion.div
                    key={scratchpadOpen ? 'scratchpad' : `${activeTab}-${activeLessonId}`}
                    className="h-full"
                    initial={{ opacity: 0, x: reducedMotion ? 0 : 24 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: reducedMotion ? 0.01 : 0.24, ease: [0.22, 1, 0.36, 1] }}
                  >
                    {scratchpadOpen ? <ScratchpadView /> : activeTab === 'theory' ? <TheoryView /> : <PracticeView />}
                  </motion.div>
                </main>
              </div>
            </div>
            <Companion variant="widget" />
            <SettingsModal open={settingsOpen} onOpenChange={setSettingsOpen} />
            <DeckModal />
            <MemoryVisualizerModal open={visualizerOpen} onOpenChange={setVisualizerOpen} />
            <SkillTreeModal open={skillTreeOpen} onOpenChange={(value) => openModal(value ? 'skilltree' : 'none')} />
            <StudySummaryModal
              open={summaryOpen}
              onOpenChange={setSummaryOpen}
              onOpenBackup={() => {
                setSummaryOpen(false);
                setSettingsOpen(true);
                window.dispatchEvent(new CustomEvent('cpplearner:open-backup'));
              }}
            />
            <Toast />
          </motion.div>
        )}
      </div>
    </MotionConfig>
  );
}