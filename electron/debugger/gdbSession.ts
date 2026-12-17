import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { basename, dirname } from 'node:path';
import type { DebugBreakpoint, DebugFrame, DebugVariable, DebugWatchValue } from '@shared/domain';
import { envWithPrependedPath, killProcessTree } from '../toolchain/proc';
import { gdbSafeDir, gdbSafeExePath } from './gdbPaths';
import {
  miArray,
  miObject,
  miQuote,
  miString,
  parseMiLine,
  type MiAsyncRecord,
  type MiResultRecord,
  type MiValue
} from './miParser';

export interface GdbSessionOptions {
  gdbPath: string;
  exePath: string;
  cwd: string;
  breakpoints: DebugBreakpoint[];
  timeoutMs?: number;
}

export interface GdbStopSnapshot {
  status: 'paused' | 'exited';
  reason?: string;
  exitCode?: number | null;
  frames: DebugFrame[];
  variables: DebugVariable[];
  selectedFrame: number;
  output: string;
}

export class GdbSessionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GdbSessionError';
  }
}

interface StoppedEvent {
  reason: string;
  exitCode: number | null;
}

const EXIT_REASONS = new Set(['exited-normally', 'exited', 'exited-signalled']);
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function fileBaseName(file: string | null): string | null {
  if (!file) return null;
  return basename(file.replace(/\\/g, '/'));
}

/** Разбирает `stack=[frame={...},...]` из ответа `-stack-list-frames`. */
export function parseFrames(value: MiValue | undefined): DebugFrame[] {
  const items = miArray(value);
  if (!items) return [];
  const frames: DebugFrame[] = [];
  for (const item of items) {
    const obj = miObject(item);
    if (!obj) continue;
    const level = Number(miString(obj.level) ?? '');
    if (!Number.isFinite(level)) continue;
    const functionName = miString(obj.func) ?? '??';
    const fileRaw = miString(obj.fullname) ?? miString(obj.file);
    const lineRaw = miString(obj.line);
    frames.push({
      level,
      func: functionName,
      file: fileBaseName(fileRaw),
      line: lineRaw !== null && lineRaw !== '' ? Number(lineRaw) : null
    });
  }
  return frames.sort((a, b) => a.level - b.level);
}

/** Разбирает `variables=[{name=...,type=...,value=...}]` из ответа `-stack-list-variables`. */
export function parseVariables(value: MiValue | undefined): DebugVariable[] {
  const items = miArray(value);
  if (!items) return [];
  const variables: DebugVariable[] = [];
  for (const item of items) {
    const obj = miObject(item);
    if (!obj) continue;
    const name = miString(obj.name);
    if (!name) continue;
    const type = miString(obj.type) ?? undefined;
    const rawValue = miString(obj.value);
    variables.push({
      name,
      ...(type !== undefined ? { type } : {}),
      value: rawValue !== null && rawValue !== undefined ? rawValue : '{…}',
      isArg: miString(obj.arg) === '1'
    });
  }
  return variables;
}

/**
 * Сессия GDB в режиме MI: запуск программы, точки останова, шаги,
 * переменные, стек вызовов и watch-выражения.
 */
export class GdbSession {
  private child: ChildProcessWithoutNullStreams | null = null;
  private buffer = '';
  private tokenCounter = 0;
  private pending = new Map<number, (record: MiResultRecord) => void>();
  private stopWaiters: Array<(event: StoppedEvent) => void> = [];
  private queuedStops: StoppedEvent[] = [];
  private outputText = '';
  private consolePending = '';
  private breakpoints: DebugBreakpoint[] = [];
  private breakpointNumbers: number[] = [];
  private selectedFrame = 0;
  private lastStop: StoppedEvent | null = null;
  private lastSnapshot: GdbStopSnapshot | null = null;
  private closed = false;
  private readonly timeoutMs: number;

  constructor(private readonly options: GdbSessionOptions) {
    this.timeoutMs = options.timeoutMs ?? 20000;
  }

  getBreakpoints(): DebugBreakpoint[] {
    return [...this.breakpoints];
  }

  /** Запускает gdb, загружает символы, ставит точки останова и стартует программу. */
  async start(): Promise<GdbStopSnapshot> {
    const env = envWithPrependedPath(dirname(this.options.gdbPath));
    // На Windows gdb не дружит с кириллицей в путях — используем ASCII-безопасные (8.3) пути.
    const safeCwd = gdbSafeDir(this.options.cwd);
    const safeExePath = gdbSafeExePath(this.options.exePath);
    const child = spawn(this.options.gdbPath, ['--interpreter=mi2', '--quiet', '-nx'], {
      cwd: safeCwd,
      env,
      windowsHide: true
    });
    this.child = child;
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => this.onData(chunk));
    child.stderr.on('data', () => {
      /* в MI-режиме stderr gdb не является потоком программы */
    });
    child.on('error', (error) => this.handleClose(`Ошибка запуска gdb: ${error.message}`));
    child.on('close', () => this.handleClose(null));
    child.stdin.on('error', () => undefined);

    await this.send('-gdb-set pagination off', 8000);
    await this.send('-gdb-set confirm off', 8000).catch(() => undefined);
    await this.send('-gdb-set width 0', 8000).catch(() => undefined);
    // Отключаем автозагрузку скриптов — иначе gdb печатает длинное
    // предупреждение auto-load safe-path, попадающее в вывод программы.
    await this.send('-gdb-set auto-load off', 8000).catch(() => undefined);
    await this.send(`-file-exec-and-symbols ${miQuote(safeExePath)}`, 15000);
    await this.applyBreakpoints(this.options.breakpoints);
    return this.runExec(this.launchCommand());
  }

  /**
   * Команда запуска программы. Изменяем stdin самой программы на «пустое»
   * устройство: иначе программа, читающая std::cin, поглощала бы команды MI
   * из общего потока ввода gdb. stdout/stderr остаются на gdb и попадают
   * в вывод через сырые строки или target-поток.
   */
  private launchCommand(): string {
    const nullDevice = process.platform === 'win32' ? 'NUL' : '/dev/null';
    return `-interpreter-exec console "run < ${nullDevice}"`;
  }

  continue(): Promise<GdbStopSnapshot> {
    return this.runExec('-exec-continue');
  }

  next(): Promise<GdbStopSnapshot> {
    return this.runExec('-exec-next');
  }

  step(): Promise<GdbStopSnapshot> {
    return this.runExec('-exec-step');
  }

  finish(): Promise<GdbStopSnapshot> {
    return this.runExec('-exec-finish');
  }

  async restart(): Promise<GdbStopSnapshot> {
    if (this.lastStop && !EXIT_REASONS.has(this.lastStop.reason)) {
      await this.send('-exec-abort', 6000).catch(() => undefined);
      await sleep(120);
    }
    this.outputText = '';
    this.consolePending = '';
    this.selectedFrame = 0;
    return this.runExec(this.launchCommand());
  }

  async setBreakpoints(specs: DebugBreakpoint[]): Promise<GdbStopSnapshot> {
    await this.applyBreakpoints(specs);
    return this.currentSnapshot();
  }

  /** Текущее состояние без отправки команд программе (например, после изменения watch-выражений). */
  async refresh(): Promise<GdbStopSnapshot> {
    return this.currentSnapshot();
  }

  async selectFrame(level: number): Promise<GdbStopSnapshot> {
    if (!this.lastSnapshot || this.lastSnapshot.status !== 'paused') {
      throw new GdbSessionError('Программа не остановлена — выбор кадра стека недоступен');
    }
    if (!Number.isInteger(level) || level < 0 || level >= this.lastSnapshot.frames.length) {
      throw new GdbSessionError('Недопустимый номер кадра стека');
    }
    await this.send(`-stack-select-frame ${level}`, 5000);
    this.selectedFrame = level;
    const variables = await this.fetchVariables();
    const snapshot: GdbStopSnapshot = {
      ...this.lastSnapshot,
      variables,
      selectedFrame: level,
      output: this.outputText
    };
    this.lastSnapshot = snapshot;
    return snapshot;
  }

  async evaluate(expressions: string[]): Promise<DebugWatchValue[]> {
    const result: DebugWatchValue[] = [];
    for (const expression of expressions) {
      const expr = expression.trim();
      if (!expr) continue;
      try {
        const record = await this.send(`-data-evaluate-expression ${miQuote(expr)}`, 6000);
        result.push({ expression: expr, value: miString(record.results.value) ?? '' });
      } catch (error) {
        result.push({
          expression: expr,
          value: error instanceof Error ? error.message : String(error),
          error: true
        });
      }
    }
    return result;
  }

  async stop(): Promise<void> {
    const child = this.child;
    if (!child) return;
    if (!this.closed) {
      try {
        await this.send('-gdb-exit', 3000);
      } catch {
        /* gdb завершает работу */
      }
      const closedGracefully = await this.waitClosed(700);
      if (!closedGracefully) {
        if (child.pid) killProcessTree(child.pid);
        const closedAfterKill = await this.waitClosed(2500);
        if (!closedAfterKill) {
          try {
            child.kill();
          } catch {
            /* процесс уже завершился */
          }
          await this.waitClosed(500);
        }
      }
    }
    this.closed = true;
  }

  /** Ждёт события close процесса gdb (или истечения таймаута). */
  private waitClosed(timeoutMs: number): Promise<boolean> {
    if (this.closed) return Promise.resolve(true);
    return new Promise<boolean>((resolve) => {
      const onClose = (): void => {
        clearTimeout(timer);
        resolve(true);
      };
      const timer = setTimeout(() => {
        this.child?.removeListener('close', onClose);
        resolve(this.closed);
      }, timeoutMs);
      this.child?.once('close', onClose);
    });
  }

  // --- внутреннее ---

  private currentSnapshot(): GdbStopSnapshot {
    if (this.lastSnapshot) return { ...this.lastSnapshot, output: this.outputText, selectedFrame: this.selectedFrame };
    return { status: 'exited', frames: [], variables: [], selectedFrame: 0, output: this.outputText };
  }

  private onData(chunk: string): void {
    this.buffer += chunk;
    let index: number;
    while ((index = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, index);
      this.buffer = this.buffer.slice(index + 1);
      this.handleLine(line);
    }
  }

  private handleLine(line: string): void {
    const trimmed = line.replace(/\r$/, '').trim();
    if (trimmed === '' || trimmed === '(gdb)' || trimmed.startsWith('(gdb) ')) return;
    const record = parseMiLine(line);
    if (!record) {
      // Строка без MI-префикса в stdout gdb — это вывод самой программы
      // (на Windows и POSIX без отдельного tty gdb передаёт её этим способом).
      this.outputText += `${line.replace(/\r$/, '')}\n`;
      return;
    }
    if (record.kind === 'stream') {
      if (record.stream === 'console') this.appendConsole(record.text);
      else if (record.stream === 'target') this.outputText += record.text.replace(/\r\n/g, '\n');
      return;
    }
    if (record.kind === 'result') {
      if (record.token !== null) {
        const resolver = this.pending.get(record.token);
        if (resolver) {
          this.pending.delete(record.token);
          resolver(record);
        }
      }
      return;
    }
    if (record.asyncType === '*' && record.asyncClass === 'stopped') {
      this.handleStop(record);
    }
  }

  private handleStop(record: MiAsyncRecord): void {
    const reason = miString(record.results.reason) ?? 'stopped';
    let exitCode: number | null = null;
    if (EXIT_REASONS.has(reason)) {
      const rawExit = miString(record.results['exit-code']);
      if (rawExit !== null && rawExit !== '' && !Number.isNaN(Number(rawExit))) exitCode = Number(rawExit);
      else exitCode = reason === 'exited-normally' ? 0 : null;
    }
    this.flushConsolePending();
    const event: StoppedEvent = { reason, exitCode };
    const waiter = this.stopWaiters.shift();
    if (waiter) waiter(event);
    else this.queuedStops.push(event);
  }

  private send(command: string, timeoutMs: number = this.timeoutMs): Promise<MiResultRecord> {
    return new Promise<MiResultRecord>((resolve, reject) => {
      if (!this.child || this.closed) {
        reject(new GdbSessionError('Отладочная сессия уже завершена'));
        return;
      }
      const token = ++this.tokenCounter;
      const timer = setTimeout(() => {
        if (this.pending.delete(token)) {
          reject(new GdbSessionError(`GDB не ответил на команду «${command.split(' ')[0]}» за ${timeoutMs} мс`));
        }
      }, timeoutMs);
      this.pending.set(token, (record) => {
        clearTimeout(timer);
        if (record.resultClass === 'error') {
          reject(new GdbSessionError(miString(record.results.msg) ?? 'Ошибка GDB'));
          return;
        }
        if (record.resultClass === 'exit') {
          reject(new GdbSessionError('GDB завершил работу'));
          return;
        }
        resolve(record);
      });
      try {
        this.child.stdin.write(`${token}${command}\n`);
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(token);
        reject(new GdbSessionError(error instanceof Error ? error.message : String(error)));
      }
    });
  }

  private async runExec(command: string): Promise<GdbStopSnapshot> {
    // Любые «висячие» события остановки от предыдущих действий не должны закрыть новое ожидание.
    this.queuedStops = [];
    let waiter: ((event: StoppedEvent) => void) | null = null;
    const stopPromise = new Promise<StoppedEvent>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (waiter) this.stopWaiters = this.stopWaiters.filter((w) => w !== waiter);
        reject(new GdbSessionError('Программа не остановилась за отведённое время'));
      }, this.timeoutMs + 5000);
      const wrapped = (event: StoppedEvent): void => {
        clearTimeout(timer);
        resolve(event);
      };
      waiter = wrapped;
      this.stopWaiters.push(wrapped);
    });
    stopPromise.catch(() => undefined);

    try {
      await this.send(command, this.timeoutMs);
    } catch (error) {
      if (waiter) this.stopWaiters = this.stopWaiters.filter((w) => w !== waiter);
      throw error;
    }

    const event = await stopPromise;
    this.selectedFrame = 0;
    this.lastStop = event;
    if (EXIT_REASONS.has(event.reason)) {
      const snapshot: GdbStopSnapshot = {
        status: 'exited',
        reason: event.reason,
        exitCode: event.exitCode,
        frames: [],
        variables: [],
        selectedFrame: 0,
        output: this.outputText
      };
      this.lastSnapshot = snapshot;
      return snapshot;
    }
    return this.collectPausedSnapshot(event.reason);
  }

  private async collectPausedSnapshot(reason?: string): Promise<GdbStopSnapshot> {
    const stackRecord = await this.send('-stack-list-frames', 10000);
    const frames = parseFrames(stackRecord.results.stack);
    if (this.selectedFrame >= frames.length) this.selectedFrame = 0;
    const variables = await this.fetchVariables();
    const snapshot: GdbStopSnapshot = {
      status: 'paused',
      ...(reason !== undefined ? { reason } : {}),
      frames,
      variables,
      selectedFrame: this.selectedFrame,
      output: this.outputText
    };
    this.lastSnapshot = snapshot;
    return snapshot;
  }

  private async fetchVariables(): Promise<DebugVariable[]> {
    const variablesRecord = await this.send('-stack-list-variables --simple-values', 10000);
    return parseVariables(variablesRecord.results.variables);
  }

  private async applyBreakpoints(specs: DebugBreakpoint[]): Promise<void> {
    for (const number of this.breakpointNumbers) {
      await this.send(`-break-delete ${number}`, 5000).catch(() => undefined);
    }
    this.breakpointNumbers = [];
    this.breakpoints = [];
    for (const breakpoint of specs) {
      try {
        const record = await this.send(`-break-insert ${miQuote(`${breakpoint.file}:${breakpoint.line}`)}`, 8000);
        const bkpt = miObject(record.results.bkpt);
        if (!bkpt) continue;
        const number = Number(miString(bkpt.number) ?? '');
        if (!Number.isFinite(number)) continue;
        const file =
          fileBaseName(miString(bkpt.fullname) ?? miString(bkpt.file)) ?? breakpoint.file;
        const line = Number(miString(bkpt.line) ?? breakpoint.line);
        this.breakpointNumbers.push(number);
        this.breakpoints.push({ file, line });
      } catch {
        /* на этой строке нет исполняемого кода — точку останова пропускаем */
      }
    }
  }

  private appendConsole(text: string): void {
    this.consolePending += text;
    let index: number;
    while ((index = this.consolePending.indexOf('\n')) >= 0) {
      let line = this.consolePending.slice(0, index);
      this.consolePending = this.consolePending.slice(index + 1);
      if (line.endsWith('\r')) line = line.slice(0, -1);
      if (this.isGdbNoise(line)) continue;
      this.outputText += `${line}\n`;
    }
  }

  private flushConsolePending(): void {
    if (this.consolePending.length === 0) return;
    const rest = this.consolePending;
    this.consolePending = '';
    if (rest.trim().length > 0 && !this.isGdbNoise(rest)) this.outputText += `${rest}\n`;
  }

  /** Служебные строки gdb и эхо исходного кода не являются выводом программы. */
  private isGdbNoise(line: string): boolean {
    const trimmed = line.trim();
    if (trimmed.length === 0) return true;
    if (/^\[New Thread /.test(trimmed)) return true;
    if (/^\[Thread .* exited/.test(trimmed)) return true;
    if (/^\[Inferior \d+ .*exited/.test(trimmed)) return true;
    if (/^\[Switching to [Tt]hread/.test(trimmed)) return true;
    if (/^Thread \d+ hit Breakpoint/.test(trimmed)) return true;
    if (/^\d+\t/.test(line)) return true;
    if (/^warning: File .* auto-loading has been declined/.test(trimmed)) return true;
    if (/^To enable execution of this file/.test(trimmed)) return true;
    if (/^add-auto-load-safe-path/.test(trimmed)) return true;
    if (/^line to your configuration file/.test(trimmed)) return true;
    if (/^To completely disable this security protection/.test(trimmed)) return true;
    if (/^set auto-load safe-path/.test(trimmed)) return true;
    if (/^For more information about this security protection/.test(trimmed)) return true;
    if (/^Auto-loading safe path/.test(trimmed)) return true;
    if (/^Breakpoint \d+ at /.test(trimmed)) return true;
    if (/^Starting program: /.test(trimmed)) return true;
    if (/^Function ".*" not defined\./.test(trimmed)) return true;
    // Хвосты многострочного предупреждения auto-load safe-path.
    if (/^"?Auto-loading safe path/.test(trimmed)) return true;
    if (/^info "\(gdb\)/.test(trimmed)) return true;
    return false;
  }

  private handleClose(message: string | null): void {
    if (this.closed) return;
    this.closed = true;
    for (const [token, resolver] of [...this.pending.entries()]) {
      this.pending.delete(token);
      resolver({
        kind: 'result',
        token,
        resultClass: 'error',
        results: { msg: message ?? 'Процесс GDB завершился' },
        raw: ''
      });
    }
    const event: StoppedEvent = { reason: 'exited', exitCode: null };
    while (this.stopWaiters.length > 0) {
      const waiter = this.stopWaiters.shift();
      waiter?.(event);
    }
  }
}