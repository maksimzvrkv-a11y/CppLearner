import { describe, expect, it } from 'vitest';
import {
  miArray,
  miObject,
  miQuote,
  miString,
  parseMiLine,
  stripAnsi,
  unescapeMiString,
  type MiAsyncRecord,
  type MiResultRecord,
  type MiStreamRecord
} from '../../electron/debugger/miParser';
import { parseFrames, parseVariables } from '../../electron/debugger/gdbSession';

describe('GDB/MI парсер: потоки и результаты', () => {
  it('разбирает консольный поток ~"..." с escape-последовательностями', () => {
    const record = parseMiLine('~"Thread 1 hit Breakpoint 1, add (a=2, b=3)\\n"') as MiStreamRecord;
    expect(record.kind).toBe('stream');
    expect(record.stream).toBe('console');
    expect(record.text).toBe('Thread 1 hit Breakpoint 1, add (a=2, b=3)\n');
  });

  it('разбирает log-поток &"..." и target-поток @"..."', () => {
    const log = parseMiLine('&"warning: something\\n"') as MiStreamRecord;
    expect(log.stream).toBe('log');
    const target = parseMiLine('@"42\\n"') as MiStreamRecord;
    expect(target.stream).toBe('target');
    expect(target.text).toBe('42\n');
  });

  it('разбирает ^done с вложенными кортежами и списками', () => {
    const line =
      '7^done,stack=[frame={level="0",addr="0x10",func="add",args=[{name="a",value="2"},{name="b",value="3"}],file="C:/tmp/main.cpp",line="6"},frame={level="1",addr="0x20",func="main",file="C:/tmp/main.cpp",line="13"}]';
    const record = parseMiLine(line) as MiResultRecord;
    expect(record.kind).toBe('result');
    expect(record.token).toBe(7);
    expect(record.resultClass).toBe('done');
    const stack = miArray(record.results.stack);
    expect(stack).toHaveLength(2);
    const top = miObject(stack?.[0]);
    expect(miString(top?.func)).toBe('add');
    expect(miString(top?.line)).toBe('6');
    const args = miArray(top?.args);
    expect(args).toHaveLength(2);
    expect(miString(miObject(args?.[0])?.name)).toBe('a');
  });

  it('разбирает *stopped с причиной и кадром', () => {
    const line =
      '*stopped,reason="breakpoint-hit",disp="keep",bkptno="1",frame={addr="0x1",func="add",args=[],file="C:/tmp/main.cpp",fullname="C:/tmp/main.cpp",line="6",arch="i386:x86-64"},thread-id="1",stopped-threads="all"';
    const record = parseMiLine(line) as MiAsyncRecord;
    expect(record.kind).toBe('async');
    expect(record.asyncType).toBe('*');
    expect(record.asyncClass).toBe('stopped');
    expect(miString(record.results.reason)).toBe('breakpoint-hit');
    expect(miString(miObject(record.results.frame)?.line)).toBe('6');
  });

  it('разбирает ^running без токена и ^error с кавычками внутри msg', () => {
    const running = parseMiLine('^running') as MiResultRecord;
    expect(running.resultClass).toBe('running');
    expect(running.token).toBeNull();
    expect(running.results).toEqual({});

    const error = parseMiLine('9^error,msg="No symbol \\"x\\" in current context."') as MiResultRecord;
    expect(error.resultClass).toBe('error');
    expect(error.results.msg).toBe('No symbol "x" in current context.');
  });

  it('разбирает список переменных и уведомление =library-loaded', () => {
    const varsLine =
      '8^done,variables=[{name="a",arg="1",type="int",value="2"},{name="sum",type="int",value="5"}]';
    const vars = parseMiLine(varsLine) as MiResultRecord;
    const variables = parseVariables(vars.results.variables);
    expect(variables).toEqual([
      { name: 'a', type: 'int', value: '2', isArg: true },
      { name: 'sum', type: 'int', value: '5', isArg: false }
    ]);

    const notify = parseMiLine('=library-loaded,id="C:/Windows/System32/ntdll.dll",symbols-loaded="0"') as MiAsyncRecord;
    expect(notify.asyncType).toBe('=');
    expect(notify.asyncClass).toBe('library-loaded');
  });

  it('игнорирует prompt (gdb), пустые строки и не падает на неизвестных строках', () => {
    expect(parseMiLine('(gdb)')).toBeNull();
    expect(parseMiLine('(gdb) ')).toBeNull();
    expect(parseMiLine('')).toBeNull();
    expect(parseMiLine('   ')).toBeNull();
    expect(parseMiLine('совершенно непонятная строка')).toBeNull();
  });

  it('убирает ANSI-последовательности из сообщений gdb', () => {
    // GDB кодирует управляющие ESC в MI-строках восьмеричными escape-последовательностями (\033).
    const line =
      '4^error,msg="No symbol table is loaded.  Use the \\"\\033[39;49;1;23;24;27mfile\\033[m\\" command."';
    const record = parseMiLine(line) as MiResultRecord;
    expect(record.resultClass).toBe('error');
    expect(String(record.results.msg)).toBe('No symbol table is loaded.  Use the "file" command.');
    expect(stripAnsi('\u001b[31mred\u001b[0m text')).toBe('red text');
  });
});

describe('GDB/MI парсер: кодирование и декодирование строк', () => {
  it('unescapeMiString декодирует \\n, \\t, кавычки, слэши и восьмеричные коды', () => {
    expect(unescapeMiString('a\\nb\\tc')).toBe('a\nb\tc');
    expect(unescapeMiString('\\"quoted\\"')).toBe('"quoted"');
    expect(unescapeMiString('C:\\\\Users\\\\test')).toBe('C:\\Users\\test');
    expect(unescapeMiString('\\101\\102')).toBe('AB');
    expect(unescapeMiString('\\e[0m')).toBe('\u001b[0m');
  });

  it('miQuote экранирует обратные слэши и кавычки (пути Windows)', () => {
    expect(miQuote('C:\\Users\\Test\\main.exe')).toBe('"C:\\\\Users\\\\Test\\\\main.exe"');
    expect(miQuote('say "hi"')).toBe('"say \\"hi\\""');
  });
});

describe('Разбор кадров стека и переменных', () => {
  it('parseFrames нормализует пути к имени файла и сортирует по уровню', () => {
    const line =
      '1^done,stack=[frame={level="1",addr="0x2",func="main",file="C:/tmp/cpp-1/main.cpp",fullname="C:/tmp/cpp-1/main.cpp",line="13"},frame={level="0",addr="0x1",func="add",file="C:/tmp/cpp-1/main.cpp",line="6"},frame={level="2",addr="0x3",func="??"}]';
    const record = parseMiLine(line) as MiResultRecord;
    const frames = parseFrames(record.results.stack);
    expect(frames).toEqual([
      { level: 0, func: 'add', file: 'main.cpp', line: 6 },
      { level: 1, func: 'main', file: 'main.cpp', line: 13 },
      { level: 2, func: '??', file: null, line: null }
    ]);
  });

  it('parseVariables подставляет заглушку для составных значений без value', () => {
    const record = parseMiLine(
      '2^done,variables=[{name="pt",type="Point"},{name="x",type="int",value="7"}]'
    ) as MiResultRecord;
    const variables = parseVariables(record.results.variables);
    expect(variables[0]).toEqual({ name: 'pt', type: 'Point', value: '{…}', isArg: false });
    expect(variables[1]).toEqual({ name: 'x', type: 'int', value: '7', isArg: false });
  });
});