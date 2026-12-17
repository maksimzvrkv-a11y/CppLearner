import type { ResolvedTheme, ThemeMode } from '@shared/domain';

const COLOR_THEMES: ResolvedTheme[] = ['nord', 'dracula', 'monokai', 'forest'];

export function isColorTheme(mode: ThemeMode): mode is 'nord' | 'dracula' | 'monokai' | 'forest' {
  return (COLOR_THEMES as string[]).includes(mode);
}

export function isDarkResolved(theme: ResolvedTheme): boolean {
  return theme !== 'light';
}

/** Резолв темы оверлея компаньона без React: цветные схемы напрямую, иначе тёмная основа. */
export function resolveOverlayTheme(mode: ThemeMode): string {
  if (isColorTheme(mode)) return mode;
  return 'dark';
}