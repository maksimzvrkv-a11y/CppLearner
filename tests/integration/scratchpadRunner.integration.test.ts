import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findCompiler } from '../../electron/toolchain/findCompiler';
import { compileAndRun } from '../../electron/toolchain/compilerRunner';
import { SCRATCH_TEMPLATES, createSnippetFromTemplate } from '../../electron/shared/scratchpad';
import type { CompilerInfo, ScratchTemplate } from '../../electron/shared/domain';

let compiler: CompilerInfo;
let tempRoot: string;

beforeAll(async () => {
  const res = await findCompiler();
  if (!res.compiler) throw new Error('Для интеграционных тестов нужен локальный компилятор.');
  compiler = res.compiler;
  tempRoot = mkdtempSync(join(tmpdir(), 'cpplearner scratch integration '));
});

afterEach(() => {
  expect(readdirSync(tempRoot)).toEqual([]);
});

afterAll(() => {
  rmSync(tempRoot, { recursive: true, force: true });
});

async function runTemplate(template: ScratchTemplate, standard: 'c++20' | 'c++23' = 'c++23') {
  const snippet = createSnippetFromTemplate(template.id, { id: `t-${template.id}` });
  return compileAndRun(
    snippet.files,
    snippet.stdin,
    { compiler, tempRoot, standard },
    10000
  );
}

describe('Песочница: запуск стартовых шаблонов через compilerRunner', () => {
  it('шаблон «Пустой main.cpp» компилируется и печатает приветствие', async () => {
    const res = await runTemplate(SCRATCH_TEMPLATES.find((t) => t.id === 'empty')!);
    expect(res.status).toBe('ok');
    expect(res.run?.stdout).toContain('Hello, CppLearner!');
  });

  it('многофайловый класс (.hpp/.cpp) собирается и даёт ожидаемый вывод', async () => {
    const res = await runTemplate(SCRATCH_TEMPLATES.find((t) => t.id === 'multi-file')!);
    expect(res.status).toBe('ok');
    expect(res.run?.stdout).toContain('Counter: 12');
    expect(res.run?.stdout).toContain('After reset: 0');
  });

  it('CMake-проект собирается через CMake + Ninja', async () => {
    const res = await runTemplate(SCRATCH_TEMPLATES.find((t) => t.id === 'cmake')!);
    expect(res.status).toBe('ok');
    expect(res.run?.stdout).toContain('CMake project is running');
  });

  it('модульный шаблон (.ixx + main.cpp) собирается через g++ -fmodules-ts', async () => {
    if (compiler.kind !== 'gcc') return;
    const res = await runTemplate(SCRATCH_TEMPLATES.find((t) => t.id === 'module')!);
    expect(res.status).toBe('ok');
    expect(res.run?.stdout).toContain('2 + 3 = 5');
  });

  it('многопоточный шаблон (std::thread) завершается без гонок и печатает итог', async () => {
    const res = await runTemplate(SCRATCH_TEMPLATES.find((t) => t.id === 'threads')!);
    expect(res.status).toBe('ok');
    const stdout = res.run?.stdout ?? '';
    expect(stdout).toContain('All workers joined');
    for (const id of [0, 1, 2]) expect(stdout).toContain(`Worker ${id} finished`);
  });

  it('выбор стандарта C++20/C++23 действительно применяется', async () => {
    const files = [
      {
        name: 'main.cpp',
        content: `#include <iostream>

int main()
{
    std::cout << (__cplusplus >= 202302L ? "c++23" : "c++20") << '\\n';
    return 0;
}
`
      }
    ];
    const cpp20 = await compileAndRun(files, '', { compiler, tempRoot, standard: 'c++20' }, 10000);
    expect(cpp20.status).toBe('ok');
    expect(cpp20.run?.stdout.trim()).toBe('c++20');
    const cpp23 = await compileAndRun(files, '', { compiler, tempRoot, standard: 'c++23' }, 10000);
    expect(cpp23.status).toBe('ok');
    expect(cpp23.run?.stdout.trim()).toBe('c++23');
  });

  it('stdin передаётся программе (эхо-сниппет)', async () => {
    const files = [
      {
        name: 'main.cpp',
        content: `#include <iostream>

int main()
{
    int value { 0 };
    std::cin >> value;
    std::cout << value * 2 << '\\n';
    return 0;
}
`
      }
    ];
    const res = await compileAndRun(files, '21\n', { compiler, tempRoot }, 10000);
    expect(res.status).toBe('ok');
    expect(res.run?.stdout.trim()).toBe('42');
  });
});
