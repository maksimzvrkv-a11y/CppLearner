import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ClangTidyFinding, CodeReviewResult, CompilerInfo } from '@shared/domain';
import { findLintTool } from './findLintTools';
import { compilerBinDir, envWithPrependedPath, runProcess } from './proc';
import type { SourceFile } from './compilerRunner';

/** Карта «чек clang-tidy -> правило C++ Core Guidelines» (основные чеки). */
const TIDY_TO_GUIDELINE: Record<string, { rule: string; url: string }> = {
  'cppcoreguidelines-init-variables': {
    rule: 'ES.20',
    url: 'https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines#Res-always'
  },
  'cppcoreguidelines-pro-type-vararg': {
    rule: 'SL.50',
    url: 'https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines#Rr-vararg'
  },
  'cppcoreguidelines-pro-bounds-array-to-pointer-decay': {
    rule: 'Bounds.3',
    url: 'https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines#SS-bounds'
  },
  'cppcoreguidelines-pro-bounds-pointer-arithmetic': {
    rule: 'Bounds.1',
    url: 'https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines#SS-bounds'
  },
  'cppcoreguidelines-pro-type-cstyle-cast': {
    rule: 'ES.49',
    url: 'https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines#Res-casts'
  },
  'cppcoreguidelines-pro-type-reinterpret-cast': {
    rule: 'ES.49',
    url: 'https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines#Res-casts'
  },
  'cppcoreguidelines-pro-type-const-cast': {
    rule: 'ES.50',
    url: 'https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines#Res-casts-const'
  },
  'cppcoreguidelines-pro-type-static-cast-downcast': {
    rule: 'ES.48',
    url: 'https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines#Res-casts-narrowing'
  },
  'cppcoreguidelines-owning-memory': {
    rule: 'R.11',
    url: 'https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines#Rr-own'
  },
  'cppcoreguidelines-raw-arrays': {
    rule: 'SL.10',
    url: 'https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines#Rsl-arrays'
  },
  'cppcoreguidelines-non-private-member-variables-in-classes': {
    rule: 'C.9',
    url: 'https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines#Rc-private'
  },
  'cppcoreguidelines-avoid-goto': {
    rule: 'ES.76',
    url: 'https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines#Res-goto'
  },
  'cppcoreguidelines-avoid-c-arrays': {
    rule: 'ES.27',
    url: 'https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines#Res-array2'
  },
  'cppcoreguidelines-special-member-functions': {
    rule: 'C.21',
    url: 'https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines#Rc-five'
  },
  'cppcoreguidelines-c-copy-assignment-signature': {
    rule: 'C.60',
    url: 'https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines#Rc-copy-assignment'
  },
  'cppcoreguidelines-explicit-virtual-functions': {
    rule: 'C.128',
    url: 'https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines#Rh-override'
  },
  'cppcoreguidelines-virtual-class-destructor': {
    rule: 'C.35',
    url: 'https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines#Rc-dtor-virtual'
  },
  'cppcoreguidelines-pro-bounds-constant-array-index': {
    rule: 'Bounds.2',
    url: 'https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines#SS-bounds'
  },
  'readability-identifier-naming': {
    rule: 'NL.9',
    url: 'https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines#Rl-name'
  },
  'bugprone-unused-raii': {
    rule: 'E.13',
    url: 'https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines#Re-raii'
  },
  'bugprone-use-after-move': {
    rule: 'ES.56',
    url: 'https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines#Rc-move-semantic'
  },
  'clang-analyzer-core.NullDereference': {
    rule: 'F.16',
    url: 'https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines#Rf-never-fail'
  },
  'clang-analyzer-core.UndefinedBinaryOperatorResult': {
    rule: 'ES.1',
    url: 'https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines#Res-lib'
  },
  'clang-analyzer-core.uninitialized.Assign': {
    rule: 'ES.20',
    url: 'https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines#Res-always'
  },
  'misc-unused-parameters': {
    rule: 'F.19',
    url: 'https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines#Rf-package'
  }
};

/** URL ядра Core Guidelines на случай, если конкретное правило не сопоставлено. */
const GUIDELINES_HOME = 'https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines';

export function guidelineForCheck(checkName: string | null): { rule: string; url: string } | null {
  if (!checkName) return null;
  const direct = TIDY_TO_GUIDELINE[checkName];
  if (direct) return direct;
  // Группы: cppcoreguidelines-* -> ES/R/C/... не всегда точно известны; даём общую ссылку.
  if (checkName.startsWith('cppcoreguidelines-')) return { rule: 'C++ Core Guidelines', url: GUIDELINES_HOME };
  if (checkName.startsWith('clang-analyzer-')) return { rule: 'C++ Core Guidelines', url: GUIDELINES_HOME };
  return null;
}

/** Парсит вывод clang-tidy: `<path>:<line>:<col>: warning: <message> [<check>]`. */
export function parseClangTidyOutput(raw: string): ClangTidyFinding[] {
  const findings: ClangTidyFinding[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const match = line.match(/^(.*?):(\d+):(\d+):\s*(warning|error):\s*(.+?)\s*$/);
    if (!match) continue;
    const file = match[1];
    const rest = match[5];
    // Отделяем чек в квадратных скобках в конце строки.
    const bareCheck = /^\[([A-Za-z0-9_.-]+)\]$/.exec(rest.trim());
    const checkMatch = bareCheck ? null : rest.match(/^(.*?)\s+\[([A-Za-z0-9_.-]+)\]\s*$/);
    const checkName = bareCheck ? bareCheck[1] : checkMatch ? checkMatch[2] : null;
    const message = bareCheck ? '' : (checkMatch ? checkMatch[1] : rest).trim();
    const guideline = guidelineForCheck(checkName);
    findings.push({
      file: file && file.includes('.') ? file : null,
      line: Number(match[2]),
      column: Number(match[3]),
      severity: match[4] === 'error' ? 'error' : 'warning',
      message,
      checkName,
      ...(guideline ? { guideline: guideline.rule, guidelineUrl: guideline.url } : {}),
      raw: line
    });
  }
  return findings;
}

function baseTidyFlags(): string[] {
  // Только чеки, привязанные к C++ Core Guidelines и безопасности памяти.
  return [
    '-checks=-*,cppcoreguidelines-*,clang-analyzer-*,bugprone-*,misc-unused-parameters',
    '-header-filter=.*',
    '-quiet'
  ];
}

interface TidyUnit {
  tempDir: string;
  mainFile: string;
  cleanup: () => void;
}

function prepareUnit(files: SourceFile[], tempRoot?: string): TidyUnit {
  const root = tempRoot ?? join(tmpdir(), 'cpplearner-runs');
  const tempDir = mkdtempSync(join(root, 'tidy-'));
  for (const file of files) {
    writeFileSync(join(tempDir, file.name), file.content, 'utf8');
  }
  const cpp = files.find((f) => /\.cpp$/i.test(f.name));
  return {
    tempDir,
    mainFile: cpp ? join(tempDir, cpp.name) : join(tempDir, 'main.cpp'),
    cleanup: () => {
      try {
        rmSync(tempDir, { recursive: true, force: true });
      } catch {
        /* несущественно */
      }
    }
  };
}

/**
 * Запускает clang-tidy над проектом. Все файлы копируются во временный каталог,
 * чекер получает общие флаги -std=c++23 и пути локального компилятора.
 */
export async function runClangTidy(
  files: SourceFile[],
  compiler: CompilerInfo,
  options: { includeStyle?: boolean; tempRoot?: string; explicitPath?: string | null } = {}
): Promise<CodeReviewResult> {
  const startedAt = Date.now();
  const tool = await findLintTool('clang-tidy', options.explicitPath, compiler.path);
  if (!tool) {
    return {
      ok: false,
      error: 'clang-tidy не найден. Установите пакет mingw-w64-ucrt-x86_64-clang-tools-extra (MSYS2) или clang-tools (Linux).',
      findings: [],
      rawOutput: '',
      durationMs: 0,
      checkedAt: new Date().toISOString()
    };
  }
  if (compiler.mode === 'wsl') {
    return {
      ok: false,
      error: 'Режим «Код-ревью» через clang-tidy работает только с локальным компилятором (MSYS2/MinGW-w64 или системным clang).',
      findings: [],
      rawOutput: '',
      durationMs: 0,
      checkedAt: new Date().toISOString()
    };
  }

  const unit = prepareUnit(files, options.tempRoot);
  try {
    const tidyFlags = baseTidyFlags();
    if (options.includeStyle) tidyFlags.push('misc-*,readability-*');
    const compileFlags = [
      '-std=c++23',
      '-Wall',
      '-Wextra',
      '-Wpedantic',
      '-fdiagnostics-color=never',
      ...(compiler.mode === 'msys' && process.platform === 'win32' ? [] : [])
    ];
    // Позиционная нотация clang-tidy: файл, затем -- и флаги компиляции.
    const env = envWithPrependedPath(compilerBinDir(compiler.path, compiler.mode));
    const res = await runProcess(
      tool.path,
      [...tidyFlags, unit.mainFile, '--', ...compileFlags],
      { cwd: unit.tempDir, env, timeoutMs: 120_000, maxOutputBytes: 2 * 1024 * 1024 }
    );
    const raw = res.stdout + res.stderr;
    const findings = parseClangTidyOutput(raw);
    return {
      ok: !res.spawnError,
      ...(res.spawnError ? { error: res.spawnError } : {}),
      findings,
      rawOutput: raw,
      durationMs: Date.now() - startedAt,
      checkedAt: new Date().toISOString()
    };
  } finally {
    unit.cleanup();
  }
}