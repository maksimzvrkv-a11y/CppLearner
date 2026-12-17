import type { Diagnostic, DiagnosticSeverity } from '@shared/domain';
import { translateDiagnostic } from './translateDiagnostic';

interface RawHit {
  file: string | null;
  line: number | null;
  column: number | null;
  severity: DiagnosticSeverity;
  message: string;
  raw: string;
}

// Строки вида: "main.cpp:3:9: error: 'cout' is not a member of 'std'"
// Имя файла может содержать двоеточие (Windows: D:\...\main.cpp), поэтому группа жадная.
const WITH_COLUMN = /^(.*):(\d+):(\d+):\s*(fatal error|error|warning|note):\s*(.*)$/;
const WITH_LINE = /^(.*):(\d+):\s*(fatal error|error|warning|note):\s*(.*)$/;
const LINKER_SYMBOL = /undefined reference to\s+[`'‘]?([^'’`]+)['’`]?/i;
const LINKER_MULTIPLE = /multiple definition of\s+[`'‘]?([^'’`]+)['’`]?/i;

function mapSeverity(value: string): DiagnosticSeverity {
  switch (value) {
    case 'fatal error':
      return 'fatal';
    case 'error':
      return 'error';
    case 'warning':
      return 'warning';
    default:
      return 'note';
  }
}

/** Разбирает сырой вывод g++/clang++ в структурированные диагностики. */
export function parseCompilerOutput(rawOutput: string): Diagnostic[] {
  const hits: RawHit[] = [];
  const lines = rawOutput.split(/\r?\n/);

  for (const line of lines) {
    const withColumn = line.match(WITH_COLUMN);
    if (withColumn) {
      hits.push({
        file: withColumn[1],
        line: Number(withColumn[2]),
        column: Number(withColumn[3]),
        severity: mapSeverity(withColumn[4]),
        message: withColumn[5].trim(),
        raw: line
      });
      continue;
    }
    const withLine = line.match(WITH_LINE);
    if (withLine) {
      hits.push({
        file: withLine[1],
        line: Number(withLine[2]),
        column: null,
        severity: mapSeverity(withLine[3]),
        message: withLine[4].trim(),
        raw: line
      });
      continue;
    }
    if (/undefined reference to|multiple definition of|ld returned \d+ exit status/i.test(line)) {
      const symbol = line.match(LINKER_SYMBOL)?.[1] ?? line.match(LINKER_MULTIPLE)?.[1] ?? null;
      const baseMessage = symbol
        ? `${/multiple definition/i.test(line) ? 'multiple definition of' : 'undefined reference to'} ${symbol}`
        : line.trim();
      hits.push({
        file: null,
        line: null,
        column: null,
        severity: 'linker',
        message: baseMessage,
        raw: line.trim()
      });
    }
  }

  // Убираем дублирующие подряд идущие note-строки-подсказки с тем же текстом.
  const seen = new Set<string>();
  const diagnostics: Diagnostic[] = [];
  for (const hit of hits) {
    const key = `${hit.file ?? ''}|${hit.line ?? ''}|${hit.column ?? ''}|${hit.severity}|${hit.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const diagnostic: Diagnostic = {
      file: hit.file,
      line: hit.line,
      column: hit.column,
      severity: hit.severity,
      message: hit.message,
      raw: hit.raw
    };
    diagnostic.translated = translateDiagnostic(diagnostic);
    diagnostics.push(diagnostic);
  }
  return diagnostics;
}

/** Превращает относительный путь из вывода компилятора в имя, удобное для редактора. */
export function diagnosticDisplayFile(file: string | null): string | null {
  if (!file) return null;
  const normalized = file.replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('/');
  return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}