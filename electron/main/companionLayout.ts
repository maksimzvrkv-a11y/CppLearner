// Расчёт размеров и позиции окна-оверлея компаньона.
// Чистые функции без Electron — покрываются unit-тестами.

import type { CompanionSettings } from '@shared/domain';

export interface RectLike {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function clampOverlayScale(scale: number): number {
  return Math.min(1.6, Math.max(0.7, Number.isFinite(scale) ? scale : 1));
}

/** Минимальная ширина окна: в компактном режиме на масштабе 0.7 шапка «Наставник» + кнопка закрытия должна помещаться. */
export const OVERLAY_MIN_WIDTH = 172;

/** Размер кнопки-аватара вместе с внутренним отступом (совпадает с Companion.tsx: avatarSize + 20). */
export function overlayAvatarButtonSize(settings: Pick<CompanionSettings, 'scale' | 'compact'>): number {
  const scale = clampOverlayScale(settings.scale);
  return Math.round((settings.compact ? 64 : 112) * scale) + 20;
}

// Геометрия корня окна-оверлея (Companion.tsx, variant === 'overlay'):
//   justify-end h-full w-full p-2  + flex-col gap-2
// В минималистичном режиме виден только персонаж; остальные элементы управления
// появляются как компактное меню по правой кнопке мыши, что расширяет окно от нижней грани.
const OVERLAY_PADDING = 8; // p-2 (сверху и снизу)
const OVERLAY_GAP = 8; // gap-2 между детьми корня
const SAFETY = 4;
/** Высота области, отдаваемая под панель (облачко/квиз): текст в ней 12px и не масштабируется. */
const PANEL_SPACE = 320;
const PANEL_SPACE_COMPACT = 260;
/** Высота компактного контекстного меню, открываемого по ПКМ. */
const MENU_SPACE = 148;

/**
 * Размеры окна-оверлея.
 * В сложенном виде окно вмещает только персонажа (без ручки и тулбара — минимализм).
 * При открытом облачке/квизе (panelOpen) и/или контекстном меню (menuOpen) высота
 * увеличивается на соответствующую область; низ окна остаётся прижатым к нижней грани
 * (computeAnchoredBounds), поэтому ничего не обрезается.
 */
export function overlayWindowSize(
  settings: Pick<CompanionSettings, 'scale' | 'compact'>,
  panelOpen: boolean,
  menuOpen = false
): { width: number; height: number } {
  const scale = clampOverlayScale(settings.scale);
  const compact = settings.compact;
  const avatarButton = overlayAvatarButtonSize(settings);
  // Минимализм: в сложенном виде только аватар + отступы.
  const collapsed = OVERLAY_PADDING * 2 + avatarButton + SAFETY;
  const panelSpace = compact ? PANEL_SPACE_COMPACT : PANEL_SPACE;
  const extra =
    (panelOpen ? OVERLAY_GAP + panelSpace : 0) + (menuOpen ? OVERLAY_GAP + MENU_SPACE : 0);
  return {
    width: Math.max(OVERLAY_MIN_WIDTH, Math.round((compact ? 168 : 300) * scale)),
    height: Math.max(120, collapsed + extra)
  };
}

/**
 * Вычисляет новые границы окна при изменении размера так, чтобы:
 * - нижняя грань оставалась на месте (персонаж внизу окна не «прыгает»);
 * - верхняя грань не выходила за workArea (высота уменьшается, если места над окном мало);
 * - окно по ширине и по X оставалось внутри рабочей области.
 */
export function computeAnchoredBounds(
  current: RectLike,
  target: { width: number; height: number },
  workArea: RectLike
): RectLike {
  const width = Math.min(Math.max(OVERLAY_MIN_WIDTH, target.width), workArea.width);
  const areaTop = workArea.y;
  const areaBottom = workArea.y + workArea.height;
  const rawBottom = current.y + current.height;
  const bottom = Math.min(Math.max(rawBottom, areaTop), areaBottom);
  const maxHeight = Math.max(120, bottom - areaTop);
  const height = Math.min(Math.max(120, target.height), maxHeight);
  const y = Math.min(Math.max(areaTop, bottom - height), Math.max(areaTop, areaBottom - height));
  const maxX = Math.max(workArea.x, workArea.x + workArea.width - width);
  const x = Math.min(Math.max(current.x, workArea.x), maxX);
  return { x, y, width, height };
}
