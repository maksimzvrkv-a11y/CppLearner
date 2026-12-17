import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  AI_PROVIDER_DEFAULTS,
  type AiProviderKind,
  type AiSettings,
  type AppSettings,
  type CompanionModeSetting,
  type CompanionPreset,
  type CompanionSettings,
  type LessonBookmark,
  type LessonNote,
  type ScratchSnippet,
  type SrsCard,
  type SrsCardState,
  type UserProgress
} from '@shared/domain';
import { sanitizeBookmarks, sanitizeNotes } from '@shared/lessonExtras';
import { sanitizeSnippets } from '@shared/scratchpad';
import { sanitizeActivity } from '@shared/studyStats';
import { defaultHotkeySettings, sanitizeHotkeySettings } from './hotkeys';

export interface PersistedState {
  version: 1;
  settings: AppSettings;
  progress: UserProgress;
  drafts: Record<string, string>;
  /** Колода интервального повторения (FSRS). */
  srs: { cards: SrsCard[] };
  /** API-ключ ИИ-провайдера, зашифрованный safeStorage (base64). Открытый текст не хранится. */
  aiKeyEncrypted: string | null;
  /** Сниппеты песочницы (Scratchpad). */
  snippets: ScratchSnippet[];
  /** Закладки уроков. */
  bookmarks: LessonBookmark[];
  /** Личные заметки к урокам. */
  notes: LessonNote[];
  /** Активность по дням (YYYY-MM-DD → число действий) для серии дней обучения. */
  activity: Record<string, number>;
}

export function defaultCompanionSettings(): CompanionSettings {
  return {
    enabled: true,
    mode: 'auto',
    alwaysOnTop: true,
    scale: 1,
    compact: false,
    preset: 'cat',
    customImage: null,
    position: null
  };
}

export function defaultAiSettings(): AiSettings {
  return {
    provider: 'ollama',
    ...AI_PROVIDER_DEFAULTS.ollama,
    timeoutMs: 30000,
    visionEnabled: false
  };
}

export function defaultSettings(): AppSettings {
  return {
    theme: 'dark',
    reducedMotion: false,
    expandedModules: null,
    compilerPath: null,
    clangTidyPath: null,
    clangFormatPath: null,
    sanitizersEnabled: false,
    runTimeoutMs: 5000,
    compileTimeoutMs: 60000,
    companion: defaultCompanionSettings(),
    ai: defaultAiSettings(),
    hotkeys: defaultHotkeySettings(),
    bookmarksOnly: false
  };
}

export function defaultState(): PersistedState {
  return {
    version: 1,
    settings: defaultSettings(),
    progress: { lessons: {} },
    drafts: {},
    srs: { cards: [] },
    aiKeyEncrypted: null,
    snippets: [],
    bookmarks: [],
    notes: [],
    activity: {}
  };
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, num));
}

const PRESETS: CompanionPreset[] = ['cat', 'fox', 'owl', 'custom'];
const MODES: CompanionModeSetting[] = ['auto', 'overlay', 'widget'];
const CARD_STATES: SrsCardState[] = ['new', 'learning', 'review', 'relearning'];

function sanitizeCompanion(raw: unknown): CompanionSettings {
  const def = defaultCompanionSettings();
  if (!raw || typeof raw !== 'object') return def;
  const r = raw as Record<string, unknown>;
  const positionRaw = r.position;
  let position: { x: number; y: number } | null = null;
  if (positionRaw && typeof positionRaw === 'object') {
    const pos = positionRaw as Record<string, unknown>;
    if (typeof pos.x === 'number' && Number.isFinite(pos.x) && typeof pos.y === 'number' && Number.isFinite(pos.y)) {
      position = { x: Math.round(pos.x), y: Math.round(pos.y) };
    }
  }
  const customImage =
    typeof r.customImage === 'string' && r.customImage.startsWith('data:image/') && r.customImage.length < 500_000
      ? r.customImage
      : null;
  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : def.enabled,
    mode: MODES.includes(r.mode as CompanionModeSetting) ? (r.mode as CompanionModeSetting) : def.mode,
    alwaysOnTop: typeof r.alwaysOnTop === 'boolean' ? r.alwaysOnTop : def.alwaysOnTop,
    scale: clampNumber(r.scale, 0.7, 1.6, def.scale),
    compact: typeof r.compact === 'boolean' ? r.compact : def.compact,
    preset: PRESETS.includes(r.preset as CompanionPreset) ? (r.preset as CompanionPreset) : def.preset,
    customImage,
    position
  };
}

const MODULE_ID_RE = /^m\d+[a-z0-9-]*$/i;

function sanitizeExpandedModules(raw: unknown): string[] | null {
  if (raw === null || raw === undefined) return null;
  if (!Array.isArray(raw)) return null;
  const ids = raw.filter((item): item is string => typeof item === 'string' && MODULE_ID_RE.test(item)).slice(0, 12);
  return ids.length > 0 ? ids : null;
}

function sanitizeAi(raw: unknown): AiSettings {
  const def = defaultAiSettings();
  if (!raw || typeof raw !== 'object') return def;
  const r = raw as Record<string, unknown>;
  const provider: AiProviderKind =
    r.provider === 'cloud' ? 'cloud' : r.provider === 'lmstudio' ? 'lmstudio' : 'ollama';
  const providerDefaults = AI_PROVIDER_DEFAULTS[provider];
  const baseUrl =
    typeof r.baseUrl === 'string' && r.baseUrl.trim().length > 0 ? r.baseUrl.trim() : providerDefaults.baseUrl;
  const model =
    typeof r.model === 'string' && r.model.trim().length > 0 ? r.model.trim() : providerDefaults.model;
  return {
    provider,
    baseUrl,
    model,
    timeoutMs: clampNumber(r.timeoutMs, 3000, 120000, def.timeoutMs),
    visionEnabled: typeof r.visionEnabled === 'boolean' ? r.visionEnabled : def.visionEnabled
  };
}

function sanitizeCard(raw: unknown): SrsCard | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || typeof r.term !== 'string' || typeof r.answer !== 'string') return null;
  const state = CARD_STATES.includes(r.state as SrsCardState) ? (r.state as SrsCardState) : 'new';
  const now = new Date().toISOString();
  return {
    id: r.id,
    term: r.term,
    question: typeof r.question === 'string' ? r.question : `Что нужно помнить о теме «${r.term}»?`,
    answer: r.answer,
    ...(typeof r.lessonId === 'string' ? { lessonId: r.lessonId } : {}),
    ...(typeof r.taskId === 'string' ? { taskId: r.taskId } : {}),
    createdAt: typeof r.createdAt === 'string' ? r.createdAt : now,
    due: typeof r.due === 'string' ? r.due : now,
    lastReview: typeof r.lastReview === 'string' ? r.lastReview : null,
    stability: clampNumber(r.stability, 0.1, 36500, 0.5),
    difficulty: clampNumber(r.difficulty, 1, 10, 5),
    elapsedDays: clampNumber(r.elapsedDays, 0, 36500, 0),
    scheduledDays: clampNumber(r.scheduledDays, 0, 36500, 0),
    reps: clampNumber(r.reps, 0, 100000, 0),
    lapses: clampNumber(r.lapses, 0, 100000, 0),
    state
  };
}

/**
 * JSON-хранилище в userData: атомарная запись (tmp + rename) с резервной копией .bak.
 * Без нативных аддонов — только Node fs, поэтому установка не требует сборки C++.
 */
export class JsonStore {
  constructor(private readonly filePath: string) {}

  load(): PersistedState {
    if (!existsSync(this.filePath)) return defaultState();
    try {
      const raw = JSON.parse(readFileSync(this.filePath, 'utf8')) as Partial<PersistedState>;
      return this.merge(raw);
    } catch {
      // Битый файл состояния — пробуем .bak, иначе возвращаем дефолт без падения.
      const backup = `${this.filePath}.bak`;
      if (existsSync(backup)) {
        try {
          const raw = JSON.parse(readFileSync(backup, 'utf8')) as Partial<PersistedState>;
          return this.merge(raw);
        } catch {
          return defaultState();
        }
      }
      return defaultState();
    }
  }

  private merge(raw: Partial<PersistedState>): PersistedState {
    const defaults = defaultState();
    if (raw.version !== 1 || typeof raw === 'undefined') return defaults;
    const rawSettings = (raw.settings ?? {}) as Partial<AppSettings>;
    const cards = Array.isArray(raw.srs?.cards)
      ? raw.srs.cards.map(sanitizeCard).filter((card): card is SrsCard => card !== null)
      : [];
    return {
      version: 1,
      settings: {
        ...defaults.settings,
        ...rawSettings,
        expandedModules: sanitizeExpandedModules(rawSettings.expandedModules),
        clangTidyPath:
          typeof rawSettings.clangTidyPath === 'string' && rawSettings.clangTidyPath.trim().length > 0
            ? rawSettings.clangTidyPath.trim()
            : null,
        clangFormatPath:
          typeof rawSettings.clangFormatPath === 'string' && rawSettings.clangFormatPath.trim().length > 0
            ? rawSettings.clangFormatPath.trim()
            : null,
        sanitizersEnabled:
          typeof rawSettings.sanitizersEnabled === 'boolean' ? rawSettings.sanitizersEnabled : false,
        companion: sanitizeCompanion(rawSettings.companion),
        ai: sanitizeAi(rawSettings.ai),
        hotkeys: sanitizeHotkeySettings(rawSettings.hotkeys),
        bookmarksOnly: typeof rawSettings.bookmarksOnly === 'boolean' ? rawSettings.bookmarksOnly : false
      },
      progress: {
        lessons: raw.progress?.lessons ?? {}
      },
      drafts: raw.drafts ?? {},
      srs: { cards },
      aiKeyEncrypted:
        typeof raw.aiKeyEncrypted === 'string' && raw.aiKeyEncrypted.length > 0 ? raw.aiKeyEncrypted : null,
      snippets: sanitizeSnippets(raw.snippets),
      bookmarks: sanitizeBookmarks(raw.bookmarks),
      notes: sanitizeNotes(raw.notes),
      activity: sanitizeActivity(raw.activity)
    };
  }

  save(state: PersistedState): void {
    const dir = dirname(this.filePath);
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }
    if (existsSync(this.filePath)) {
      try {
        copyFileSync(this.filePath, `${this.filePath}.bak`);
      } catch {
        /* бэкап второстепенен */
      }
    }
    const tmpPath = `${this.filePath}.tmp`;
    writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
    renameSync(tmpPath, this.filePath);
  }
}