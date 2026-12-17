import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AssemblyResult, CompilerInfo } from '@shared/domain';
import { compilerBinDir, envWithPrependedPath, runProcess } from './proc';
import type { SourceFile } from './compilerRunner';

export interface AssemblyOptions {
  mainFile?: string;
  includePreprocessed?: boolean;
  dialect?: 'att' | 'intel';
  tempRoot?: string;
}

interface AssemblyUnit {
  tempDir: string;
  cleanup: () => void;
}

function prepareFiles(files: SourceFile[], tempRoot?: string): AssemblyUnit {
  const root = tempRoot ?? join(tmpdir(), 'cpplearner-runs');
  const tempDir = mkdtempSync(join(root, 'asm-'));
  for (const file of files) {
    writeFileSync(join(tempDir, file.name), file.content, 'utf8');
  }
  return {
    tempDir,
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
 * Строит ассемблерный вывод `g++ -S -g -fverbose-asm` для первого .cpp файла проекта.
 * Директивы `.loc` используются для сопоставления ассемблерных строк строкам исходника.
 */
export async function compileAssembly(
  files: SourceFile[],
  compiler: CompilerInfo,
  options: AssemblyOptions = {}
): Promise<AssemblyResult> {
  const startedAt = Date.now();
  if (!compiler || compiler.mode === 'wsl') {
    return {
      ok: false,
      error: 'Режим «Под капотом» (ассемблер) работает только с локальным компилятором (MSYS2/MinGW-w64 или системным g++).',
      asm: '',
      asmLines: [],
      mappings: [],
      demangled: '',
      preprocessed: '',
      compiler: compiler?.kind ?? 'g++',
      durationMs: 0,
      exitCode: null
    };
  }

  const cpp = files.find((f) => /\.cpp$/i.test(f.name));
  if (!cpp) {
    return {
      ok: false,
      error: 'Для ассемблера нужен хотя бы один .cpp файл.',
      asm: '',
      asmLines: [],
      mappings: [],
      demangled: '',
      preprocessed: '',
      compiler: compiler.kind,
      durationMs: 0,
      exitCode: null
    };
  }
  const mainFile = options.mainFile && files.some((f) => f.name === options.mainFile) ? options.mainFile : cpp.name;

  const unit = prepareFiles(files, options.tempRoot);
  const env = envWithPrependedPath(compilerBinDir(compiler.path, compiler.mode));
  try {
    const common = [
      '-std=c++23',
      '-Wall',
      '-Wextra',
      '-Wpedantic',
      '-fdiagnostics-color=never',
      '-finput-charset=UTF-8',
      '-fexec-charset=UTF-8'
    ];
    const asmFlags = [
      ...common,
      '-S',
      '-g',
      '-fverbose-asm',
      ...(options.dialect === 'intel' ? ['-masm=intel'] : []),
      '-o',
      join(unit.tempDir, 'out.s'),
      join(unit.tempDir, mainFile)
    ];
    const asmRes = await runProcess(compiler.path, asmFlags, {
      cwd: unit.tempDir,
      env,
      timeoutMs: 60_000,
      maxOutputBytes: 4 * 1024 * 1024
    });
    const asmPath = join(unit.tempDir, 'out.s');
    let asm = '';
    if (existsSync(asmPath)) {
      const { readFileSync } = await import('node:fs');
      asm = readFileSync(asmPath, 'utf8');
    } else {
      asm = asmRes.stdout + asmRes.stderr;
    }
    const asmLines = asm.split(/\r?\n/);

    // Сопоставление .loc <file> <line> <col> … -> строка исходника.
    const mappings: { sourceLine: number; asmLine: number }[] = [];
    let lastSourceLine: number | null = null;
    for (let index = 0; index < asmLines.length; index++) {
      const loc = asmLines[index].match(/^\s*\.loc\s+\d+\s+(\d+)\s+(\d+)/);
      if (loc) {
        lastSourceLine = Number(loc[1]);
        continue;
      }
      // Непустая инструкция/директива после .loc привязывается к строке исходника.
      const trimmed = asmLines[index].trim();
      if (trimmed && lastSourceLine !== null && !trimmed.startsWith('.loc')) {
        mappings.push({ sourceLine: lastSourceLine, asmLine: index });
      }
    }

    let preprocessed = '';
    if (options.includePreprocessed) {
      const preRes = await runProcess(
        compiler.path,
        [...common, '-E', '-P', join(unit.tempDir, mainFile)],
        { cwd: unit.tempDir, env, timeoutMs: 60_000, maxOutputBytes: 4 * 1024 * 1024 }
      );
      preprocessed = preRes.stdout;
    }

    // Демангинг: c++filt есть в binutils (MSYS2/MinGW и Linux).
    let demangled = asm;
    try {
      const binDir = compilerBinDir(compiler.path, compiler.mode);
      const hasCxxfilt =
        process.platform !== 'win32' || (binDir !== null && existsSync(join(binDir, 'c++filt.exe')));
      if (hasCxxfilt) {
        const demRes = await runProcess('c++filt', [], { cwd: unit.tempDir, env, stdin: asm, timeoutMs: 30_000 });
        if (!demRes.spawnError) demangled = demRes.stdout;
      }
    } catch {
      demangled = asm;
    }

    return {
      ok: asmRes.exitCode === 0 && !asmRes.spawnError && !asmRes.timedOut,
      ...(asmRes.spawnError ? { error: asmRes.spawnError } : asmRes.timedOut ? { error: 'ассемблер превысил таймаут' } : asmRes.exitCode !== 0 ? { error: 'компилятор вернул ошибку' } : {}),
      asm,
      asmLines,
      mappings,
      demangled,
      preprocessed,
      compiler: `${compiler.kind} ${compiler.version}`,
      durationMs: Date.now() - startedAt,
      exitCode: asmRes.exitCode
    };
  } finally {
    unit.cleanup();
  }
}