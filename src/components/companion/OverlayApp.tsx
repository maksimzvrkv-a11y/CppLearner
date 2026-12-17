import React, { useEffect, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import type { ThemeMode } from '@shared/domain';
import { Companion } from './Companion';
import { useCompanionStore } from '../../store/useCompanionStore';
import { resolveOverlayTheme } from '../../lib/themeTypes';

/** Корневой компонент прозрачного окна-оверлея компаньона (?overlay=1). */
export default function OverlayApp(): React.JSX.Element {
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    document.documentElement.classList.add('overlay-window');
    document.documentElement.dataset.theme = 'dark';

    const applyAppearance = (reduced: boolean, theme: ThemeMode): void => {
      setReducedMotion(reduced);
      document.documentElement.classList.toggle('reduced-motion', reduced);
      document.documentElement.dataset.theme = resolveOverlayTheme(theme);
    };

    void window.api.settings
      .get()
      .then((settings) => applyAppearance(settings.reducedMotion, settings.theme))
      .catch(() => undefined);
    const unsubscribeSettings = window.api.settings.onChanged((settings) =>
      applyAppearance(settings.reducedMotion, settings.theme)
    );
    void useCompanionStore.getState().boot();
    return () => unsubscribeSettings();
  }, []);

  return (
    <MotionConfig reducedMotion={reducedMotion ? 'always' : 'user'}>
      <Companion variant="overlay" />
    </MotionConfig>
  );
}
