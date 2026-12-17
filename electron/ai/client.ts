// Единый OpenAI-совместимый клиент (Ollama / LM Studio / облачные провайдеры).
// Работает в main-процессе через глобальный fetch (Node 20+), без сторонних библиотек.

import type { AiErrorCode, AiProviderKind } from '@shared/domain';

export interface ChatConfig {
  provider: AiProviderKind;
  baseUrl: string;
  model: string;
  timeoutMs: number;
  /** API-ключ (уже расшифрованный). Для Ollama может отсутствовать. */
  apiKey?: string | null;
}

/** Один контент-блок сообщения (текст или изображение для vision-моделей). */
export interface ChatContentPart {
  type: 'text' | 'image_url';
  text?: string;
  image_url?: { url: string };
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | ChatContentPart[];
}

export class AiClientError extends Error {
  constructor(
    public readonly code: AiErrorCode,
    message: string
  ) {
    super(message);
    this.name = 'AiClientError';
  }
}

/**
 * Нормализует Base URL. Для LM Studio, если пользователь ввёл адрес без /v1
 * (например http://127.0.0.1:1234), добавляет /v1: иначе OpenAI-совместимый
 * эндпоинт /v1/chat/completions окажется недоступен.
 */
export function normalizeBaseUrl(baseUrl: string, provider: AiProviderKind = 'ollama'): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return trimmed;
  if (provider !== 'lmstudio') return trimmed;
  if (/\/chat\/completions$/i.test(trimmed)) {
    if (/\/v1\/chat\/completions$/i.test(trimmed)) return trimmed;
    return trimmed.replace(/\/chat\/completions$/i, '/v1/chat/completions');
  }
  try {
    const url = new URL(trimmed);
    const path = url.pathname.replace(/\/+$/, '');
    if (path === '') {
      url.pathname = '/v1';
      return url.toString().replace(/\/+$/, '');
    }
    if (/\/v1$/i.test(path) || /\/v1\//i.test(path)) return trimmed;
    url.pathname = `${path}/v1`;
    return url.toString().replace(/\/+$/, '');
  } catch {
    return trimmed;
  }
}

export function buildChatEndpoint(baseUrl: string, provider: AiProviderKind = 'ollama'): string {
  const normalized = normalizeBaseUrl(baseUrl, provider);
  if (/\/chat\/completions$/i.test(normalized)) return normalized;
  return `${normalized}/chat/completions`;
}

/** Проверка конфигурации до сетевого запроса. Возвращает ошибку с понятным текстом или null. */
export function validateChatConfig(config: ChatConfig): AiClientError | null {
  if (!config.baseUrl || config.baseUrl.trim().length === 0) {
    return new AiClientError(
      'config',
      'Не указан Base URL ИИ-провайдера. Откройте «Настройки → ИИ-наставник» и укажите адрес, например http://localhost:11434/v1.'
    );
  }
  let url: URL;
  try {
    url = new URL(buildChatEndpoint(config.baseUrl, config.provider));
  } catch {
    return new AiClientError(
      'config',
      `Некорректный Base URL: «${config.baseUrl}». Пример: http://localhost:11434/v1`
    );
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return new AiClientError('config', 'Base URL должен начинаться с http:// или https://');
  }
  if (!config.model || config.model.trim().length === 0) {
    return new AiClientError('config', 'Не указано имя модели ИИ. Например: qwen2.5-coder:7b.');
  }
  if (config.provider === 'cloud' && (!config.apiKey || config.apiKey.trim().length === 0)) {
    return new AiClientError(
      'config',
      'Не задан API-ключ. Введите ключ в настройках — он хранится в зашифрованном виде (safeStorage).'
    );
  }
  return null;
}

function errorCodeOf(error: unknown): string {
  const err = error as { code?: unknown; cause?: { code?: unknown } } | null;
  if (err && typeof err.code === 'string') return err.code;
  if (err && err.cause && typeof err.cause.code === 'string') return err.cause.code;
  return '';
}

function isAbort(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'AbortError' || error.name === 'TimeoutError' || errorCodeOf(error) === 'ABORT_ERR')
  );
}

function networkMessage(config: ChatConfig, error: unknown): string {
  const code = errorCodeOf(error);
  const suffix = code ? ` (${code})` : '';
  if (config.provider === 'lmstudio') {
    return `Не удалось подключиться к локальному серверу LM Studio по адресу ${config.baseUrl}${suffix}. Откройте LM Studio, перейдите во вкладку Model Server (Developer → Local Server), включите локальный сервер и загрузите модель «${config.model}».`;
  }
  if (config.provider === 'ollama') {
    return `Не удалось подключиться к локальной Ollama по адресу ${config.baseUrl}${suffix}. Убедитесь, что Ollama запущена (команда «ollama serve») и модель «${config.model}» загружена.`;
  }
  return `Нет соединения с сервером ИИ ${config.baseUrl}${suffix}. Проверьте интернет-соединение и Base URL в настройках.`;
}

export interface ChatRequestOptions {
  /** Подмена fetch для тестов (по умолчанию — глобальный fetch). */
  fetchImpl?: typeof fetch;
  temperature?: number;
  /** Максимум токенов в ответе модели (по умолчанию DEFAULT_MAX_TOKENS). */
  maxTokens?: number;
}

/** Достаточный лимит токенов, чтобы ответ не обрывался на полуслове при длинных разборах. */
export const DEFAULT_MAX_TOKENS = 1024;

/**
 * Отправляет запрос /chat/completions и возвращает текст ответа модели.
 * Все ошибки приводятся к AiClientError с понятным пользователю сообщением.
 */
export async function chatCompletion(
  config: ChatConfig,
  messages: ChatMessage[],
  options: ChatRequestOptions = {}
): Promise<string> {
  const configError = validateChatConfig(config);
  if (configError) throw configError;

  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    throw new AiClientError('config', 'Сетевая подсистема Node.js недоступна (нет глобального fetch).');
  }

  const endpoint = buildChatEndpoint(config.baseUrl, config.provider);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (config.apiKey && config.apiKey.trim().length > 0) {
    headers.Authorization = `Bearer ${config.apiKey.trim()}`;
  } else if (config.provider === 'cloud') {
    headers.Authorization = 'Bearer ';
  }

  const timeoutMs = Math.max(500, config.timeoutMs);
  let response: Response;
  let rawBody: string;
  try {
    const init: RequestInit = {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: config.model,
        messages,
        temperature: options.temperature ?? 0.4,
        max_tokens: options.maxTokens ?? DEFAULT_MAX_TOKENS,
        stream: false
      }),
      signal: AbortSignal.timeout(timeoutMs)
    };
    response = await fetchFn(endpoint, init);
    rawBody = await response.text();
  } catch (error) {
    if (isAbort(error)) {
      throw new AiClientError(
        'timeout',
        `ИИ не ответил за ${Math.max(1, Math.round(timeoutMs / 1000))} с. Попробуйте ещё раз или увеличьте таймаут в настройках.`
      );
    }
    throw new AiClientError('network', networkMessage(config, error));
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new AiClientError(
        'auth',
        `Сервер отклонил API-ключ (HTTP ${response.status}). Проверьте ключ в настройках «ИИ-наставник».`
      );
    }
    if (response.status === 404) {
      throw new AiClientError(
        'not-found',
        `Модель «${config.model}» или адрес ${endpoint} не найдены на сервере ИИ (HTTP 404). Проверьте Base URL и имя модели.`
      );
    }
    const snippet = rawBody.replace(/\s+/g, ' ').trim().slice(0, 160);
    throw new AiClientError(
      'http',
      `Сервер ИИ вернул ошибку HTTP ${response.status}${snippet ? `: ${snippet}` : ''}`
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    throw new AiClientError('parse', 'Сервер ИИ вернул неожиданный ответ: не удалось разобрать JSON.');
  }

  const data = parsed as {
    choices?: Array<{ message?: { content?: unknown }; text?: unknown }>;
  };
  const first = data?.choices?.[0];
  let content: string | null = null;
  if (first && typeof first.message?.content === 'string') content = first.message.content;
  else if (first && typeof first.text === 'string') content = first.text;

  if (content === null) {
    throw new AiClientError('parse', 'Сервер ИИ вернул ответ без текста сообщения (choices[0].message.content).');
  }
  const trimmed = content.trim();
  if (trimmed.length === 0) {
    throw new AiClientError('empty', 'Модель вернула пустой ответ. Попробуйте переформулировать вопрос.');
  }
  return trimmed;
}
