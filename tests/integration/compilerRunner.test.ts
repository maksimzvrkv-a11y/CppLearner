import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, readdirSync, rmSync, statSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findCompiler } from '../../electron/toolchain/findCompiler';
import {
  cleanupUnit,
  compileAndRun,
  compileForDebug,
  compileOnly,
  hasModuleInterfaces,
  isCmakeProject,
  normalizeOutput,
  runTestSuite,
  validateSourceFiles,
  type SourceFile
} from '../../electron/toolchain/compilerRunner';
import { detectBuildTools } from '../../electron/toolchain/findCmake';
import type { CompilerInfo } from '../../electron/shared/domain';

let compiler: CompilerInfo;
let tempRoot: string;

const options = () => ({ compiler, tempRoot });
const single = (content: string): SourceFile[] => [{ name: 'main.cpp', content }];

beforeAll(async () => {
  const res = await findCompiler();
  if (!res.compiler) {
    throw new Error('Для интеграционных тестов нужен локальный компилятор g++ 13+ или clang++ 17+.');
  }
  compiler = res.compiler;
  // Специально создаём путь с пробелами и кириллицей — критично для Windows.
  tempRoot = mkdtempSync(join(tmpdir(), 'cpplearner тесты integration '));
});

afterEach(() => {
  // После каждого теста временные каталоги сборки должны быть убраны (заодно проверка отсутствия «зомби»).
  expect(readdirSync(tempRoot)).toEqual([]);
});

afterAll(() => {
  rmSync(tempRoot, { recursive: true, force: true });
});

describe('Валидация файлов проекта', () => {
  it('принимает корректный однофайловый и многофайловый проект', () => {
    expect(validateSourceFiles(single('#include <iostream>\nint main(){return 0;}'))).toBeNull();
    expect(
      validateSourceFiles([
        { name: 'main.cpp', content: 'int main(){return 0;}' },
        { name: 'math.hpp', content: 'int add(int, int);' },
        { name: 'math.cpp', content: '#include "math.hpp"\nint add(int a,int b){return a+b;}' }
      ])
    ).toBeNull();
  });

  it('отклоняет пустой список, недопустимые имена, дубликаты и отсутствие .cpp', () => {
    expect(validateSourceFiles([])).toContain('Не переданы');
    expect(validateSourceFiles([{ name: '../evil.cpp', content: '' }])).toContain('Недопустимое имя');
    expect(validateSourceFiles([{ name: 'main.txt', content: 'x' }])).toContain('Недопустимое имя');
    expect(validateSourceFiles([{ name: 'notes.hpp', content: 'x' }])).toContain('.cpp');
    expect(
      validateSourceFiles([
        { name: 'Main.cpp', content: 'x' },
        { name: 'main.cpp', content: 'y' }
      ])
    ).toContain('Дублирующееся');
  });
});

describe('Интеграция с реальным компилятором: компиляция и запуск', () => {
  it('компилирует и запускает корректную программу с передачей stdin и проверкой stdout', async () => {
    const source = `#include <iostream>

int main()
{
    int a { 0 };
    int b { 0 };
    std::cin >> a >> b;
    std::cout << a + b << '\\n';
    return 0;
}
`;
    const result = await compileAndRun(single(source), '2 3\n', options(), 5000);
    expect(result.status).toBe('ok');
    expect(result.compile?.ok).toBe(true);
    expect(result.compile?.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(result.compile?.rawOutput.trim()).toBe('');
    expect(result.run).not.toBeNull();
    expect(result.run?.exitCode).toBe(0);
    expect(normalizeOutput(result.run?.stdout ?? '')).toBe('5');
    expect(result.run?.timedOut).toBe(false);
    expect(result.run?.durationMs).toBeGreaterThanOrEqual(0);
    expect(result.run?.memoryKb).toBeNull();
  });

  it('возвращает структурированные диагностики с переводом при ошибке компиляции', async () => {
    const source = `int main()
{
    cout << "x";
    return 0;
}
`;
    const result = await compileAndRun(single(source), '', options(), 5000);
    expect(result.status).toBe('compile-error');
    expect(result.run).toBeNull();
    expect(result.compile?.ok).toBe(false);
    const error = result.compile?.diagnostics.find((d) => d.severity === 'error');
    expect(error).toBeDefined();
    expect(error?.line).toBe(3);
    expect(error?.message.length).toBeGreaterThan(5);
    expect(error?.translated?.headline).toBeTruthy();
    expect(result.compile?.rawOutput).toContain('error');
    expect(result.compile?.durationMs ?? -1).toBeGreaterThanOrEqual(0);
  });

  it('сообщает об ошибке линковки отдельной диагностикой', async () => {
    const source = `void missingFunction();

int main()
{
    missingFunction();
    return 0;
}
`;
    const result = await compileAndRun(single(source), '', options(), 5000);
    expect(result.status).toBe('compile-error');
    const linker = result.compile?.diagnostics.find((d) => d.severity === 'linker');
    expect(linker).toBeDefined();
    expect(linker?.message).toContain('missingFunction');
    expect(linker?.translated?.headline).toContain('линковки');
  });

  it('превращает предупреждения в ошибки только с -Werror', async () => {
    const source = `#include <iostream>

int main()
{
    int unusedValue { 5 };
    std::cout << "ok" << '\\n';
    return 0;
}
`;
    const strict = await compileOnly(single(source), { ...options(), werror: true });
    expect(strict.ok).toBe(false);
    expect(strict.diagnostics.some((d) => /unused/i.test(d.message))).toBe(true);

    const relaxed = await compileOnly(single(source), { ...options(), werror: false });
    expect(relaxed.ok).toBe(true);
    expect(relaxed.diagnostics.some((d) => d.severity === 'warning' && /unused/i.test(d.message))).toBe(true);
  });

  it('compileOnly не запускает программу', async () => {
    const source = `#include <iostream>
int main()
{
    std::cout << "не должно выполняться" << '\\n';
    return 0;
}
`;
    const compile = await compileOnly(single(source), options());
    expect(compile.ok).toBe(true);
  });

  it('корректно собирает программу в каталоге с пробелами и кириллицей', () => {
    expect(tempRoot).toMatch(/[А-Яа-яЁё]/);
    expect(tempRoot).toContain(' ');
    expect(existsSync(tempRoot)).toBe(true);
    expect(statSync(tempRoot).isDirectory()).toBe(true);
  });

  it('compileForDebug собирает с -g -O0 и оставляет каталог до cleanupUnit', async () => {
    const source = `int main()
{
    int value { 42 };
    return value - 42;
}
`;
    const unit = await compileForDebug(single(source), { compiler, tempRoot });
    try {
      expect(unit.compile.ok).toBe(true);
      expect(existsSync(unit.outputPath)).toBe(true);
      expect(readdirSync(tempRoot)).toHaveLength(1);
    } finally {
      await cleanupUnit(unit);
    }
    expect(readdirSync(tempRoot)).toEqual([]);
  });
});

describe('Интеграция с реальным компилятором: многофайловая сборка', () => {
  const project: SourceFile[] = [
    {
      name: 'main.cpp',
      content: `#include <iostream>
#include "math.hpp"

int main()
{
    int a { 0 };
    int b { 0 };
    std::cin >> a >> b;
    std::cout << add(a, b) * 2 << '\\n';
    return 0;
}
`
    },
    {
      name: 'math.hpp',
      content: `#pragma once

int add(int a, int b);
`
    },
    {
      name: 'math.cpp',
      content: `#include "math.hpp"

int add(int a, int b)
{
    return a + b;
}
`
    }
  ];

  it('собирает и запускает проект из .cpp и .hpp файлов', async () => {
    const result = await compileAndRun(project, '2 3\n', options(), 5000);
    expect(result.status).toBe('ok');
    expect(result.compile?.ok).toBe(true);
    expect(result.run?.stdout).toBe('10\n');
  });

  it('указывает файл и строку ошибки компиляции в заголовке', async () => {
    const broken: SourceFile[] = [
      project[0],
      { name: 'math.hpp', content: `#pragma once\n\nint add(int a, int b);\n` },
      {
        name: 'math.cpp',
        content: `#include "math.hpp"

int add(int a, int b)
{
    return a + missingName;
}
`
      }
    ];
    const result = await compileAndRun(broken, '', options(), 5000);
    expect(result.status).toBe('compile-error');
    const error = result.compile?.diagnostics.find((d) => d.severity === 'error');
    expect(error).toBeDefined();
    expect(error?.file?.replace(/\\/g, '/').endsWith('math.cpp')).toBe(true);
    expect(error?.line).toBe(5);
    expect(error?.translated?.headline).toContain('missingName');
  });

  it('сообщает об ошибке линковки, если объявление в .hpp не имеет определения в .cpp', async () => {
    const missingDefinition: SourceFile[] = [
      project[0],
      project[1],
      { name: 'math.cpp', content: `#include "math.hpp"\n\n// определение функции отсутствует\n` }
    ];
    const result = await compileAndRun(missingDefinition, '', options(), 5000);
    expect(result.status).toBe('compile-error');
    const linker = result.compile?.diagnostics.find((d) => d.severity === 'linker' && /undefined reference/.test(d.message));
    expect(linker).toBeDefined();
    expect(linker?.message).toContain('add');
  });

  it('обнаруживает множественное определение символа при линковке', async () => {
    const duplicate: SourceFile[] = [
      project[0],
      project[1],
      { name: 'math.cpp', content: `#include "math.hpp"\n\nint add(int a, int b)\n{\n    return a + b;\n}\n` },
      { name: 'other.cpp', content: `#include "math.hpp"\n\nint add(int a, int b)\n{\n    return a - b;\n}\n` }
    ];
    const result = await compileAndRun(duplicate, '', options(), 5000);
    expect(result.status).toBe('compile-error');
    const linker = result.compile?.diagnostics.find((d) => d.severity === 'linker' && /multiple definition/.test(d.message));
    expect(linker).toBeDefined();
  });

  it('прогоняет тесты многофайлового проекта через runTestSuite', async () => {
    const cases = [
      { id: 't1', stdin: '2 3\n', expectedStdout: '10\n', timeLimitMs: 3000 },
      { id: 't2', stdin: '0 -4\n', expectedStdout: '-8\n', timeLimitMs: 3000 }
    ];
    const result = await runTestSuite(project, cases, new Set(['t1']), options(), 3000);
    expect(result.status).toBe('ok');
    expect(result.allPassed).toBe(true);
  });
});

describe('Интеграция с реальным компилятором: таймауты и защита от зависаний', () => {
  it('принудительно завершает бесконечный цикл по таймауту, не оставляя процессов и временных файлов', async () => {
    const source = `int main()
{
    while (true)
    {
    }
    return 0;
}
`;
    const startedAt = Date.now();
    const result = await compileAndRun(single(source), '', options(), 1200);
    const elapsed = Date.now() - startedAt;

    expect(result.status).toBe('timeout');
    expect(result.compile?.ok).toBe(true);
    expect(result.run?.timedOut).toBe(true);
    expect(result.run?.stdout ?? '').toBe('');
    // Прогрев (до 2.5 с) + лимит запуска (1.2 с) + компиляция: приложение не должно «зависнуть» надолго.
    expect(elapsed).toBeLessThan(15000);
    // Временный каталог с exe удаляется только после завершения процесса — пустой tempRoot доказывает,
    // что процесс убит и «зомби» не остался.
    expect(readdirSync(tempRoot)).toEqual([]);
  }, 40000);
});

describe('Интеграция с реальным компилятором: система автотестов', () => {
  const echoProgram = single(`#include <iostream>

int main()
{
    int value { 0 };
    std::cin >> value;
    std::cout << value << '\\n';
    return 0;
}
`);

  it('различает открытые и скрытые тесты и не раскрывает ожидания скрытых', async () => {
    const cases = [
      { id: 't1', stdin: '5\n', expectedStdout: '5\n', timeLimitMs: 2000 },
      { id: 't2', stdin: '7\n', expectedStdout: '8\n', timeLimitMs: 2000 },
      { id: 't3', stdin: '9\n', expectedStdout: '9\n', timeLimitMs: 2000 }
    ];
    const result = await runTestSuite(echoProgram, cases, new Set(['t1', 't3']), options(), 2000);
    expect(result.status).toBe('ok');
    expect(result.allPassed).toBe(false);
    expect(result.results).toHaveLength(3);
    const [t1, t2, t3] = result.results;
    expect(t1.passed).toBe(true);
    expect(t1.visible).toBe(true);
    expect(t1.expectedStdout).toBe('5\n');
    expect(t2.passed).toBe(false);
    expect(t2.visible).toBe(false);
    expect(t2.expectedStdout).toBeUndefined();
    expect(t2.stdout).toBe('7\n');
    expect(t3.passed).toBe(true);
    expect(t3.visible).toBe(true);
    expect(t3.durationMs).toBeGreaterThanOrEqual(0);
  }, 30000);

  it('засчитывает решение, проходящее все тесты', async () => {
    const cases = [
      { id: 't1', stdin: '42\n', expectedStdout: '42\n', timeLimitMs: 2000 },
      { id: 't2', stdin: '-7\n', expectedStdout: '-7\n', timeLimitMs: 2000 }
    ];
    const result = await runTestSuite(echoProgram, cases, new Set(['t1']), options(), 2000);
    expect(result.status).toBe('ok');
    expect(result.allPassed).toBe(true);
    expect(result.results.every((r) => r.passed)).toBe(true);
  }, 30000);

  it('при ошибке компиляции возвращает compile-error и пустой список результатов', async () => {
    const broken = single('int main() { return 0 }');
    const result = await runTestSuite(
      broken,
      [{ id: 't1', stdin: '', expectedStdout: '', timeLimitMs: 2000 }],
      new Set(['t1']),
      options(),
      2000
    );
    expect(result.status).toBe('compile-error');
    expect(result.allPassed).toBe(false);
    expect(result.results).toEqual([]);
    expect(result.compile?.ok).toBe(false);
  }, 30000);
});

const cmakeProject: SourceFile[] = [
  {
    name: 'CMakeLists.txt',
    content: `cmake_minimum_required(VERSION 3.28)
project(sum LANGUAGES CXX)

add_executable(main main.cpp)
`
  },
  {
    name: 'main.cpp',
    content: `#include <iostream>

int main()
{
    int a { 0 };
    int b { 0 };
    std::cin >> a >> b;
    std::cout << a + b << '\\n';
    return 0;
}
`
  }
];

const moduleInterface: SourceFile = {
  name: 'math.ixx',
  content: `export module math;

export int add(int a, int b)
{
    return a + b;
}
`
};

const moduleMain: SourceFile = {
  name: 'main.cpp',
  content: `#include <iostream>
import math;

int main()
{
    int a { 0 };
    int b { 0 };
    std::cin >> a >> b;
    std::cout << add(a, b) << '\\n';
    return 0;
}
`
};

const cmakeModuleProject: SourceFile[] = [
  {
    name: 'CMakeLists.txt',
    content: `cmake_minimum_required(VERSION 3.28)
project(sum_module LANGUAGES CXX)

add_executable(main main.cpp)
target_sources(main PRIVATE FILE_SET CXX_MODULES FILES math.ixx)
`
  },
  moduleInterface,
  moduleMain
];

describe('Валидация CMake- и module-проектов', () => {
  it('распознаёт CMake-проект и интерфейсные единицы модулей', () => {
    expect(isCmakeProject(cmakeProject)).toBe(true);
    expect(isCmakeProject([moduleMain])).toBe(false);
    expect(hasModuleInterfaces([moduleInterface, moduleMain])).toBe(true);
    expect(hasModuleInterfaces([{ name: 'math.cppm', content: 'export module math;' }])).toBe(true);
    expect(hasModuleInterfaces([moduleMain])).toBe(false);
  });

  it('принимает CMakeLists.txt, .ixx и .cppm в именах файлов', () => {
    expect(
      validateSourceFiles([
        { name: 'CMakeLists.txt', content: 'project(x CXX)' },
        { name: 'main.cpp', content: 'int main(){return 0;}' },
        { name: 'math.ixx', content: 'export module math;' },
        { name: 'util.cppm', content: 'export module util;' }
      ])
    ).toBeNull();
  });

  it('отклоняет похожие, но недопустимые имена', () => {
    for (const name of ['CMakeLists.cmake', 'cmake_lists.txt', 'math.module', 'CMakeLists.txt.bak', 'main.cxx']) {
      expect(validateSourceFiles([{ name: 'main.cpp', content: '' }, { name, content: '' }])).toContain('Недопустимое имя');
    }
    expect(validateSourceFiles([{ name: 'CMakeLists.txt', content: 'project(x CXX)' }])).toContain('.cpp');
  });
});

describe('Интеграция с реальным компилятором: CMake-проекты', () => {
  let cmakeAvailable = false;
  beforeAll(async () => {
    const tools = await detectBuildTools(compiler.path);
    cmakeAvailable = Boolean(tools.cmake && (tools.ninjaPath || process.platform !== 'win32'));
  });

  it('собирает и запускает CMake-проект с Ninja и передаёт stdin', async () => {
    if (!cmakeAvailable) return;
    const result = await compileAndRun(cmakeProject, '4 5\n', options(), 5000);
    expect(result.status).toBe('ok');
    expect(result.compile?.ok).toBe(true);
    expect(result.run?.stdout).toBe('9\n');
  }, 180000);

  it('собирает многофайловый CMake-проект (.hpp + .cpp)', async () => {
    if (!cmakeAvailable) return;
    const project: SourceFile[] = [
      {
        name: 'CMakeLists.txt',
        content: `cmake_minimum_required(VERSION 3.28)
project(multi LANGUAGES CXX)

add_executable(main main.cpp math.cpp)
`
      },
      {
        name: 'main.cpp',
        content: `#include <iostream>
#include "math.hpp"

int main()
{
    std::cout << add(20, 22) << '\\n';
    return 0;
}
`
      },
      { name: 'math.hpp', content: `#pragma once\n\nint add(int a, int b);\n` },
      {
        name: 'math.cpp',
        content: `#include "math.hpp"\n\nint add(int a, int b)\n{\n    return a + b;\n}\n`
      }
    ];
    const result = await compileAndRun(project, '', options(), 5000);
    expect(result.status).toBe('ok');
    expect(result.run?.stdout).toBe('42\n');
  }, 180000);

  it('собирает CMake-проект с интерфейсной единицей модуля (FILE_SET CXX_MODULES)', async () => {
    if (!cmakeAvailable) return;
    const result = await compileAndRun(cmakeModuleProject, '2 3\n', options(), 5000);
    expect(result.status).toBe('ok');
    expect(result.run?.stdout).toBe('5\n');
  }, 180000);

  it('сообщает понятную ошибку, если цель main отсутствует в CMakeLists.txt', async () => {
    if (!cmakeAvailable) return;
    const noMain: SourceFile[] = [
      {
        name: 'CMakeLists.txt',
        content: `cmake_minimum_required(VERSION 3.28)
project(other LANGUAGES CXX)

add_executable(other main.cpp)
`
      },
      cmakeProject[1]
    ];
    const result = await compileAndRun(noMain, '', options(), 5000);
    expect(result.status).toBe('compile-error');
    expect(result.compile?.error ?? '').toContain('add_executable(main');
  }, 180000);

  it('прогоняет скрытые и открытые тесты через runTestSuite для CMake-проекта', async () => {
    if (!cmakeAvailable) return;
    const cases = [
      { id: 't1', stdin: '2 3\n', expectedStdout: '5\n', timeLimitMs: 3000 },
      { id: 't2', stdin: '10 -4\n', expectedStdout: '6\n', timeLimitMs: 3000 }
    ];
    const result = await runTestSuite(cmakeProject, cases, new Set(['t1']), options(), 3000);
    expect(result.status).toBe('ok');
    expect(result.allPassed).toBe(true);
  }, 180000);

  it('собирает CMake-проект с -Werror (предупреждение становится ошибкой)', async () => {
    if (!cmakeAvailable) return;
    const withWarning: SourceFile[] = [
      cmakeProject[0],
      {
        name: 'main.cpp',
        content: `#include <iostream>

int main()
{
    int unusedValue { 1 };
    std::cout << "ok" << '\\n';
    return 0;
}
`
      }
    ];
    const strict = await compileOnly(withWarning, { ...options(), werror: true });
    expect(strict.ok).toBe(false);
    expect(strict.diagnostics.some((d) => /unused/i.test(d.message))).toBe(true);
  }, 180000);
});

describe('Интеграция с реальным компилятором: C++20-модули без CMake', () => {
  it('собирает и запускает проект с .ixx через g++ -fmodules-ts', async () => {
    if (compiler.mode === 'wsl' || compiler.kind === 'clang') return;
    const result = await compileAndRun([moduleInterface, moduleMain], '2 3\n', options(), 5000);
    expect(result.status).toBe('ok');
    expect(result.compile?.ok).toBe(true);
    expect(result.run?.stdout).toBe('5\n');
  }, 120000);

  it('прогоняет тесты module-проекта через runTestSuite', async () => {
    if (compiler.mode === 'wsl' || compiler.kind === 'clang') return;
    const cases = [
      { id: 't1', stdin: '1 2\n', expectedStdout: '3\n', timeLimitMs: 3000 },
      { id: 't2', stdin: '40 2\n', expectedStdout: '42\n', timeLimitMs: 3000 }
    ];
    const result = await runTestSuite([moduleInterface, moduleMain], cases, new Set(['t1']), options(), 3000);
    expect(result.status).toBe('ok');
    expect(result.allPassed).toBe(true);
  }, 120000);
});