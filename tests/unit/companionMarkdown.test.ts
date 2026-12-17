import { describe, expect, it } from 'vitest';
import { markdownToPlainText, parseInline, parseMarkdown } from '../../src/lib/companionMarkdown';

describe('parseInline', () => {
  it('возвращает обычный текст одним токеном', () => {
    expect(parseInline('std::vector<int> v;')).toEqual([{ type: 'text', value: 'std::vector<int> v;' }]);
  });

  it('разбирает инлайн-код, жирный и курсив', () => {
    expect(parseInline('Вызови `std::move(x)` и **не копируй** *лишнее*')).toEqual([
      { type: 'text', value: 'Вызови ' },
      { type: 'code', value: 'std::move(x)' },
      { type: 'text', value: ' и ' },
      { type: 'bold', children: [{ type: 'text', value: 'не копируй' }] },
      { type: 'text', value: ' ' },
      { type: 'italic', children: [{ type: 'text', value: 'лишнее' }] }
    ]);
  });

  it('не ломает подчёркивания в именах C++ и звёздочки в арифметике', () => {
    expect(parseInline('std::shared_ptr<int> p = nullptr;')).toEqual([
      { type: 'text', value: 'std::shared_ptr<int> p = nullptr;' }
    ]);
    expect(parseInline('2 * 3 * 4')).toEqual([{ type: 'text', value: '2 * 3 * 4' }]);
  });

  it('незакрытые бэктики и ** остаются сырым текстом до завершения набора', () => {
    expect(parseInline('```')).toEqual([{ type: 'text', value: '```' }]);
    expect(parseInline('**жир')).toEqual([{ type: 'text', value: '**жир' }]);
  });
});

describe('parseMarkdown', () => {
  it('разбивает на абзацы по пустым строкам, сохраняя переносы внутри абзаца', () => {
    expect(parseMarkdown('Первая строка\nвторая\n\nНовый абзац')).toEqual([
      { type: 'paragraph', text: 'Первая строка\nвторая' },
      { type: 'paragraph', text: 'Новый абзац' }
    ]);
  });

  it('рендерит ограждённый блок кода с языком и без сырых ```', () => {
    const blocks = parseMarkdown('Пример:\n```cpp\nint main() {\n    return 0;\n}\n```\nГотово.');
    expect(blocks).toEqual([
      { type: 'paragraph', text: 'Пример:' },
      { type: 'code', language: 'cpp', code: 'int main() {\n    return 0;\n}' },
      { type: 'paragraph', text: 'Готово.' }
    ]);
  });

  it('незакрытый блок кода (в процессе печати) считается кодом до конца текста', () => {
    expect(parseMarkdown('```cpp\nint x = 1;')).toEqual([
      { type: 'code', language: 'cpp', code: 'int x = 1;' }
    ]);
  });

  it('разбирает заголовки и списки', () => {
    expect(parseMarkdown('# Заголовок\n\n- пункт раз\n- пункт два\n\n1. первый\n2. второй')).toEqual([
      { type: 'heading', level: 1, text: 'Заголовок' },
      { type: 'list', ordered: false, items: ['пункт раз', 'пункт два'] },
      { type: 'list', ordered: true, items: ['первый', 'второй'] }
    ]);
  });

  it('не принимает обычную строку с дефисом за список', () => {
    expect(parseMarkdown('std::move — это приведение к rvalue')).toEqual([
      { type: 'paragraph', text: 'std::move — это приведение к rvalue' }
    ]);
  });
});

describe('markdownToPlainText', () => {
  it('убирает разметку, оставляя содержимое', () => {
    expect(markdownToPlainText('**Важно**: `int`\n```cpp\nreturn 0;\n```')).toBe('Важно: int\nreturn 0;');
  });
});
