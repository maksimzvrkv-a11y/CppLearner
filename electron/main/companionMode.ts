// Определение поддержки прозрачных оверлеев и выбор режима компаньона.
// Чистые функции без Electron — покрываются unit-тестами.

import type { CompanionModeSetting, CompanionResolvedMode } from '@shared/domain';

/** Сессия Wayland (Linux), где прозрачные always-on-top окна часто не поддерживаются. */
export function isWaylandSession(env: NodeJS.ProcessEnv): boolean {
  return env.XDG_SESSION_TYPE === 'wayland' || Boolean(env.WAYLAND_DISPLAY);
}

/**
 * Поддерживает ли ОС прозрачное оверлей-окно.
 * Windows и macOS — да. Linux: X11 — да, Wayland — нет (нужен fallback-виджет).
 */
export function detectOverlaySupport(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env
): boolean {
  if (platform === 'linux') return !isWaylandSession(env);
  return platform === 'win32' || platform === 'darwin';
}

/**
 * Итоговый режим показа компаньона:
 * - widget — принудительно встроенный виджет;
 * - overlay — если ОС поддерживает, иначе автоматический откат в widget;
 * - auto — overlay при поддержке, иначе widget.
 */
export function resolveCompanionMode(setting: CompanionModeSetting, overlaySupported: boolean): CompanionResolvedMode {
  if (setting === 'widget') return 'widget';
  return overlaySupported ? 'overlay' : 'widget';
}
