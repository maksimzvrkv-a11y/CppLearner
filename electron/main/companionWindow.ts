// Управление отдельным прозрачным окном-оверлеем пиксельного компаньона.
// Вынесено из index.ts, чтобы main оставался компактным.

import { BrowserWindow, screen } from 'electron';
import type { AppSettings, CompanionEvent, CompanionSettings, CompanionStatus } from '@shared/domain';
import { IPC_EVENTS } from '@shared/ipc-contracts';
import { detectOverlaySupport, resolveCompanionMode } from './companionMode';
import { computeAnchoredBounds, overlayWindowSize } from './companionLayout';

export interface CompanionWindowDeps {
  getAppSettings: () => AppSettings;
  getMainWindow: () => BrowserWindow | null;
  preloadPath: string;
  rendererUrl: string | undefined;
  rendererHtml: string;
  /** Сохранить позицию окна-оверлея в настройках. */
  onPositionChange: (position: { x: number; y: number }) => void;
  overlaySupported?: boolean;
}

/** Менеджер окна-оверлея компаньона и широковещательных событий companion. */
export class CompanionWindowManager {
  private overlayWindow: BrowserWindow | null = null;
  private positionTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly overlaySupported: boolean;
  private disposed = false;
  /** Открыта ли панель (облачко ответа/квиз/индикатор размышления) — влияет на высоту окна. */
  private panelOpen = false;
  /** Открыто ли контекстное меню (ПКМ по персонажу) — также влияет на высоту окна. */
  private menuOpen = false;
  /** Время последнего программного setBounds, чтобы не сохранять его как перетаскивание пользователем. */
  private lastProgrammaticBoundsAt = 0;

  constructor(private readonly deps: CompanionWindowDeps) {
    this.overlaySupported = deps.overlaySupported ?? detectOverlaySupport();
  }

  get settings(): CompanionSettings {
    return this.deps.getAppSettings().companion;
  }

  resolvedMode(): CompanionStatus['resolvedMode'] {
    return resolveCompanionMode(this.settings.mode, this.overlaySupported);
  }

  isOverlayActive(): boolean {
    return Boolean(this.overlayWindow && !this.overlayWindow.isDestroyed());
  }

  status(): CompanionStatus {
    return {
      settings: this.settings,
      overlaySupported: this.overlaySupported,
      resolvedMode: this.resolvedMode(),
      overlayActive: this.isOverlayActive(),
      platform: process.platform
    };
  }

  /** Приводит окно-оверлей в соответствие с текущими настройками (после их изменения). */
  sync(): void {
    if (this.disposed) return;
    const settings = this.settings;
    const mode = this.resolvedMode();
    if (!settings.enabled || mode !== 'overlay') {
      this.closeOverlay();
      return;
    }
    if (!this.overlayWindow || this.overlayWindow.isDestroyed()) {
      this.createOverlay();
    } else {
      this.applyWindowSettings();
    }
  }

  /**
   * Открывает/закрывает панель в оверлее: окно заранее меняет высоту с привязкой к нижней грани,
   * чтобы облачко ответа не обрезалось верхней границей окна.
   */
  setPanelOpen(open: boolean): void {
    if (this.panelOpen === open) return;
    this.panelOpen = open;
    if (this.isOverlayActive()) this.applyWindowSettings();
  }

  /** Открывает/закрывает контекстное меню (ПКМ) в оверлее — расширяет окно от нижней грани. */
  setMenuOpen(open: boolean): void {
    if (this.menuOpen === open) return;
    this.menuOpen = open;
    if (this.isOverlayActive()) this.applyWindowSettings();
  }

  /** Перемещает окно-оверлей относительно текущей позиции (перетаскивание за персонажа). */
  moveBy(dx: number, dy: number): void {
    const win = this.overlayWindow;
    if (!win || win.isDestroyed()) return;
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    const [x, y] = win.getPosition();
    win.setPosition(Math.round(x + dx), Math.round(y + dy));
  }

  /** Рассылает событие компаньона во все окна приложения (main + overlay). */
  broadcast(event: CompanionEvent): void {
    if (this.isOverlayActive()) {
      const opensPanel =
        event.type === 'thinking' ||
        event.type === 'talking' ||
        event.type === 'error' ||
        event.type === 'happy' ||
        event.type === 'quiz' ||
        event.type === 'quiz-result';
      // Расширяем окно до доставки события, чтобы первый кадр облачка уже не обрезался.
      if (opensPanel && !this.panelOpen) {
        this.setPanelOpen(true);
      } else if (event.type === 'dismiss' && this.panelOpen) {
        this.setPanelOpen(false);
      }
    }
    for (const win of BrowserWindow.getAllWindows()) {
      if (win.isDestroyed()) continue;
      win.webContents.send(IPC_EVENTS.companionEvent, event);
    }
  }

  /**
   * Переключает оверлей: если он активен — закрывает, иначе создаёт (при overlay-режиме)
   * или показывает встроенный виджет главного окна. Используется глобальным хоткеем.
   */
  toggleOverlay(): void {
    if (this.disposed) return;
    const settings = this.settings;
    const mode = this.resolvedMode();
    if (!settings.enabled) return;
    if (mode === 'overlay') {
      if (this.isOverlayActive()) {
        this.closeOverlay();
      } else {
        this.createOverlay();
      }
      return;
    }
    // В widget-режиме хоткей просто показывает/фокусирует главное окно (виджет находится в нём).
    const main = this.deps.getMainWindow();
    if (main && !main.isDestroyed()) {
      if (main.isMinimized()) main.restore();
      main.show();
      main.focus();
    }
  }

  /** Рассылает рендерерам актуальные настройки приложения. */
  broadcastSettings(): void {
    const settings = this.deps.getAppSettings();
    for (const win of BrowserWindow.getAllWindows()) {
      if (win.isDestroyed()) continue;
      win.webContents.send(IPC_EVENTS.settingsChanged, settings);
    }
  }

  /** Просит главное окно собрать контекст и выполнить «Объясни» (клик в оверлее / хоткей). */
  requestExplain(clipboardText?: string): void {
    const event: CompanionEvent = {
      type: 'explain-request',
      ...(clipboardText !== undefined ? { clipboardText } : {})
    };
    const main = this.deps.getMainWindow();
    if (main && !main.isDestroyed()) {
      main.webContents.send(IPC_EVENTS.companionEvent, event);
    } else {
      this.broadcast(event);
    }
  }

  openMain(): void {
    const main = this.deps.getMainWindow();
    if (!main || main.isDestroyed()) return;
    if (main.isMinimized()) main.restore();
    main.show();
    main.focus();
  }

  dispose(): void {
    this.disposed = true;
    if (this.positionTimer) {
      clearTimeout(this.positionTimer);
      this.positionTimer = null;
    }
    this.closeOverlay();
  }

  // --- внутреннее ---

  private windowSize(settings: CompanionSettings): { width: number; height: number } {
    return overlayWindowSize(settings, this.panelOpen, this.menuOpen);
  }

  private initialPosition(settings: CompanionSettings, width: number, height: number): { x: number; y: number } {
    if (settings.position) {
      const workArea = screen.getDisplayNearestPoint(settings.position).workArea;
      const maxX = Math.max(workArea.x, workArea.x + workArea.width - width);
      const maxY = Math.max(workArea.y, workArea.y + workArea.height - height);
      return {
        x: Math.min(Math.max(settings.position.x, workArea.x), maxX),
        y: Math.min(Math.max(settings.position.y, workArea.y), maxY)
      };
    }
    const workArea = screen.getPrimaryDisplay().workArea;
    return {
      x: workArea.x + workArea.width - width - 24,
      y: workArea.y + workArea.height - height - 24
    };
  }

  private createOverlay(): void {
    const settings = this.settings;
    // Новое окно стартует в свёрнутом виде (без облачка и меню); панель/меню откроются по событию/ПКМ.
    this.panelOpen = false;
    this.menuOpen = false;
    const { width, height } = this.windowSize(settings);
    const { x, y } = this.initialPosition(settings, width, height);

    const win = new BrowserWindow({
      width,
      height,
      x,
      y,
      show: false,
      transparent: true,
      frame: false,
      resizable: false,
      movable: true,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      hasShadow: false,
      alwaysOnTop: settings.alwaysOnTop,
      backgroundColor: '#00000000',
      title: 'CppLearner Companion',
      webPreferences: {
        preload: this.deps.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true
      }
    });
    this.overlayWindow = win;

    if (settings.alwaysOnTop) win.setAlwaysOnTop(true, 'floating');

    win.once('ready-to-show', () => {
      if (!win.isDestroyed()) win.showInactive();
    });
    win.on('closed', () => {
      if (this.overlayWindow === win) this.overlayWindow = null;
    });
    win.on('move', () => {
      this.schedulePositionSave(win);
    });

    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (event, url) => {
      const devUrl = this.deps.rendererUrl;
      if (!devUrl || !url.startsWith(devUrl)) event.preventDefault();
    });

    if (this.deps.rendererUrl) {
      const url = new URL(this.deps.rendererUrl);
      url.searchParams.set('overlay', '1');
      void win.loadURL(url.toString());
    } else {
      void win.loadFile(this.deps.rendererHtml, { query: { overlay: '1' } });
    }
  }

  private schedulePositionSave(win: BrowserWindow): void {
    if (this.positionTimer) clearTimeout(this.positionTimer);
    this.positionTimer = setTimeout(() => {
      this.positionTimer = null;
      if (win.isDestroyed()) return;
      // Программное изменение размера/позиции (раскрытие облачка, смена масштаба) —
      // не перетаскивание пользователем, позицию не перезаписываем.
      if (Date.now() - this.lastProgrammaticBoundsAt < 450) return;
      const [x, y] = win.getPosition();
      this.deps.onPositionChange({ x, y });
    }, 350);
  }

  private applyWindowSettings(): void {
    const win = this.overlayWindow;
    if (!win || win.isDestroyed()) return;
    const settings = this.settings;
    win.setAlwaysOnTop(settings.alwaysOnTop, 'floating');
    const target = this.windowSize(settings);
    const bounds = win.getBounds();
    const workArea = screen.getDisplayMatching(bounds).workArea;
    const next = computeAnchoredBounds(bounds, target, workArea);
    if (
      next.x !== bounds.x ||
      next.y !== bounds.y ||
      next.width !== bounds.width ||
      next.height !== bounds.height
    ) {
      this.lastProgrammaticBoundsAt = Date.now();
      win.setBounds(next, false);
    }
  }

  private closeOverlay(): void {
    const win = this.overlayWindow;
    this.overlayWindow = null;
    this.panelOpen = false;
    if (win && !win.isDestroyed()) win.close();
  }
}
