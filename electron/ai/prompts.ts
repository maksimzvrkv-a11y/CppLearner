// Промпты для ИИ-наставника. Правило Сократа для практических задач задаётся жёстко в системном промпте.

import type { AiExplainRequest } from '@shared/domain';
import type { ChatMessage } from './client';

export const SOCRATIC_RULE =
  'Жёсткое правило Сократа: это практическая задача или ошибка в коде. КАТЕГОРИЧЕСКИ ЗАПРЕЩЕНО выдавать готовый исправленный код, переписывать программу целиком или давать фрагменты кода, которые можно скопировать как решение. Объясни суть ошибки простыми словами, задай 1–2 наводящих вопроса и укажи, какой раздел теории или правило C++ Core Guidelines повторить. Не используй блоки кода.';

export function buildSystemPrompt(practical: boolean): string {
  const rules: string[] = [
    'Ты — дружелюбный ИИ-наставник по современному C++ (C++20/23) в учебном приложении CppLearner. Отвечай по-русски, кратко (до 8 предложений) и простым языком.'
  ];
  if (practical) {
    rules.push(SOCRATIC_RULE);
  } else {
    rules.push(
      'Это вопрос по теории. Объясни понятие, при необходимости приведи короткий поясняющий пример (не более 5 строк) и укажи, что повторить.'
    );
  }
  rules.push(
    'Опирайся только на стандарт C++; не придумывай факты. В конце коротко напомни, какой раздел теории или правило C++ Core Guidelines стоит повторить.'
  );
  return rules.join('\n\n');
}

export function buildUserPrompt(req: AiExplainRequest): string {
  const parts: string[] = [];
  if (req.lessonTitle) parts.push(`Урок: ${req.lessonTitle}`);
  if (req.taskTitle) parts.push(`Задача: ${req.taskTitle}`);
  if (req.taskKind) {
    parts.push(`Тип задачи: ${req.taskKind === 'code-reading' ? 'чтение кода' : 'практическая задача с кодом'}`);
  }
  if (req.userLevel) parts.push(`Уровень ученика: ${req.userLevel}`);

  if (req.compilerErrors && req.compilerErrors.length > 0) {
    const lines = req.compilerErrors.slice(0, 4).map((err, index) => {
      const where = [err.file, err.line !== null && err.line !== undefined ? `строка ${err.line}` : null]
        .filter(Boolean)
        .join(': ');
      return `${index + 1}. ${where ? `${where} — ` : ''}${err.message}`;
    });
    parts.push(`Ошибки компилятора:\n${lines.join('\n')}`);
  }
  if (req.selectedText && req.selectedText.trim().length > 0) {
    parts.push(`Выделенный текст:\n${req.selectedText.slice(0, 3000)}`);
  }
  if (req.code && req.code.trim().length > 0) {
    parts.push(`Текущий код:\n${req.code.slice(0, 5000)}`);
  }
  parts.push('Объясни, что происходит и на что обратить внимание.');
  return parts.join('\n\n');
}

/**
 * Возвращает содержимое user-сообщения: при скриншоте (vision) — массив блоков
 * «текст + image_url», иначе — обычную строку (совместимо с любыми провайдерами).
 */
export function buildUserContent(req: AiExplainRequest): string | import('./client').ChatContentPart[] {
  const text = buildUserPrompt(req);
  if (req.imageDataUrl && req.imageDataUrl.startsWith('data:image/')) {
    return [
      { type: 'text', text },
      { type: 'image_url', image_url: { url: req.imageDataUrl } }
    ];
  }
  return text;
}

export function buildExplainMessages(req: AiExplainRequest, practical: boolean): ChatMessage[] {
  return [
    { role: 'system', content: buildSystemPrompt(practical) },
    { role: 'user', content: buildUserContent(req) }
  ];
}
