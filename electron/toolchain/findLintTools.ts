import { existsSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import type { LintToolInfo } from '@shared/domain';
import { runProcess } from './proc';

export type LintToolName = 'clang-tidy' | 'clang-format';

function lintBinaryName(tool: LintToolName): string {
  return process.platform === 'win32' ? `${tool}.exe` : tool;
}

export function parseLintVersion(output: string): string | null {
  // clang-tidy: "LLVM version 23.1.7" ; clang-format: "clang-format version 23.1.7 ..."
  const match = output.match(/(?:LLVM|clang-(?:tidy|format)) version\s+(\d+(?:\.\d+)+)/i);
  return match ? match[1] : null;
}

/** Собирает существующие пути-кандидаты к lint-инструменту (рядом с компилятором, PATH, типовые места). */
export function collectLintToolPaths(
  tool: LintToolName,
  compilerPath?: string | null
): string[] {
  const name = lintBinaryName(tool);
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
    add(join('D:\\msys64\\ucrt64\\bin', name));
    add(join('C:\\Program Files\\LLVM\\bin', name));
  } else {
    add(`/usr/bin/${name}`);
    add(`/usr/local/bin/${name}`);
  }
  return [...paths].filter((candidate) => existsSync(candidate));
}

const lintCache = new Map<string, LintToolInfo | null>();

/** Ищет локальный clang-tidy / clang-format и возвращает путь + версию (или null). */
export async function findLintTool(
  tool: LintToolName,
  explicitPath?: string | null,
  compilerPath?: string | null
): Promise<LintToolInfo | null> {
  const key = `${tool}|${explicitPath ?? ''}|${compilerPath ?? ''}`;
  if (lintCache.has(key)) return lintCache.get(key) ?? null;
  const candidates = explicitPath ? [explicitPath] : collectLintToolPaths(tool, compilerPath);
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    const res = await runProcess(candidate, ['--version'], { timeoutMs: 10_000 });
    if (res.spawnError) continue;
    // clang-tidy печатает версию в stdout, clang-format — в stdout.
    const version = parseLintVersion(res.stdout || res.stderr);
    if (version) {
      const info: LintToolInfo = { path: candidate, version };
      lintCache.set(key, info);
      return info;
    }
  }
  lintCache.set(key, null);
  return null;
}