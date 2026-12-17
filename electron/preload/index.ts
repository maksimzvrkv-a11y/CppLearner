import { contextBridge, ipcRenderer } from 'electron';
import type { AppSettings, CompanionEvent } from '@shared/domain';
import { IPC_CHANNELS, IPC_EVENTS, type CppLearnerApi } from '@shared/ipc-contracts';

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, payload: T): void => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const api: CppLearnerApi = {
  app: {
    info: () => ipcRenderer.invoke(IPC_CHANNELS.appInfo)
  },
  settings: {
    get: () => ipcRenderer.invoke(IPC_CHANNELS.settingsGet),
    update: (patch) => ipcRenderer.invoke(IPC_CHANNELS.settingsUpdate, patch),
    onChanged: (cb) => subscribe<AppSettings>(IPC_EVENTS.settingsChanged, cb)
  },
  toolchain: {
    get: () => ipcRenderer.invoke(IPC_CHANNELS.toolchainGet),
    refresh: () => ipcRenderer.invoke(IPC_CHANNELS.toolchainRefresh),
    validate: (path) => ipcRenderer.invoke(IPC_CHANNELS.toolchainValidate, path),
    sanitizers: () => ipcRenderer.invoke(IPC_CHANNELS.toolchainSanitizers)
  },
  course: {
    get: () => ipcRenderer.invoke(IPC_CHANNELS.courseGet)
  },
  progress: {
    get: () => ipcRenderer.invoke(IPC_CHANNELS.progressGet),
    markTheoryRead: (lessonId) => ipcRenderer.invoke(IPC_CHANNELS.progressMarkTheory, lessonId),
    submitQuiz: (lessonId, answers) => ipcRenderer.invoke(IPC_CHANNELS.progressSubmitQuiz, lessonId, answers),
    recordTask: (lessonId, taskId, passed, error) =>
      ipcRenderer.invoke(IPC_CHANNELS.progressRecordTask, lessonId, taskId, passed, error),
    reset: () => ipcRenderer.invoke(IPC_CHANNELS.progressReset)
  },
  drafts: {
    getAll: () => ipcRenderer.invoke(IPC_CHANNELS.draftsGetAll),
    save: (taskId, code) => ipcRenderer.invoke(IPC_CHANNELS.draftsSave, taskId, code)
  },
  code: {
    run: (req) => ipcRenderer.invoke(IPC_CHANNELS.codeRun, req),
    runTests: (req) => ipcRenderer.invoke(IPC_CHANNELS.codeRunTests, req),
    checkReading: (req) => ipcRenderer.invoke(IPC_CHANNELS.codeCheckReading, req),
    review: (req) => ipcRenderer.invoke(IPC_CHANNELS.codeReview, req),
    assembly: (req) => ipcRenderer.invoke(IPC_CHANNELS.codeAssembly, req),
    format: (req) => ipcRenderer.invoke(IPC_CHANNELS.codeFormat, req)
  },
  project: {
    export: (req) => ipcRenderer.invoke(IPC_CHANNELS.projectExport, req)
  },
  debug: {
    start: (req) => ipcRenderer.invoke(IPC_CHANNELS.debugStart, req),
    action: (req) => ipcRenderer.invoke(IPC_CHANNELS.debugAction, req),
    stop: (sessionId) => ipcRenderer.invoke(IPC_CHANNELS.debugStop, sessionId)
  },
  companion: {
    status: () => ipcRenderer.invoke(IPC_CHANNELS.companionStatus),
    update: (patch) => ipcRenderer.invoke(IPC_CHANNELS.companionUpdate, patch),
    notifyState: (state) => ipcRenderer.invoke(IPC_CHANNELS.companionNotifyState, state),
    setPanelOpen: (open) => ipcRenderer.invoke(IPC_CHANNELS.companionSetPanel, open),
    setMenuOpen: (open) => ipcRenderer.invoke(IPC_CHANNELS.companionSetMenu, open),
    moveBy: (dx, dy) => ipcRenderer.invoke(IPC_CHANNELS.companionMoveBy, dx, dy),
    explainFromOverlay: () => ipcRenderer.invoke(IPC_CHANNELS.companionExplainFromOverlay),
    explainScreen: () => ipcRenderer.invoke(IPC_CHANNELS.companionExplainScreen),
    openMain: () => ipcRenderer.invoke(IPC_CHANNELS.companionOpenMain),
    onEvent: (cb) => subscribe<CompanionEvent>(IPC_EVENTS.companionEvent, cb)
  },
  ai: {
    status: () => ipcRenderer.invoke(IPC_CHANNELS.aiStatus),
    update: (patch) => ipcRenderer.invoke(IPC_CHANNELS.aiUpdate, patch),
    setApiKey: (key) => ipcRenderer.invoke(IPC_CHANNELS.aiSetKey, key),
    explain: (req) => ipcRenderer.invoke(IPC_CHANNELS.aiExplain, req),
    testConnection: () => ipcRenderer.invoke(IPC_CHANNELS.aiTest)
  },
  srs: {
    deck: () => ipcRenderer.invoke(IPC_CHANNELS.deckGet),
    review: (cardId, rating) => ipcRenderer.invoke(IPC_CHANNELS.deckReview, cardId, rating),
    remove: (cardId) => ipcRenderer.invoke(IPC_CHANNELS.deckRemove, cardId),
    getQuiz: () => ipcRenderer.invoke(IPC_CHANNELS.quizGet),
    answerQuiz: (questionId, selectedIndex) =>
      ipcRenderer.invoke(IPC_CHANNELS.quizAnswer, questionId, selectedIndex)
  },
  scratch: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.scratchList),
    create: (templateId, name) => ipcRenderer.invoke(IPC_CHANNELS.scratchCreate, templateId, name),
    save: (req) => ipcRenderer.invoke(IPC_CHANNELS.scratchSave, req),
    rename: (id, name) => ipcRenderer.invoke(IPC_CHANNELS.scratchRename, id, name),
    duplicate: (id) => ipcRenderer.invoke(IPC_CHANNELS.scratchDuplicate, id),
    remove: (id) => ipcRenderer.invoke(IPC_CHANNELS.scratchDelete, id),
    run: (req) => ipcRenderer.invoke(IPC_CHANNELS.scratchRun, req)
  },
  backup: {
    export: () => ipcRenderer.invoke(IPC_CHANNELS.backupExport),
    preview: (text) => ipcRenderer.invoke(IPC_CHANNELS.backupPreview, text),
    import: (req) => ipcRenderer.invoke(IPC_CHANNELS.backupImport, req),
    listAuto: () => ipcRenderer.invoke(IPC_CHANNELS.backupAutoList),
    restoreAuto: (req) => ipcRenderer.invoke(IPC_CHANNELS.backupAutoRestore, req)
  },
  lessons: {
    bookmarks: () => ipcRenderer.invoke(IPC_CHANNELS.lessonBookmarksGet),
    toggleBookmark: (lessonId) => ipcRenderer.invoke(IPC_CHANNELS.lessonBookmarksToggle, lessonId),
    notes: () => ipcRenderer.invoke(IPC_CHANNELS.lessonNotesGet),
    saveNote: (lessonId, text) => ipcRenderer.invoke(IPC_CHANNELS.lessonNotesSave, lessonId, text)
  },
  study: {
    summary: () => ipcRenderer.invoke(IPC_CHANNELS.studySummary)
  },
  hotkeys: {
    status: () => ipcRenderer.invoke(IPC_CHANNELS.hotkeysStatus),
    update: (patch) => ipcRenderer.invoke(IPC_CHANNELS.hotkeysUpdate, patch)
  }
};

contextBridge.exposeInMainWorld('api', api);
