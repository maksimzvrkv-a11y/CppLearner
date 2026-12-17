import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JsonStore, defaultSettings, defaultState, type PersistedState } from '../../electron/main/storage';

let dir: string;
let filePath: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'cpplearner-store-'));
  filePath = join(dir, 'state.json');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('JsonStore (JSON-хранилище в userData)', () => {
  it('возвращает настройки по умолчанию, если файла ещё нет', () => {
    const store = new JsonStore(filePath);
    const state = store.load();
    expect(state.version).toBe(1);
    expect(state.settings).toEqual(defaultSettings());
    expect(state.settings.theme).toBe('dark');
    expect(state.settings.runTimeoutMs).toBe(5000);
    expect(state.progress.lessons).toEqual({});
    expect(state.drafts).toEqual({});
  });

  it('сохраняет и читает состояние без потерь', () => {
    const store = new JsonStore(filePath);
    const state = defaultState();
    state.settings.theme = 'light';
    state.settings.compilerPath = 'C:\\msys64\\ucrt64\\bin\\g++.exe';
    state.progress.lessons['m1-l01'] = {
      theoryRead: true,
      quizPassed: true,
      tasks: { 'm1-l01-t1': { status: 'passed', attempts: 2, updatedAt: '2026-01-01T00:00:00.000Z' } },
      updatedAt: '2026-01-01T00:00:00.000Z'
    };
    state.drafts['m1-l01-t1'] = 'int main() { return 0; }';
    store.save(state);

    const loaded = new JsonStore(filePath).load();
    expect(loaded.settings).toEqual(state.settings);
    expect(loaded.progress).toEqual(state.progress);
    expect(loaded.drafts).toEqual(state.drafts);
    expect(existsSync(`${filePath}.tmp`)).toBe(false);
  });

  it('при битом основном файле откатывается на резервную копию .bak', () => {
    const store = new JsonStore(filePath);
    const first = defaultState();
    first.drafts['t1'] = 'первая версия';
    store.save(first);

    const second = defaultState();
    second.drafts['t1'] = 'вторая версия';
    store.save(second); // первая версия ушла в .bak

    writeFileSync(filePath, '{ это не json', 'utf8');
    const loaded = store.load();
    expect(loaded.drafts['t1']).toBe('первая версия');
  });

  it('при битом файле без резервной копии возвращает значения по умолчанию и не падает', () => {
    writeFileSync(filePath, 'не json вовсе', 'utf8');
    const loaded = new JsonStore(filePath).load();
    expect(loaded).toEqual(defaultState());
  });

  it('дополняет отсутствующие поля настроек значениями по умолчанию', () => {
    writeFileSync(filePath, JSON.stringify({ version: 1, settings: { theme: 'light' } }), 'utf8');
    const loaded = new JsonStore(filePath).load();
    expect(loaded.settings.theme).toBe('light');
    expect(loaded.settings.runTimeoutMs).toBe(5000);
    expect(loaded.settings.compilerPath).toBeNull();
    expect(loaded.progress).toEqual({ lessons: {} });
  });

  it('игнорирует файл с неизвестной версией формата', () => {
    writeFileSync(filePath, JSON.stringify({ version: 99, settings: { theme: 'light' } }), 'utf8');
    expect(new JsonStore(filePath).load()).toEqual(defaultState());
  });

  it('создаёт недостающий каталог при сохранении', () => {
    const nested = join(dir, 'вложенная папка', 'с пробелами', 'state.json');
    const state: PersistedState = defaultState();
    state.settings.reducedMotion = true;
    new JsonStore(nested).save(state);
    expect(existsSync(nested)).toBe(true);
    expect(JSON.parse(readFileSync(nested, 'utf8')).settings.reducedMotion).toBe(true);
  });

  it('по умолчанию содержит настройки компаньона, ИИ, пустую колоду SRS и отсутствие ключа', () => {
    const state = new JsonStore(filePath).load();
    expect(state.settings.companion).toEqual({
      enabled: true,
      mode: 'auto',
      alwaysOnTop: true,
      scale: 1,
      compact: false,
      preset: 'cat',
      customImage: null,
      position: null
    });
    expect(state.settings.ai).toEqual({
      provider: 'ollama',
      baseUrl: 'http://localhost:11434/v1',
      model: 'qwen2.5-coder:7b',
      timeoutMs: 30000,
      visionEnabled: false
    });
    expect(state.srs).toEqual({ cards: [] });
    expect(state.aiKeyEncrypted).toBeNull();
  });

  it('мигрирует старый файл состояния без полей 2B: дополняет их значениями по умолчанию', () => {
    writeFileSync(filePath, JSON.stringify({ version: 1, settings: { theme: 'light' }, drafts: { a: 'b' } }), 'utf8');
    const loaded = new JsonStore(filePath).load();
    expect(loaded.settings.theme).toBe('light');
    expect(loaded.settings.companion.enabled).toBe(true);
    expect(loaded.settings.ai.provider).toBe('ollama');
    expect(loaded.srs.cards).toEqual([]);
    expect(loaded.aiKeyEncrypted).toBeNull();
    expect(loaded.drafts).toEqual({ a: 'b' });
  });

  it('санитизирует настройки компаньона/ИИ и карточки SRS при загрузке', () => {
    writeFileSync(
      filePath,
      JSON.stringify({
        version: 1,
        settings: {
          theme: 'dark',
          companion: {
            scale: 99,
            mode: 'hacked',
            preset: 'dragon',
            customImage: 'javascript:alert(1)',
            position: { x: 10.4, y: 20.6 },
            alwaysOnTop: false
          },
          ai: { provider: 'cloud', baseUrl: '  http://localhost:1234/v1  ', model: ' mock ', timeoutMs: 1 }
        },
        srs: {
          cards: [
            {
              id: 'c1',
              term: 'Указатель',
              answer: 'Хранит адрес.',
              state: 'review',
              stability: 999999,
              difficulty: -5,
              due: '2026-01-01T00:00:00.000Z'
            },
            { junk: true }
          ]
        },
        aiKeyEncrypted: 'ZW5jcnlwdGVk'
      }),
      'utf8'
    );
    const loaded = new JsonStore(filePath).load();
    expect(loaded.settings.companion.scale).toBe(1.6);
    expect(loaded.settings.companion.mode).toBe('auto');
    expect(loaded.settings.companion.preset).toBe('cat');
    expect(loaded.settings.companion.customImage).toBeNull();
    expect(loaded.settings.companion.alwaysOnTop).toBe(false);
    expect(loaded.settings.companion.position).toEqual({ x: 10, y: 21 });
    expect(loaded.settings.ai).toEqual({
      provider: 'cloud',
      baseUrl: 'http://localhost:1234/v1',
      model: 'mock',
      timeoutMs: 3000,
      visionEnabled: false
    });
    expect(loaded.srs.cards).toHaveLength(1);
    expect(loaded.srs.cards[0]).toMatchObject({
      id: 'c1',
      term: 'Указатель',
      answer: 'Хранит адрес.',
      state: 'review',
      stability: 36500,
      difficulty: 1,
      reps: 0,
      lapses: 0
    });
    expect(loaded.aiKeyEncrypted).toBe('ZW5jcnlwdGVk');
  });

  it('поддерживает провайдера lmstudio: дефолты при пустых полях и сохранение без потерь', () => {
    writeFileSync(
      filePath,
      JSON.stringify({ version: 1, settings: { ai: { provider: 'lmstudio', baseUrl: '', model: '' } } }),
      'utf8'
    );
    const loaded = new JsonStore(filePath).load();
    expect(loaded.settings.ai).toEqual({
      provider: 'lmstudio',
      baseUrl: 'http://127.0.0.1:1234/v1',
      model: 'qwen2.5-coder-7b-instruct',
      timeoutMs: 30000,
      visionEnabled: false
    });

    const store = new JsonStore(filePath);
    const state = defaultState();
    state.settings.ai = {
      provider: 'lmstudio',
      baseUrl: 'http://127.0.0.1:1234',
      model: 'my-local-model',
      timeoutMs: 15000,
      visionEnabled: true
    };
    store.save(state);
    expect(new JsonStore(filePath).load().settings.ai).toEqual(state.settings.ai);
  });

  it('сохраняет и читает колоду SRS и зашифрованный ключ без потерь', () => {
    const store = new JsonStore(filePath);
    const state = defaultState();
    state.srs.cards.push({
      id: 'card-1',
      term: 'Ссылка',
      question: 'Что такое ссылка?',
      answer: 'Псевдоним переменной.',
      createdAt: '2026-02-01T10:00:00.000Z',
      due: '2026-02-02T10:00:00.000Z',
      lastReview: null,
      stability: 3.7,
      difficulty: 5.2,
      elapsedDays: 0,
      scheduledDays: 1,
      reps: 0,
      lapses: 0,
      state: 'learning'
    });
    state.aiKeyEncrypted = 'c2VjcmV0LWJhc2U2NA==';
    state.settings.companion = { ...state.settings.companion, preset: 'fox', scale: 1.2, compact: true };
    state.settings.ai = { provider: 'cloud', baseUrl: 'http://127.0.0.1:9/v1', model: 'mock', timeoutMs: 15000, visionEnabled: false };
    store.save(state);

    const loaded = new JsonStore(filePath).load();
    expect(loaded.srs.cards).toEqual(state.srs.cards);
    expect(loaded.aiKeyEncrypted).toBe('c2VjcmV0LWJhc2U2NA==');
    expect(loaded.settings.companion.preset).toBe('fox');
    expect(loaded.settings.companion.scale).toBe(1.2);
    expect(loaded.settings.companion.compact).toBe(true);
    expect(loaded.settings.ai).toEqual(state.settings.ai);
  });
});