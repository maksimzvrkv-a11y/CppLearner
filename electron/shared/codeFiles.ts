// Чистые помощники для работы с кодовыми файлами проектов (main + renderer).
// Здесь нет зависимостей от Node/Electron/DOM.

import type { ScratchFileKind } from './domain';

export function fileKind(name: string): ScratchFileKind {
  if (/^CMakeLists\.txt$/i.test(name)) return 'cmake';
  if (/\.(ixx|cppm)$/i.test(name)) return 'module';
  if (/\.(hpp|h)$/i.test(name)) return 'header';
  return 'source';
}

export function isCppSourceName(name: string): boolean {
  return /\.(cpp|cc)$/i.test(name);
}

export function isHeaderName(name: string): boolean {
  return /\.(hpp|h)$/i.test(name);
}

export function isCmakeName(name: string): boolean {
  return /^CMakeLists\.txt$/i.test(name);
}

export function isModuleName(name: string): boolean {
  return /\.(ixx|cppm)$/i.test(name);
}

/** Язык Monaco для файла (plaintext для CMakeLists.txt). */
export function monacoLanguageFor(name: string): string {
  return isCmakeName(name) ? 'plaintext' : 'cpp';
}

/** Имя проекта для экспорта/ZIP из произвольного названия сниппета. */
export function snippetSlug(name: string, fallback = 'snippet'): string {
  const cleaned = name
    .trim()
    .replace(/[^A-Za-z0-9_\-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return cleaned.length > 0 ? cleaned : fallback;
}

/** Основной файл для отладки/анализа: main.cpp, иначе первый .cpp, иначе первый файл. */
export function primarySourceName(files: { name: string }[]): string {
  return (
    files.find((file) => file.name === 'main.cpp')?.name ??
    files.find((file) => isCppSourceName(file.name))?.name ??
    files[0]?.name ??
    'main.cpp'
  );
}

/** Имя нового уникального сниппета среди существующих («Копия», «Копия 2», …). */
export function uniqueSnippetName(base: string, taken: Iterable<string>): string {
  const used = new Set<string>();
  for (const name of taken) used.add(name.toLowerCase());
  const trimmed = base.trim() || 'Сниппет';
  if (!used.has(trimmed.toLowerCase())) return trimmed;
  for (let i = 2; i < 10000; i++) {
    const candidate = `${trimmed} (${i})`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  return `${trimmed} (${Date.now()})`;
}
