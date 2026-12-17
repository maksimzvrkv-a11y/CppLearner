import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findCompiler } from '../../electron/toolchain/findCompiler';
import { runClangTidy } from '../../electron/toolchain/clangTidy';
import { compileAssembly } from '../../electron/toolchain/assembly';
import { detectSanitizerSupport } from '../../electron/toolchain/sanitizers';
import { compileAndRun, runTestSuite } from '../../electron/toolchain/compilerRunner';
import type { CompilerInfo } from '../../electron/shared/domain';

let compiler: CompilerInfo;
let tempRoot: string;
let sanitizersChecked = false;
let sanitizerAddress = false;
let sanitizerUndefined = false;

const options = () => ({ compiler, tempRoot });

beforeAll(async () => {
  const res = await findCompiler();
  if (!res.compiler) throw new Error('Для интеграционных тестов нужен локальный компилятор.');
  compiler = res.compiler;
  tempRoot = mkdtempSync(join(tmpdir(), 'cpplearner 3b integration '));
  try {
    const status = await detectSanitizerSupport(compiler);
    sanitizersChecked = true;
    sanitizerAddress = status.address;
    sanitizerUndefined = status.undefined;
  } catch {
    /* санитайзеры могут быть недоступны */
  }
});

afterEach(() => {
  expect(readdirSync(tempRoot)).toEqual([]);
});

afterAll(() => {
  rmSync(tempRoot, { recursive: true, force: true });
});

describe('Код-ревью через clang-tidy (интеграция)', () => {
  it('запускается и возвращает структурированный результат', async () => {
    const files = [
      {
        name: 'main.cpp',
        content: `#include <iostream>

int main()
{
    int unusedValue { 5 };
    std::cout << "ok\\n";
    return 0;
}
`
      }
    ];
    const result = await runClangTidy(files, compiler, { tempRoot });
    expect(result.ok).toBe(true);
    expect(Array.isArray(result.findings)).toBe(true);
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
    expect(typeof result.rawOutput).toBe('string');
  });

  it('находит неинициализированную переменную (cppcoreguidelines-init-variables)', async () => {
    const files = [
      {
        name: 'main.cpp',
        content: `int main()
{
    int value;
    return value;
}
`
      }
    ];
    const result = await runClangTidy(files, compiler, { tempRoot });
    if (!result.ok) throw new Error(`clang-tidy не запустился: ${result.error}`);
    const finding = result.findings.find((item) => item.checkName === 'cppcoreguidelines-init-variables');
    expect(finding).toBeDefined();
    expect(finding?.guideline).toBe('ES.20');
    expect(finding?.line).toBe(3);
  }, 120000);
});

describe('Режим «Под капотом» (ассемблер g++ -S)', () => {
  it('строит ассемблер и сопоставляет .loc со строками исходника', async () => {
    const files = [
      {
        name: 'main.cpp',
        content: `int add(int a, int b)
{
    return a + b;
}

int main()
{
    int result { add(2, 3) };
    return result - 5;
}
`
      }
    ];
    const result = await compileAssembly(files, compiler, { tempRoot });
    expect(result.ok).toBe(true);
    expect(result.asm.length).toBeGreaterThan(50);
    expect(result.asmLines.length).toBeGreaterThan(10);
    // Мэппинг .loc -> строки исходника должен существовать и указывать на тело функции/главную.
    expect(result.mappings.length).toBeGreaterThan(0);
    expect(result.mappings.some((m) => m.sourceLine >= 1 && m.sourceLine <= 10)).toBe(true);
    expect(result.compiler).toContain(compiler.version);
  }, 120000);

  it('поддерживает Intel-диалект и препроцессор', async () => {
    const files = [
      {
        name: 'main.cpp',
        content: `#define DOUBLE(x) ((x) * 2)

int main()
{
    int value { DOUBLE(21) };
    return value - 42;
}
`
      }
    ];
    const result = await compileAssembly(files, compiler, { includePreprocessed: true, dialect: 'intel', tempRoot });
    expect(result.ok).toBe(true);
    expect(result.preprocessed).toContain('((21) * 2)');
  }, 120000);
});

describe('Санитайзеры ASan/UBSan', () => {
  it('определяет поддержку санитайзеров текущего компилятора', () => {
    expect(sanitizersChecked).toBe(true);
    expect(typeof sanitizerAddress).toBe('boolean');
    expect(typeof sanitizerUndefined).toBe('boolean');
  });

  it('ASan ловит выход за границы массива (если поддерживается)', async () => {
    if (!sanitizerAddress) return;
    const source = `#include <iostream>

int main()
{
    int array[3] { 1, 2, 3 };
    std::cout << array[5] << '\\n';
    return 0;
}
`;
    // Без санитайзера программа запустится (UB), с санитайзером — упадёт с ошибкой.
    const normal = await compileAndRun([{ name: 'main.cpp', content: source }], '', { compiler, tempRoot }, 3000);
    const sanitized = await compileAndRun([{ name: 'main.cpp', content: source }], '', { compiler, tempRoot, sanitizers: ['address'] }, 3000);
    expect(sanitized.status).toBe('run-error');
    expect(sanitized.run?.stderr).toContain('AddressSanitizer');
    // Обычный запуск может пройти мимо ошибки (UB), но не обязан сломаться.
    expect(normal.status === 'ok' || normal.status === 'run-error').toBe(true);
  }, 120000);

  it('UBSan ловит переполнение знакового целого (если поддерживается)', async () => {
    if (!sanitizerUndefined) return;
    const source = `#include <iostream>
#include <limits>

int main()
{
    int value { std::numeric_limits<int>::max() };
    value = value + 1;
    std::cout << value << '\\n';
    return 0;
}
`;
    const sanitized = await compileAndRun([{ name: 'main.cpp', content: source }], '', { compiler, tempRoot, sanitizers: ['undefined'] }, 3000);
    expect(sanitized.status).toBe('run-error');
    expect(sanitized.run?.stderr.length ?? 0).toBeGreaterThan(0);
  }, 120000);
});

describe('Охота на баги: стартовый код ломается, эталонное решение проходит тесты', () => {
  const cases = [
    { id: 't1', stdin: 'a1b2c3\n', expectedStdout: '6\n', timeLimitMs: 3000 },
    { id: 't2', stdin: '42\n', expectedStdout: '6\n', timeLimitMs: 3000 },
    { id: 't3', stdin: '9\n', expectedStdout: '9\n', timeLimitMs: 3000 }
  ];

  const broken: { name: string; content: string }[] = [
    {
      name: 'main.cpp',
      content: `#include <iostream>
#include <string>

int main()
{
    std::string line;
    std::getline(std::cin, line);
    int sum { 0 };
    for (int i { 0 }; i < static_cast<int>(line.size()) - 1; ++i) {
        if (line[i] >= '0' && line[i] <= '9') {
            sum = sum + (line[i] - '0');
        }
    }
    std::cout << sum << '\\n';
    return 0;
}
`
    }
  ];

  const fixed: { name: string; content: string }[] = [
    {
      name: 'main.cpp',
      content: `#include <iostream>
#include <string>

int main()
{
    std::string line;
    std::getline(std::cin, line);
    int sum { 0 };
    for (int i { 0 }; i < static_cast<int>(line.size()); ++i) {
        if (line[i] >= '0' && line[i] <= '9') {
            sum = sum + (line[i] - '0');
        }
    }
    std::cout << sum << '\\n';
    return 0;
}
`
    }
  ];

  it('сломанный стартовый код компилируется, но не проходит тесты', async () => {
    const res = await runTestSuite(broken, cases, new Set(['t1', 't2', 't3']), options(), 3000);
    expect(res.status).toBe('ok');
    expect(res.compile?.ok).toBe(true);
    expect(res.allPassed).toBe(false);
  }, 120000);

  it('исправленное решение проходит все тесты', async () => {
    const res = await runTestSuite(fixed, cases, new Set(['t1', 't2', 't3']), options(), 3000);
    expect(res.status).toBe('ok');
    expect(res.allPassed).toBe(true);
  }, 120000);
});