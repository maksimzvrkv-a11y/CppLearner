import { existsSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import type { GdbInfo } from '@shared/domain';
import { runProcess } from './proc';

/** Разбирает версию из `gdb --version` («GNU gdb (GDB) 18.1»). */
export function parseGdbVersion(output: string): string | null {
  const match = output.match(/GNU gdb[^\d]*(\d+(?:\.\d+)+)/i) ?? output.match(/\bgdb\b[^\d]*(\d+\.\d+(?:\.\d+)?)/i);
  return match ? match[1] : null;
}

function gdbBinaryName(): string {
  return process.platform === 'win32' ? 'gdb.exe' : 'gdb';
}

/** Собирает существующие пути-кандидаты к gdb (рядом с компилятором, в PATH, в типовых местах). */
export function collectGdbPaths(compilerPath?: string | null): string[] {
  const name = gdbBinaryName();
  const paths = new Set<string>();
  const add = (candidate: string | null | undefined): void => {
    if (candidate) paths.add(candidate);
  };

  if (compilerPath && compilerPath !== 'g++' && compilerPath !== 'clang++') {
    add(join(dirname(compilerPath), name));
  }
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (dir) add(join(dir, name));
  }
  if (process.platform === 'win32') {
    add(join('C:\\msys64\\ucrt64\\bin', name));
    add(join('C:\\msys64\\mingw64\\bin', name));
    add(join('C:\\msys64\\clang64\\bin', name));
    add(join('C:\\Program Files\\LLVM\\bin', name));
  } else {
    add('/usr/bin/gdb');
    add('/usr/local/bin/gdb');
  }
  return [...paths].filter((candidate) => existsSync(candidate));
}

/** Ищет локальный gdb и возвращает путь + версию (или null, если отладчик недоступен). */
export async function findGdb(compilerPath?: string | null): Promise<GdbInfo | null> {
  const candidates = collectGdbPaths(compilerPath);
  for (const candidate of candidates) {
    const res = await runProcess(candidate, ['--version'], { timeoutMs: 10_000 });
    if (res.spawnError) continue;
    const version = parseGdbVersion(res.stdout || res.stderr);
    if (version) return { path: candidate, version };
  }
  return null;
}