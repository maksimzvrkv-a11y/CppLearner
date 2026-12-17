import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type {
  CompilerInfo,
  CompileResult,
  Diagnostic,
  RunResult,
  RunTestsResult,
  TestCaseResult,
  VisibleTestCase
} from '@shared/domain';
import { parseCompilerOutput } from './parseDiagnostics';
import { findCmake, findNinja } from './findCmake';
import { compilerBinDir, envWithPrependedPath, killProcessTree, runProcess } from './proc';

export interface SourceFile {
  name: string;
  content: string;
}

export interface CompilerRunOptions {
  compiler: CompilerInfo;
  /** Дополнительные флаги компиляции. */
  flags?: string[];
  /** Добавить -Werror (используется validate-content). */
  werror?: boolean;
  /** Корень для временных каталогов, иначе os.tmpdir()/cpplearner-runs. */
  tempRoot?: string;
  /** Санитайзеры (ASan/UBSan) через -fsanitize=... (только если поддерживаются). */
  sanitizers?: ('address' | 'undefined')[];
  /** Стандарт C++ (по умолчанию c++23; песочница позволяет c++20). */
  standard?: 'c++20' | 'c++23';
}

export interface CompiledUnit {
  tempDir: string;
  sourcePath: string;
  outputPath: string;
  binName: string;
  compile: CompileResult;
}

interface RunCaseInput {
  id: string;
  stdin: string;
  expectedStdout: string;
  timeLimitMs: number;
}

const DEFAULT_RUN_TIMEOUT = 5000;
const MAX_BIN_OUTPUT = 1 * 1024 * 1024;
const VALID_FILE_NAME = /^(?:CMakeLists\.txt|[A-Za-z0-9_.-]+\.(?:cpp|cc|hpp|h|ixx|cppm))$/;
const CPP_FILE = /\.(cpp|cc)$/i;
const MODULE_FILE = /\.(ixx|cppm)$/i;
const CMAKE_FILE = /^CMakeLists\.txt$/i;
const CMAKE_CONFIGURE_TIMEOUT = 120_000;
const CMAKE_BUILD_TIMEOUT = 180_000;

export function isCmakeProject(files: SourceFile[]): boolean {
  return files.some((file) => CMAKE_FILE.test(file.name));
}

export function hasModuleInterfaces(files: SourceFile[]): boolean {
  return files.some((file) => MODULE_FILE.test(file.name));
}

/** Проверяет имена и размеры файлов проекта перед записью во временный каталог. */
export function validateSourceFiles(files: SourceFile[]): string | null {
  if (!Array.isArray(files) || files.length === 0) return 'Не переданы файлы проекта';
  if (files.length > 30) return 'Слишком много файлов проекта (максимум 30)';
  const names = new Set<string>();
  for (const file of files) {
    if (
      !file ||
      typeof file.name !== 'string' ||
      !VALID_FILE_NAME.test(file.name) ||
      file.name.includes('..') ||
      file.name.includes('/') ||
      file.name.includes('\\')
    ) {
      return `Недопустимое имя файла: ${String(file?.name)}`;
    }
    if (typeof file.content !== 'string') return `Некорректное содержимое файла ${file.name}`;
    if (file.content.length > 200_000) return `Файл ${file.name} слишком большой`;
    const lower = file.name.toLowerCase();
    if (names.has(lower)) return `Дублирующееся имя файла: ${file.name}`;
    names.add(lower);
  }
  if (!files.some((file) => CPP_FILE.test(file.name))) return 'Нужен хотя бы один .cpp файл';
  return null;
}

/** Переводы строк и хвостовые пробелы не должны влиять на сравнение вывода. */
export function normalizeOutput(output: string): string {
  return output
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n+$/g, '');
}

/** Преобразует путь Windows (D:\\a\\b) в путь WSL (/mnt/d/a/b). */
export function windowsToWslPath(winPath: string): string {
  const normalized = winPath.replace(/\\/g, '/');
  const match = normalized.match(/^([A-Za-z]):(.*)$/);
  if (match) {
    const drive = match[1].toLowerCase();
    const rest = match[2].replace(/^\/+/g, '');
    return `/mnt/${drive}/${rest}`;
  }
  if (normalized.startsWith('//')) return `/${normalized.slice(2)}`;
  return normalized;
}

interface WslInfo {
  distro: string;
  command: 'g++' | 'clang++';
  path: string;
}

function wslInfo(compiler: CompilerInfo): WslInfo {
  return {
    distro: compiler.distro ?? 'ubuntu',
    command: compiler.kind === 'clang' ? 'clang++' : 'g++',
    path: compiler.path
  };
}

function baseCompileFlags(opts: CompilerRunOptions): string[] {
  const flags = [
    `-std=${opts.standard ?? 'c++23'}`,
    '-Wall',
    '-Wextra',
    '-Wpedantic',
    '-fdiagnostics-color=never',
    '-finput-charset=UTF-8',
    '-fexec-charset=UTF-8',
    ...(opts.flags ?? [])
  ];
  if (opts.sanitizers && opts.sanitizers.length > 0) {
    flags.push(`-fsanitize=${opts.sanitizers.join(',')}`, '-fno-omit-frame-pointer');
  }
  if (opts.werror) flags.push('-Werror');
  return flags;
}

function cppFilesInOrder(files: SourceFile[]): string[] {
  return files
    .filter((file) => CPP_FILE.test(file.name))
    .map((file) => file.name)
    .sort((a, b) => {
      if (a === 'main.cpp') return -1;
      if (b === 'main.cpp') return 1;
      return a.localeCompare(b);
    });
}

function toolEnv(compiler: CompilerInfo, cmakePath: string, ninjaPath: string | null): NodeJS.ProcessEnv {
  let env = envWithPrependedPath(cmakePath ? dirname(cmakePath) : null);
  if (ninjaPath) env = envWithPrependedPath(dirname(ninjaPath), env);
  env = envWithPrependedPath(compilerBinDir(compiler.path, compiler.mode), env);
  return env;
}

function spawnErrorCompile(message: string): CompileResult {
  return {
    ok: false,
    status: 'spawn-error',
    error: message,
    diagnostics: [],
    rawOutput: '',
    durationMs: 0,
    timedOut: false
  };
}

/** Сборка CMake-проекта: configure + build (Ninja), ожидается цель main в tempDir. */
async function buildCmakeProject(
  compiler: CompilerInfo,
  tempDir: string,
  outputPath: string,
  binName: string,
  options: CompilerRunOptions,
  scanModules: boolean
): Promise<CompileResult> {
  const startedAt = Date.now();
  const cmake = await findCmake(compiler.path);
  if (!cmake) {
    return spawnErrorCompile(
      'Для CMake-проекта не найден cmake. Установите пакет mingw-w64-ucrt-x86_64-cmake (MSYS2) или cmake + ninja (Linux).'
    );
  }
  if (compiler.mode === 'wsl') {
    return spawnErrorCompile(
      'CMake-проекты собираются локальным компилятором (MSYS2/MinGW-w64 или системный g++). Режим WSL для CMake пока не поддерживается.'
    );
  }
  const ninja = await findNinja(compiler.path, cmake.path);
  if (!ninja && process.platform === 'win32') {
    return spawnErrorCompile(
      'Для CMake-проекта на Windows не найден ninja. Установите mingw-w64-ucrt-x86_64-ninja (обычно ставится вместе с cmake).'
    );
  }
  const env = toolEnv(compiler, cmake.path, ninja);
  const buildDir = join(tempDir, 'build');
  const debugBuild = (options.flags ?? []).some((flag) => flag === '-g' || flag === '-O0' || flag === '-Og');
  const buildType = debugBuild ? 'Debug' : 'Release';
  const cmakeCxxFlags = [
    '-Wall',
    '-Wextra',
    '-Wpedantic',
    '-fdiagnostics-color=never',
    '-finput-charset=UTF-8',
    '-fexec-charset=UTF-8',
    ...(options.flags ?? [])
  ];
  if (options.sanitizers && options.sanitizers.length > 0) {
    cmakeCxxFlags.push(`-fsanitize=${options.sanitizers.join(',')}`, '-fno-omit-frame-pointer');
  }
  if (options.werror) cmakeCxxFlags.push('-Werror');

  const configureArgs = [
    '-S',
    tempDir,
    '-B',
    buildDir,
    ...(ninja ? ['-G', 'Ninja'] : []),
    `-DCMAKE_CXX_COMPILER=${compiler.path}`,
    `-DCMAKE_BUILD_TYPE=${buildType}`,
    `-DCMAKE_CXX_STANDARD=${(options.standard ?? 'c++23') === 'c++20' ? '20' : '23'}`,
    '-DCMAKE_CXX_STANDARD_REQUIRED=ON',
    '-DCMAKE_CXX_EXTENSIONS=OFF',
    `-DCMAKE_CXX_FLAGS=${cmakeCxxFlags.join(' ')}`,
    `-DCMAKE_RUNTIME_OUTPUT_DIRECTORY=${tempDir}`,
    `-DCMAKE_RUNTIME_OUTPUT_DIRECTORY_DEBUG=${tempDir}`,
    `-DCMAKE_RUNTIME_OUTPUT_DIRECTORY_RELEASE=${tempDir}`
  ];
  // Без интерфейсных единиц модулей отключаем сканирование модулей (CMP0155): компилятор GCC
  // не переводит локальные #include корректно, если путь содержит пробелы или кириллицу
  // (INCLUDE-TRANSLATE ломается), а также это ускоряет сборку простых проектов.
  if (!scanModules) configureArgs.push('-DCMAKE_CXX_SCAN_FOR_MODULES=OFF');

  const configure = await runProcess(cmake.path, configureArgs, {
    cwd: tempDir,
    env,
    timeoutMs: CMAKE_CONFIGURE_TIMEOUT
  });
  let raw = configure.stdout + configure.stderr;
  if (configure.spawnError || configure.timedOut || configure.exitCode !== 0) {
    return buildCompileResult(raw, configure, startedAt);
  }

  const build = await runProcess(cmake.path, ['--build', buildDir], {
    cwd: tempDir,
    env,
    timeoutMs: CMAKE_BUILD_TIMEOUT
  });
  raw += build.stdout + build.stderr;
  const result = buildCompileResult(raw, build, startedAt);
  if (!result.ok) return result;
  if (!existsSync(outputPath)) {
    return {
      ok: false,
      status: 'compile-error',
      error: `CMake собрал проект, но исполняемый файл ${binName} не найден. Добавьте цель add_executable(main ...) в CMakeLists.txt.`,
      diagnostics: parseCompilerOutput(raw),
      rawOutput: raw,
      durationMs: Date.now() - startedAt,
      timedOut: false
    };
  }
  return result;
}

/** Сборка проекта с интерфейсными единицами C++20-модулей (.ixx/.cppm) через g++ -fmodules-ts. */
async function buildModuleProject(
  files: SourceFile[],
  tempDir: string,
  outputPath: string,
  compiler: CompilerInfo,
  options: CompilerRunOptions
): Promise<CompileResult> {
  const startedAt = Date.now();
  if (compiler.mode === 'wsl') {
    return spawnErrorCompile('Проекты с C++20-модулями требуют локальный g++; режим WSL для модулей пока не поддерживается.');
  }
  if (compiler.kind === 'clang') {
    return spawnErrorCompile(
      'Сборка проектов с C++20-модулями (.ixx/.cppm) поддерживается через g++ 13+ (-fmodules-ts). Установите g++ или оформите проект через CMake.'
    );
  }
  const flags = [...baseCompileFlags(options), '-fmodules-ts'];
  const env = envWithPrependedPath(compilerBinDir(compiler.path, compiler.mode));
  const interfaces = files.filter((file) => MODULE_FILE.test(file.name)).map((file) => file.name);
  const sources = cppFilesInOrder(files);
  const steps = [...interfaces, ...sources];
  const objects: string[] = [];
  let raw = '';
  for (const name of steps) {
    const objectPath = join(tempDir, `${name}.o`);
    const res = await runProcess(compiler.path, [...flags, '-c', join(tempDir, name), '-o', objectPath], {
      cwd: tempDir,
      env,
      timeoutMs: 60_000
    });
    raw += res.stdout + res.stderr;
    if (res.spawnError || res.timedOut || res.exitCode !== 0) {
      return buildCompileResult(raw, res, startedAt);
    }
    objects.push(objectPath);
  }
  const link = await runProcess(compiler.path, [...flags, '-o', outputPath, ...objects], {
    cwd: tempDir,
    env,
    timeoutMs: 60_000
  });
  raw += link.stdout + link.stderr;
  return buildCompileResult(raw, link, startedAt);
}

/** Компилирует один или несколько файлов проекта в изолированном временном каталоге. */
export async function compileSource(files: SourceFile[], options: CompilerRunOptions): Promise<CompiledUnit> {
  const invalid = validateSourceFiles(files);
  if (invalid) throw new Error(invalid);

  const compiler = options.compiler;
  const tempRoot = options.tempRoot ?? join(tmpdir(), 'cpplearner-runs');
  mkdirSync(tempRoot, { recursive: true });
  const tempDir = mkdtempSync(join(tempRoot, 'cpp-'));
  for (const file of files) {
    writeFileSync(join(tempDir, file.name), file.content, 'utf8');
  }

  const cppNames = cppFilesInOrder(files);
  const sourcePath = join(tempDir, cppNames[0]);
  const isWinNative = compiler.mode !== 'wsl' && process.platform === 'win32';
  const binName = isWinNative ? 'main.exe' : 'main';
  const outputPath = join(tempDir, binName);

  if (isCmakeProject(files)) {
    const compile = await buildCmakeProject(compiler, tempDir, outputPath, binName, options, hasModuleInterfaces(files));
    return { tempDir, sourcePath, outputPath, binName, compile };
  }
  if (hasModuleInterfaces(files)) {
    const compile = await buildModuleProject(files, tempDir, outputPath, compiler, options);
    return { tempDir, sourcePath, outputPath, binName, compile };
  }

  const flags = baseCompileFlags(options);
  const startedAt = Date.now();
  let raw = '';
  let res;

  if (compiler.mode === 'wsl') {
    const info = wslInfo(compiler);
    const linuxDir = windowsToWslPath(tempDir);
    const script = `cd ${linuxDir} && ${info.path} ${flags.join(' ')} -o ${binName} ${cppNames.join(' ')}`;
    res = await runProcess('wsl.exe', ['-d', info.distro, '--', 'bash', '-lc', script], {
      cwd: tempDir,
      timeoutMs: 60_000
    });
    raw = res.stdout + res.stderr;
  } else {
    // На Windows не используем -static: динамически слинкованный exe в разы меньше,
    // быстрее собирается, а DLL находятся через PATH, куда раннер добавляет каталог компилятора.
    const env = envWithPrependedPath(compilerBinDir(compiler.path, compiler.mode));
    const cppPaths = cppNames.map((name) => join(tempDir, name));
    res = await runProcess(compiler.path, [...flags, '-o', outputPath, ...cppPaths], {
      cwd: tempDir,
      env,
      timeoutMs: 60_000
    });
    raw = res.stdout + res.stderr;
  }

  const compile = buildCompileResult(raw, res, startedAt);
  return { tempDir, sourcePath, outputPath, binName, compile };
}

function buildCompileResult(
  raw: string,
  res: { exitCode: number | null; timedOut: boolean; durationMs: number; spawnError: string | null },
  startedAt: number
): CompileResult {
  const diagnostics: Diagnostic[] = parseCompilerOutput(raw);
  if (res.spawnError) {
    return {
      ok: false,
      status: 'spawn-error',
      error: res.spawnError,
      diagnostics,
      rawOutput: raw,
      durationMs: res.durationMs,
      timedOut: false
    };
  }
  if (res.timedOut) {
    return {
      ok: false,
      status: 'timeout',
      diagnostics,
      rawOutput: raw,
      durationMs: res.durationMs,
      timedOut: true
    };
  }
  return {
    ok: res.exitCode === 0,
    status: res.exitCode === 0 ? 'ok' : 'compile-error',
    diagnostics,
    rawOutput: raw,
    durationMs: res.exitCode === 0 ? Date.now() - startedAt : res.durationMs,
    timedOut: false
  };
}

async function runBinary(
  unit: CompiledUnit,
  compiler: CompilerInfo,
  stdin: string,
  timeoutMs: number
): Promise<{
  ok: boolean;
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
  stdout: string;
  stderr: string;
  memoryKb: number | null;
}> {
  const startedAt = Date.now();

  if (compiler.mode === 'wsl') {
    const info = wslInfo(compiler);
    const linuxDir = windowsToWslPath(unit.tempDir);
    const script = `cd ${linuxDir} && ./${unit.binName}`;
    const res = await runProcess(
      'wsl.exe',
      ['-d', info.distro, '--', 'bash', '-lc', script],
      { cwd: unit.tempDir, stdin, timeoutMs, maxOutputBytes: MAX_BIN_OUTPUT }
    );
    return {
      ok: res.exitCode === 0 && !res.spawnError && !res.timedOut,
      exitCode: res.exitCode,
      timedOut: res.timedOut,
      durationMs: Date.now() - startedAt,
      stdout: res.stdout.replace(/\r\n/g, '\n'),
      stderr: res.stderr.replace(/\r\n/g, '\n'),
      memoryKb: null
    };
  }

  const env = envWithPrependedPath(compilerBinDir(compiler.path, compiler.mode));
  const res = await runProcess(unit.outputPath, [], {
    cwd: unit.tempDir,
    env,
    stdin,
    timeoutMs,
    maxOutputBytes: MAX_BIN_OUTPUT
  });
  return {
    ok: res.exitCode === 0 && !res.spawnError && !res.timedOut,
    exitCode: res.exitCode,
    timedOut: res.timedOut,
    durationMs: Date.now() - startedAt,
    stdout: res.stdout.replace(/\r\n/g, '\n'),
    stderr: res.stderr.replace(/\r\n/g, '\n'),
    memoryKb: null
  };
}

/**
 * На Windows первый запуск только что собранного exe может занять несколько секунд:
 * антивирус сканирует новый файл. Прогреваем бинарник один раз с коротким таймаутом,
 * чтобы этот прогрев не съедал лимит выполнения пользовательской программы.
 * Если программа действительно зависла (например, бесконечный цикл), прогрев
 * прервётся через 2.5 с, а реальный запуск всё равно покажет таймаут.
 */
async function warmUpBinary(unit: CompiledUnit, compiler: CompilerInfo): Promise<void> {
  if (process.platform !== 'win32' || compiler.mode === 'wsl') return;
  const env = envWithPrependedPath(compilerBinDir(compiler.path, compiler.mode));
  await runProcess(unit.outputPath, [], {
    cwd: unit.tempDir,
    env,
    stdin: '',
    timeoutMs: 2500,
    maxOutputBytes: 4096
  });
}

/** Компилирует и запускает программу с подачей stdin. */
export async function compileAndRun(
  files: SourceFile[],
  stdin: string,
  options: CompilerRunOptions,
  runTimeoutMs = DEFAULT_RUN_TIMEOUT
): Promise<RunResult> {
  const unit = await compileSource(files, options);
  try {
    if (!unit.compile.ok) {
      return { status: 'compile-error', compile: unit.compile, run: null };
    }
    await warmUpBinary(unit, options.compiler);
    const run = await runBinary(unit, options.compiler, stdin, runTimeoutMs);
    return {
      status: run.timedOut ? 'timeout' : run.ok ? 'ok' : 'run-error',
      compile: unit.compile,
      run
    };
  } finally {
    await cleanupTempDir(unit.tempDir);
  }
}

/** Компилирует один раз и прогоняет набор тестов stdin -> stdout. */
export async function runTestSuite(
  files: SourceFile[],
  cases: RunCaseInput[],
  visibleIds: Set<string>,
  options: CompilerRunOptions,
  fallbackTimeLimit = DEFAULT_RUN_TIMEOUT
): Promise<RunTestsResult> {
  const unit = await compileSource(files, options);
  try {
    if (!unit.compile.ok) {
      return {
        status: 'compile-error',
        compile: unit.compile,
        results: [],
        allPassed: false,
        timeLimitMs: fallbackTimeLimit
      };
    }
    await warmUpBinary(unit, options.compiler);
    const results: TestCaseResult[] = [];
    for (const testCase of cases) {
      const run = await runBinary(unit, options.compiler, testCase.stdin, testCase.timeLimitMs || fallbackTimeLimit);
      const expected = normalizeOutput(testCase.expectedStdout);
      const actual = normalizeOutput(run.stdout);
      const passed = !run.timedOut && run.exitCode === 0 && actual === expected;
      const entry: TestCaseResult = {
        id: testCase.id,
        visible: visibleIds.has(testCase.id),
        passed,
        timedOut: run.timedOut,
        exitCode: run.exitCode,
        durationMs: run.durationMs,
        memoryKb: run.memoryKb,
        stdout: run.stdout,
        stderr: run.stderr
      };
      if (entry.visible) entry.expectedStdout = testCase.expectedStdout;
      results.push(entry);
    }
    return {
      status: 'ok',
      compile: unit.compile,
      results,
      allPassed: results.every((r) => r.passed),
      timeLimitMs: fallbackTimeLimit
    };
  } finally {
    await cleanupTempDir(unit.tempDir);
  }
}

/** Только компиляция (без запуска), с уборкой временного каталога. */
export async function compileOnly(files: SourceFile[], options: CompilerRunOptions): Promise<CompileResult> {
  const unit = await compileSource(files, options);
  try {
    return unit.compile;
  } finally {
    await cleanupTempDir(unit.tempDir);
  }
}

/**
 * Сборка для отладчика: с отладочной информацией (-g -O0) и без -Werror.
 * Временный каталог НЕ удаляется — его освобождает вызывающий код после сессии GDB.
 */
export async function compileForDebug(
  files: SourceFile[],
  options: Omit<CompilerRunOptions, 'werror'>
): Promise<CompiledUnit> {
  return compileSource(files, {
    ...options,
    werror: false,
    flags: [...(options.flags ?? []), '-g', '-O0']
  });
}

/** Освобождает временный каталог скомпилированного модуля. */
export async function cleanupUnit(unit: CompiledUnit): Promise<void> {
  await cleanupTempDir(unit.tempDir);
}

async function cleanupTempDir(dir: string): Promise<void> {
  if (!existsSync(dir)) return;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      rmSync(dir, { recursive: true, force: true });
      return;
    } catch {
      if (attempt === 4) return;
      await new Promise((resolve) => setTimeout(resolve, 120 + attempt * 60));
    }
  }
}

export { killProcessTree };
export type { VisibleTestCase };
