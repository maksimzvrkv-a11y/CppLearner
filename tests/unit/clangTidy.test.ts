import { describe, expect, it } from 'vitest';
import { guidelineForCheck, parseClangTidyOutput } from '../../electron/toolchain/clangTidy';

describe('Парсинг вывода clang-tidy', () => {
  it('разбирает строку замечания с файлом, строкой и столбцом', () => {
    const raw = 'C:\\proj\\main.cpp:12:5: warning: variable "x" is not initialized [cppcoreguidelines-init-variables]';
    const findings = parseClangTidyOutput(raw);
    expect(findings).toHaveLength(1);
    const finding = findings[0];
    expect(finding.file).toBe('C:\\proj\\main.cpp');
    expect(finding.line).toBe(12);
    expect(finding.column).toBe(5);
    expect(finding.severity).toBe('warning');
    expect(finding.message).toContain('not initialized');
    expect(finding.checkName).toBe('cppcoreguidelines-init-variables');
  });

  it('парсит несколько замечаний и пропускает посторонние строки', () => {
    const raw = [
      'clang-tidy output',
      'main.cpp:3:7: warning: message one [bugprone-unused-raii]',
      'header.hpp:9:1: error: message two [clang-analyzer-core.NullDereference]',
      '---'
    ].join('\n');
    const findings = parseClangTidyOutput(raw);
    expect(findings).toHaveLength(2);
    expect(findings[0].severity).toBe('warning');
    expect(findings[1].severity).toBe('error');
    expect(findings[1].checkName).toBe('clang-analyzer-core.NullDereference');
  });

  it('возвращает пустой список для строк без формата clang-tidy', () => {
    expect(parseClangTidyOutput('')).toEqual([]);
    expect(parseClangTidyOutput('main.cpp:12: warning without column')).toEqual([]);
    expect(parseClangTidyOutput('#include <iostream>')).toEqual([]);
  });

  it('сопоставляет чек без номера строки (пустой message не падает)', () => {
    const findings = parseClangTidyOutput('main.cpp:1:1: warning:  [cppcoreguidelines-avoid-goto]');
    expect(findings[0].message).toBe('');
    expect(findings[0].checkName).toBe('cppcoreguidelines-avoid-goto');
  });
});

describe('Привязка чеков к C++ Core Guidelines', () => {
  it('знает основные правила', () => {
    expect(guidelineForCheck('cppcoreguidelines-init-variables')?.rule).toBe('ES.20');
    expect(guidelineForCheck('cppcoreguidelines-special-member-functions')?.rule).toBe('C.21');
    expect(guidelineForCheck('cppcoreguidelines-avoid-goto')?.rule).toBe('ES.76');
    expect(guidelineForCheck('clang-analyzer-core.NullDereference')?.rule).toBe('F.16');
  });

  it('возвращает общую ссылку для неизвестных cppcoreguidelines-* чеков', () => {
    const mapping = guidelineForCheck('cppcoreguidelines-some-new-check');
    expect(mapping?.url).toContain('CppCoreGuidelines');
  });

  it('возвращает null для пустого или не-сoreguidelines чека', () => {
    expect(guidelineForCheck(null)).toBeNull();
    expect(guidelineForCheck('readability-implicit-bool-conversion')).toBeNull();
  });
});