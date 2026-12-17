// Правило Сократа: определение практического контекста и пост-фильтр,
// удаляющий готовые блоки кода из ответа ИИ.

import type { AiExplainRequest } from '@shared/domain';

/** Практический ли контекст (задача, ошибка компиляции или код пользователя). */
export function isPracticalContext(req: AiExplainRequest): boolean {
  if (req.context === 'theory') return false;
  if (req.context === 'task' || req.context === 'error') return true;
  if (req.compilerErrors && req.compilerErrors.length > 0) return true;
  if (req.taskKind === 'code') return true;
  if (req.code && req.code.trim().length > 0) return true;
  return false;
}

const FENCED_CODE_RE = /```[\s\S]*?```/g;
const INLINE_CODE_RE = /`([^`\n]+)`/g;

/** Похоже ли содержимое inline-кода на готовый оператор/фрагмент решения. */
function looksLikeReadyCode(text: string): boolean {
  return /[;{}]|#include|^\s*(return|int|double|bool|char|while|for|if)\b/.test(text);
}

const SOCRATIC_FALLBACK =
  'Готовый код я не показываю — давайте разберёмся вместе. Сформулируйте, что должна делать программа, проверьте, все ли переменные объявлены до использования, и вспомните, какие типы участвуют в выражении. Наводящий вопрос: что именно вы ожидаете от проблемной строки и что она делает фактически? Загляните в раздел теории этого урока.';

/**
 * Удаляет из ответа готовый код: блоки в тройных обратных кавычках и inline-фрагменты,
 * похожие на операторы. Возвращает очищенный текст и признак того, что фильтр сработал.
 */
export function applySocraticFilter(text: string, practical: boolean): { text: string; filtered: boolean } {
  const original = (text ?? '').trim();
  if (!practical) return { text: original, filtered: false };

  let filtered = false;
  let cleaned = original.replace(FENCED_CODE_RE, () => {
    filtered = true;
    return '\n';
  });
  cleaned = cleaned.replace(INLINE_CODE_RE, (match, inner: string) => {
    if (looksLikeReadyCode(inner)) {
      filtered = true;
      return '';
    }
    return match;
  });
  cleaned = cleaned
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (cleaned.length < 20) {
    return { text: SOCRATIC_FALLBACK, filtered: true };
  }
  return { text: cleaned, filtered };
}
