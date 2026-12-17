import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { collectLintToolPaths, findLintTool, parseLintVersion } from '../../electron/toolchain/findLintTools';

describe('Определение версии clang-tidy / clang-format', () => {
  it('разбирает строку clang-tidy (LLVM version)', () => {
    expect(parseLintVersion('LLVM (http://llvm.org/):\n  LLVM version 23.1.7')).toBe('23.1.7');
  });

  it('разбирает строку clang-format version', () => {
    expect(parseLintVersion('clang-format version 23.1.7 (https://github.com/msys2/MINGW-packages)')).toBe('23.1.7');
  });

  it('возвращает null для нераспознанных строк', () => {
    expect(parseLintVersion('')).toBeNull();
    expect(parseLintVersion('g++ (Rev7) 16.2.0')).toBeNull();
    expect(parseLintVersion('unknown 1.2.3')).toBeNull();
  });
});

describe('Поиск clang-tidy / clang-format', () => {
  it('находит установленный clang-tidy на этой машине (если он есть)', async () => {
    const tool = await findLintTool('clang-tidy');
    if (!tool) return;
    expect(tool.path.length).toBeGreaterThan(0);
    expect(existsSync(tool.path)).toBe(true);
    expect(tool.version).toMatch(/^\d+(\.\d+)+$/);
  });

  it('возвращает null для несуществующего явного пути', async () => {
    const tool = await findLintTool('clang-format', 'C:\\нет-такого\\clang-format.exe');
    expect(tool).toBeNull();
  });

  it('собирает пути-кандидаты без исключений', () => {
    const paths = collectLintToolPaths('clang-tidy');
    expect(Array.isArray(paths)).toBe(true);
    for (const path of paths) expect(existsSync(path)).toBe(true);
  });
});