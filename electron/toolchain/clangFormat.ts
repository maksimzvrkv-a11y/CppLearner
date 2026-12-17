import type { CompilerInfo } from '@shared/domain';
import type { FormatResult } from '@shared/ipc-contracts';
import { findLintTool } from './findLintTools';
import { runProcess } from './proc';

/** Базовый стиль clang-format: LLVM-стиль с настройками, близкими к учебному коду.
 *  Один аргумент `-style={...}` (YAML в фигурных скобках): многострочный инлайн-конфиг
 *  часть билдов clang-format отклоняет как invalid, поэтому используем однострочную форму. */
const FALLBACK_STYLE =
  '{BasedOnStyle: Google, IndentWidth: 4, ColumnLimit: 110, AllowShortFunctionsOnASingleLine: Empty, AllowShortIfStatementsOnASingleLine: false, BreakBeforeBraces: Allman, PointerAlignment: Left, SortIncludes: CaseSensitive}';

/**
 * Форматирует код через локальный clang-format.
 * content передаётся через stdin, вывод форматировщика — stdout.
 */
export async function formatSource(
  content: string,
  compiler: CompilerInfo | null,
  explicitPath?: string | null
): Promise<FormatResult> {
  const tool = await findLintTool('clang-format', explicitPath, compiler?.path);
  if (!tool) {
    return {
      ok: false,
      error: 'clang-format не найден. Установите пакет mingw-w64-ucrt-x86_64-clang-tools-extra (MSYS2) или clang-format (Linux).'
    };
  }
  try {
    // Стиль задаём явно (без чтения .clang-format с диска), чтобы результат был детерминированным.
    const res = await runProcess(tool.path, ['-style', FALLBACK_STYLE, '-assume-filename=main.cpp'], {
      stdin: content,
      timeoutMs: 30_000,
      maxOutputBytes: 512 * 1024
    });
    if (res.spawnError || res.timedOut || res.exitCode !== 0) {
      return {
        ok: false,
        error: res.spawnError ?? (res.timedOut ? 'clang-format превысил таймаут' : 'clang-format вернул ошибку')
      };
    }
    return { ok: true, code: res.stdout };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}