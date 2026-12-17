import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { findCompiler } from '../../electron/toolchain/findCompiler';
import { formatSource } from '../../electron/toolchain/clangFormat';
import { exportProjectFolder, exportProjectZip, sanitizeProjectName } from '../../electron/main/exportManager';
import type { CompilerInfo } from '../../electron/shared/domain';

let compiler: CompilerInfo | null;
let tempRoot: string;
let clangFormatAvailable = false;

beforeAll(async () => {
  const res = await findCompiler();
  compiler = res.compiler;
  tempRoot = mkdtempSync(join(tmpdir(), 'cpplearner 3c integration '));
  try {
    // Быстрое обнаружение clang-format рядом с компилятором/PATH.
    const candidates = [
      process.platform === 'win32' ? 'clang-format.exe' : 'clang-format',
      compiler ? join(__dirname, '..', '..', '..', '..', compiler.path) : ''
    ];
    void candidates;
    const probe = execFileSync(
      process.platform === 'win32' ? 'where' : 'which',
      process.platform === 'win32' ? ['clang-format.exe'] : ['clang-format'],
      { stdio: 'ignore' }
    );
    clangFormatAvailable = true;
    void probe;
  } catch {
    clangFormatAvailable = false;
  }
});

afterAll(() => {
  rmSync(tempRoot, { recursive: true, force: true });
});

describe('clang-format (интеграция)', () => {
  it('форматирует код, если clang-format установлен', async () => {
    if (!clangFormatAvailable) return;
    const unformatted = 'int main(){int x=42;return x;}\n';
    const res = await formatSource(unformatted, compiler);
    expect(res.ok).toBe(true);
    expect(res.code).toContain('int main()');
    // Форматтер расставляет пробелы: фигурная скобка на своей строке (BreakBeforeBraces: Allman).
    expect(res.code).toMatch(/\n\{/);
  });

  it('возвращает понятную ошибку, если clang-format не найден (явный неверный путь)', async () => {
    const res = await formatSource('int main(){return 0;}', compiler, 'C:\\нет-такого\\clang-format.exe');
    expect(res.ok).toBe(false);
    expect(res.error).toContain('clang-format не найден');
  });
});

describe('Экспорт проекта в папку и ZIP (интеграция)', () => {
  const files = [
    { name: 'main.cpp', content: 'int main(){return 0;}\n' },
    { name: 'math.hpp', content: 'int add(int,int);\n' }
  ];

  it('экспортирует проект в папку и генерирует CMakeLists.txt + README.md', async () => {
    const root = mkdtempSync(join(tempRoot, 'exp-folder-'));
    const res = await exportProjectFolder(
      { projectName: 'demo-project', files, mode: 'folder' },
      {
        showSaveDialog: async () => null,
        showOpenDirectoryDialog: async () => root,
        openPath: async () => ''
      }
    );
    expect(res.ok).toBe(true);
    const dir = join(root, 'demo-project');
    expect(existsSync(join(dir, 'main.cpp'))).toBe(true);
    expect(existsSync(join(dir, 'math.hpp'))).toBe(true);
    expect(existsSync(join(dir, 'CMakeLists.txt'))).toBe(true);
    expect(existsSync(join(dir, 'README.md'))).toBe(true);
    const cmake = readFileSync(join(dir, 'CMakeLists.txt'), 'utf8');
    expect(cmake).toContain('add_executable(main main.cpp)');
  });

  it('создаёт ZIP через диалог сохранения', async () => {
    const target = join(tempRoot, 'demo.zip');
    const res = await exportProjectZip(
      { projectName: 'demo-project', files, mode: 'zip' },
      {
        showSaveDialog: async () => target,
        showOpenDirectoryDialog: async () => null,
        openPath: async () => ''
      }
    );
    expect(res.ok).toBe(true);
    expect(existsSync(target)).toBe(true);
    const bytes = readFileSync(target);
    expect(bytes.readUInt32LE(0)).toBe(0x04034b50);
    expect(bytes.readUInt32LE(bytes.length - 22)).toBe(0x06054b50);
  });

  it('возвращает ok:false при отмене диалога', async () => {
    const res = await exportProjectZip(
      { projectName: 'x', files, mode: 'zip' },
      {
        showSaveDialog: async () => null,
        showOpenDirectoryDialog: async () => null,
        openPath: async () => ''
      }
    );
    expect(res.ok).toBe(false);
    expect(res.error).toContain('отменён');
  });

  it('санитизирует имя проекта', () => {
    expect(sanitizeProjectName('Мой:проект C++')).toBe('Мой-проект-C++');
    expect(sanitizeProjectName('a/b\\c:d*e?f"g<h>i|j')).toBe('a-b-c-d-e-f-g-h-i-j');
    expect(sanitizeProjectName('   ')).toBe('cpplearner-project');
    expect(sanitizeProjectName('').length).toBeGreaterThan(0);
  });
});