import { app, BrowserWindow, globalShortcut, safeStorage, shell } from 'electron';
import { join } from 'node:path';
import { JsonStore } from './storage';
import { setupIpc, type IpcHandle } from './ipc';
import { CompanionWindowManager } from './companionWindow';
import type { SafeStorageLike } from './secrets';
import { HotkeyManager, type ShortcutAdapter } from './hotkeys';
import type { HotkeyStatus } from '@shared/domain';

// E2E-тесты (и продвинутые пользователи) могут изолировать хранилище через переменную окружения.
if (process.env.CPPLEARNER_USER_DATA) {
  app.setPath('userData', process.env.CPPLEARNER_USER_DATA);
}

let mainWindow: BrowserWindow | null = null;
let ipcHandle: IpcHandle | null = null;
let companions: CompanionWindowManager | null = null;
let hotkeys: HotkeyManager | null = null;
let quitting = false;

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 920,
    minWidth: 1000,
    minHeight: 640,
    show: false,
    backgroundColor: '#0b0f17',
    title: 'CppLearner — современный C++ с нуля',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Внешние ссылки (первоисточники) открываются в системном браузере, не внутри приложения.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  // Запрещаем навигацию окна на произвольные адреса.
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env.ELECTRON_RENDERER_URL;
    if (!devUrl || !url.startsWith(devUrl)) {
      event.preventDefault();
    }
  });

  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'));
  }
}

app.whenReady().then(() => {
  const store = new JsonStore(join(app.getPath('userData'), 'state.json'));
  const state = store.load();

  const persist = (): void => {
    try {
      store.save(state);
    } catch (error) {
      console.error('[CppLearner] Не удалось сохранить состояние:', error);
    }
  };

  // Обёртка над Electron safeStorage: ключ ИИ шифруется средствами ОС и не хранится открытым текстом.
  const safeStorageLike: SafeStorageLike = {
    isEncryptionAvailable: () => safeStorage.isEncryptionAvailable(),
    encryptString: (plain) => safeStorage.encryptString(plain),
    decryptString: (encrypted) => safeStorage.decryptString(encrypted)
  };

  companions = new CompanionWindowManager({
    getAppSettings: () => state.settings,
    getMainWindow: () => mainWindow,
    preloadPath: join(__dirname, '../preload/index.js'),
    rendererUrl: process.env.ELECTRON_RENDERER_URL,
    rendererHtml: join(__dirname, '../renderer/index.html'),
    onPositionChange: (position) => {
      state.settings.companion.position = position;
      persist();
    }
  });

  // Глобальные горячие клавиши: переключение оверлея и «Объяснить экран/буфер».
  const shortcutAdapter: ShortcutAdapter = {
    register: (accelerator, callback) => globalShortcut.register(accelerator, callback),
    unregister: (accelerator) => globalShortcut.unregister(accelerator),
    unregisterAll: () => globalShortcut.unregisterAll(),
    isRegistered: (accelerator) => globalShortcut.isRegistered(accelerator)
  };
  let explainScreenRunner: (() => Promise<void>) | null = null;
  const hotkeyManager = new HotkeyManager(shortcutAdapter, {
    toggleOverlay: () => {
      companions?.toggleOverlay();
    },
    explainScreen: () => {
      void explainScreenRunner?.();
    }
  });
  hotkeys = hotkeyManager;
  const applyHotkeys = (): void => {
    hotkeyManager.apply(state.settings.hotkeys);
  };
  const hotkeysStatus = (): HotkeyStatus => hotkeyManager.status(state.settings.hotkeys);

  ipcHandle = setupIpc({
    state,
    persist,
    contentDir: join(app.getAppPath(), 'content'),
    companions,
    safeStorage: safeStorageLike,
    userDataDir: app.getPath('userData'),
    applyHotkeys,
    hotkeysStatus
  });
  explainScreenRunner = () => ipcHandle?.explainScreen() ?? Promise.resolve();

  createWindow();
  companions.sync();
  // Регистрируем хоткеи после setupIpc (его обработчик explainScreen уже доступен).
  applyHotkeys();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
      companions?.sync();
    }
  });
});

app.on('before-quit', (event) => {
  if (quitting || !ipcHandle) return;
  event.preventDefault();
  quitting = true;
  const handle = ipcHandle;
  invokeShutdown(handle);
});

async function invokeShutdown(handle: IpcHandle): Promise<void> {
  try {
    globalShortcut.unregisterAll();
    await handle.shutdown();
  } catch {
    /* завершаемся даже при ошибке уборки */
  } finally {
    ipcHandle = null;
    app.quit();
  }
}

app.on('will-quit', () => {
  hotkeys?.dispose();
  globalShortcut.unregisterAll();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
