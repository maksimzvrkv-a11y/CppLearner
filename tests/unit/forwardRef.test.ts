import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  checkForwardReferences,
  extractIncludes,
  stripCommentsAndLiterals
} from '../../content/schema/forwardRef';
import { conceptsFileSchema } from '../../content/schema/lesson.schema';

const rawConcepts = JSON.parse(readFileSync(resolve(process.cwd(), 'content/concepts.json'), 'utf8'));
const concepts = conceptsFileSchema.parse(rawConcepts).concepts;

const ids = (...items: string[]): Set<string> => new Set(items);
const L01_ALLOWED = ids('header:iostream');

describe('stripCommentsAndLiterals', () => {
  it('удаляет однострочные и многострочные комментарии, строки и символьные литералы', () => {
    const code = `#include <iostream>
// class new delete
int main()
{
    /* int* pointer = nullptr; */
    std::cout << "class new = vector" << '=' << 5;
    return 0;
}`;
    const cleaned = stripCommentsAndLiterals(code);
    expect(cleaned).not.toMatch(/class/);
    expect(cleaned).not.toMatch(/pointer/);
    expect(cleaned).not.toMatch(/vector/);
    expect(cleaned).toContain('#include <iostream>');
    expect(cleaned).toContain('return 0;');
  });

  it('не принимает // внутри строкового литерала за начало комментария', () => {
    const cleaned = stripCommentsAndLiterals('std::cout << "http://example.com"; int value = 1;');
    expect(cleaned).toContain('int value = 1;');
    expect(cleaned).not.toContain('example.com');
  });

  it('экранированные кавычки внутри строки не завершают литерал', () => {
    const cleaned = stripCommentsAndLiterals('std::cout << "a \\" class b"; int x = 2;');
    expect(cleaned).not.toMatch(/class/);
    expect(cleaned).toContain('int x = 2;');
  });
});

describe('extractIncludes', () => {
  it('различает системные и локальные заголовки', () => {
    const info = extractIncludes('#include <iostream>\n#include "myheader.hpp"\n  #  include <vector>');
    expect(info.system).toEqual(['iostream', 'vector']);
    expect(info.local).toEqual(['myheader.hpp']);
  });
});

describe('checkForwardReferences (Zero Forward-Referencing)', () => {
  it('разрешает <iostream> в уроке 1', () => {
    const res = checkForwardReferences('#include <iostream>\nint main() { return 0; }', concepts, L01_ALLOWED);
    expect(res.violations).toEqual([]);
  });

  it('запрещает <vector> до его изучения', () => {
    const res = checkForwardReferences('#include <vector>\nint main() { return 0; }', concepts, L01_ALLOWED);
    expect(res.violations.some((v) => v.includes('<vector>'))).toBe(true);
  });

  it('запрещает заголовок, не описанный в каталоге концептов', () => {
    const res = checkForwardReferences('#include <unordered_map>\nint main() { return 0; }', concepts, L01_ALLOWED);
    expect(res.violations.some((v) => v.includes('не описан в каталоге'))).toBe(true);
  });

  it('запрещает чужие локальные заголовки, но разрешает файлы текущего проекта', () => {
    const res = checkForwardReferences('#include "helper.hpp"\nint main() { return 0; }', concepts, L01_ALLOWED);
    expect(res.violations.some((v) => v.includes('локальный заголовок'))).toBe(true);
    const ok = checkForwardReferences(
      '#include "helper.hpp"\nint main() { return 0; }',
      concepts,
      L01_ALLOWED,
      [],
      ['helper.hpp']
    );
    expect(ok.violations).toEqual([]);
  });

  it('запрещает class/new/while в коде, но не в строках и комментариях', () => {
    const bad = checkForwardReferences('int main() { while (true) {} }', concepts, L01_ALLOWED);
    expect(bad.violations.some((v) => v.includes('while'))).toBe(true);
    const safe = checkForwardReferences(
      '#include <iostream>\n// class new while\nint main() { std::cout << "class new while"; return 0; }',
      concepts,
      L01_ALLOWED
    );
    expect(safe.violations).toEqual([]);
  });

  it('присваивание (=) запрещено в уроке 1 и разрешено с урока 3', () => {
    const code = '#include <iostream>\nint main() { int x = 5; return 0; }';
    const early = checkForwardReferences(code, concepts, L01_ALLOWED);
    expect(early.violations.some((v) => v.includes('syntax:assignment'))).toBe(true);
    const later = checkForwardReferences(code, concepts, ids('header:iostream', 'syntax:assignment'));
    expect(later.violations).toEqual([]);
  });

  it('std::cin и арифметика запрещены до своих уроков', () => {
    const code = '#include <iostream>\nint main() { int a { 0 }; std::cin >> a; return 0; }';
    const early = checkForwardReferences(code, concepts, ids('header:iostream', 'syntax:assignment'));
    expect(early.violations.some((v) => v.includes('std::cin'))).toBe(true);

    const arithmetic = 'int main() { int a { 2 }; int b { a + 1 }; return b; }';
    const beforeL07 = checkForwardReferences(arithmetic, concepts, ids('header:iostream', 'syntax:assignment'));
    expect(beforeL07.violations.some((v) => v.includes('сложения'))).toBe(true);
    const afterL07 = checkForwardReferences(
      arithmetic,
      concepts,
      ids('header:iostream', 'syntax:assignment', 'syntax:plus')
    );
    expect(afterL07.violations).toEqual([]);
  });

  it('учитывает дополнительные forbiddenTokens урока', () => {
    const res = checkForwardReferences('int main() { int magic = 1; return magic; }', concepts, ids('header:iostream', 'syntax:assignment'), ['magic']);
    expect(res.violations.some((v) => v.includes('magic'))).toBe(true);
  });
});