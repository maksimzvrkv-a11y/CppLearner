import { existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import type { CompilerInfo } from '@shared/domain';
import { runProcess } from './proc';

export type CandidateMode = 'native' | 'msys' | 'wsl';

export interface CompilerCandidateSpec {
  path: string;
  mode: CandidateMode;
}

export interface ToolchainFindResult {
  compiler: CompilerInfo | null;
  candidates: CompilerInfo[];
  searched: string[];
}

interface ParsedVersion {
  family: 'gcc' | 'clang';
  version: string;
  major: number;
}

/** Разбирает первую строку `g++ --version` / `clang++ --version`. */
export function parseCompilerVersion(line: string): ParsedVersion | null {
  if (!line) return null;
  const family = /clang/i.test(line) ? 'clang' : /g\+\+|gcc|GNUC/i.test(line) ? 'gcc' : null;
  if (!family) return null;
  const match = line.match(/(\d+)\.(\d+)\.(\d+)/);
  if (!match) return null;
  return { family, version: `${match[1]}.${match[2]}.${match[3]}`, major: Number(match[1]) };
}

export function supportsCpp23(kind: 'gcc' | 'clang', major: number): boolean {
  return kind === 'gcc' ? major >= 13 : major >= 17;
}

/** Бинарное имя g++ в зависимости от платформы. */
export function compilerBinaryName(kind: 'gcc' | 'clang'): string {
  const name = kind === 'gcc' ? 'g++' : 'clang++';
  return process.platform === 'win32' ? `${name}.exe` : name;
}

/** Получает полную информацию о компиляторе, либо null, если версия не распознана. */
export async function getCompilerInfo(
  compilerPath: string,
  mode: CandidateMode
): Promise<CompilerInfo | null> {
  const env: NodeJS.ProcessEnv = { ...process.env, LC_ALL: 'C', LANG: 'C' };
  const res = await runProcess(compilerPath, ['--version'], { env, timeoutMs: 15_000 });
  const firstLine = res.stdout.split('\n')[0]?.trim() ?? '';
  const parsed = parseCompilerVersion(firstLine || res.stderr.split('\n')[0]?.trim() || '');
  if (!parsed) return null;
  return {
    path: compilerPath,
    kind: parsed.family,
    version: parsed.version,
    major: parsed.major,
    supportsCpp23: supportsCpp23(parsed.family, parsed.major),
    mode: mode === 'wsl' ? 'wsl' : process.platform === 'win32' ? 'msys' : 'native'
  };
}

function knownToolchainDirs(): string[] {
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA ?? '';
    const dirs = [
      'C:\\msys64\\ucrt64\\bin',
      'C:\\msys64\\mingw64\\bin',
      'C:\\msys64\\clang64\\bin',
      'D:\\msys64\\ucrt64\\bin',
      'C:\\mingw64\\bin',
      'C:\\Program Files\\LLVM\\bin',
      'C:\\Program Files\\mingw-w64\\x86_64-w64-mingw32-gcc-8.1.0\\mingw64\\bin',
      join(localAppData, 'Programs', 'LLVM', 'bin')
    ];
    return dirs;
  }
  return ['/usr/bin', '/usr/local/bin'];
}

/** Собирает список потенциальных путей к компилятору. */
export function collectCandidatePaths(sourceDirs?: string[]): CompilerCandidateSpec[] {
  const specs = new Map<string, CompilerCandidateSpec>();
  const push = (path: string, mode: CandidateMode): void => {
    if (path && !specs.has(path)) specs.set(path, { path, mode });
  };

  // PATH-двоичники
  const pathValue = process.env.PATH ?? '';
  for (const dir of pathValue.split(delimiter)) {
    if (!dir) continue;
    for (const kind of ['gcc', 'clang'] as const) {
      const candidate = join(dir, compilerBinaryName(kind));
      if (existsSync(candidate)) push(candidate, 'msys');
    }
  }

  // Известные и явно переданные каталоги
  const dirs = [...(sourceDirs ?? []), ...knownToolchainDirs()];
  for (const dir of dirs) {
    for (const kind of ['gcc', 'clang'] as const) {
      const candidate = join(dir, compilerBinaryName(kind));
      if (existsSync(candidate)) push(candidate, 'msys');
    }
  }

  return [...specs.values()];
}

/**
 * Резервный поиск компилятора в WSL2 (Windows). Используется, только если
 * нативный компилятор не найден. Может занимать несколько секунд (запуск WSL).
 */
export async function detectWslCompiler(): Promise<CompilerInfo | null> {
  if (process.platform !== 'win32') return null;
  const list = await runProcess('wsl.exe', ['-l', '-q'], { timeoutMs: 10_000 });
  if (list.spawnError || list.exitCode !== 0) return null;
  const distros = list.stdout
    .replace(/\0/g, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !/docker-desktop/i.test(line));

  for (const distro of distros) {
    const probe = await runProcess(
      'wsl.exe',
      ['-d', distro, '--', 'sh', '-lc', 'command -v g++ 2>/dev/null || command -v clang++ 2>/dev/null'],
      { timeoutMs: 20_000 }
    );
    const found = probe.stdout
      .replace(/\0/g, '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.startsWith('/'));
    if (!found) continue;
    const versionRun = await runProcess('wsl.exe', ['-d', distro, '--', found, '--version'], {
      timeoutMs: 20_000
    });
    const firstLine = versionRun.stdout.replace(/\0/g, '').split(/\r?\n/)[0] ?? '';
    const parsed = parseCompilerVersion(firstLine);
    if (!parsed) continue;
    return {
      path: found,
      kind: parsed.family,
      version: parsed.version,
      major: parsed.major,
      supportsCpp23: supportsCpp23(parsed.family, parsed.major),
      mode: 'wsl',
      distro
    };
  }
  return null;
}

function preferBetter(a: CompilerInfo, b: CompilerInfo): CompilerInfo {
  const rank = (c: CompilerInfo): number => {
    const familyRank = c.kind === 'gcc' ? 1 : 0;
    const modeRank = c.mode === 'wsl' ? 0 : 1;
    return familyRank * 1000 + modeRank * 100 + c.major;
  };
  return rank(a) >= rank(b) ? a : b;
}

/**
 * Автоопределение компилятора: PATH и известные каталоги + при необходимости WSL.
 * `explicitPath` — путь, заданный пользователем в настройках (проверяется первым).
 */
export async function findCompiler(
  explicitPath?: string | null,
  sourceDirs?: string[]
): Promise<ToolchainFindResult> {
  const specs: CompilerCandidateSpec[] = [];
  if (explicitPath) specs.push({ path: explicitPath, mode: 'msys' });
  specs.push(...collectCandidatePaths(sourceDirs));

  const searched = specs.map((s) => s.path);
  const candidates: CompilerInfo[] = [];

  if (explicitPath && !existsSync(explicitPath)) {
    return { compiler: null, candidates, searched };
  }

  for (const spec of specs) {
    if (!existsSync(spec.path)) continue;
    const info = await getCompilerInfo(spec.path, spec.mode);
    if (info) candidates.push(info);
  }

  const ready = candidates.filter((c) => c.supportsCpp23);
  const compiler = ready.length > 0 ? ready.reduce(preferBetter) : null;

  if (compiler) return { compiler, candidates, searched };

  // Нативного компилятора нет — пробуем WSL2 как резерв (только Windows).
  const wsl = await detectWslCompiler();
  if (wsl) {
    candidates.push(wsl);
    searched.push(`wsl:${wsl.distro ?? '?'}:${wsl.path}`);
    return { compiler: wsl.supportsCpp23 ? wsl : null, candidates, searched };
  }

  return { compiler: null, candidates, searched };
}