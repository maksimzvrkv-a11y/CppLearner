import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CompilerInfo, SanitizerStatus } from '@shared/domain';
import { compilerBinDir, envWithPrependedPath, runProcess } from './proc';

const SUPPORTED_SANITIZERS = ['address', 'undefined'] as const;
export type SanitizerKind = (typeof SUPPORTED_SANITIZERS)[number];

const sanitizerCache = new Map<string, SanitizerStatus>();

const PROBE_SOURCE = `int main()
{
    volatile int value { 0 };
    return value;
}
`;

/** Флаги компиляции для включения санитайзера. */
export function sanitizerCompileFlags(kinds: SanitizerKind[]): string[] {
  if (kinds.length === 0) return [];
  return [`-fsanitize=${kinds.join(',')}`, '-fno-omit-frame-pointer'];
}

/** Проверяет поддержку конкретного санитайзера: сборка мини-программы с флагом. */
async function probeSanitizer(
  compiler: CompilerInfo,
  kind: SanitizerKind,
  tempRoot: string
): Promise<boolean> {
  if (compiler.mode === 'wsl') return false;
  const tempDir = mkdtempSync(join(tempRoot, `san-${kind}-`));
  try {
    const sourcePath = join(tempDir, 'main.cpp');
    writeFileSync(sourcePath, PROBE_SOURCE, 'utf8');
    const env = envWithPrependedPath(compilerBinDir(compiler.path, compiler.mode));
    const exe = join(tempDir, 'probe.exe');
    const flags = [
      '-std=c++23',
      `-fsanitize=${kind}`,
      '-fno-omit-frame-pointer',
      '-o',
      exe,
      sourcePath
    ];
    const res = await runProcess(compiler.path, flags, { cwd: tempDir, env, timeoutMs: 60_000 });
    if (res.spawnError || res.timedOut || res.exitCode !== 0) return false;
    // Для ASan на Windows MinGW динамическая библиотека должна найтись через PATH.
    const run = await runProcess(exe, [], { cwd: tempDir, env, timeoutMs: 10_000, stdin: '' });
    return run.exitCode === 0 && !run.timedOut && !run.spawnError;
  } catch {
    return false;
  } finally {
    try {
      rmSync(tempDir, { recursive: true, force: true });
    } catch {
      /* несущественно */
    }
  }
}

/** Проверяет и кэширует поддержку санитайзеров текущего компилятора. */
export async function detectSanitizerSupport(compiler: CompilerInfo): Promise<SanitizerStatus> {
  const key = `${compiler.path}|${compiler.version}`;
  if (sanitizerCache.has(key)) return sanitizerCache.get(key)!;
  const tempRoot = join(tmpdir(), 'cpplearner-runs');
  try {
    const address = await probeSanitizer(compiler, 'address', tempRoot);
    const undefined = await probeSanitizer(compiler, 'undefined', tempRoot);
    const status: SanitizerStatus = {
      address,
      undefined,
      supported: address || undefined,
      checkedAt: new Date().toISOString()
    };
    sanitizerCache.set(key, status);
    return status;
  } finally {
    /* кэш живёт на время сессии */
  }
}