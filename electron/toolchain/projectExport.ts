import type { ProjectFileInput } from '@shared/domain';

export interface ExportProjectInput {
  /** Название проекта (для README и архива). */
  projectName: string;
  files: ProjectFileInput[];
}

/** Есть ли CMakeLists.txt среди файлов проекта. */
export function hasCmakeFile(files: ProjectFileInput[]): boolean {
  return files.some((f) => f.name === 'CMakeLists.txt');
}

/** Есть ли интерфейсные единицы C++20-модулей (.ixx/.cppm). */
export function hasModuleFiles(files: ProjectFileInput[]): boolean {
  return files.some((f) => /\.(ixx|cppm)$/i.test(f.name));
}

/** Cpp-файлы проекта (в порядке main.cpp первым). */
export function cppFiles(files: ProjectFileInput[]): { name: string; content: string }[] {
  return files
    .filter((f) => /\.(cpp|cc)$/i.test(f.name))
    .sort((a, b) => {
      if (a.name.toLowerCase() === 'main.cpp') return -1;
      if (b.name.toLowerCase() === 'main.cpp') return 1;
      return a.name.localeCompare(b.name);
    });
}

/**
 * Генерирует CMakeLists.txt для экспорта.
 * - однофайловый/многофайловый без CMake: цель main из cpp-файлов (+ .hpp/.h как заголовки);
 * - проект с .ixx/.cppm: добавляет FILE_SET CXX_MODULES;
 * - если в проекте уже есть CMakeLists.txt — файл сохраняется как есть (не трогаем).
 */
export function generateCmakeLists(files: ProjectFileInput[]): string {
  const existing = files.find((f) => f.name === 'CMakeLists.txt');
  if (existing) return existing.content;
  const cpps = cppFiles(files);
  const headers = files.filter((f) => /\.(hpp|h)$/i.test(f.name));
  const modules = files.filter((f) => /\.(ixx|cppm)$/i.test(f.name));

  const lines: string[] = [
    'cmake_minimum_required(VERSION 3.28)',
    '# Сгенерировано CppLearner — проект можно открыть в VS Code, CLion или Visual Studio.',
    'project(cpplearner_export LANGUAGES CXX)',
    '',
    'set(CMAKE_CXX_STANDARD 23)',
    'set(CMAKE_CXX_STANDARD_REQUIRED ON)',
    'set(CMAKE_CXX_EXTENSIONS OFF)',
    '',
    'add_executable(main' + cpps.map((f) => ` ${f.name}`).join('') + ')'
  ];
  // Заголовки — просто как источники (для IDE), если они есть.
  if (headers.length > 0) {
    lines.push(`target_sources(main PRIVATE${headers.map((h) => ` ${h.name}`).join('')})`);
  }
  if (modules.length > 0) {
    lines.push(`target_sources(main PRIVATE FILE_SET CXX_MODULES FILES${modules.map((m) => ` ${m.name}`).join('')})`);
  }
  lines.push('', 'target_compile_features(main PRIVATE cxx_std_23)');
  lines.push('');
  return lines.join('\n');
}

/** Санитайзеры/флаги из проекта не переносятся — экспортируем консервативную сборку. */
export function generateReadme(input: ExportProjectInput): string {
  const { projectName, files } = input;
  const hasCmake = hasCmakeFile(files);
  const cpps = cppFiles(files);

  const lines: string[] = [
    `# ${projectName}`,
    '',
    'Проект экспортирован из **CppLearner** — приложения для изучения современного C++.',
    '',
    '## Сборка',
    ''
  ];

  if (hasCmake) {
    lines.push(
      'Проект уже содержит `CMakeLists.txt` — собирайте через CMake:',
      '',
      '```bash',
      'cmake -S . -B build -G Ninja -DCMAKE_CXX_STANDARD=23',
      'cmake --build build',
      '```',
      '',
      'Исполняемый файл `main` (Windows: `main.exe`) появится в `build/`.'
    );
  } else {
    lines.push('Без CMake — напрямую локальным компилятором:');
    lines.push('');
    lines.push('```bash');
    lines.push(`g++ -std=c++23 -Wall -Wextra -Wpedantic ${cpps.map((f) => f.name).join(' ')} -o main`);
    lines.push('```');
    lines.push('');
    if (files.some((f) => /\.(ixx|cppm)$/i.test(f.name))) {
      lines.push(
        'В проекте есть интерфейсные единицы C++20-модулей (.ixx/.cppm): компилируйте через CMake',
        '(см. выше) или `g++ -fmodules-ts`, иначе импорт модуля не соберётся.'
      );
    }
    lines.push('Запуск: `./main` (Windows: `main.exe`).');
  }

  lines.push(
    '',
    '## Файлы',
    '',
    ...files.map((f) => `- ${f.name}`),
    '',
    '## Требования',
    '',
    '- Компилятор с поддержкой C++23: GCC 13+ или Clang 17+;',
    '- Для CMake-сборки: CMake 3.28+ и генератор Ninja (или другой).',
    '',
    '_Создано в CppLearner. Содержимое основано на материалах LearnCpp.com, cppreference.com (CC-BY-SA 3.0) и C++ Core Guidelines._'
  );
  lines.push('');
  return lines.join('\n');
}

/**
 * Собирает полный набор файлов для экспорта: исходники проекта + CMakeLists.txt (если нет)
 * + README.md. Файлы с одинаковыми именами не дублируются.
 */
export function buildExportFiles(input: ExportProjectInput): ProjectFileInput[] {
  const files: ProjectFileInput[] = [...input.files];
  if (!hasCmakeFile(files)) {
    files.push({ name: 'CMakeLists.txt', content: generateCmakeLists(files) });
  }
  files.push({ name: 'README.md', content: generateReadme({ ...input, files }) });
  return files;
}