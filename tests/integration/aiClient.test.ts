import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AiClientError,
  buildChatEndpoint,
  chatCompletion,
  DEFAULT_MAX_TOKENS,
  validateChatConfig,
  type ChatConfig,
  type ChatMessage
} from '../../electron/ai/client';
import { runExplain } from '../../electron/ai/explain';
import type { AiExplainRequest } from '../../electron/shared/domain';

interface RecordedRequest {
  method: string;
  url: string;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

interface MockServer {
  baseUrl: string;
  requests: RecordedRequest[];
  close: () => Promise<void>;
}

const closers: Array<() => Promise<void>> = [];

afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

async function startMock(
  handler: (req: RecordedRequest, res: ServerResponse, raw: IncomingMessage) => void
): Promise<MockServer> {
  const requests: RecordedRequest[] = [];
  const server = createServer((rawReq, res) => {
    let body = '';
    rawReq.setEncoding('utf8');
    rawReq.on('data', (chunk: string) => {
      body += chunk;
    });
    rawReq.on('end', () => {
      const recorded: RecordedRequest = {
        method: rawReq.method ?? '',
        url: rawReq.url ?? '',
        headers: rawReq.headers,
        body
      };
      requests.push(recorded);
      handler(recorded, res, rawReq);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const close = (): Promise<void> =>
    new Promise<void>((resolve) => {
      server.closeAllConnections?.();
      server.close(() => resolve());
    });
  closers.push(close);
  return { baseUrl: `http://127.0.0.1:${port}/v1`, requests, close };
}

function jsonResponse(res: ServerResponse, status: number, payload: unknown): void {
  const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(body);
}

const MESSAGES: ChatMessage[] = [
  { role: 'system', content: 'Ты наставник.' },
  { role: 'user', content: 'Привет' }
];

function cloudConfig(overrides: Partial<ChatConfig> = {}): ChatConfig {
  return {
    provider: 'cloud',
    baseUrl: 'http://127.0.0.1:1/v1',
    model: 'mock-model',
    timeoutMs: 3000,
    apiKey: 'sk-test-key',
    ...overrides
  };
}

describe('Конфигурация OpenAI-совместимого клиента', () => {
  it('buildChatEndpoint нормализует слэш и не дублирует /chat/completions', () => {
    expect(buildChatEndpoint('http://localhost:11434/v1/')).toBe('http://localhost:11434/v1/chat/completions');
    expect(buildChatEndpoint('  http://localhost:11434/v1  ')).toBe('http://localhost:11434/v1/chat/completions');
    expect(buildChatEndpoint('https://api.example.com/v1/chat/completions')).toBe(
      'https://api.example.com/v1/chat/completions'
    );
  });

  it('validateChatConfig даёт понятные ошибки для пустого/некорректного URL, модели и отсутствующего ключа', () => {
    expect(validateChatConfig(cloudConfig())).toBeNull();
    expect(validateChatConfig({ ...cloudConfig(), provider: 'ollama', apiKey: null })).toBeNull();

    const noUrl = validateChatConfig(cloudConfig({ baseUrl: '   ' }));
    expect(noUrl?.code).toBe('config');
    expect(noUrl?.message).toContain('Base URL');

    const badUrl = validateChatConfig(cloudConfig({ baseUrl: 'not a url' }));
    expect(badUrl?.code).toBe('config');

    const badProtocol = validateChatConfig(cloudConfig({ baseUrl: 'ftp://host/v1' }));
    expect(badProtocol?.code).toBe('config');
    expect(badProtocol?.message).toContain('http://');

    const noModel = validateChatConfig(cloudConfig({ model: '  ' }));
    expect(noModel?.code).toBe('config');
    expect(noModel?.message).toContain('модели');

    const noKey = validateChatConfig(cloudConfig({ apiKey: null }));
    expect(noKey?.code).toBe('config');
    expect(noKey?.message).toContain('API-ключ');
  });
});

describe('chatCompletion на локальном mock-HTTP-сервере', () => {
  it('отправляет POST /chat/completions с моделью, сообщениями и Bearer-ключом и возвращает текст', async () => {
    const mock = await startMock((_req, res) => {
      jsonResponse(res, 200, { choices: [{ message: { role: 'assistant', content: '  Готово  ' } }] });
    });
    const text = await chatCompletion(cloudConfig({ baseUrl: mock.baseUrl }), MESSAGES);
    expect(text).toBe('Готово');
    expect(mock.requests).toHaveLength(1);
    const req = mock.requests[0];
    expect(req.method).toBe('POST');
    expect(req.url).toBe('/v1/chat/completions');
    expect(req.headers.authorization).toBe('Bearer sk-test-key');
    const body = JSON.parse(req.body) as {
      model: string;
      messages: ChatMessage[];
      stream: boolean;
      max_tokens: number;
    };
    expect(body.model).toBe('mock-model');
    expect(body.messages).toEqual(MESSAGES);
    expect(body.stream).toBe(false);
    expect(body.max_tokens).toBe(DEFAULT_MAX_TOKENS);
  });

  it('max_tokens в теле запроса: дефолт 1024 и переопределение через maxTokens', async () => {
    const mock = await startMock((_req, res) => {
      jsonResponse(res, 200, { choices: [{ message: { content: 'ок' } }] });
    });
    await chatCompletion(cloudConfig({ baseUrl: mock.baseUrl }), MESSAGES);
    expect(DEFAULT_MAX_TOKENS).toBe(1024);
    expect(JSON.parse(mock.requests[0].body).max_tokens).toBe(1024);

    await chatCompletion(cloudConfig({ baseUrl: mock.baseUrl }), MESSAGES, { maxTokens: 256 });
    expect(JSON.parse(mock.requests[1].body).max_tokens).toBe(256);
  });

  it('для Ollama без ключа не шлёт Authorization и принимает ответ без content-обёртки', async () => {
    const mock = await startMock((_req, res) => {
      jsonResponse(res, 200, { choices: [{ text: 'ответ из text' }] });
    });
    const text = await chatCompletion(
      { provider: 'ollama', baseUrl: mock.baseUrl, model: 'qwen2.5-coder:7b', timeoutMs: 3000, apiKey: null },
      MESSAGES
    );
    expect(text).toBe('ответ из text');
    expect(mock.requests[0].headers.authorization).toBeUndefined();
  });

  it('401 — неверный API-ключ: понятная ошибка auth', async () => {
    const mock = await startMock((_req, res) => {
      jsonResponse(res, 401, { error: { message: 'invalid api key' } });
    });
    await expect(chatCompletion(cloudConfig({ baseUrl: mock.baseUrl }), MESSAGES)).rejects.toMatchObject({
      name: 'AiClientError',
      code: 'auth'
    });
    try {
      await chatCompletion(cloudConfig({ baseUrl: mock.baseUrl }), MESSAGES);
    } catch (error) {
      expect(error).toBeInstanceOf(AiClientError);
      expect((error as AiClientError).message).toContain('отклонил API-ключ');
      expect((error as AiClientError).message).toContain('401');
    }
  });

  it('404 — модель или адрес не найдены: ошибка not-found с именем модели', async () => {
    const mock = await startMock((_req, res) => {
      jsonResponse(res, 404, { error: 'model not found' });
    });
    await expect(chatCompletion(cloudConfig({ baseUrl: mock.baseUrl }), MESSAGES)).rejects.toMatchObject({
      code: 'not-found'
    });
    try {
      await chatCompletion(cloudConfig({ baseUrl: mock.baseUrl, model: 'no-such-model' }), MESSAGES);
    } catch (error) {
      expect((error as AiClientError).message).toContain('no-such-model');
      expect((error as AiClientError).message).toContain('404');
    }
  });

  it('500 — ошибка сервера: ошибка http с кодом и фрагментом ответа', async () => {
    const mock = await startMock((_req, res) => {
      jsonResponse(res, 500, 'internal boom');
    });
    await expect(chatCompletion(cloudConfig({ baseUrl: mock.baseUrl }), MESSAGES)).rejects.toMatchObject({
      code: 'http'
    });
    try {
      await chatCompletion(cloudConfig({ baseUrl: mock.baseUrl }), MESSAGES);
    } catch (error) {
      expect((error as AiClientError).message).toContain('HTTP 500');
      expect((error as AiClientError).message).toContain('internal boom');
    }
  });

  it('некорректный JSON и пустой ответ дают ошибки parse и empty', async () => {
    const badJson = await startMock((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('это не json');
    });
    await expect(chatCompletion(cloudConfig({ baseUrl: badJson.baseUrl }), MESSAGES)).rejects.toMatchObject({
      code: 'parse'
    });

    const empty = await startMock((_req, res) => {
      jsonResponse(res, 200, { choices: [{ message: { content: '   ' } }] });
    });
    await expect(chatCompletion(cloudConfig({ baseUrl: empty.baseUrl }), MESSAGES)).rejects.toMatchObject({
      code: 'empty'
    });

    const noChoices = await startMock((_req, res) => {
      jsonResponse(res, 200, { choices: [] });
    });
    await expect(chatCompletion(cloudConfig({ baseUrl: noChoices.baseUrl }), MESSAGES)).rejects.toMatchObject({
      code: 'parse'
    });
  });

  it('недоступная локальная Ollama: ошибка network с подсказкой про ollama serve', async () => {
    const mock = await startMock((_req, res) => jsonResponse(res, 200, {}));
    const baseUrl = mock.baseUrl;
    await mock.close();

    await expect(
      chatCompletion({ provider: 'ollama', baseUrl, model: 'qwen2.5-coder:7b', timeoutMs: 2000, apiKey: null }, MESSAGES)
    ).rejects.toMatchObject({ code: 'network' });
    try {
      await chatCompletion({ provider: 'ollama', baseUrl, model: 'qwen2.5-coder:7b', timeoutMs: 2000, apiKey: null }, MESSAGES);
    } catch (error) {
      const message = (error as AiClientError).message;
      expect(message).toContain('Ollama');
      expect(message).toContain('ollama serve');
      expect(message).toContain('qwen2.5-coder:7b');
    }

    try {
      await chatCompletion(cloudConfig({ baseUrl }), MESSAGES);
    } catch (error) {
      expect((error as AiClientError).code).toBe('network');
      expect((error as AiClientError).message).toContain('Нет соединения');
      expect((error as AiClientError).message).toContain('Base URL');
    }
  });

  it('таймаут ожидания ответа даёт ошибку timeout и не зависает', async () => {
    const mock = await startMock(() => {
      /* сервер намеренно не отвечает */
    });
    const started = Date.now();
    await expect(
      chatCompletion(cloudConfig({ baseUrl: mock.baseUrl, timeoutMs: 500 }), MESSAGES)
    ).rejects.toMatchObject({ code: 'timeout' });
    const elapsed = Date.now() - started;
    expect(elapsed).toBeLessThan(5000);
    expect(elapsed).toBeGreaterThanOrEqual(400);

    try {
      await chatCompletion(cloudConfig({ baseUrl: mock.baseUrl, timeoutMs: 500 }), MESSAGES);
    } catch (error) {
      expect((error as AiClientError).message).toContain('не ответил');
    }
  }, 15000);
});

describe('LM Studio (локальный OpenAI-совместимый сервер) на mock-HTTP', () => {
  function lmstudioConfig(baseUrl: string, overrides: Partial<ChatConfig> = {}): ChatConfig {
    return {
      provider: 'lmstudio',
      baseUrl,
      model: 'qwen2.5-coder-7b-instruct',
      timeoutMs: 3000,
      apiKey: null,
      ...overrides
    };
  }

  it('без API-ключа: адрес без /v1 нормализуется, Authorization не отправляется', async () => {
    const mock = await startMock((_req, res) => {
      jsonResponse(res, 200, { choices: [{ message: { role: 'assistant', content: 'Ответ LM Studio' } }] });
    });
    // Пользователь ввёл http://127.0.0.1:PORT без /v1 — клиент обязан нормализовать путь.
    const rootWithoutV1 = mock.baseUrl.replace(/\/v1$/, '');
    const text = await chatCompletion(lmstudioConfig(rootWithoutV1), MESSAGES);
    expect(text).toBe('Ответ LM Studio');
    expect(mock.requests).toHaveLength(1);
    const req = mock.requests[0];
    expect(req.url).toBe('/v1/chat/completions');
    expect(req.headers.authorization).toBeUndefined();
    const body = JSON.parse(req.body) as { model: string };
    expect(body.model).toBe('qwen2.5-coder-7b-instruct');
  });

  it('с API-ключом: ключ передаётся как Bearer, путь также нормализуется', async () => {
    const mock = await startMock((_req, res) => {
      jsonResponse(res, 200, { choices: [{ message: { role: 'assistant', content: 'ok' } }] });
    });
    const text = await chatCompletion(
      lmstudioConfig(mock.baseUrl.replace(/\/v1$/, ''), { apiKey: 'lm-sk-key' }),
      MESSAGES
    );
    expect(text).toBe('ok');
    expect(mock.requests[0].url).toBe('/v1/chat/completions');
    expect(mock.requests[0].headers.authorization).toBe('Bearer lm-sk-key');
  });

  it('ECONNREFUSED: понятное сообщение про LM Studio и Model Server, без советов про ollama serve', async () => {
    const mock = await startMock((_req, res) => jsonResponse(res, 200, {}));
    const baseUrl = mock.baseUrl.replace(/\/v1$/, '');
    await mock.close();

    await expect(chatCompletion(lmstudioConfig(baseUrl), MESSAGES)).rejects.toMatchObject({
      name: 'AiClientError',
      code: 'network'
    });
    try {
      await chatCompletion(lmstudioConfig(baseUrl), MESSAGES);
    } catch (error) {
      expect(error).toBeInstanceOf(AiClientError);
      const message = (error as AiClientError).message;
      expect(message).toContain('LM Studio');
      expect(message).toContain('Model Server');
      expect(message).toContain('qwen2.5-coder-7b-instruct');
      expect(message).toContain('ECONNREFUSED');
      expect(message).not.toContain('ollama serve');
      expect(message).not.toContain('Ollama');
    }
  });

  it('LM Studio: 404 (модель не загружена / неверный путь) даёт понятную ошибку not-found', async () => {
    const mock = await startMock((_req, res) => {
      jsonResponse(res, 404, { error: 'model not found' });
    });
    await expect(
      chatCompletion(lmstudioConfig(mock.baseUrl, { model: 'qwen2.5-coder-7b-instruct' }), MESSAGES)
    ).rejects.toMatchObject({ code: 'not-found' });
  });

  it('runExplain работает с LM Studio без ключа (теоретический вопрос)', async () => {
    const mock = await startMock((_req, res) => {
      jsonResponse(res, 200, {
        choices: [{ message: { content: 'Указатель хранит адрес объекта в памяти.' } }]
      });
    });
    const response = await runExplain(
      { context: 'theory', lessonTitle: 'Память', selectedText: 'указатель' },
      lmstudioConfig(mock.baseUrl)
    );
    expect(response.ok).toBe(true);
    expect(response.text).toContain('Указатель');
    expect(mock.requests[0].headers.authorization).toBeUndefined();
  });
});

describe('runExplain: оркестрация, правило Сократа и ошибки', () => {
  const practicalRequest: AiExplainRequest = {
    context: 'error',
    lessonTitle: 'Ввод и вывод',
    taskTitle: 'Эхо-программа',
    taskKind: 'code',
    compilerErrors: [{ message: "'cin' was not declared in this scope", file: 'main.cpp', line: 4 }],
    code: 'int main() { cin >> x; }'
  };

  it('практический запрос: промпт содержит правило Сократа, а готовый код вырезается из ответа', async () => {
    const mock = await startMock((_req, res) => {
      jsonResponse(res, 200, {
        choices: [
          {
            message: {
              content:
                'Ошибка в том, что поток ввода не объявлен в этой области видимости.\n```cpp\nint main() {\n    std::cin >> x;\n    return 0;\n}\n```\nНаводящий вопрос: какой заголовок подключает std::cin?'
            }
          }
        ]
      });
    });
    const response = await runExplain(practicalRequest, cloudConfig({ baseUrl: mock.baseUrl }));
    expect(response.ok).toBe(true);
    expect(response.socratic).toBe(true);
    expect(response.error).toBeUndefined();
    expect(response.text).toBeDefined();
    expect(response.text).not.toContain('```');
    expect(response.text).not.toContain('return 0');
    expect(response.text).toContain('поток ввода не объявлен');
    expect(response.text).toContain('Наводящий вопрос');
    expect(response.cardTerm?.startsWith('Ошибка компиляции')).toBe(true);

    const body = JSON.parse(mock.requests[0].body) as { messages: ChatMessage[] };
    expect(body.messages[0].role).toBe('system');
    expect(body.messages[0].content).toContain('ЗАПРЕЩЕНО');
    expect(body.messages[1].content).toContain("'cin' was not declared in this scope");
    expect(body.messages[1].content).toContain('Эхо-программа');
  });

  it('теоретический запрос: правило Сократа не применяется, примеры кода сохраняются', async () => {
    const mock = await startMock((_req, res) => {
      jsonResponse(res, 200, {
        choices: [
          {
            message: {
              content: 'Ссылка — псевдоним переменной. Например:\n```cpp\nint& r = x;\n```\nТак r и x обозначают один объект.'
            }
          }
        ]
      });
    });
    const response = await runExplain(
      { context: 'theory', lessonTitle: 'Ссылки', selectedText: 'ссылка' },
      cloudConfig({ baseUrl: mock.baseUrl })
    );
    expect(response.ok).toBe(true);
    expect(response.socratic).toBe(false);
    expect(response.text).toContain('```cpp');
    expect(response.text).toContain('int& r = x;');
    expect(response.cardTerm).toBe('ссылка');
    const body = JSON.parse(mock.requests[0].body) as { messages: ChatMessage[] };
    expect(body.messages[0].content).not.toContain('ЗАПРЕЩЕНО');
  });

  it('ошибка сервера возвращается как ok=false с понятным текстом и кодом', async () => {
    const mock = await startMock((_req, res) => jsonResponse(res, 401, { error: 'bad key' }));
    const response = await runExplain(practicalRequest, cloudConfig({ baseUrl: mock.baseUrl }));
    expect(response.ok).toBe(false);
    expect(response.errorCode).toBe('auth');
    expect(response.error).toContain('отклонил API-ключ');
    expect(response.text).toBeUndefined();
  });

  it('без API-ключа облачный провайдер не делает сетевых запросов и объясняет причину', async () => {
    const mock = await startMock((_req, res) => jsonResponse(res, 200, {}));
    const response = await runExplain(practicalRequest, cloudConfig({ baseUrl: mock.baseUrl, apiKey: null }));
    expect(response.ok).toBe(false);
    expect(response.errorCode).toBe('config');
    expect(response.error).toContain('API-ключ');
    expect(mock.requests).toHaveLength(0);
  });
});
