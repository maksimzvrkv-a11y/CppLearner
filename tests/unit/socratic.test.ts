import { describe, expect, it } from 'vitest';
import { applySocraticFilter, isPracticalContext } from '../../electron/ai/socratic';
import { buildExplainMessages, buildSystemPrompt, SOCRATIC_RULE } from '../../electron/ai/prompts';
import { deriveTopic, shortenAnswer } from '../../electron/ai/explain';
import type { AiExplainRequest } from '../../electron/shared/domain';

describe('Правило Сократа: определение контекста', () => {
  it('практические контексты: задача, ошибка, ошибки компилятора, код', () => {
    expect(isPracticalContext({ context: 'task', taskKind: 'code' })).toBe(true);
    expect(isPracticalContext({ context: 'error' })).toBe(true);
    expect(isPracticalContext({ context: 'free', compilerErrors: [{ message: "error: 'x' undeclared" }] })).toBe(true);
    expect(isPracticalContext({ context: 'selection', code: 'int main() {}' })).toBe(true);
    expect(isPracticalContext({ context: 'task', taskKind: 'code-reading' })).toBe(true);
  });

  it('теория и вопросы без кода — не практический контекст', () => {
    expect(isPracticalContext({ context: 'theory' })).toBe(false);
    expect(isPracticalContext({ context: 'theory', selectedText: 'Указатель хранит адрес' })).toBe(false);
    expect(isPracticalContext({ context: 'theory', code: 'int x = 5;' })).toBe(false);
    expect(isPracticalContext({ context: 'free' })).toBe(false);
  });
});

describe('Правило Сократа: пост-фильтр готового кода', () => {
  it('удаляет fenced-блоки кода в практическом контексте, оставляя объяснение', () => {
    const raw = 'Ошибка в том, что переменная не объявлена.\n\n```cpp\nint main() {\n    return 0;\n}\n```\n\nНаводящий вопрос: где должна быть объявлена переменная?';
    const { text, filtered } = applySocraticFilter(raw, true);
    expect(filtered).toBe(true);
    expect(text).not.toContain('```');
    expect(text).not.toContain('return 0');
    expect(text).not.toContain('int main()');
    expect(text).toContain('переменная не объявлена');
    expect(text).toContain('Наводящий вопрос');
  });

  it('удаляет inline-фрагменты, похожие на готовый оператор, но оставляет имена терминов', () => {
    const raw =
      'Вы забыли объявление. Нужно добавить `int x { 5 };` перед использованием, а `std::cout` и `std::cin` уже подключены. Подумайте, почему `return 0;` здесь лишний.';
    const { text, filtered } = applySocraticFilter(raw, true);
    expect(filtered).toBe(true);
    expect(text).not.toContain('int x { 5 };');
    expect(text).not.toContain('return 0;');
    expect(text).toContain('std::cout');
    expect(text).toContain('std::cin');
    expect(text).toContain('Вы забыли объявление');
  });

  it('если после фильтра почти ничего не осталось — подставляет сократовский fallback', () => {
    const raw = '```cpp\n#include <iostream>\nint main() {\n    return 0;\n}\n```';
    const { text, filtered } = applySocraticFilter(raw, true);
    expect(filtered).toBe(true);
    expect(text).toContain('Готовый код я не показываю');
    expect(text).toContain('Наводящий вопрос');
    expect(text).not.toContain('```');
  });

  it('в непрактическом контексте блоки кода сохраняются', () => {
    const raw = 'Например, так объявляется переменная:\n```cpp\nint x { 5 };\n```\nЭто называется списочной инициализацией.';
    const { text, filtered } = applySocraticFilter(raw, false);
    expect(filtered).toBe(false);
    expect(text).toContain('```cpp');
    expect(text).toContain('int x { 5 };');
  });

  it('текст без кода не меняется', () => {
    const raw = 'Условие if проверяет выражение и выполняет блок только при истине. Подумайте, какое значение принимает сравнение.';
    const { text, filtered } = applySocraticFilter(raw, true);
    expect(filtered).toBe(false);
    expect(text).toBe(raw);
  });
});

describe('Промпты ИИ-наставника', () => {
  it('системный промпт для практического контекста содержит жёсткое правило Сократа', () => {
    const practical = buildSystemPrompt(true);
    expect(practical).toContain('правило Сократа');
    expect(practical).toContain('ЗАПРЕЩЕНО');
    expect(practical).toContain('блоки кода');
    expect(practical).toBe(buildExplainMessages({ context: 'task' }, true)[0].content);
    expect(SOCRATIC_RULE).toContain('наводящих вопроса');
  });

  it('системный промпт для теории не содержит запрета на код', () => {
    const theory = buildSystemPrompt(false);
    expect(theory).not.toContain('ЗАПРЕЩЕНО');
    expect(theory).toContain('вопрос по теории');
  });

  it('пользовательский промпт включает урок, задачу, ошибки компилятора, выделенный текст и код', () => {
    const req: AiExplainRequest = {
      context: 'task',
      lessonTitle: 'Ввод и вывод',
      taskTitle: 'Эхо-программа',
      taskKind: 'code',
      userLevel: 'Модуль 1',
      compilerErrors: [{ message: "'cin' was not declared in this scope", file: 'main.cpp', line: 4 }],
      selectedText: 'std::cin >> value;',
      code: 'int main() { std::cin >> value; }'
    };
    const messages = buildExplainMessages(req, true);
    expect(messages).toHaveLength(2);
    expect(messages[0].role).toBe('system');
    expect(messages[1].role).toBe('user');
    const user = messages[1].content;
    expect(user).toContain('Урок: Ввод и вывод');
    expect(user).toContain('Задача: Эхо-программа');
    expect(user).toContain('main.cpp: строка 4');
    expect(user).toContain("'cin' was not declared in this scope");
    expect(user).toContain('std::cin >> value;');
    expect(user).toContain('Текущий код:');
    expect(user).toContain('Уровень ученика: Модуль 1');
  });
});

describe('Тема для SRS-карточки и сжатие ответа', () => {
  it('deriveTopic: ошибка компилятора имеет приоритет и обрезается до 120 символов', () => {
    const topic = deriveTopic({
      context: 'task',
      taskTitle: 'Калькулятор',
      compilerErrors: [{ message: "очень длинное сообщение ".repeat(10) }]
    });
    expect(topic.term.startsWith('Ошибка компиляции: ')).toBe(true);
    expect(topic.term.length).toBeLessThanOrEqual(120);
    expect(topic.question).toContain('Что нужно помнить о теме');
  });

  it('deriveTopic: задача, выделенный текст, урок и запасной вариант', () => {
    expect(deriveTopic({ context: 'task', taskTitle: 'Сумма' }).term).toBe('Задача «Сумма»');
    expect(deriveTopic({ context: 'theory', selectedText: '  указатель   на int ' }).term).toBe('указатель на int');
    const long = 'a'.repeat(100);
    expect(deriveTopic({ context: 'theory', selectedText: long }).term.endsWith('…')).toBe(true);
    expect(deriveTopic({ context: 'theory', lessonTitle: 'Циклы' }).term).toBe('Урок «Циклы»');
    expect(deriveTopic({ context: 'free' }).term).toBe('Вопрос наставнику');
  });

  it('shortenAnswer оставляет короткий текст и сокращает длинный по границе предложения', () => {
    expect(shortenAnswer('Короткий ответ.', 160)).toBe('Короткий ответ.');
    const long = 'Первое предложение объясняет причину ошибки. Второе предложение содержит дополнительные детали и длится очень долго, чтобы превысить лимит.';
    const shortened = shortenAnswer(long, 70);
    expect(shortened.length).toBeLessThanOrEqual(70);
    expect(shortened).toContain('Первое предложение');
    expect(shortened.endsWith('.') || shortened.endsWith('…')).toBe(true);

    const longWord = 'слово '.repeat(40);
    const cut = shortenAnswer(longWord, 50);
    expect(cut.length).toBeLessThanOrEqual(51);
    expect(cut.endsWith('…')).toBe(true);
  });
});
