import { describe, expect, it } from 'vitest';
import { isColorTheme, isDarkResolved, resolveOverlayTheme } from '../../src/lib/themeTypes';

describe('Темы оформления', () => {
  it('распознаёт цветные темы для разработчиков', () => {
    expect(isColorTheme('nord')).toBe(true);
    expect(isColorTheme('dracula')).toBe(true);
    expect(isColorTheme('monokai')).toBe(true);
    expect(isColorTheme('forest')).toBe(true);
    expect(isColorTheme('dark')).toBe(false);
    expect(isColorTheme('light')).toBe(false);
    expect(isColorTheme('system')).toBe(false);
  });

  it('считает все цветные темы тёмными (не light)', () => {
    expect(isDarkResolved('nord')).toBe(true);
    expect(isDarkResolved('dracula')).toBe(true);
    expect(isDarkResolved('monokai')).toBe(true);
    expect(isDarkResolved('forest')).toBe(true);
    expect(isDarkResolved('dark')).toBe(true);
    expect(isDarkResolved('light')).toBe(false);
  });

  it('оверлей использует цветную тему напрямую, а system/light сводит к тёмной', () => {
    expect(resolveOverlayTheme('nord')).toBe('nord');
    expect(resolveOverlayTheme('forest')).toBe('forest');
    expect(resolveOverlayTheme('system')).toBe('dark');
    expect(resolveOverlayTheme('light')).toBe('dark');
    expect(resolveOverlayTheme('dark')).toBe('dark');
  });
});