import { describe, expect, it } from 'vitest';
import {
  SCRATCH_TEMPLATES,
  createSnippetFromTemplate,
  deleteSnippet,
  duplicateSnippet,
  findSnippet,
  renameSnippet,
  sanitizeSnippets,
  setSnippetFileContent,
  updateSnippet
} from '../../electron/shared/scratchpad';
import { fileKind, monacoLanguageFor, primarySourceName, uniqueSnippetName } from '../../electron/shared/codeFiles';

describe('Песочница: шаблоны и CRUD сниппетов', () => {
  it('содержит 5 стартовых шаблонов нужных типов', () => {
    expect(SCRATCH_TEMPLATES).toHaveLength(5);
    const types = SCRATCH_TEMPLATES.map((t) => t.projectType);
    expect(types).toEqual(['cpp', 'multi-file', 'cmake', 'module', 'threads']);
    expect(SCRATCH_TEMPLATES.find((t) => t.id === 'empty')?.files[0].name).toBe('main.cpp');
    expect(SCRATCH_TEMPLATES.find((t) => t.id === 'multi-file')?.files.map((f) => f.name)).toEqual([
      'counter.hpp',
      'counter.cpp',
      'main.cpp'
    ]);
    expect(SCRATCH_TEMPLATES.find((t) => t.id === 'cmake')?.files.map((f) => f.name)).toEqual([
      'CMakeLists.txt',
      'main.cpp'
    ]);
    expect(SCRATCH_TEMPLATES.find((t) => t.id === 'module')?.files.map((f) => f.name)).toEqual(['math.ixx', 'main.cpp']);
    expect(SCRATCH_TEMPLATES.find((t) => t.id === 'threads')?.files[0].content).toContain('std::thread');
  });

  it('создаёт сниппет из шаблона с независимой копией файлов', () => {
    const snippet = createSnippetFromTemplate('multi-file', { id: 's1', name: 'Мой класс', now: '2026-01-01T00:00:00.000Z' });
    expect(snippet.id).toBe('s1');
    expect(snippet.name).toBe('Мой класс');
    expect(snippet.standard).toBe('c++23');
    expect(snippet.files).toHaveLength(3);
    // Мутация копии не меняет шаблон.
    snippet.files[0].content = 'изменено';
    expect(SCRATCH_TEMPLATES.find((t) => t.id === 'multi-file')?.files[0].content).not.toBe('изменено');
  });

  it('неизвестный шаблон откатывается к первому', () => {
    const snippet = createSnippetFromTemplate('no-such', { id: 's2' });
    expect(snippet.files[0].name).toBe('main.cpp');
    expect(snippet.projectType).toBe('cpp');
  });

  it('переименование обновляет имя и updatedAt, пустое имя оставляет прежнее', () => {
    const list = [createSnippetFromTemplate('empty', { id: 's1', name: 'Первый', now: '2026-01-01T00:00:00.000Z' })];
    const renamed = renameSnippet(list, 's1', 'Новое имя', '2026-01-02T00:00:00.000Z');
    expect(renamed[0].name).toBe('Новое имя');
    expect(renamed[0].updatedAt).toBe('2026-01-02T00:00:00.000Z');
    const same = renameSnippet(renamed, 's1', '   ');
    expect(same[0].name).toBe('Новое имя');
  });

  it('дублирование создаёт копию с уникальным именем, не меняя источник', () => {
    const list = [createSnippetFromTemplate('empty', { id: 's1', name: 'Hello' })];
    const first = duplicateSnippet(list, 's1', { id: 's2' });
    expect(first.copy?.id).toBe('s2');
    expect(first.copy?.name).toBe('Hello — копия');
    expect(first.snippets).toHaveLength(2);
    const second = duplicateSnippet(first.snippets, 's1', { id: 's3' });
    expect(second.copy?.name).toBe('Hello — копия (2)');
    expect(findSnippet(second.snippets, 's1')?.name).toBe('Hello');
    // Правка копии не влияет на источник.
    second.copy!.files[0].content = 'другое';
    expect(findSnippet(second.snippets, 's1')?.files[0].content).not.toBe('другое');
  });

  it('удаление убирает только нужный сниппет', () => {
    const list = [
      createSnippetFromTemplate('empty', { id: 's1', name: 'A' }),
      createSnippetFromTemplate('empty', { id: 's2', name: 'B' })
    ];
    const after = deleteSnippet(list, 's1');
    expect(after.map((s) => s.id)).toEqual(['s2']);
  });

  it('обновление стандарта, stdin, санитайзеров и содержимого файла', () => {
    let list = [createSnippetFromTemplate('empty', { id: 's1', name: 'A', now: '2026-01-01T00:00:00.000Z' })];
    list = updateSnippet(list, 's1', { standard: 'c++20', stdin: '42\n', sanitizersEnabled: true }, '2026-01-03T00:00:00.000Z');
    expect(list[0].standard).toBe('c++20');
    expect(list[0].stdin).toBe('42\n');
    expect(list[0].sanitizersEnabled).toBe(true);
    expect(list[0].updatedAt).toBe('2026-01-03T00:00:00.000Z');

    list = setSnippetFileContent(list, 's1', 'main.cpp', 'int main(){return 0;}\n', '2026-01-04T00:00:00.000Z');
    expect(list[0].files[0].content).toBe('int main(){return 0;}\n');
    expect(list[0].updatedAt).toBe('2026-01-04T00:00:00.000Z');
  });

  it('санитизация отбрасывает небезопасные файлы и дубли id', () => {
    const raw = [
      {
        id: 'x',
        name: 'Bad',
        files: [
          { name: '../evil.cpp', content: 'int main(){}' },
          { name: 'main.cpp', content: 'int main(){}' }
        ]
      },
      { id: 'x', name: 'Дубль', files: [{ name: 'main.cpp', content: 'int main(){}' }] },
      { id: '', name: 'Без id', files: [{ name: 'main.cpp', content: 'int main(){}' }] }
    ];
    const cleaned = sanitizeSnippets(raw);
    expect(cleaned).toHaveLength(2);
    expect(cleaned[0].files).toHaveLength(1);
    expect(cleaned[0].files[0].name).toBe('main.cpp');
    expect(new Set(cleaned.map((s) => s.id)).size).toBe(2);
  });
});

describe('Помощники кодовых файлов', () => {
  it('определяют тип файла и язык Monaco', () => {
    expect(fileKind('CMakeLists.txt')).toBe('cmake');
    expect(fileKind('math.ixx')).toBe('module');
    expect(fileKind('foo.hpp')).toBe('header');
    expect(fileKind('main.cpp')).toBe('source');
    expect(monacoLanguageFor('CMakeLists.txt')).toBe('plaintext');
    expect(monacoLanguageFor('main.cpp')).toBe('cpp');
  });

  it('primarySourceName выбирает main.cpp, иначе первый .cpp, иначе первый файл', () => {
    expect(primarySourceName([{ name: 'util.cpp' }, { name: 'main.cpp' }])).toBe('main.cpp');
    expect(primarySourceName([{ name: 'a.cpp' }, { name: 'b.cpp' }])).toBe('a.cpp');
    expect(primarySourceName([{ name: 'CMakeLists.txt' }])).toBe('CMakeLists.txt');
  });

  it('uniqueSnippetName добавляет номер к занятому имени', () => {
    expect(uniqueSnippetName('Копия', ['Копия'])).toBe('Копия (2)');
    expect(uniqueSnippetName('Копия', ['копия', 'Копия (2)'])).toBe('Копия (3)');
  });
});
