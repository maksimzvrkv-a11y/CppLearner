// Регистрация глобальных горячих клавиш (Electron globalShortcut) с обработкой конфликтов.
// Чистая логика вынесена за интерфейс HotkeyRegistry, чтобы тестировать без Electron.

import type { HotkeyRegistrationState, HotkeySettings, HotkeyStatus } from '@shared/domain';

export interface ShortcutAdapter {
  register(accelerator: string, callback: () => void): boolean;
  unregister(accelerator: string): void;
  unregisterAll(): void;
  isRegistered(accelerator: string): boolean;
}

export type HotkeyAction = 'toggleOverlay' | 'explainScreen';

export interface HotkeyHandlers {
  toggleOverlay: () => void;
  explainScreen: () => void;
}

/** Допустимая строка ускорителя Electron: модификатор(ы) + клавиша (пример: CommandOrControl+Shift+Space). */
const ACCELERATOR_RE = /^(?:(?:CommandOrControl|CmdOrCtrl|Command|Cmd|Control|Ctrl|Alt|AltGr|Option|Shift|Super|Meta)\+)*[A-Za-z0-9!@#$%^&*()_\-=[\]{};':",.<>/?|~` ]+$/;

export function isValidAccelerator(accelerator: string): boolean {
  const trimmed = accelerator.trim();
  if (trimmed.length === 0 || trimmed.length > 80) return false;
  if (!ACCELERATOR_RE.test(trimmed)) return false;
  const parts = trimmed.split('+').map((p) => p.trim()).filter((p) => p.length > 0);
  const key = parts[parts.length - 1];
  if (!key) return false;
  const modifiers = parts.slice(0, -1);
  // Клавиша не должна быть пустой или повторять модификатор.
  if (modifiers.some((m) => m.toLowerCase() === key.toLowerCase())) return false;
  return true;
}

export interface HotkeyRegistration {
  state: HotkeyRegistrationState;
  accelerator: string;
  message: string | null;
}

export interface HotkeyApplyResult {
  toggleOverlay: HotkeyRegistration;
  explainScreen: HotkeyRegistration;
  /** Глобальный предупреждающий текст для UI, если что-то не зарегистрировано. */
  warning: string | null;
}

/**
 * Менеджер глобальных хоткеев: умеет безопасно перерегистрировать сочетания,
 * сообщать о конфликтах (занято другой программой или дублируется внутри приложения)
 * и снимать все регистрации при выходе.
 */
export class HotkeyManager {
  private registered: Record<HotkeyAction, string | null> = { toggleOverlay: null, explainScreen: null };
  private state: Record<HotkeyAction, HotkeyRegistrationState> = { toggleOverlay: 'disabled', explainScreen: 'disabled' };
  private lastResult: HotkeyApplyResult = {
    toggleOverlay: { state: 'disabled', accelerator: '', message: null },
    explainScreen: { state: 'disabled', accelerator: '', message: null },
    warning: null
  };

  constructor(
    private readonly adapter: ShortcutAdapter,
    private readonly handlers: HotkeyHandlers
  ) {}

  /** Применяет настройки хоткеев: снимает старые и регистрирует новые. */
  apply(settings: HotkeySettings): HotkeyApplyResult {
    // Снимаем все ранее зарегистрированные этим менеджером сочетания.
    for (const action of ['toggleOverlay', 'explainScreen'] as const) {
      const accel = this.registered[action];
      if (accel) {
        try {
          this.adapter.unregister(accel);
        } catch {
          /* хост уже мог снять регистрацию */
        }
      }
      this.registered[action] = null;
    }

    const result: HotkeyApplyResult = {
      toggleOverlay: this.registerOne('toggleOverlay', settings.toggleOverlay, settings.enabled),
      explainScreen: this.registerOne('explainScreen', settings.explainScreen, settings.enabled),
      warning: null
    };

    // Внутри приложения одно и то же сочетание на два действия — конфликт.
    if (result.toggleOverlay.state === 'ok' && result.explainScreen.state === 'ok') {
      const a = settings.toggleOverlay.trim().toLowerCase();
      const b = settings.explainScreen.trim().toLowerCase();
      if (a === b) {
        // Снимаем второе действие, оставляя первое.
        const accel = this.registered.explainScreen;
        if (accel) this.adapter.unregister(accel);
        this.registered.explainScreen = null;
        result.explainScreen = {
          state: 'conflict',
          accelerator: settings.explainScreen.trim(),
          message: 'Сочетание уже занято действием «Оверлей».'
        };
      }
    }

    const warnings: string[] = [];
    if (result.toggleOverlay.state === 'conflict') {
      warnings.push(`«${settings.toggleOverlay}» занято другой программой — переключение оверлея недоступно.`);
    }
    if (result.toggleOverlay.state === 'invalid') {
      warnings.push('Некорректное сочетание для переключения оверлея.');
    }
    if (result.explainScreen.state === 'conflict') {
      warnings.push(`«${settings.explainScreen}» занято — «Объяснить экран/буфер» по хоткею недоступно.`);
    }
    if (result.explainScreen.state === 'invalid') {
      warnings.push('Некорректное сочетание для «Объяснить экран/буфер».');
    }
    result.warning = warnings.length > 0 ? warnings.join(' ') : null;

    this.state = {
      toggleOverlay: result.toggleOverlay.state,
      explainScreen: result.explainScreen.state
    };
    this.lastResult = result;
    return result;
  }

  status(settings: HotkeySettings): HotkeyStatus {
    return {
      enabled: settings.enabled,
      toggleOverlay: settings.toggleOverlay,
      explainScreen: settings.explainScreen,
      toggleOverlayState: this.state.toggleOverlay,
      explainScreenState: this.state.explainScreen,
      warning: this.lastResult.warning
    };
  }

  /** Снимает все зарегистрированные хоткеи (вызывать на will-quit). */
  dispose(): void {
    for (const action of ['toggleOverlay', 'explainScreen'] as const) {
      const accel = this.registered[action];
      if (accel) {
        try {
          this.adapter.unregister(accel);
        } catch {
          /* игнорируем */
        }
      }
      this.registered[action] = null;
    }
    try {
      this.adapter.unregisterAll();
    } catch {
      /* игнорируем */
    }
  }

  private registerOne(action: HotkeyAction, accelerator: string, enabled: boolean): HotkeyRegistration {
    const accel = accelerator.trim();
    if (!enabled) {
      return { state: 'disabled', accelerator: accel, message: null };
    }
    if (!isValidAccelerator(accel)) {
      return { state: 'invalid', accelerator: accel, message: 'Некорректное сочетание клавиш.' };
    }
    let ok = false;
    try {
      ok = this.adapter.register(accel, () => this.handlers[action]());
    } catch {
      ok = false;
    }
    if (!ok) {
      return {
        state: 'conflict',
        accelerator: accel,
        message: `Сочетание «${accel}» уже занято другой программой.`
      };
    }
    this.registered[action] = accel;
    return { state: 'ok', accelerator: accel, message: null };
  }
}

export function defaultHotkeySettings(): HotkeySettings {
  return {
    enabled: true,
    toggleOverlay: 'CommandOrControl+Shift+Space',
    explainScreen: 'CommandOrControl+Shift+E'
  };
}

export function sanitizeHotkeySettings(raw: unknown): HotkeySettings {
  const def = defaultHotkeySettings();
  if (!raw || typeof raw !== 'object') return def;
  const r = raw as Record<string, unknown>;
  const toggleOverlay = typeof r.toggleOverlay === 'string' && r.toggleOverlay.trim().length > 0 ? r.toggleOverlay.trim().slice(0, 80) : def.toggleOverlay;
  const explainScreen = typeof r.explainScreen === 'string' && r.explainScreen.trim().length > 0 ? r.explainScreen.trim().slice(0, 80) : def.explainScreen;
  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : def.enabled,
    toggleOverlay,
    explainScreen
  };
}
