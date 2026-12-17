import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import {
  detectWslCompiler,
  findCompiler,
  getCompilerInfo,
  parseCompilerVersion,
  supportsCpp23
} from '../../electron/toolchain/findCompiler';
import { normalizeOutput, windowsToWslPath } from '../../electron/toolchain/compilerRunner';

describe('Определение версии компилятора', () => {
  it('разбирает строку MSYS2 GCC', () => {
    expect(parseCompilerVersion('g++.exe (Rev7, Built by MSYS2 project) 16.2.0')).toEqual({
      family: 'gcc',
      version: '16.2.0',
      major: 16
    });
  });

  it('разбирает строку Ubuntu GCC', () => {
    expect(parseCompilerVersion('g++ (Ubuntu 13.3.0-6ubuntu2~24.04) 13.3.0')).toEqual({
      family: 'gcc',
      version: '13.3.0',
      major: 13
    });
  });

  it('разбирает строку clang', () => {
    const parsed = parseCompilerVersion('Ubuntu clang version 18.1.8 (3ubuntu1)');
    expect(parsed?.family).toBe('clang');
    expect(parsed?.version).toBe('18.1.8');
    expect(parsed?.major).toBe(18);
  });

  it('возвращает null для нераспознанных строк', () => {
    expect(parseCompilerVersion('')).toBeNull();
    expect(parseCompilerVersion('unknown tool 1.2.3')).toBeNull();
    expect(parseCompilerVersion('g++ version unknown')).toBeNull();
  });

  it('проверяет порог поддержки C++23 (gcc 13+, clang 17+)', () => {
    expect(supportsCpp23('gcc', 13)).toBe(true);
    expect(supportsCpp23('gcc', 12)).toBe(false);
    expect(supportsCpp23('clang', 17)).toBe(true);
    expect(supportsCpp23('clang', 16)).toBe(false);
  });
});

describe('Автоопределение компилятора', () => {
  it('находит локальный компилятор с поддержкой C++23', async () => {
    const res = await findCompiler();
    expect(res.compiler).not.toBeNull();
    const compiler = res.compiler!;
    expect(['gcc', 'clang']).toContain(compiler.kind);
    expect(compiler.supportsCpp23).toBe(true);
    expect(existsSync(compiler.path)).toBe(true);
    expect(res.candidates.length).toBeGreaterThanOrEqual(1);
    expect(res.searched.length).toBeGreaterThan(0);
    const info = await getCompilerInfo(compiler.path, 'msys');
    expect(info?.major).toBe(compiler.major);
    expect(info?.version).toBe(compiler.version);
  });

  it('возвращает null, если явный путь не существует', async () => {
    const res = await findCompiler('C:\\нет-такого-каталога\\g++.exe');
    expect(res.compiler).toBeNull();
  });

  it('getCompilerInfo возвращает null для несуществующего файла', async () => {
    const info = await getCompilerInfo('C:\\нет-такого-каталога\\g++.exe', 'msys');
    expect(info).toBeNull();
  });

  it('WSL-детект не бросает исключений (на Linux сразу null)', async () => {
    const wsl = await detectWslCompiler();
    if (process.platform !== 'win32') {
      expect(wsl).toBeNull();
    } else {
      expect(wsl === null || typeof wsl.path === 'string').toBe(true);
    }
  });
});

describe('Кроссплатформенные утилиты раннера', () => {
  it('нормализует переводы строк и хвостовые пробелы при сравнении вывода', () => {
    expect(normalizeOutput('5\r\n7\r\n')).toBe('5\n7');
    expect(normalizeOutput('5  \n7\t\n\n')).toBe('5\n7');
    expect(normalizeOutput('  отступ\n')).toBe('  отступ');
    expect(normalizeOutput('a\nb')).toBe(normalizeOutput('a\r\nb\r\n'));
  });

  it('переводит пути Windows в пути WSL', () => {
    expect(windowsToWslPath('D:\\cpplearner\\temp\\cpp-1')).toBe('/mnt/d/cpplearner/temp/cpp-1');
    expect(windowsToWslPath('C:\\Users\\Иван\\Temp')).toBe('/mnt/c/Users/Иван/Temp');
    expect(windowsToWslPath('E:')).toBe('/mnt/e/');
    expect(windowsToWslPath('/usr/bin')).toBe('/usr/bin');
  });
});