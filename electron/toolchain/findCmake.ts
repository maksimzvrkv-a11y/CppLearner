import { existsSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { envWithPrependedPath, runProcess } from './proc';

export interface CmakeInfo {
  path: string;
  version: string;
}

export interface BuildToolAvailability {
  cmake: CmakeInfo | null;
  ninjaPath: string | null;
}

function binaryName(base: string): string {
  return process.platform === 'win32' ? `${base}.exe` : base;
}

/** Разбирает версию из `cmake --version` («cmake version 3.30.2»). */
export function parseCmakeVersion(output: string): string | null {
  const match = output.match(/cmake version\s+(\d+\.\d+(?:\.\d+)?)/i) ?? output.match(/(\d+\.\d+\.\d+)/);
  return match ? match[1] : null;
}

function knownToolDirs(compilerPath?: string | null, cmakePath?: string | null): string[] {
  const dirs = new Set<string>();
  const add = (dir: string | null | undefined): void => {
    if (dir) dirs.add(dir);
  };
  if (compilerPath && compilerPath !== 'g++' && compilerPath !== 'clang++') add(dirname(compilerPath));
  if (cmakePath) add(dirname(cmakePath));
  for (const dir of (process.env.PATH ?? '').split(delimiter)) add(dir);
  if (process.platform === 'win32') {
    add('C:\\msys64\\ucrt64\\bin');
    add('C:\\msys64\\mingw64\\bin');
    add('C:\\msys64\\clang64\\bin');
    add('D:\\msys64\\ucrt64\\bin');
    add('C:\\Program Files\\CMake\\bin');
  } else {
    add('/usr/bin');
    add('/usr/local/bin');
  }
  return [...dirs];
}

/** Собирает существующие пути-кандидаты к cmake. */
export function collectCmakePaths(compilerPath?: string | null): string[] {
  const name = binaryName('cmake');
  return knownToolDirs(compilerPath)
    .map((dir) => join(dir, name))
    .filter((candidate) => existsSync(candidate));
}

/** Собирает существующие пути-кандидаты к ninja. */
export function collectNinjaPaths(compilerPath?: string | null, cmakePath?: string | null): string[] {
  const name = binaryName('ninja');
  return knownToolDirs(compilerPath, cmakePath)
    .map((dir) => join(dir, name))
    .filter((candidate) => existsSync(candidate));
}

const cmakeCache = new Map<string, CmakeInfo | null>();
const ninjaCache = new Map<string, string | null>();

/** Ищет локальный cmake и возвращает путь + версию (или null, если cmake недоступен). */
export async function findCmake(compilerPath?: string | null): Promise<CmakeInfo | null> {
  const key = compilerPath ?? '';
  if (cmakeCache.has(key)) return cmakeCache.get(key) ?? null;
  const candidates = collectCmakePaths(compilerPath);
  for (const candidate of candidates) {
    const env = envWithPrependedPath(dirname(candidate));
    const res = await runProcess(candidate, ['--version'], { env, timeoutMs: 15_000 });
    if (res.spawnError || res.exitCode !== 0) continue;
    const version = parseCmakeVersion(`${res.stdout}\n${res.stderr}`);
    if (version) {
      const info: CmakeInfo = { path: candidate, version };
      cmakeCache.set(key, info);
      return info;
    }
  }
  cmakeCache.set(key, null);
  return null;
}

/** Ищет ninja (нужен для генератора CMake «Ninja»); возвращает путь или null. */
export async function findNinja(compilerPath?: string | null, cmakePath?: string | null): Promise<string | null> {
  const key = `${compilerPath ?? ''}|${cmakePath ?? ''}`;
  if (ninjaCache.has(key)) return ninjaCache.get(key) ?? null;
  const candidates = collectNinjaPaths(compilerPath, cmakePath);
  for (const candidate of candidates) {
    const res = await runProcess(candidate, ['--version'], {
      env: envWithPrependedPath(dirname(candidate)),
      timeoutMs: 10_000
    });
    if (!res.spawnError && res.exitCode === 0 && /\d+\.\d+/.test(res.stdout)) {
      ninjaCache.set(key, candidate);
      return candidate;
    }
  }
  ninjaCache.set(key, null);
  return null;
}

export async function detectBuildTools(compilerPath?: string | null): Promise<BuildToolAvailability> {
  const cmake = await findCmake(compilerPath);
  const ninjaPath = cmake ? await findNinja(compilerPath, cmake.path) : null;
  return { cmake, ninjaPath };
}
