import { describe, expect, it } from 'vitest';
import { diagnosticDisplayFile, parseCompilerOutput } from '../../electron/toolchain/parseDiagnostics';
import { translateDiagnostic } from '../../electron/toolchain/translateDiagnostic';
import type { Diagnostic } from '../../electron/shared/domain';

describe('Парсер вывода g++/clang++', () => {
  it('извлекает ошибку с файлом, строкой, столбцом и переводом', () => {
    const raw = [
      "main.cpp: In function 'int main()':",
      "main.cpp:3:5: error: 'cout' was not declared in this scope",
      '    3 |     cout << "x";',
      '      |     ^~~~',
      "main.cpp:3:5: note: suggested alternative: 'count'"
    ].join('\n');
    const diagnostics = parseCompilerOutput(raw);
    expect(diagnostics).toHaveLength(2);
    const error = diagnostics[0];
    expect(error.file).toBe('main.cpp');
    expect(error.line).toBe(3);
    expect(error.column).toBe(5);
    expect(error.severity).toBe('error');
    expect(error.message).toContain("'cout' was not declared");
    expect(error.translated?.headline).toContain('cout');
    expect(error.translated?.hint).toContain('#include <iostream>');
    const note = diagnostics[1];
    expect(note.severity).toBe('note');
    expect(note.translated).toBeUndefined();
  });

  it('поддерживает clang-сообщения (use of undeclared identifier)', () => {
    const diagnostics = parseCompilerOutput("main.cpp:4:9: error: use of undeclared identifier 'cout'\n");
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0].severity).toBe('error');
    expect(diagnostics[0].translated?.headline).toContain('cout');
  });

  it('разбирает ошибку линковки undefined reference to', () => {
    const raw = [
      "C:/msys64/ucrt64/bin/../lib/gcc/x86_64-w64-mingw32/16.2.0/../../../../x86_64-w64-mingw32/bin/ld.exe: C:\\Users\\tester\\Temp\\main.o:main.cpp:(.text.startup+0x1a): undefined reference to `missingFunction()'",
      'collect2.exe: error: ld returned 1 exit status'
    ].join('\n');
    const diagnostics = parseCompilerOutput(raw);
    const linker = diagnostics.find((d) => d.severity === 'linker' && d.message.includes('missingFunction'));
    expect(linker).toBeDefined();
    expect(linker?.line).toBeNull();
    expect(linker?.translated?.headline).toContain('missingFunction');
    expect(linker?.translated?.headline).toContain('линковки');
    const collect2 = diagnostics.find((d) => /ld returned/.test(d.message));
    expect(collect2).toBeDefined();
  });

  it('не дублирует одинаковые диагностики', () => {
    const line = "main.cpp:2:5: error: expected ';' before 'return'\n";
    const diagnostics = parseCompilerOutput(line + line);
    expect(diagnostics).toHaveLength(1);
  });

  it('пустой вывод и строки-пояснения не превращаются в диагностики', () => {
    const diagnostics = parseCompilerOutput("main.cpp: In function 'int main()':\n    3 |     int x;\n");
    expect(diagnostics).toEqual([]);
  });
});

describe('Переводчик ошибок компилятора', () => {
  const make = (message: string, severity: Diagnostic['severity'] = 'error'): Diagnostic => ({
    file: 'main.cpp',
    line: 1,
    column: 1,
    severity,
    message,
    raw: message
  });

  const cases: [string, RegExp][] = [
    ["'cout' was not declared in this scope", /не найдено/i],
    ["'cout' is not a member of 'std'", /не найдено/i],
    ["expected ';' before 'return'", /точка с запятой/i],
    ["expected '}' at end of input", /фигурная скобка/i],
    ["no match for 'operator<<' (operand types are 'std::istream' and 'int')", /оператор/i],
    ["'main' must return 'int'", /main/i],
    ["redefinition of 'int main()'", /несколько раз/i],
    ["redeclaration of 'int total'", /повторно/i],
    ['narrowing conversion of \'3.5\' from \'double\' to \'int\'', /Сужение/i],
    ['division by zero [-Werror=div-by-zero]', /Деление на ноль/i],
    ["'unused' is unused [-Wunused-variable]", /Неиспользуемая/i],
    ['invalid operands of types \'int\' and \'const char [2]\' to binary \'operator+\'', /Несовместимые типы/i],
    ['missing terminating " character', /Незакрытая/i],
    ['empty character constant', /Пустой символьный/i]
  ];

  for (const [message, expected] of cases) {
    it(`переводит: ${message.slice(0, 48)}`, () => {
      const translated = translateDiagnostic(make(message));
      expect(translated).toBeDefined();
      expect(`${translated?.headline} ${translated?.detail} ${translated?.hint ?? ''}`).toMatch(expected);
      expect(translated?.detail.length).toBeGreaterThan(10);
    });
  }

  it('не переводит заметки (note) и неизвестные сообщения', () => {
    expect(translateDiagnostic(make('some weird internal message', 'note'))).toBeUndefined();
    expect(translateDiagnostic(make('totally unknown compiler text'))).toBeUndefined();
  });

  it('для неинициализированной переменной ссылается на правило ES.20', () => {
    const translated = translateDiagnostic(make("'apples' is used uninitialized", 'warning'));
    expect(translated?.rule).toContain('ES.20');
  });
});

describe('diagnosticDisplayFile', () => {
  it('оставляет только имя файла для Windows- и POSIX-путей', () => {
    expect(diagnosticDisplayFile('C:\\Users\\tester\\Temp\\main.cpp')).toBe('main.cpp');
    expect(diagnosticDisplayFile('/tmp/dir/main.cpp')).toBe('main.cpp');
    expect(diagnosticDisplayFile(null)).toBeNull();
  });
});