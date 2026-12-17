import { useEffect, useState } from 'react';
import type { ResolvedTheme } from '@shared/domain';
import { useCourseStore } from '../store/useCourseStore';
import { isColorTheme } from './themeTypes';

/** Возвращает фактическую тему с учётом системной настройки и цветных схем. */
export function useResolvedTheme(): ResolvedTheme {
  const mode = useCourseStore((s) => s.settings.theme);
  const [systemTheme, setSystemTheme] = useState<'dark' | 'light'>(() =>
    window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  );

  useEffect(() => {
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (): void => setSystemTheme(query.matches ? 'dark' : 'light');
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  if (isColorTheme(mode)) return mode;
  return mode === 'system' ? systemTheme : mode;
}

export { isColorTheme, isDarkResolved, resolveOverlayTheme } from './themeTypes';

/** Учитывает настройку «Упрощённые анимации» и системный prefers-reduced-motion. */
export function useReducedMotionPreference(): boolean {
  const setting = useCourseStore((s) => s.settings.reducedMotion);
  const [system, setSystem] = useState<boolean>(() =>
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (): void => setSystem(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  return setting || system;
}