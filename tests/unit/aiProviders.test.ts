import { describe, expect, it } from 'vitest';
import { buildChatEndpoint, normalizeBaseUrl, validateChatConfig, type ChatConfig } from '../../electron/ai/client';
import { AI_PROVIDER_DEFAULTS } from '../../electron/shared/domain';

function config(overrides: Partial<ChatConfig> = {}): ChatConfig {
  return {
    provider: 'lmstudio',
    baseUrl: 'http://127.0.0.1:1234/v1',
    model: 'qwen2.5-coder-7b-instruct',
    timeoutMs: 30000,
    apiKey: null,
    ...overrides
  };
}

describe('Провайдер LM Studio: дефолты и нормализация Base URL', () => {
  it('дефолты LM Studio: 127.0.0.1:1234/v1 и qwen2.5-coder-7b-instruct', () => {
    expect(AI_PROVIDER_DEFAULTS.lmstudio).toEqual({
      baseUrl: 'http://127.0.0.1:1234/v1',
      model: 'qwen2.5-coder-7b-instruct'
    });
    expect(AI_PROVIDER_DEFAULTS.ollama.baseUrl).toBe('http://localhost:11434/v1');
  });

  it('добавляет /v1, если пользователь ввёл адрес LM Studio без него', () => {
    expect(normalizeBaseUrl('http://127.0.0.1:1234', 'lmstudio')).toBe('http://127.0.0.1:1234/v1');
    expect(normalizeBaseUrl('http://127.0.0.1:1234/', 'lmstudio')).toBe('http://127.0.0.1:1234/v1');
    expect(normalizeBaseUrl('  http://localhost:1234  ', 'lmstudio')).toBe('http://localhost:1234/v1');
    expect(normalizeBaseUrl('http://127.0.0.1:1234/api', 'lmstudio')).toBe('http://127.0.0.1:1234/api/v1');
  });

  it('не дублирует /v1 и не ломает уже готовый /chat/completions', () => {
    expect(normalizeBaseUrl('http://127.0.0.1:1234/v1', 'lmstudio')).toBe('http://127.0.0.1:1234/v1');
    expect(normalizeBaseUrl('http://127.0.0.1:1234/v1/', 'lmstudio')).toBe('http://127.0.0.1:1234/v1');
    expect(normalizeBaseUrl('http://127.0.0.1:1234/v1/chat/completions', 'lmstudio')).toBe(
      'http://127.0.0.1:1234/v1/chat/completions'
    );
    expect(normalizeBaseUrl('http://127.0.0.1:1234/chat/completions', 'lmstudio')).toBe(
      'http://127.0.0.1:1234/v1/chat/completions'
    );
    expect(normalizeBaseUrl('http://127.0.0.1:1234/api/v1', 'lmstudio')).toBe('http://127.0.0.1:1234/api/v1');
  });

  it('для Ollama и облака нормализация не добавляет /v1 (поведение не изменилось)', () => {
    expect(normalizeBaseUrl('http://localhost:11434', 'ollama')).toBe('http://localhost:11434');
    expect(normalizeBaseUrl('https://api.example.com/v1/', 'cloud')).toBe('https://api.example.com/v1');
    expect(buildChatEndpoint('http://localhost:11434/v1/', 'ollama')).toBe(
      'http://localhost:11434/v1/chat/completions'
    );
  });

  it('buildChatEndpoint для LM Studio строит корректный /v1/chat/completions из любого варианта адреса', () => {
    expect(buildChatEndpoint('http://127.0.0.1:1234', 'lmstudio')).toBe(
      'http://127.0.0.1:1234/v1/chat/completions'
    );
    expect(buildChatEndpoint('http://127.0.0.1:1234/v1', 'lmstudio')).toBe(
      'http://127.0.0.1:1234/v1/chat/completions'
    );
    expect(buildChatEndpoint('http://127.0.0.1:1234/v1/chat/completions', 'lmstudio')).toBe(
      'http://127.0.0.1:1234/v1/chat/completions'
    );
  });

  it('некорректный URL возвращается как есть, а validateChatConfig отклоняет его с понятной ошибкой', () => {
    expect(normalizeBaseUrl('не-адрес', 'lmstudio')).toBe('не-адрес');
    const noScheme = validateChatConfig(config({ baseUrl: '127.0.0.1:1234' }));
    expect(noScheme?.code).toBe('config');
    expect(noScheme?.message).toContain('Base URL');
  });
});

describe('Провайдер LM Studio: проверка конфигурации', () => {
  it('API-ключ необязателен: без ключа конфигурация валидна', () => {
    expect(validateChatConfig(config({ apiKey: null }))).toBeNull();
    expect(validateChatConfig(config({ apiKey: '   ' }))).toBeNull();
  });

  it('с ключом конфигурация тоже валидна', () => {
    expect(validateChatConfig(config({ apiKey: 'lm-sk-key' }))).toBeNull();
  });

  it('пустой Base URL и пустая модель отклоняются', () => {
    expect(validateChatConfig(config({ baseUrl: '   ' }))?.code).toBe('config');
    expect(validateChatConfig(config({ model: '  ' }))?.code).toBe('config');
  });

  it('облачный провайдер по-прежнему требует API-ключ', () => {
    const res = validateChatConfig(config({ provider: 'cloud', apiKey: null }));
    expect(res?.code).toBe('config');
    expect(res?.message).toContain('API-ключ');
  });
});
