// Бэкап и перенос прогресса CppLearner: формат .cpplearner-backup.json, SHA-256,
// строгая схема Zod, режимы Replace/Merge, локальные автобэкапы с ротацией.
// API-ключи (safeStorage) НИКОГДА не попадают в бэкап и не затираются при импорте.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { z } from 'zod';
import {
  BACKUP_FORMAT_VERSION,
  type AiSettings,
  type AutoBackupInfo,
  type BackupExportReport,
  type BackupFile,
  type BackupImportOptions,
  type BackupImportPreviewResult,
  type BackupImportResult,
  type BackupPayload,
  type BackupPreview,
  type CompanionSettings,
  type HotkeySettings,
  type LessonBookmark,
  type LessonNote,
  type ScratchSnippet,
  type SrsCard,
  type UserProgress
} from '@shared/domain';
import { defaultSettings, type PersistedState } from './storage';

export const BACKUP_EXT = '.cpplearner-backup.json';
export const MAX_BACKUP_SNIPPETS = 200;
export const MAX_AUTOBACKUPS = 7;

/** Канонический JSON для расчёта контрольной суммы (ключи отсортированы рекурсивно). */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(obj[key])}`).join(',')}}`;
}

export function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export function computePayloadChecksum(payload: BackupPayload): string {
  return sha256Hex(canonicalJson(payload));
}

// --- Zod-схемы ---

const scratchFileSchema = z.object({
  name: z.string().min(1).max(160),
  content: z.string().max(400_000)
});

const snippetSchema = z.object({
  id: z.string().min(1).max(120),
  name: z.string().min(1).max(160),
  templateId: z.string().max(60).default('empty'),
  files: z.array(scratchFileSchema).min(1).max(30),
  projectType: z.string().max(40).default('cpp'),
  standard: z.enum(['c++20', 'c++23']).default('c++23'),
  stdin: z.string().max(100_000).default(''),
  sanitizersEnabled: z.boolean().default(false),
  createdAt: z.string().max(64).default(''),
  updatedAt: z.string().max(64).default('')
});

const srsCardSchema = z.object({
  id: z.string().min(1).max(120),
  term: z.string().max(400),
  question: z.string().max(2000),
  answer: z.string().max(4000),
  lessonId: z.string().max(80).optional(),
  taskId: z.string().max(120).optional(),
  createdAt: z.string().max(64),
  due: z.string().max(64),
  lastReview: z.string().max(64).nullable(),
  stability: z.number().finite(),
  difficulty: z.number().finite(),
  elapsedDays: z.number().finite(),
  scheduledDays: z.number().finite(),
  reps: z.number().int().nonnegative(),
  lapses: z.number().int().nonnegative(),
  state: z.enum(['new', 'learning', 'review', 'relearning'])
});

const payloadSchema = z.object({
  progress: z
    .object({
      lessons: z.record(
        z.string(),
        z.object({
          theoryRead: z.boolean(),
          quizPassed: z.boolean(),
          tasks: z.record(
            z.string(),
            z.object({
              status: z.enum(['none', 'attempted', 'passed']),
              attempts: z.number().int().nonnegative(),
              lastError: z.string().max(1000).optional(),
              updatedAt: z.string().max(64)
            })
          ),
          updatedAt: z.string().max(64)
        })
      )
    })
    .default({ lessons: {} }),
  drafts: z.record(z.string(), z.string().max(400_000)).default({}),
  srs: z.object({ cards: z.array(srsCardSchema).max(5000) }).default({ cards: [] }),
  snippets: z.array(snippetSchema).max(MAX_BACKUP_SNIPPETS).default([]),
  bookmarks: z
    .array(z.object({ lessonId: z.string().min(1).max(80), createdAt: z.string().max(64) }))
    .max(500)
    .default([]),
  notes: z
    .array(z.object({ lessonId: z.string().min(1).max(80), text: z.string().max(20_000), updatedAt: z.string().max(64) }))
    .max(500)
    .default([]),
  activity: z.record(z.string(), z.number().int().nonnegative()).default({}),
  settings: z
    .object({
      theme: z.string().max(40),
      reducedMotion: z.boolean(),
      expandedModules: z.array(z.string()).nullable(),
      sanitizersEnabled: z.boolean(),
      runTimeoutMs: z.number(),
      compileTimeoutMs: z.number(),
      companion: z.record(z.string(), z.unknown()),
      ai: z.record(z.string(), z.unknown()),
      hotkeys: z.record(z.string(), z.unknown()),
      bookmarksOnly: z.boolean(),
      compilerPath: z.string().nullable(),
      clangTidyPath: z.string().nullable(),
      clangFormatPath: z.string().nullable()
    })
    .passthrough()
});

const backupFileSchema = z
  .object({
    format: z.literal('cpplearner-backup'),
    formatVersion: z.literal(1),
    appVersion: z.string().max(40),
    exportedAt: z.string().max(64),
    checksum: z.string().length(64),
    checksumAlgorithm: z.literal('sha256').optional(),
    payload: payloadSchema
  })
  .strict();

export function makePreview(payload: BackupPayload, meta?: { appVersion?: string; exportedAt?: string }): BackupPreview {
  const progressLessons = Object.keys(payload.progress.lessons).length;
  let progressTasks = 0;
  for (const lesson of Object.values(payload.progress.lessons)) {
    progressTasks += Object.keys(lesson.tasks ?? {}).length;
  }
  return {
    appVersion: meta?.appVersion ?? '',
    exportedAt: meta?.exportedAt ?? '',
    progressLessons,
    progressTasks,
    drafts: Object.keys(payload.drafts).length,
    cards: payload.srs.cards.length,
    snippets: payload.snippets.length,
    bookmarks: payload.bookmarks.length,
    notes: payload.notes.length
  };
}

export interface BuildBackupOptions {
  appVersion: string;
  now?: Date;
}

/** Собирает объект бэкапа из текущего состояния (без API-ключей). */
export function buildBackupFile(state: PersistedState, options: BuildBackupOptions): BackupFile {
  const now = options.now ?? new Date();
  const settings = state.settings;
  const payload: BackupPayload = {
    progress: structuredCloneSafe(state.progress),
    drafts: { ...state.drafts },
    srs: { cards: structuredCloneSafe(state.srs.cards) },
    snippets: structuredCloneSafe(state.snippets),
    bookmarks: structuredCloneSafe(state.bookmarks),
    notes: structuredCloneSafe(state.notes),
    activity: { ...state.activity },
    settings: {
      theme: settings.theme,
      reducedMotion: settings.reducedMotion,
      expandedModules: settings.expandedModules,
      sanitizersEnabled: settings.sanitizersEnabled,
      runTimeoutMs: settings.runTimeoutMs,
      compileTimeoutMs: settings.compileTimeoutMs,
      companion: structuredCloneSafe(settings.companion),
      ai: {
        provider: settings.ai.provider,
        baseUrl: settings.ai.baseUrl,
        model: settings.ai.model,
        timeoutMs: settings.ai.timeoutMs,
        visionEnabled: settings.ai.visionEnabled
      },
      hotkeys: structuredCloneSafe(settings.hotkeys),
      bookmarksOnly: settings.bookmarksOnly,
      compilerPath: settings.compilerPath,
      clangTidyPath: settings.clangTidyPath,
      clangFormatPath: settings.clangFormatPath
    }
  };
  return {
    format: 'cpplearner-backup',
    formatVersion: BACKUP_FORMAT_VERSION,
    appVersion: options.appVersion,
    exportedAt: now.toISOString(),
    checksum: computePayloadChecksum(payload),
    checksumAlgorithm: 'sha256',
    payload
  };
}

function structuredCloneSafe<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function serializeBackup(file: BackupFile): string {
  return JSON.stringify(file, null, 2);
}

export interface ParseBackupResult {
  ok: boolean;
  error?: string;
  checksumMismatch?: boolean;
  backup?: BackupFile;
}

/** Разбирает и валидирует файл бэкапа (SHA-256 по сырому payload + Zod-схема). */
export function parseBackup(text: string): ParseBackupResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: 'Файл бэкапа повреждён: это не корректный JSON.' };
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const record = raw as Record<string, unknown>;
    if (
      record.format === 'cpplearner-backup' &&
      typeof record.checksum === 'string' &&
      record.checksum.length === 64 &&
      record.payload &&
      typeof record.payload === 'object'
    ) {
      const expected = computePayloadChecksum(record.payload as BackupPayload);
      if (record.checksum.toLowerCase() !== expected.toLowerCase()) {
        return {
          ok: false,
          checksumMismatch: true,
          error: 'Контрольная сумма SHA-256 не совпадает: файл бэкапа изменён или повреждён.'
        };
      }
    }
  }
  const parsed = backupFileSchema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return {
      ok: false,
      error: `Файл не является бэкапом CppLearner или повреждён: ${first?.path.join('.') || 'payload'} — ${first?.message || 'ошибка схемы'}`
    };
  }
  const file = parsed.data as unknown as BackupFile;
  const expected = computePayloadChecksum(file.payload as BackupPayload);
  if (file.checksum.toLowerCase() !== expected.toLowerCase()) {
    return {
      ok: false,
      checksumMismatch: true,
      error: 'Контрольная сумма SHA-256 не совпадает: файл бэкапа изменён или повреждён.'
    };
  }
  return { ok: true, backup: file };
}

export function previewBackupText(text: string): BackupImportPreviewResult {
  const res = parseBackup(text);
  if (!res.ok || !res.backup) {
    return { ok: false, error: res.error, checksumMismatch: res.checksumMismatch === true };
  }
  return {
    ok: true,
    checksumValid: true,
    preview: makePreview(res.backup.payload, {
      appVersion: res.backup.appVersion,
      exportedAt: res.backup.exportedAt
    })
  };
}

// --- Импорт: Replace и Merge ---

function mergeProgress(local: UserProgress, incoming: UserProgress): UserProgress {
  const lessons: UserProgress['lessons'] = { ...local.lessons };
  for (const [lessonId, remote] of Object.entries(incoming.lessons)) {
    const current = lessons[lessonId];
    if (!current) {
      lessons[lessonId] = remote;
      continue;
    }
    const remoteTime = Date.parse(remote.updatedAt || '') || 0;
    const localTime = Date.parse(current.updatedAt || '') || 0;
    // Базовая теория/квиз: более свежий прогресс сохраняем, но не теряем уже пройденное.
    const theoryRead = current.theoryRead || remote.theoryRead;
    const quizPassed = current.quizPassed || remote.quizPassed;
    const tasks: typeof current.tasks = { ...current.tasks };
    for (const [taskId, remoteTask] of Object.entries(remote.tasks ?? {})) {
      const localTask = tasks[taskId];
      if (!localTask) {
        tasks[taskId] = remoteTask;
        continue;
      }
      if (localTask.status === 'passed') continue;
      if (remoteTask.status === 'passed') {
        tasks[taskId] = remoteTask;
        continue;
      }
      // Ни одна не passed: берём более свежую попытку.
      const rTime = Date.parse(remoteTask.updatedAt || '') || 0;
      const lTime = Date.parse(localTask.updatedAt || '') || 0;
      if (rTime > lTime) tasks[taskId] = remoteTask;
    }
    lessons[lessonId] = {
      theoryRead,
      quizPassed,
      tasks,
      updatedAt: remoteTime > localTime ? remote.updatedAt : current.updatedAt
    };
  }
  return { lessons };
}

function mergeCards(local: SrsCard[], incoming: SrsCard[]): SrsCard[] {
  const byId = new Map(local.map((card) => [card.id, card]));
  for (const card of incoming) {
    const existing = byId.get(card.id);
    if (!existing) {
      byId.set(card.id, card);
      continue;
    }
    const incomingNewer = (Date.parse(card.lastReview ?? card.createdAt) || 0) > (Date.parse(existing.lastReview ?? existing.createdAt) || 0);
    if (incomingNewer) byId.set(card.id, card);
  }
  return [...byId.values()];
}

/** Объединяет сниппеты: при совпадении имён — копия с суффиксом. */
function mergeSnippets(local: ScratchSnippet[], incoming: ScratchSnippet[]): ScratchSnippet[] {
  const result = [...local];
  const usedNames = new Map(result.map((item) => [item.name.toLowerCase(), item]));
  const usedIds = new Set(result.map((item) => item.id));
  for (const remote of incoming) {
    const sameName = usedNames.get(remote.name.toLowerCase());
    if (sameName) {
      // Конфликт имён — добавляем копию с суффиксом; id тоже должен быть уникальным.
      let candidateName = `${remote.name} (из бэкапа)`;
      let n = 2;
      while (usedNames.has(candidateName.toLowerCase())) {
        candidateName = `${remote.name} (из бэкапа ${n})`;
        n += 1;
      }
      let candidateId = usedIds.has(remote.id) ? `${remote.id}-b${n}` : remote.id;
      while (usedIds.has(candidateId)) {
        candidateId = `${remote.id}-b${Date.now().toString(36)}`;
      }
      const copy = { ...structuredCloneSafe(remote), id: candidateId, name: candidateName };
      result.push(copy);
      usedNames.set(candidateName.toLowerCase(), copy);
      usedIds.add(candidateId);
      continue;
    }
    let candidateId = remote.id;
    while (usedIds.has(candidateId)) candidateId = `${remote.id}-b${Date.now().toString(36)}`;
    const entry = { ...structuredCloneSafe(remote), id: candidateId };
    result.push(entry);
    usedNames.set(entry.name.toLowerCase(), entry);
    usedIds.add(candidateId);
  }
  return result;
}

function mergeBookmarks(local: LessonBookmark[], incoming: LessonBookmark[]): LessonBookmark[] {
  const seen = new Set(local.map((item) => item.lessonId));
  return [...local, ...incoming.filter((item) => !seen.has(item.lessonId))];
}

function mergeNotes(local: LessonNote[], incoming: LessonNote[]): LessonNote[] {
  const byLesson = new Map(local.map((item) => [item.lessonId, item]));
  for (const note of incoming) {
    const existing = byLesson.get(note.lessonId);
    if (!existing || (Date.parse(note.updatedAt) || 0) > (Date.parse(existing.updatedAt) || 0)) {
      byLesson.set(note.lessonId, note);
    }
  }
  return [...byLesson.values()];
}

function mergeActivity(local: Record<string, number>, incoming: Record<string, number>): Record<string, number> {
  const next: Record<string, number> = { ...local };
  for (const [key, count] of Object.entries(incoming)) {
    next[key] = Math.max(next[key] ?? 0, count);
  }
  return next;
}

/** Применяет импорт к состоянию. API-ключ (aiKeyEncrypted) не затрагивается никогда. */
export function applyBackupImport(
  state: PersistedState,
  backup: BackupFile,
  options: BackupImportOptions
): { state: PersistedState; preview: BackupPreview } {
  const incoming = backup.payload;
  const keepToolchain = options.keepToolchainPaths !== false;
  const defaults = defaultSettings();
  const incomingSettings = incoming.settings;
  const incomingCompanion: CompanionSettings = {
    ...defaults.companion,
    ...(incomingSettings.companion as Partial<CompanionSettings>)
  };
  const incomingAi: AiSettings = {
    ...defaults.ai,
    ...(incomingSettings.ai as Partial<AiSettings>)
  };
  const incomingHotkeys: HotkeySettings = {
    ...defaults.hotkeys,
    ...(incomingSettings.hotkeys as Partial<HotkeySettings>)
  };

  if (options.mode === 'replace') {
    const importedSettings = {
      ...defaults,
      theme: incomingSettings.theme as PersistedState['settings']['theme'],
      reducedMotion: incomingSettings.reducedMotion,
      expandedModules: incomingSettings.expandedModules,
      sanitizersEnabled: incomingSettings.sanitizersEnabled,
      runTimeoutMs: incomingSettings.runTimeoutMs,
      compileTimeoutMs: incomingSettings.compileTimeoutMs,
      companion: incomingCompanion,
      ai: incomingAi,
      hotkeys: incomingHotkeys,
      bookmarksOnly: incomingSettings.bookmarksOnly,
      compilerPath: keepToolchain ? state.settings.compilerPath : incomingSettings.compilerPath,
      clangTidyPath: keepToolchain ? state.settings.clangTidyPath : incomingSettings.clangTidyPath,
      clangFormatPath: keepToolchain ? state.settings.clangFormatPath : incomingSettings.clangFormatPath
    };
    const next: PersistedState = {
      ...state,
      settings: importedSettings,
      progress: structuredCloneSafe(incoming.progress),
      drafts: { ...incoming.drafts },
      srs: { cards: structuredCloneSafe(incoming.srs.cards) },
      snippets: structuredCloneSafe(incoming.snippets),
      bookmarks: structuredCloneSafe(incoming.bookmarks),
      notes: structuredCloneSafe(incoming.notes),
      activity: { ...incoming.activity },
      aiKeyEncrypted: state.aiKeyEncrypted
    };
    return { state: next, preview: makePreview(incoming, { appVersion: backup.appVersion, exportedAt: backup.exportedAt }) };
  }

  // Merge
  const mergedSettings: PersistedState['settings'] = {
    ...state.settings,
    theme: incomingSettings.theme as PersistedState['settings']['theme'],
    reducedMotion: incomingSettings.reducedMotion,
    expandedModules: incomingSettings.expandedModules,
    sanitizersEnabled: incomingSettings.sanitizersEnabled,
    runTimeoutMs: incomingSettings.runTimeoutMs,
    compileTimeoutMs: incomingSettings.compileTimeoutMs,
    companion: incomingCompanion,
    ai: incomingAi,
    hotkeys: incomingHotkeys,
    bookmarksOnly: incomingSettings.bookmarksOnly,
    compilerPath: keepToolchain ? state.settings.compilerPath : incomingSettings.compilerPath,
    clangTidyPath: keepToolchain ? state.settings.clangTidyPath : incomingSettings.clangTidyPath,
    clangFormatPath: keepToolchain ? state.settings.clangFormatPath : incomingSettings.clangFormatPath
  };
  const next: PersistedState = {
    ...state,
    settings: mergedSettings,
    progress: mergeProgress(state.progress, incoming.progress),
    drafts: { ...incoming.drafts, ...state.drafts },
    srs: { cards: mergeCards(state.srs.cards, incoming.srs.cards) },
    snippets: mergeSnippets(state.snippets, incoming.snippets),
    bookmarks: mergeBookmarks(state.bookmarks, incoming.bookmarks),
    notes: mergeNotes(state.notes, incoming.notes),
    activity: mergeActivity(state.activity, incoming.activity),
    aiKeyEncrypted: state.aiKeyEncrypted
  };
  return { state: next, preview: makePreview(incoming, { appVersion: backup.appVersion, exportedAt: backup.exportedAt }) };
}

// --- Локальные автобэкапы с ротацией ---

export interface AutoBackupOptions {
  dir: string;
  reason: string;
  maxFiles?: number;
  now?: Date;
  appVersion: string;
}

export function autoBackupDir(userDataDir: string): string {
  return join(userDataDir, 'backups');
}

function timestampSlug(date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}-${String(date.getMilliseconds()).padStart(3, '0')}`;
}

/** Создаёт локальный автобэкап в userData/backups и ротирует старые файлы. */
export function createAutoBackup(state: PersistedState, options: AutoBackupOptions): AutoBackupInfo {
  const dir = options.dir;
  const maxFiles = Math.max(1, options.maxFiles ?? MAX_AUTOBACKUPS);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const now = options.now ?? new Date();
  const reason = options.reason.replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 40) || 'snapshot';
  const file = buildBackupFile(state, { appVersion: options.appVersion, now });
  const fileName = `auto-${timestampSlug(now)}-${reason}${BACKUP_EXT}`;
  const filePath = join(dir, fileName);
  writeFileSync(filePath, serializeBackup(file), 'utf8');

  // Ротация: оставляем только последние maxFiles файлов автобэкапов.
  const entries = listAutoBackups(dir);
  for (const entry of entries.slice(maxFiles)) {
    try {
      rmSync(entry.path, { force: true });
    } catch {
      /* удалить не удалось — не критично */
    }
  }
  return {
    fileName,
    path: filePath,
    createdAt: now.toISOString(),
    sizeBytes: Buffer.byteLength(serializeBackup(file), 'utf8'),
    reason
  };
}

/** Список локальных автобэкапов, свежие сверху. */
export function listAutoBackups(dir: string): AutoBackupInfo[] {
  if (!existsSync(dir)) return [];
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  const items: AutoBackupInfo[] = [];
  for (const name of names) {
    if (!name.startsWith('auto-') || !name.endsWith(BACKUP_EXT)) continue;
    const path = join(dir, name);
    try {
      const stat = statSync(path);
      const reason = name.slice('auto-'.length, name.length - BACKUP_EXT.length).replace(/^\d{8}-\d{6}-\d{3}-/, '');
      items.push({
        fileName: basename(name),
        path,
        createdAt: stat.mtime.toISOString(),
        sizeBytes: stat.size,
        reason
      });
    } catch {
      /* файл мог исчезнуть */
    }
  }
  items.sort((a, b) => (a.fileName < b.fileName ? 1 : a.fileName > b.fileName ? -1 : 0));
  return items;
}

export function readAutoBackup(dir: string, fileName: string): string {
  const safe = basename(fileName);
  if (!safe.startsWith('auto-') || !safe.endsWith(BACKUP_EXT)) {
    throw new Error('Недопустимое имя файла автобэкапа');
  }
  const path = join(dir, safe);
  if (!existsSync(path)) throw new Error('Файл автобэкапа не найден');
  return readFileSync(path, 'utf8');
}

/** Экспорт через диалог сохранения (deps для тестов). */
export interface BackupDeps {
  showSaveDialog: (defaultName: string) => Promise<string | null>;
}

export async function exportBackupToFile(
  state: PersistedState,
  appVersion: string,
  deps: BackupDeps,
  now?: Date
): Promise<BackupExportReport> {
  try {
    const dateSlug = (now ?? new Date()).toISOString().slice(0, 10);
    const defaultName = `cpplearner-backup-${dateSlug}${BACKUP_EXT}`;
    const target = await deps.showSaveDialog(defaultName);
    if (!target) return { ok: false, canceled: true, error: 'Экспорт отменён' };
    const file = buildBackupFile(state, { appVersion, now });
    writeFileSync(target, serializeBackup(file), 'utf8');
    return {
      ok: true,
      path: target,
      fileName: basename(target),
      checksum: file.checksum,
      counts: makePreview(file.payload, { appVersion, exportedAt: file.exportedAt })
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export function makeImportResult(
  ok: boolean,
  extra: Partial<BackupImportResult> = {}
): BackupImportResult {
  return { ok, ...extra };
}

/** Применяет текст бэкапа к состоянию с проверкой SHA-256. */
export function importBackupText(
  state: PersistedState,
  text: string,
  options: BackupImportOptions
): { result: BackupImportResult; state?: PersistedState } {
  const parsed = parseBackup(text);
  if (!parsed.ok || !parsed.backup) {
    return {
      result: makeImportResult(false, { error: parsed.error, mode: options.mode })
    };
  }
  try {
    const applied = applyBackupImport(state, parsed.backup, options);
    const nextState = applied.state;
    const appliedPreview: BackupPreview = {
      appVersion: backupVersionString(parsed.backup.appVersion),
      exportedAt: parsed.backup.exportedAt,
      progressLessons: Object.keys(nextState.progress.lessons).length,
      progressTasks: Object.values(nextState.progress.lessons).reduce(
        (sum, lesson) => sum + Object.keys(lesson.tasks ?? {}).length,
        0
      ),
      drafts: Object.keys(nextState.drafts).length,
      cards: nextState.srs.cards.length,
      snippets: nextState.snippets.length,
      bookmarks: nextState.bookmarks.length,
      notes: nextState.notes.length
    };
    return {
      result: makeImportResult(true, {
        mode: options.mode,
        preview: applied.preview,
        applied: appliedPreview
      }),
      state: nextState
    };
  } catch (error) {
    return { result: makeImportResult(false, { error: error instanceof Error ? error.message : String(error), mode: options.mode }) };
  }
}

function backupVersionString(value: string): string {
  return value.trim().slice(0, 40);
}

export { BACKUP_FORMAT_VERSION };
