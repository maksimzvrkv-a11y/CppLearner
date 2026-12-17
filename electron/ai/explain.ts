// Оркестрация «Объясни»: запрос к модели → пост-фильтр Сократа → тема для SRS-карточки.

import type { AiExplainRequest, AiExplainResponse } from '@shared/domain';
import { AiClientError, chatCompletion, validateChatConfig, type ChatConfig } from './client';
import { buildExplainMessages } from './prompts';
import { applySocraticFilter, isPracticalContext } from './socratic';

/** Выводит короткую тему (термин) разбора для автоматической карточки SRS. */
export function deriveTopic(req: AiExplainRequest): { term: string; question: string } {
  const clean = (value?: string): string => (value ?? '').replace(/\s+/g, ' ').trim();
  let term = '';

  const firstError = req.compilerErrors?.[0];
  if (firstError?.message) {
    const raw = clean(firstError.message);
    term = `Ошибка компиляции: ${raw.length > 70 ? `${raw.slice(0, 67)}…` : raw}`;
  } else if (req.context === 'task' && req.taskTitle) {
    term = `Задача «${clean(req.taskTitle)}»`;
  } else if (req.selectedText && clean(req.selectedText).length > 0) {
    const text = clean(req.selectedText);
    term = text.length > 80 ? `${text.slice(0, 77)}…` : text;
  } else if (req.taskTitle) {
    term = `Задача «${clean(req.taskTitle)}»`;
  } else if (req.lessonTitle) {
    term = `Урок «${clean(req.lessonTitle)}»`;
  } else {
    term = 'Вопрос наставнику';
  }
  const shortTerm = term.length > 120 ? `${term.slice(0, 117)}…` : term;
  return { term: shortTerm, question: `Что нужно помнить о теме «${shortTerm.length > 80 ? `${shortTerm.slice(0, 77)}…` : shortTerm}»?` };
}

/** Сжимает ответ модели до короткого определения для варианта мини-квиза. */
export function shortenAnswer(text: string, maxLength = 160): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLength) return normalized;
  const slice = normalized.slice(0, maxLength);
  const lastSentence = slice.lastIndexOf('. ');
  if (lastSentence > 40) return slice.slice(0, lastSentence + 1);
  const lastSpace = slice.lastIndexOf(' ');
  return `${slice.slice(0, lastSpace > 40 ? lastSpace : maxLength).trim()}…`;
}

export interface RunExplainOptions {
  fetchImpl?: typeof fetch;
}

/**
 * Выполняет запрос «Объясни»: проверяет конфигурацию, вызывает модель, применяет
 * правило Сократа и возвращает текст + тему для SRS. Карточку в колоду добавляет вызывающий код.
 */
export async function runExplain(
  req: AiExplainRequest,
  config: ChatConfig,
  options: RunExplainOptions = {}
): Promise<AiExplainResponse> {
  const practical = isPracticalContext(req);
  const validationError = validateChatConfig(config);
  if (validationError) {
    return { ok: false, error: validationError.message, errorCode: validationError.code, socratic: practical };
  }
  const messages = buildExplainMessages(req, practical);
  try {
    const raw = await chatCompletion(config, messages, { fetchImpl: options.fetchImpl });
    const { text } = applySocraticFilter(raw, practical);
    const topic = deriveTopic(req);
    return { ok: true, text, socratic: practical, cardTerm: topic.term };
  } catch (error) {
    if (error instanceof AiClientError) {
      return { ok: false, error: error.message, errorCode: error.code, socratic: practical };
    }
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      errorCode: 'http',
      socratic: practical
    };
  }
}
