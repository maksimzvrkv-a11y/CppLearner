import { describe, expect, it } from 'vitest';
import { detectOverlaySupport, isWaylandSession, resolveCompanionMode } from '../../electron/main/companionMode';

describe('Режим компаньона: поддержка оверлея и fallback', () => {
  it('Wayland определяется по XDG_SESSION_TYPE или WAYLAND_DISPLAY', () => {
    expect(isWaylandSession({ XDG_SESSION_TYPE: 'wayland' })).toBe(true);
    expect(isWaylandSession({ WAYLAND_DISPLAY: 'wayland-0' })).toBe(true);
    expect(isWaylandSession({ XDG_SESSION_TYPE: 'x11' })).toBe(false);
    expect(isWaylandSession({})).toBe(false);
  });

  it('Windows и macOS поддерживают прозрачный оверлей', () => {
    expect(detectOverlaySupport('win32', {})).toBe(true);
    expect(detectOverlaySupport('darwin', {})).toBe(true);
  });

  it('Linux X11 — оверлей поддерживается, Wayland — нет (fallback)', () => {
    expect(detectOverlaySupport('linux', { XDG_SESSION_TYPE: 'x11' })).toBe(true);
    expect(detectOverlaySupport('linux', {})).toBe(true);
    expect(detectOverlaySupport('linux', { XDG_SESSION_TYPE: 'wayland' })).toBe(false);
    expect(detectOverlaySupport('linux', { WAYLAND_DISPLAY: 'wayland-1' })).toBe(false);
  });

  it('resolveCompanionMode: auto → overlay при поддержке, иначе widget', () => {
    expect(resolveCompanionMode('auto', true)).toBe('overlay');
    expect(resolveCompanionMode('auto', false)).toBe('widget');
  });

  it('resolveCompanionMode: widget — всегда виджет, overlay без поддержки откатывается в widget', () => {
    expect(resolveCompanionMode('widget', true)).toBe('widget');
    expect(resolveCompanionMode('widget', false)).toBe('widget');
    expect(resolveCompanionMode('overlay', true)).toBe('overlay');
    expect(resolveCompanionMode('overlay', false)).toBe('widget');
  });
});
