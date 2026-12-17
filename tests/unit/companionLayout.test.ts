import { describe, expect, it } from 'vitest';
import type { CompanionSettings } from '../../electron/shared/domain';
import {
  clampOverlayScale,
  computeAnchoredBounds,
  overlayAvatarButtonSize,
  overlayWindowSize
} from '../../electron/main/companionLayout';

type SizeSettings = Pick<CompanionSettings, 'scale' | 'compact'>;

function sizeSettings(overrides: Partial<SizeSettings> = {}): SizeSettings {
  return { scale: 1, compact: false, ...overrides };
}

const workArea = { x: 0, y: 0, width: 1920, height: 1040 };

describe('overlayWindowSize', () => {
  it('в свёрнутом виде вмещает только персонажа (минимализм без ручки и тулбара)', () => {
    const size = overlayWindowSize(sizeSettings(), false);
    expect(size.width).toBe(300);
    expect(size.height).toBe(152); // padding 8*2 + аватар (112+20) + запас 4
  });

  it('при открытой панели высота увеличивается, а ширина не меняется', () => {
    const collapsed = overlayWindowSize(sizeSettings(), false);
    const opened = overlayWindowSize(sizeSettings(), true);
    expect(opened.width).toBe(collapsed.width);
    expect(opened.height).toBe(collapsed.height + 8 + 320);
  });

  it('открытие контекстного меню (ПКМ) расширяет окно, меню и панель складываются', () => {
    const collapsed = overlayWindowSize(sizeSettings(), false);
    const menu = overlayWindowSize(sizeSettings(), false, true);
    expect(menu.height).toBe(collapsed.height + 8 + 148);
    const menuAndPanel = overlayWindowSize(sizeSettings(), true, true);
    expect(menuAndPanel.height).toBe(collapsed.height + (8 + 320) + (8 + 148));
    expect(menuAndPanel.width).toBe(collapsed.width);
  });

  it('масштаб 0.7–1.6 меняет размеры аватара, ширину и высоту окна', () => {
    const small = overlayWindowSize(sizeSettings({ scale: 0.7 }), true);
    const large = overlayWindowSize(sizeSettings({ scale: 1.6 }), true);
    expect(small.width).toBe(Math.round(300 * 0.7));
    expect(large.width).toBe(Math.round(300 * 1.6));
    expect(large.height).toBeGreaterThan(small.height);
    expect(overlayAvatarButtonSize(sizeSettings({ scale: 1.6 }))).toBe(Math.round(112 * 1.6) + 20);
  });

  it('compact уже и ниже обычного режима, но место под панель/меню учтено', () => {
    const normal = overlayWindowSize(sizeSettings(), true, true);
    const compact = overlayWindowSize(sizeSettings({ compact: true }), true, true);
    expect(compact.width).toBeLessThan(normal.width);
    expect(compact.height).toBeLessThan(normal.height);
    expect(compact.height).toBeGreaterThan(120);
  });

  it('на минимальном масштабе 0.7 компактное окно не уже 172px — шапка облачка помещается', () => {
    const compactSmall = overlayWindowSize(sizeSettings({ compact: true, scale: 0.7 }), true);
    expect(compactSmall.width).toBeGreaterThanOrEqual(172);
    const normalSmall = overlayWindowSize(sizeSettings({ scale: 0.7 }), true);
    expect(normalSmall.width).toBe(Math.round(300 * 0.7));
  });

  it('clampOverlayScale ограничивает диапазон 0.7–1.6 и чинит NaN', () => {
    expect(clampOverlayScale(0.1)).toBe(0.7);
    expect(clampOverlayScale(3)).toBe(1.6);
    expect(clampOverlayScale(1.1)).toBe(1.1);
    expect(clampOverlayScale(Number.NaN)).toBe(1);
  });
});

describe('computeAnchoredBounds', () => {
  it('при расширении сохраняет нижнюю грань и поднимает верх, пока хватает места', () => {
    const current = { x: 1000, y: 600, width: 300, height: 120 };
    const next = computeAnchoredBounds(current, { width: 300, height: 448 }, workArea);
    expect(next.x).toBe(1000);
    expect(next.width).toBe(300);
    expect(next.height).toBe(448);
    expect(next.y + next.height).toBe(current.y + current.height);
    expect(next.y).toBe(272);
  });

  it('не поднимает верхнюю грань выше workArea.y: высота урезается, низ остаётся на месте', () => {
    const current = { x: 1000, y: 30, width: 300, height: 120 };
    const next = computeAnchoredBounds(current, { width: 300, height: 448 }, workArea);
    expect(next.y).toBe(0);
    expect(next.y + next.height).toBe(current.y + current.height);
    expect(next.height).toBe(150);
  });

  it('при сворачивании подтягивает окно вниз вслед за нижней гранью', () => {
    const current = { x: 1000, y: 400, width: 300, height: 448 };
    const next = computeAnchoredBounds(current, { width: 300, height: 120 }, workArea);
    expect(next.height).toBe(120);
    expect(next.y + next.height).toBe(current.y + current.height);
    expect(next.y).toBe(728);
  });

  it('удерживает окно в пределах workArea по X и не выходит за его ширину', () => {
    const current = { x: 1900, y: 500, width: 300, height: 120 };
    const next = computeAnchoredBounds(current, { width: 480, height: 448 }, workArea);
    expect(next.x + next.width).toBeLessThanOrEqual(workArea.x + workArea.width);
    expect(next.width).toBeLessThanOrEqual(workArea.width);
    expect(next.x).toBeGreaterThanOrEqual(workArea.x);
    expect(next.x).toBe(1440);
  });

  it('работает на втором мониторе с ненулевыми/отрицательными координатами workArea', () => {
    const second = { x: -1920, y: 40, width: 1920, height: 1000 };
    const current = { x: -500, y: 500, width: 300, height: 120 };
    const next = computeAnchoredBounds(current, { width: 300, height: 448 }, second);
    expect(next.x).toBe(-500);
    expect(next.y).toBe(172);
    expect(next.y).toBeGreaterThanOrEqual(second.y);
    expect(next.y + next.height).toBe(current.y + current.height);
  });
});