import { describe, expect, it } from 'vitest';
import {
  HotkeyManager,
  defaultHotkeySettings,
  isValidAccelerator,
  sanitizeHotkeySettings,
  type ShortcutAdapter
} from '../../electron/main/hotkeys';

interface FakeAdapter extends ShortcutAdapter {
  /** Сочетания, «занятые» другой программой. */
  occupied: Set<string>;
  active: Set<string>;
  callbacks: Map<string, () => void>;
  registerCalls: string[];
  unregisterCalls: string[];
  unregisterAllCalls: number;
  invoke(accelerator: string): void;
}

function makeAdapter(occupied: string[] = []): FakeAdapter {
  const callbacks = new Map<string, () => void>();
  const adapter: FakeAdapter = {
    occupied: new Set(occupied.map((a) => a.toLowerCase())),
    active: new Set(),
    callbacks,
    registerCalls: [],
    unregisterCalls: [],
    unregisterAllCalls: 0,
    register(accelerator, callback) {
      adapter.registerCalls.push(accelerator);
      const key = accelerator.toLowerCase();
      if (adapter.occupied.has(key) || adapter.active.has(key)) return false;
      adapter.active.add(key);
      callbacks.set(key, callback);
      return true;
    },
    unregister(accelerator) {
      adapter.unregisterCalls.push(accelerator);
      const key = accelerator.toLowerCase();
      adapter.active.delete(key);
      callbacks.delete(key);
    },
    unregisterAll() {
      adapter.unregisterAllCalls += 1;
      adapter.active.clear();
      callbacks.clear();
    },
    isRegistered(accelerator) {
      return adapter.active.has(accelerator.toLowerCase());
    },
    invoke(accelerator) {
      callbacks.get(accelerator.toLowerCase())?.();
    }
  };
  return adapter;
}

describe('Проверка акселераторов', () => {
  it('принимает корректные сочетания', () => {
    expect(isValidAccelerator('CommandOrControl+Shift+Space')).toBe(true);
    expect(isValidAccelerator('Ctrl+Alt+E')).toBe(true);
    expect(isValidAccelerator('F10')).toBe(true);
  });

  it('отклоняет пустые и некорректные строки', () => {
    expect(isValidAccelerator('')).toBe(false);
    expect(isValidAccelerator('   ')).toBe(false);
    expect(isValidAccelerator('Shift+Shift')).toBe(false);
    expect(isValidAccelerator('a+b+c+d+e')).toBe(false);
  });
});

describe('HotkeyManager: регистрация, конфликты и снятие', () => {
  it('регистрирует оба сочетания по умолчанию и вызывает обработчики', () => {
    const adapter = makeAdapter();
    const calls: string[] = [];
    const manager = new HotkeyManager(adapter, {
      toggleOverlay: () => calls.push('toggle'),
      explainScreen: () => calls.push('explain')
    });
    const res = manager.apply(defaultHotkeySettings());
    expect(res.toggleOverlay.state).toBe('ok');
    expect(res.explainScreen.state).toBe('ok');
    expect(res.warning).toBeNull();
    expect(adapter.active.has('commandorcontrol+shift+space')).toBe(true);
    expect(adapter.active.has('commandorcontrol+shift+e')).toBe(true);
    adapter.invoke('CommandOrControl+Shift+Space');
    adapter.invoke('CommandOrControl+Shift+E');
    expect(calls).toEqual(['toggle', 'explain']);
    expect(manager.status(defaultHotkeySettings())).toMatchObject({
      enabled: true,
      toggleOverlayState: 'ok',
      explainScreenState: 'ok',
      warning: null
    });
  });

  it('сообщает конфликт, если сочетание занято другой программой', () => {
    const adapter = makeAdapter(['CommandOrControl+Shift+Space']);
    const manager = new HotkeyManager(adapter, { toggleOverlay: () => undefined, explainScreen: () => undefined });
    const res = manager.apply(defaultHotkeySettings());
    expect(res.toggleOverlay.state).toBe('conflict');
    expect(res.explainScreen.state).toBe('ok');
    expect(res.warning).toContain('CommandOrControl+Shift+Space');
    expect(manager.status(defaultHotkeySettings()).warning).toContain('занято');
  });

  it('ловит внутренний конфликт: одно сочетание на два действия', () => {
    const adapter = makeAdapter();
    const manager = new HotkeyManager(adapter, { toggleOverlay: () => undefined, explainScreen: () => undefined });
    const res = manager.apply({
      enabled: true,
      toggleOverlay: 'CommandOrControl+Shift+E',
      explainScreen: 'CommandOrControl+Shift+E'
    });
    expect(res.toggleOverlay.state).toBe('ok');
    expect(res.explainScreen.state).toBe('conflict');
    expect(adapter.active.size).toBe(1);
  });

  it('некорректное сочетание помечается invalid, но не ломает второе', () => {
    const adapter = makeAdapter();
    const manager = new HotkeyManager(adapter, { toggleOverlay: () => undefined, explainScreen: () => undefined });
    const res = manager.apply({
      enabled: true,
      toggleOverlay: '',
      explainScreen: 'CommandOrControl+Shift+E'
    });
    expect(res.toggleOverlay.state).toBe('invalid');
    expect(res.explainScreen.state).toBe('ok');
    expect(res.warning).toContain('Некорректное сочетание');
  });

  it('выключенный тумблер снимает регистрации', () => {
    const adapter = makeAdapter();
    const manager = new HotkeyManager(adapter, { toggleOverlay: () => undefined, explainScreen: () => undefined });
    manager.apply(defaultHotkeySettings());
    expect(adapter.active.size).toBe(2);
    const res = manager.apply({ ...defaultHotkeySettings(), enabled: false });
    expect(res.toggleOverlay.state).toBe('disabled');
    expect(res.explainScreen.state).toBe('disabled');
    expect(adapter.active.size).toBe(0);
    expect(res.warning).toBeNull();
  });

  it('повторное применение снимает старые сочетания перед регистрацией новых', () => {
    const adapter = makeAdapter();
    const manager = new HotkeyManager(adapter, { toggleOverlay: () => undefined, explainScreen: () => undefined });
    manager.apply(defaultHotkeySettings());
    manager.apply({ enabled: true, toggleOverlay: 'Ctrl+Alt+O', explainScreen: 'Ctrl+Alt+X' });
    expect(adapter.unregisterCalls).toContain('CommandOrControl+Shift+Space');
    expect(adapter.unregisterCalls).toContain('CommandOrControl+Shift+E');
    expect(adapter.active.has('ctrl+alt+o')).toBe(true);
    expect(adapter.active.has('ctrl+alt+x')).toBe(true);
    expect(adapter.active.has('commandorcontrol+shift+space')).toBe(false);
  });

  it('dispose снимает регистрации (для will-quit)', () => {
    const adapter = makeAdapter();
    const manager = new HotkeyManager(adapter, { toggleOverlay: () => undefined, explainScreen: () => undefined });
    manager.apply(defaultHotkeySettings());
    manager.dispose();
    expect(adapter.unregisterAllCalls).toBeGreaterThan(0);
    expect(adapter.active.size).toBe(0);
  });
});

describe('Санитизация настроек хоткеев', () => {
  it('возвращает значения по умолчанию для мусора', () => {
    expect(sanitizeHotkeySettings(null)).toEqual(defaultHotkeySettings());
    expect(sanitizeHotkeySettings({})).toEqual(defaultHotkeySettings());
  });
  it('сохраняет заданные значения и отбрасывает пустые', () => {
    expect(
      sanitizeHotkeySettings({ enabled: false, toggleOverlay: 'Ctrl+Alt+O', explainScreen: '  ' })
    ).toEqual({
      enabled: false,
      toggleOverlay: 'Ctrl+Alt+O',
      explainScreen: defaultHotkeySettings().explainScreen
    });
  });
});
