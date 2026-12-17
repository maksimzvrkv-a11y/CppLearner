import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findCompiler } from '../../electron/toolchain/findCompiler';
import { findGdb } from '../../electron/toolchain/findGdb';
import { cleanupUnit, compileForDebug, type CompiledUnit } from '../../electron/toolchain/compilerRunner';
import { GdbSession } from '../../electron/debugger/gdbSession';
import type { CompilerInfo, GdbInfo } from '../../electron/shared/domain';

let compiler: CompilerInfo;
let gdb: GdbInfo;
let tempRoot: string;

const PROGRAM = `#include <iostream>

int add(int a, int b)
{
    int sum { a + b };
    return sum;
}

int main()
{
    int x { 2 };
    int y { 3 };
    int result { add(x, y) };
    std::cout << result << '\\n';
    return 0;
}
`;

const files = [{ name: 'main.cpp', content: PROGRAM }];
// Строка 6 — int sum { a + b }; (тело add), строка 13 — вызов add(x, y) в main.
const BREAK_ADD = [{ file: 'main.cpp', line: 6 }];

async function buildDebugUnit(): Promise<CompiledUnit> {
  const unit = await compileForDebug(files, { compiler, tempRoot });
  expect(unit.compile.ok).toBe(true);
  return unit;
}

beforeAll(async () => {
  const found = await findCompiler();
  if (!found.compiler) throw new Error('Нужен компилятор C++23 для интеграционных тестов отладчика.');
  compiler = found.compiler;
  const foundGdb = await findGdb(compiler.path);
  if (!foundGdb) throw new Error('Нужен gdb (MSYS2: mingw-w64-ucrt-x86_64-gdb) для интеграционных тестов отладчика.');
  gdb = foundGdb;
  tempRoot = mkdtempSync(join(tmpdir(), 'cpplearner debug тесты '));
});

afterEach(() => {
  expect(readdirSync(tempRoot)).toEqual([]);
});

afterAll(() => {
  rmSync(tempRoot, { recursive: true, force: true });
});

describe('Поиск отладчика', () => {
  it('находит gdb и определяет версию', () => {
    expect(gdb.version).toMatch(/^\d+\.\d+/);
    expect(gdb.path.toLowerCase()).toContain('gdb');
  });
});

describe('GDB-сессия: точка останова, шаги, переменные, стек, watch', () => {
  it('останавливается на точке останова, показывает кадры и переменные, выполняет шаги и доходит до выхода', async () => {
    const unit = await buildDebugUnit();
    const session = new GdbSession({
      gdbPath: gdb.path,
      exePath: unit.outputPath,
      cwd: unit.tempDir,
      breakpoints: BREAK_ADD
    });
    try {
      const stopped = await session.start();
      expect(stopped.status).toBe('paused');
      expect(stopped.reason).toBe('breakpoint-hit');
      expect(stopped.frames[0].func).toBe('add');
      expect(stopped.frames[0].line).toBe(6);
      expect(stopped.frames[0].file).toBe('main.cpp');
      expect(stopped.frames.some((frame) => frame.func === 'main' && frame.level === 1)).toBe(true);
      const variable = (name: string) => stopped.variables.find((item) => item.name === name)?.value;
      expect(variable('a')).toBe('2');
      expect(variable('b')).toBe('3');

      // Watch-выражения вычисляются в контексте выбранного кадра.
      const watch = await session.evaluate(['a + b', 'noSuchVariable']);
      expect(watch[0]).toEqual({ expression: 'a + b', value: '5' });
      expect(watch[1].error).toBe(true);

      // Переключение на кадр main: видны его локальные переменные.
      const mainFrame = await session.selectFrame(1);
      expect(mainFrame.selectedFrame).toBe(1);
      const mainVars = Object.fromEntries(mainFrame.variables.map((item) => [item.name, item.value]));
      expect(mainVars.x).toBe('2');
      expect(mainVars.y).toBe('3');

      // Возврат на кадр add и шаг через строку.
      await session.selectFrame(0);
      const afterNext = await session.next();
      expect(afterNext.status).toBe('paused');
      expect(afterNext.frames[0].func).toBe('add');
      expect(afterNext.frames[0].line).toBe(7);
      expect(afterNext.variables.find((item) => item.name === 'sum')?.value).toBe('5');

      // Шаг наружу: finish возвращает в main после вызова add. GDB может остановиться
      // на строке вызова (13) до присваивания результата — доводим оператор шагом next.
      const afterFinish = await session.finish();
      expect(afterFinish.status).toBe('paused');
      expect(afterFinish.frames[0].func).toBe('main');
      expect(afterFinish.frames[0].line).toBeGreaterThanOrEqual(13);
      const afterCall = await session.next();
      expect(afterCall.status).toBe('paused');
      expect(afterCall.frames[0].func).toBe('main');
      expect([14, 15]).toContain(afterCall.frames[0].line);
      const mainAfter = Object.fromEntries(afterCall.variables.map((item) => [item.name, item.value]));
      expect(mainAfter.result).toBe('5');

      // Продолжаем до завершения программы.
      const exited = await session.continue();
      expect(exited.status).toBe('exited');
      expect(exited.reason).toBe('exited-normally');
      expect(exited.exitCode).toBe(0);
      expect(exited.output).toContain('5');
      expect(exited.frames).toEqual([]);
    } finally {
      await session.stop();
      await cleanupUnit(unit);
    }
  }, 90000);

  it('перезапускает программу и переходит к следующей остановке', async () => {
    const unit = await buildDebugUnit();
    const session = new GdbSession({
      gdbPath: gdb.path,
      exePath: unit.outputPath,
      cwd: unit.tempDir,
      breakpoints: BREAK_ADD
    });
    try {
      const first = await session.start();
      expect(first.status).toBe('paused');
      const exited = await session.continue();
      expect(exited.status).toBe('exited');

      const restarted = await session.restart();
      expect(restarted.status).toBe('paused');
      expect(restarted.frames[0].func).toBe('add');
      expect(restarted.frames[0].line).toBe(6);
    } finally {
      await session.stop();
      await cleanupUnit(unit);
    }
  }, 90000);

  it('меняет точки останова на лету: без точек программа выполняется до конца', async () => {
    const unit = await buildDebugUnit();
    const session = new GdbSession({
      gdbPath: gdb.path,
      exePath: unit.outputPath,
      cwd: unit.tempDir,
      breakpoints: BREAK_ADD
    });
    try {
      const first = await session.start();
      expect(first.status).toBe('paused');
      expect(session.getBreakpoints()).toEqual([{ file: 'main.cpp', line: 6 }]);

      const afterClear = await session.setBreakpoints([]);
      expect(session.getBreakpoints()).toEqual([]);
      expect(afterClear.status).toBe('paused');

      const exited = await session.continue();
      expect(exited.status).toBe('exited');
      expect(exited.exitCode).toBe(0);
      expect(exited.output).toContain('5');
    } finally {
      await session.stop();
      await cleanupUnit(unit);
    }
  }, 90000);

  it('после stop() процесс gdb завершён и временный каталог можно удалить', async () => {
    const unit = await buildDebugUnit();
    const session = new GdbSession({
      gdbPath: gdb.path,
      exePath: unit.outputPath,
      cwd: unit.tempDir,
      breakpoints: BREAK_ADD
    });
    await session.start();
    await session.stop();
    await cleanupUnit(unit);
    expect(readdirSync(tempRoot)).toEqual([]);
  }, 60000);

  it('с неправильным путём к gdb сессия завершается понятной ошибкой', async () => {
    const session = new GdbSession({
      gdbPath: join(tempRoot, 'нет-такого-gdb.exe'),
      exePath: join(tempRoot, 'main.exe'),
      cwd: tempRoot,
      breakpoints: [],
      timeoutMs: 3000
    });
    await expect(session.start()).rejects.toThrow();
    await session.stop();
  }, 30000);
});