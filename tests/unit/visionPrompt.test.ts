import { describe, expect, it } from 'vitest';
import type { AiExplainRequest } from '../../electron/shared/domain';
import { buildUserContent, buildUserPrompt } from '../../electron/ai/prompts';

describe('buildUserPrompt (vision / буфер обмена)', () => {
  it('текстовый запрос без картинки остаётся строкой', () => {
    const req: AiExplainRequest = { context: 'selection', selectedText: 'int x = 5;' };
    expect(typeof buildUserContent(req)).toBe('string');
    expect(buildUserContent(req)).toContain('int x = 5;');
  });

  it('со скриншотом (data URL) возвращает массив parts text + image_url', () => {
    const req: AiExplainRequest = {
      context: 'screen',
      selectedText: 'Что на экране?',
      imageDataUrl: 'data:image/png;base64,AAAA'
    };
    const content = buildUserContent(req);
    expect(Array.isArray(content)).toBe(true);
    if (Array.isArray(content)) {
      expect(content[0]).toEqual({ type: 'text', text: expect.stringContaining('Что на экране?') });
      expect(content[1]).toEqual({ type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } });
    }
  });

  it('не-изображение (не data URL) игнорируется и возвращается текст', () => {
    const req: AiExplainRequest = { context: 'screen', imageDataUrl: 'http://example.com/x.png' };
    expect(typeof buildUserContent(req)).toBe('string');
  });

  it('текстовый промпт содержит урок, код и ошибку компиляции', () => {
    const req: AiExplainRequest = {
      context: 'error',
      lessonTitle: 'Циклы',
      taskTitle: 'Сумма',
      code: 'int main(){return 0;}',
      compilerErrors: [{ message: 'undefined reference', line: 3, file: 'main.cpp' }]
    };
    const prompt = buildUserPrompt(req);
    expect(prompt).toContain('Урок: Циклы');
    expect(prompt).toContain('Задача: Сумма');
    expect(prompt).toContain('undefined reference');
    expect(prompt).toContain('main.cpp: строка 3');
    expect(prompt).toContain('int main(){return 0;}');
  });
});