// Песочница (Scratchpad): встроенные шаблоны и чистые CRUD-операции над сниппетами.
// Файл без зависимостей от Electron/Node, пригоден для renderer и unit-тестов.

import type { ScratchFile, ScratchSnippet, ScratchStandard, ScratchTemplate } from '@shared/domain';
import { uniqueSnippetName } from '@shared/codeFiles';

export const SCRATCH_TEMPLATES: ScratchTemplate[] = [
  {
    id: 'empty',
    title: 'Пустой main.cpp',
    description: 'Минимальная программа с выводом в консоль — быстрый старт для экспериментов.',
    projectType: 'cpp',
    stdin: '',
    files: [
      {
        name: 'main.cpp',
        content: `#include <iostream>

int main()
{
    std::cout << "Hello, CppLearner!\\n";
    return 0;
}
`
      }
    ]
  },
  {
    id: 'multi-file',
    title: 'Многофайловый класс',
    description: 'Класс с заголовком (.hpp) и реализацией (.cpp) — разнесение объявления и определения.',
    projectType: 'multi-file',
    stdin: '',
    files: [
      {
        name: 'counter.hpp',
        content: `#ifndef COUNTER_HPP
#define COUNTER_HPP

class Counter
{
public:
    explicit Counter(int start = 0);
    void increment();
    void reset();
    int value() const;

private:
    int value_;
};

#endif
`
      },
      {
        name: 'counter.cpp',
        content: `#include "counter.hpp"

Counter::Counter(int start) : value_(start) {}

void Counter::increment()
{
    ++value_;
}

void Counter::reset()
{
    value_ = 0;
}

int Counter::value() const
{
    return value_;
}
`
      },
      {
        name: 'main.cpp',
        content: `#include <iostream>
#include "counter.hpp"

int main()
{
    Counter counter { 10 };
    counter.increment();
    counter.increment();
    std::cout << "Counter: " << counter.value() << '\\n';
    counter.reset();
    std::cout << "After reset: " << counter.value() << '\\n';
    return 0;
}
`
      }
    ]
  },
  {
    id: 'cmake',
    title: 'CMake-проект',
    description: 'Сборка через CMake + Ninja (цель main): CMakeLists.txt и main.cpp.',
    projectType: 'cmake',
    stdin: '',
    files: [
      {
        name: 'CMakeLists.txt',
        content: `cmake_minimum_required(VERSION 3.20)
project(scratch_cmake LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 23)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

add_executable(main main.cpp)
`
      },
      {
        name: 'main.cpp',
        content: `#include <iostream>

int main()
{
    std::cout << "CMake project is running\\n";
    return 0;
}
`
      }
    ]
  },
  {
    id: 'module',
    title: 'C++20-модуль',
    description: 'Интерфейсная единица модуля (.ixx) и потребитель (main.cpp) через g++ -fmodules-ts.',
    projectType: 'module',
    stdin: '',
    files: [
      {
        name: 'math.ixx',
        content: `export module math;

export int add(int a, int b)
{
    return a + b;
}
`
      },
      {
        name: 'main.cpp',
        content: `#include <iostream>
import math;

int main()
{
    std::cout << "2 + 3 = " << add(2, 3) << '\\n';
    return 0;
}
`
      }
    ]
  },
  {
    id: 'threads',
    title: 'Многопоточность',
    description: 'std::thread, std::mutex и синхронизация вывода результатов.',
    projectType: 'threads',
    stdin: '',
    files: [
      {
        name: 'main.cpp',
        content: `#include <chrono>
#include <iostream>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

int main()
{
    std::mutex output_mutex;
    std::vector<std::thread> workers;
    for (int id = 0; id < 3; ++id)
    {
        workers.emplace_back([id, &output_mutex]() {
            std::this_thread::sleep_for(std::chrono::milliseconds((id + 1) * 20));
            std::lock_guard<std::mutex> lock(output_mutex);
            std::cout << "Worker " << id << " finished\\n";
        });
    }
    for (std::thread& worker : workers)
    {
        worker.join();
    }
    std::cout << "All workers joined\\n";
    return 0;
}
`
      }
    ]
  }
];

export const DEFAULT_SCRATCH_STANDARD: ScratchStandard = 'c++23';

/** Собирает новый сниппет из шаблона (или первого шаблона, если id не найден). */
export function createSnippetFromTemplate(
  templateId: string,
  options?: { id: string; name?: string; now?: string; standard?: ScratchStandard }
): ScratchSnippet {
  const template = SCRATCH_TEMPLATES.find((item) => item.id === templateId) ?? SCRATCH_TEMPLATES[0];
  const now = options?.now ?? new Date().toISOString();
  const id = options?.id ?? `snip-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  return {
    id,
    name: options?.name ?? template.title,
    templateId: template.id,
    files: template.files.map((file) => ({ name: file.name, content: file.content })),
    projectType: template.projectType,
    standard: options?.standard ?? DEFAULT_SCRATCH_STANDARD,
    stdin: template.stdin,
    sanitizersEnabled: false,
    createdAt: now,
    updatedAt: now
  };
}

export function findSnippet(snippets: ScratchSnippet[], id: string): ScratchSnippet | undefined {
  return snippets.find((item) => item.id === id);
}

export function renameSnippet(snippets: ScratchSnippet[], id: string, name: string, now = new Date().toISOString()): ScratchSnippet[] {
  const trimmed = name.trim().slice(0, 120);
  if (!trimmed) return snippets;
  return snippets.map((item) => (item.id === id ? { ...item, name: trimmed, updatedAt: now } : item));
}

export function deleteSnippet(snippets: ScratchSnippet[], id: string): ScratchSnippet[] {
  return snippets.filter((item) => item.id !== id);
}

/** Делает копию сниппета с уникальным именем («Копия», «Копия 2», …). */
export function duplicateSnippet(
  snippets: ScratchSnippet[],
  id: string,
  options?: { id?: string; now?: string }
): { snippets: ScratchSnippet[]; copy: ScratchSnippet | null } {
  const source = findSnippet(snippets, id);
  if (!source) return { snippets, copy: null };
  const now = options?.now ?? new Date().toISOString();
  const copy: ScratchSnippet = {
    ...source,
    id: options?.id ?? `snip-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    name: uniqueSnippetName(`${source.name} — копия`, snippets.map((item) => item.name)),
    files: source.files.map((file) => ({ name: file.name, content: file.content })),
    createdAt: now,
    updatedAt: now
  };
  return { snippets: [copy, ...snippets], copy };
}

export interface SnippetUpdate {
  name?: string;
  files?: ScratchFile[];
  activeFile?: string;
  standard?: ScratchStandard;
  stdin?: string;
  sanitizersEnabled?: boolean;
}

export function updateSnippet(
  snippets: ScratchSnippet[],
  id: string,
  patch: SnippetUpdate,
  now = new Date().toISOString()
): ScratchSnippet[] {
  return snippets.map((item) => {
    if (item.id !== id) return item;
    return {
      ...item,
      ...(patch.name !== undefined ? { name: patch.name.trim().slice(0, 120) || item.name } : {}),
      ...(patch.files !== undefined ? { files: patch.files.map((file) => ({ name: file.name, content: file.content })) } : {}),
      ...(patch.standard !== undefined
        ? { standard: patch.standard === 'c++20' ? ('c++20' as const) : ('c++23' as const) }
        : {}),
      ...(patch.stdin !== undefined ? { stdin: patch.stdin } : {}),
      ...(patch.sanitizersEnabled !== undefined ? { sanitizersEnabled: patch.sanitizersEnabled } : {}),
      updatedAt: now
    };
  });
}

/** Правка кода одного файла сниппета (автосохранение редактора). */
export function setSnippetFileContent(
  snippets: ScratchSnippet[],
  id: string,
  fileName: string,
  content: string,
  now = new Date().toISOString()
): ScratchSnippet[] {
  return snippets.map((item) => {
    if (item.id !== id) return item;
    const exists = item.files.some((file) => file.name === fileName);
    const files = exists
      ? item.files.map((file) => (file.name === fileName ? { ...file, content } : file))
      : [...item.files, { name: fileName, content }];
    return { ...item, files, updatedAt: now };
  });
}

const SAFE_FILE_NAME = /^(?:CMakeLists\.txt|[A-Za-z0-9_.-]+\.(?:cpp|cc|hpp|h|ixx|cppm))$/;

/** Санитизация списка сниппетов из state.json/бэкапа (терпимая, без падений). */
export function sanitizeSnippets(raw: unknown): ScratchSnippet[] {
  if (!Array.isArray(raw)) return [];
  const result: ScratchSnippet[] = [];
  const ids = new Set<string>();
  for (const item of raw.slice(0, 200)) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (typeof r.id !== 'string' || r.id.trim().length === 0) continue;
    if (typeof r.name !== 'string' || r.name.trim().length === 0) continue;
    const filesRaw = Array.isArray(r.files) ? r.files : [];
    const files: ScratchFile[] = [];
    for (const file of filesRaw.slice(0, 30)) {
      if (!file || typeof file !== 'object') continue;
      const f = file as Record<string, unknown>;
      if (typeof f.name !== 'string' || !SAFE_FILE_NAME.test(f.name) || f.name.includes('..')) continue;
      if (typeof f.content !== 'string' || f.content.length > 400_000) continue;
      files.push({ name: f.name, content: f.content });
    }
    if (files.length === 0) continue;
    let id = r.id.slice(0, 120);
    while (ids.has(id)) id = `${id}-${Math.random().toString(36).slice(2, 6)}`;
    ids.add(id);
    const now = new Date().toISOString();
    result.push({
      id,
      name: r.name.trim().slice(0, 120),
      templateId: typeof r.templateId === 'string' ? r.templateId.slice(0, 60) : 'empty',
      files,
      projectType: typeof r.projectType === 'string' ? r.projectType.slice(0, 40) : 'cpp',
      standard: r.standard === 'c++20' ? 'c++20' : 'c++23',
      stdin: typeof r.stdin === 'string' ? r.stdin.slice(0, 100_000) : '',
      sanitizersEnabled: typeof r.sanitizersEnabled === 'boolean' ? r.sanitizersEnabled : false,
      createdAt: typeof r.createdAt === 'string' ? r.createdAt : now,
      updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : now
    });
  }
  return result;
}
