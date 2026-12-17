import { describe, expect, it } from 'vitest';
import { defaultState } from '../../electron/main/storage';
import {
  BACKUP_EXT,
  MAX_AUTOBACKUPS,
  applyBackupImport,
  autoBackupDir,
  buildBackupFile,
  canonicalJson,
  computePayloadChecksum,
  createAutoBackup,
  exportBackupToFile,
  importBackupText,
  listAutoBackups,
  parseBackup,
  previewBackupText,
  readAutoBackup,
  serializeBackup,
  sha256Hex
} from '../../electron/main/backup';
import { createSnippetFromTemplate } from '../../electron/shared/scratchpad';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function makeState() {
  const state = defaultState();
  state.aiKeyEncrypted = 'SUPER-SECRET-ENCRYPTED-KEY';
  state.settings.theme = 'nord';
  state.settings.compilerPath = 'C:\\msys64\\ucrt64\\bin\\g++.exe';
  state.settings.ai.baseUrl = 'http://local:1234/v1';
  state.progress.lessons['m1-l01'] = {
    theoryRead: true,
    quizPassed: true,
    tasks: { 'm1-l01-t1': { status: 'passed', attempts: 2, updatedAt: '2026-01-01T00:00:00.000Z' } },
    updatedAt: '2026-01-01T00:00:00.000Z'
  };
  state.drafts['m1-l01-t1::main.cpp'] = 'int main(){return 0;}\n';
  state.snippets = [createSnippetFromTemplate('empty', { id: 's1', name: 'Hello', now: '2026-01-01T00:00:00.000Z' })];
  state.bookmarks = [{ lessonId: 'm1-l01', createdAt: '2026-01-01T00:00:00.000Z' }];
  state.notes = [{ lessonId: 'm1-l01', text: 'моя заметка', updatedAt: '2026-01-01T00:00:00.000Z' }];
  state.activity = { '2026-01-01': 3 };
  return state;
}

describe('Бэкап: схема, SHA-256 и секреты', () => {
  it('собирает файл с форматом, версией и SHA-256 по каноническому payload', () => {
    const state = makeState();
    const file = buildBackupFile(state, { appVersion: '0.2.0', now: new Date('2026-02-01T10:00:00.000Z') });
    expect(file.format).toBe('cpplearner-backup');
    expect(file.formatVersion).toBe(1);
    expect(file.appVersion).toBe('0.2.0');
    expect(file.exportedAt).toBe('2026-02-01T10:00:00.000Z');
    expect(file.checksum).toBe(computePayloadChecksum(file.payload));
    expect(file.checksum).toHaveLength(64);
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('канонический JSON не зависит от порядка ключей', () => {
    expect(canonicalJson({ b: 1, a: { y: 2, x: 3 } })).toBe(canonicalJson({ a: { x: 3, y: 2 }, b: 1 }));
  });

  it('НИКОГДА не включает зашифрованный API-ключ и секретные поля', () => {
    const state = makeState();
    const text = serializeBackup(buildBackupFile(state, { appVersion: '0.2.0' }));
    expect(text).not.toContain('SUPER-SECRET-ENCRYPTED-KEY');
    expect(text).not.toContain('aiKeyEncrypted');
    const parsed = JSON.parse(text);
    expect(parsed.payload.aiKeyEncrypted).toBeUndefined();
    expect(parsed.payload.settings.aiKeyEncrypted).toBeUndefined();
    expect(Object.keys(parsed.payload.settings.ai)).not.toContain('apiKey');
  });

  it('разбирает корректный файл и возвращает предпросмотр со счётчиками', () => {
    const state = makeState();
    const text = serializeBackup(buildBackupFile(state, { appVersion: '0.2.0' }));
    const parsed = parseBackup(text);
    expect(parsed.ok).toBe(true);
    const preview = previewBackupText(text);
    expect(preview.ok).toBe(true);
    expect(preview.preview).toMatchObject({
      appVersion: '0.2.0',
      progressLessons: 1,
      progressTasks: 1,
      drafts: 1,
      cards: 0,
      snippets: 1,
      bookmarks: 1,
      notes: 1
    });
  });

  it('отклоняет битый JSON', () => {
    const res = parseBackup('{ не json');
    expect(res.ok).toBe(false);
    expect(res.error).toContain('JSON');
  });

  it('ловит подмену payload: SHA-256 не совпадает', () => {
    const state = makeState();
    const file = buildBackupFile(state, { appVersion: '0.2.0' });
    const tampered = JSON.parse(serializeBackup(file));
    tampered.payload.progress.lessons['m1-l01'].tasks['m1-l01-t1'].status = 'attempted';
    const res = parseBackup(JSON.stringify(tampered));
    expect(res.ok).toBe(false);
    expect(res.checksumMismatch).toBe(true);
    expect(res.error).toContain('SHA-256');
  });

  it('отклоняет файл чужого формата и неверную версию', () => {
    expect(parseBackup(JSON.stringify({ format: 'other', formatVersion: 1 })).ok).toBe(false);
    const state = makeState();
    const file = buildBackupFile(state, { appVersion: '0.2.0' });
    expect(parseBackup(JSON.stringify({ ...file, formatVersion: 2 })).ok).toBe(false);
  });

  it('отклоняет файл, у которого подменена контрольная сумма (не hex/none)', () => {
    const state = makeState();
    const file = buildBackupFile(state, { appVersion: '0.2.0' });
    const res = parseBackup(JSON.stringify({ ...file, checksum: 'x'.repeat(64) }));
    expect(res.ok).toBe(false);
    expect(res.checksumMismatch).toBe(true);
  });
});

describe('Импорт: Replace и Merge', () => {
  it('Replace заменяет прогресс, сниппеты, заметки и настройки, но НЕ трогает API-ключ', () => {
    const source = makeState();
    const file = buildBackupFile(source, { appVersion: '0.2.0' });

    const target = defaultState();
    target.aiKeyEncrypted = 'CURRENT-KEY-MUST-SURVIVE';
    target.settings.theme = 'light';
    target.settings.compilerPath = '/usr/bin/g++';
    target.progress.lessons['m9-l99'] = {
      theoryRead: true,
      quizPassed: false,
      tasks: {},
      updatedAt: '2025-01-01T00:00:00.000Z'
    };
    target.snippets = [createSnippetFromTemplate('empty', { id: 'local', name: 'Local' })];

    const applied = applyBackupImport(target, file, { mode: 'replace', keepToolchainPaths: true });
    expect(applied.state.aiKeyEncrypted).toBe('CURRENT-KEY-MUST-SURVIVE');
    expect(Object.keys(applied.state.progress.lessons)).toEqual(['m1-l01']);
    expect(applied.state.snippets.map((s) => s.id)).toEqual(['s1']);
    expect(applied.state.bookmarks).toHaveLength(1);
    expect(applied.state.notes[0].text).toBe('моя заметка');
    expect(applied.state.settings.theme).toBe('nord');
    // keepToolchainPaths: путь к компилятору остался локальным.
    expect(applied.state.settings.compilerPath).toBe('/usr/bin/g++');
  });

  it('Replace без keepToolchainPaths берёт пути из бэкапа', () => {
    const file = buildBackupFile(makeState(), { appVersion: '0.2.0' });
    const target = defaultState();
    target.settings.compilerPath = '/usr/bin/g++';
    const applied = applyBackupImport(target, file, { mode: 'replace', keepToolchainPaths: false });
    expect(applied.state.settings.compilerPath).toBe('C:\\msys64\\ucrt64\\bin\\g++.exe');
  });

  it('Merge объединяет прогресс (более свежий побеждает), конфликт имён сниппетов — копия с суффиксом', () => {
    const source = makeState();
    source.progress.lessons['m1-l02'] = {
      theoryRead: true,
      quizPassed: true,
      tasks: {},
      updatedAt: '2026-01-02T00:00:00.000Z'
    };
    const file = buildBackupFile(source, { appVersion: '0.2.0' });

    const target = defaultState();
    target.aiKeyEncrypted = 'KEEP-ME';
    target.progress.lessons['m1-l01'] = {
      theoryRead: false,
      quizPassed: false,
      tasks: { 'm1-l01-t1': { status: 'attempted', attempts: 1, updatedAt: '2026-01-01T00:00:00.000Z' } },
      updatedAt: '2026-01-01T00:00:00.000Z'
    };
    target.snippets = [createSnippetFromTemplate('empty', { id: 's1', name: 'Hello' })];

    const applied = applyBackupImport(target, file, { mode: 'merge', keepToolchainPaths: true });
    expect(applied.state.aiKeyEncrypted).toBe('KEEP-ME');
    expect(applied.state.progress.lessons['m1-l01'].tasks['m1-l01-t1'].status).toBe('passed');
    expect(applied.state.progress.lessons['m1-l02'].quizPassed).toBe(true);
    expect(applied.state.snippets).toHaveLength(2);
    const names = applied.state.snippets.map((s) => s.name);
    expect(names).toContain('Hello');
    expect(names).toContain('Hello (из бэкапа)');
    // Уникальность id сохранена.
    expect(new Set(applied.state.snippets.map((s) => s.id)).size).toBe(2);
  });

  it('Merge сохраняет локальные черновики и добавляет отсутствующие из бэкапа', () => {
    const file = buildBackupFile(makeState(), { appVersion: '0.2.0' });
    const target = defaultState();
    target.drafts['m1-l01-t1::main.cpp'] = 'локальная версия';
    target.drafts['другой'] = 'другой черновик';
    const applied = applyBackupImport(target, file, { mode: 'merge', keepToolchainPaths: true });
    expect(applied.state.drafts['m1-l01-t1::main.cpp']).toBe('локальная версия');
    expect(applied.state.drafts['другой']).toBe('другой черновик');
  });

  it('importBackupText отклоняет битый файл без изменения состояния', () => {
    const state = makeState();
    const res = importBackupText(state, '{"format":"cpplearner-backup","formatVersion":1}', { mode: 'merge', keepToolchainPaths: true });
    expect(res.result.ok).toBe(false);
    expect(res.state).toBeUndefined();
  });

  it('importBackupText применяет корректный файл и отдаёт итоговые счётчики', () => {
    const source = makeState();
    const text = serializeBackup(buildBackupFile(source, { appVersion: '0.2.0' }));
    const target = defaultState();
    const res = importBackupText(target, text, { mode: 'replace', keepToolchainPaths: true });
    expect(res.result.ok).toBe(true);
    expect(res.result.applied?.snippets).toBe(1);
    expect(res.state?.progress.lessons['m1-l01'].quizPassed).toBe(true);
  });
});

describe('Локальные автобэкапы и ротация', () => {
  it('создаёт снимки, ротирует до 7 последних и позволяет откатиться', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cpplearner-autobackup-'));
    try {
      const state = makeState();
      for (let i = 0; i < 10; i++) {
        const stamp = new Date(2026, 0, 1, 10, 0, i);
        state.settings.runTimeoutMs = 1000 + i;
        createAutoBackup(state, { dir, reason: 'before-import', appVersion: '0.2.0', now: stamp });
      }
      const list = listAutoBackups(dir);
      expect(list).toHaveLength(MAX_AUTOBACKUPS);
      // Свежий снимок первый, содержит последнее состояние.
      const newest = readAutoBackup(dir, list[0].fileName);
      const parsed = parseBackup(newest);
      expect(parsed.ok).toBe(true);
      expect(parsed.backup?.payload.settings.runTimeoutMs).toBe(1009);
      // Старый снимок удалён ротацией.
      expect(list.every((item) => item.fileName.startsWith('auto-') && item.fileName.endsWith(BACKUP_EXT))).toBe(true);
      expect(list.some((item) => item.reason === 'before-import')).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('readAutoBackup отклоняет подозрительные имена (защита от path traversal)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cpplearner-autobackup-'));
    try {
      expect(() => readAutoBackup(dir, '../state.json')).toThrow();
      expect(() => readAutoBackup(dir, 'auto-nope.cpplearner-backup.json')).toThrow();
      writeFileSync(join(dir, 'note.txt'), 'x');
      expect(listAutoBackups(dir)).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('autoBackupDir указывает на userData/backups', () => {
    expect(autoBackupDir('C:\\data\\app')).toBe(join('C:\\data\\app', 'backups'));
  });

  it('exportBackupToFile пишет файл через диалог и возвращает отчёт; отмена возвращает canceled', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cpplearner-export-'));
    try {
      const state = makeState();
      const target = join(dir, 'my-backup.cpplearner-backup.json');
      const report = await exportBackupToFile(state, '0.2.0', { showSaveDialog: async () => target }, new Date('2026-02-01T10:00:00.000Z'));
      expect(report.ok).toBe(true);
      expect(report.fileName).toBe('my-backup.cpplearner-backup.json');
      expect(report.counts?.snippets).toBe(1);
      const canceled = await exportBackupToFile(state, '0.2.0', { showSaveDialog: async () => null });
      expect(canceled.ok).toBe(false);
      expect(canceled.canceled).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
