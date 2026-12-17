import { spawn } from 'node:child_process';
import { delimiter, dirname } from 'node:path';

export interface SpawnCaptureOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  stdin?: string;
  maxOutputBytes?: number;
}

export interface SpawnCaptureResult {
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  durationMs: number;
  spawnError: string | null;
  outputTruncated: boolean;
}

/** Лучшая попытка завершить процесс вместе с дочерними (Windows: taskkill /T /F, POSIX: группа процессов). */
export function killProcessTree(pid: number | undefined): void {
  if (!pid) return;
  if (process.platform === 'win32') {
    try {
      const killer = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
        detached: false
      });
      killer.on('error', () => {
        try {
          process.kill(pid, 'SIGKILL');
        } catch {
          /* процесс уже завершился */
        }
      });
    } catch {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        /* процесс уже завершился */
      }
    }
  } else {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        /* процесс уже завершился */
      }
    }
  }
}

/**
 * Запускает процесс без shell, собирает stdout/stderr с ограничением размера,
 * подаёт stdin и жёстко завершает дерево процессов по таймауту.
 */
export function runProcess(
  command: string,
  args: string[],
  options: SpawnCaptureOptions = {}
): Promise<SpawnCaptureResult> {
  const maxBytes = options.maxOutputBytes ?? 512 * 1024;
  const startedAt = Date.now();

  return new Promise<SpawnCaptureResult>((resolve) => {
    let settled = false;
    let timedOut = false;
    let spawnError: string | null = null;
    let outputTruncated = false;
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;

    const finish = (
      exitCode: number | null,
      signal: NodeJS.Signals | null
    ): void => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve({
        exitCode,
        signal,
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
        timedOut,
        durationMs: Date.now() - startedAt,
        spawnError,
        outputTruncated
      });
    };

    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(command, args, {
        cwd: options.cwd,
        env: options.env,
        windowsHide: true,
        detached: process.platform !== 'win32',
        stdio: ['pipe', 'pipe', 'pipe']
      });
    } catch (error) {
      spawnError = error instanceof Error ? error.message : String(error);
      finish(null, null);
      return;
    }

    const timer =
      options.timeoutMs && options.timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            killProcessTree(child.pid);
          }, options.timeoutMs)
        : null;

    const collect = (target: Buffer[], chunk: Buffer, current: number): number => {
      if (current >= maxBytes) {
        outputTruncated = true;
        return current;
      }
      const remaining = maxBytes - current;
      if (chunk.length <= remaining) {
        target.push(chunk);
        return current + chunk.length;
      }
      target.push(chunk.subarray(0, remaining));
      outputTruncated = true;
      return maxBytes;
    };

    child.stdout?.on('data', (chunk: Buffer) => {
      stdoutBytes = collect(stdoutChunks, chunk, stdoutBytes);
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderrBytes = collect(stderrChunks, chunk, stderrBytes);
    });

    child.on('error', (error) => {
      spawnError = error.message;
      finish(null, null);
    });

    child.on('close', (code, signal) => {
      finish(code, signal);
    });

    if (child.stdin) {
      child.stdin.on('error', () => {
        /* EPIPE, если процесс завершился, не прочитав stdin — это не ошибка раннера */
      });
      try {
        if (typeof options.stdin === 'string' && options.stdin.length > 0) {
          child.stdin.write(options.stdin);
        }
        child.stdin.end();
      } catch {
        /* поток уже закрыт */
      }
    }
  });
}

/** Возвращает копию окружения с добавленным в начало PATH каталогом (нужно для DLL MSYS2/MinGW). */
export function envWithPrependedPath(binDir: string | null, base?: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...(base ?? process.env) };
  if (!binDir) return env;
  const pathKey = Object.keys(env).find((key) => key.toLowerCase() === 'path') ?? 'PATH';
  const current = env[pathKey] ?? '';
  const parts = current.split(delimiter).filter(Boolean);
  if (!parts.some((part) => part.toLowerCase() === binDir.toLowerCase())) {
    env[pathKey] = [binDir, ...parts].join(delimiter);
  }
  return env;
}

/** Каталог, который стоит добавить в PATH при запуске бинарника (для WSL-режима не нужен). */
export function compilerBinDir(compilerPath: string, mode: 'native' | 'msys' | 'wsl'): string | null {
  if (mode === 'wsl') return null;
  return dirname(compilerPath);
}
