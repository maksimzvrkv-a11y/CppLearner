import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const projectRoot = resolve(__dirname, '..', '..');
const artifactsDir = join(projectRoot, 'tests', 'e2e', 'artifacts');

const ECHO_SOLUTION = `#include <iostream>

int main()
{
    int value { 0 };
    std::cin >> value;
    std::cout << value << '\\n';
    return 0;
}
`;

const INFINITE_LOOP = `#include <iostream>

int main()
{
    while (true)
    {
    }
    return 0;
}
`;

const FINANCE_CPP_SOLUTION = `#include "finance.hpp"

int taxDue(int income)
{
    return income * 13 / 100;
}
`;

// Программа без ввода: удобна для пошаговой отладки с точными значениями переменных.
const DEBUG_PROGRAM = `#include <iostream>

int add(int a, int b)
{
    int sum { a + b };
    return sum;
}

int main()
{
    int x { 2 };
    int y { 3 };
    int result { add(x, y) };
    std::cout << result << '\\n';
    return 0;
}
`;

interface MockAiRequest {
  method: string;
  url: string;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

interface MockAiServer {
  baseUrl: string;
  requests: MockAiRequest[];
  close: () => Promise<void>;
}

/** Локальный OpenAI-совместимый mock-сервер для E2E: реальный HTTP, без внешней сети. */
async function startMockAiServer(answer: string): Promise<MockAiServer> {
  const requests: MockAiRequest[] = [];
  const server = createServer((req, res) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (chunk: string) => {
      body += chunk;
    });
    req.on('end', () => {
      requests.push({ method: req.method ?? '', url: req.url ?? '', headers: req.headers, body });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: answer } }] }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  let closed = false;
  return {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        if (closed) {
          resolve();
          return;
        }
        closed = true;
        server.closeAllConnections?.();
        server.close(() => resolve());
      })
  };
}

async function launchApp(
  userDataDir: string,
  extraEnv: Record<string, string> = {}
): Promise<{ app: ElectronApplication; page: Page }> {
  const app = await electron.launch({
    args: ['.'],
    cwd: projectRoot,
    env: {
      ...process.env,
      CPPLEARNER_USER_DATA: userDataDir,
      ELECTRON_DISABLE_SECURITY_WARNINGS: 'true',
      ...extraEnv
    }
  });
  // Окон может быть два: главное и прозрачный оверлей компаньона (?overlay=1).
  // firstWindow() не гарантирует порядок, поэтому ищем именно окно с app-shell.
  const deadline = Date.now() + 45000;
  let page: Page | null = null;
  while (Date.now() < deadline && !page) {
    for (const candidate of app.windows()) {
      try {
        if (candidate.isClosed()) continue;
        const url = candidate.url();
        if (url.includes('overlay=1')) continue;
        await candidate.waitForLoadState('domcontentloaded').catch(() => undefined);
        const found = await candidate
          .waitForSelector('[data-testid="app-shell"]', { timeout: 1500 })
          .then(() => true)
          .catch(() => false);
        if (found) {
          page = candidate;
          break;
        }
      } catch {
        /* окно ещё открывается или уже закрылось — пробуем дальше */
      }
    }
    if (!page) await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (!page) {
    const fallback = await app.firstWindow();
    await fallback.waitForSelector('[data-testid="app-shell"]', { timeout: 10000 });
    return { app, page: fallback };
  }
  return { app, page };
}

async function shot(page: Page, name: string): Promise<void> {
  // Небольшая пауза, чтобы кадр попал после завершения анимаций перехода/темы.
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(artifactsDir, name) });
}

async function setEditorCode(page: Page, code: string): Promise<void> {
  const lines = page.locator('.monaco-editor .view-lines');
  await lines.waitFor({ state: 'visible', timeout: 20000 });
  await lines.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.insertText(code);
}

/**
 * На Windows Electron может удерживать файлы userData ещё несколько мгновений после выхода
 * (особенно при двух окнах: main + overlay), поэтому удаляем временный каталог с ретраями.
 */
async function cleanupUserData(dir: string): Promise<void> {
  for (let attempt = 0; attempt < 15; attempt++) {
    try {
      rmSync(dir, { recursive: true, force: true });
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 150 + attempt * 80));
    }
  }
  console.warn('[e2e] Не удалось удалить временный каталог userData (заблокирован ОС):', dir);
}

test('сквозной сценарий: урок → теория → практика → запуск → тесты → квиз → перезапуск с сохранением прогресса', async () => {
  test.setTimeout(240_000);
  mkdirSync(artifactsDir, { recursive: true });
  const userData = mkdtempSync(join(tmpdir(), 'cpplearner e2e '));
  let app: ElectronApplication | null = null;
  try {
    let launched = await launchApp(userData);
    app = launched.app;
    let page = launched.page;

    // 1. Компилятор автоопределён
    await expect(page.getByTestId('toolchain-label')).toContainText(/gcc|clang/, { timeout: 30000 });
    await expect(page.getByTestId('toolchain-label')).not.toContainText('не найден');
    await shot(page, '01-main.png');

    // 2. Открываем урок 4: теория и блок первоисточников
    await page.getByTestId('lesson-link-m1-l04').click();
    await expect(page.getByTestId('theory-view')).toBeVisible();
    await expect(page.getByTestId('sources-card')).toBeVisible();
    expect(await page.getByTestId('source-link').count()).toBeGreaterThanOrEqual(3);
    await shot(page, '02-theory.png');

    // 3. Практика: задача t1, ввод кода в Monaco, запуск с stdin
    await page.getByTestId('tab-practice').click();
    await expect(page.getByTestId('practice-view')).toBeVisible();
    await page.getByTestId('task-chip-m1-l04-t1').click();
    await expect(page.locator('.monaco-editor')).toBeVisible({ timeout: 20000 });

    await setEditorCode(page, ECHO_SOLUTION);
    await page.getByTestId('stdin-input').fill('42');
    await page.getByTestId('run-button').click();
    await expect(page.locator('[data-testid="run-status"]')).toHaveAttribute('data-status', 'ok', { timeout: 30000 });
    await expect(page.getByTestId('stdout-output')).toContainText('42');
    await shot(page, '03-run.png');

    // 4. Автотесты: все тесты, включая скрытые, пройдены
    await page.getByTestId('test-button').click();
    await expect(page.locator('[data-testid="tests-view"]')).toHaveAttribute('data-all-passed', 'true', {
      timeout: 40000
    });
    await expect(page.getByTestId('tests-summary')).toContainText('Все тесты пройдены');
    await expect(page.getByTestId('task-status-m1-l04-t1')).toHaveAttribute('data-status', 'passed');
    await expect(page.getByTestId('test-result-hidden').first()).toHaveAttribute('data-passed', 'true');
    await shot(page, '04-tests.png');

    // 5. Теория: отметить прочитанной → автоматический переход к практике
    await page.getByTestId('tab-theory').click();
    await expect(page.getByTestId('theory-view')).toBeVisible();
    await page.getByTestId('mark-theory-read').click();
    await expect(page.getByTestId('practice-view')).toBeVisible({ timeout: 15000 });

    // 6. Квиз: верные ответы (q1 → 1 «>>», q2 → 0 «std::endl сбрасывает буфер»)
    await page.getByTestId('tab-theory').click();
    await expect(page.getByTestId('quiz')).toBeVisible();
    await page.getByTestId('quiz-option-q1-1').click();
    await page.getByTestId('quiz-option-q2-0').click();
    await page.getByTestId('quiz-submit').click();
    await expect(page.getByTestId('quiz').getByText('Квиз пройден!')).toBeVisible({ timeout: 10000 });
    await shot(page, '05-quiz.png');

    // 7. Настройки: компилятор определён, ручная проверка пути проходит, закрытие
    await page.getByTestId('open-settings').click();
    await expect(page.getByTestId('settings-modal')).toBeVisible();
    await expect(page.getByTestId('compiler-detected')).toBeVisible();
    await page.getByTestId('compiler-validate-button').click();
    await expect(page.getByTestId('compiler-validation')).toHaveAttribute('data-ok', 'true', { timeout: 15000 });
    await shot(page, '06-settings.png');
    await page.getByTestId('modal-close').click();
    await expect(page.getByTestId('settings-modal')).toBeHidden();

    // 8. Переключение темы
    await page.getByTestId('theme-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await shot(page, '07-light.png');
    await page.getByTestId('theme-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    await app.close();
    app = null;

    // 9. Проверяем файл состояния: прогресс, квиз, черновик кода
    const statePath = join(userData, 'state.json');
    expect(existsSync(statePath)).toBe(true);
    const state = JSON.parse(readFileSync(statePath, 'utf8')) as {
      progress: { lessons: Record<string, { theoryRead: boolean; quizPassed: boolean; tasks: Record<string, { status: string }> }> };
      drafts: Record<string, string>;
    };
    expect(state.progress.lessons['m1-l04'].theoryRead).toBe(true);
    expect(state.progress.lessons['m1-l04'].quizPassed).toBe(true);
    expect(state.progress.lessons['m1-l04'].tasks['m1-l04-t1'].status).toBe('passed');
    // Черновик многофайлового формата хранится под ключом taskId::имя-файла.
    expect(state.drafts['m1-l04-t1::main.cpp']).toContain('std::cin >> value');

    // 10. Перезапуск с тем же каталогом данных — прогресс и черновик сохранились
    launched = await launchApp(userData);
    app = launched.app;
    page = launched.page;
    await expect(page.getByTestId('current-lesson-title')).toContainText('Первая программа', { timeout: 15000 });
    await page.getByTestId('lesson-link-m1-l04').click();
    await expect(page.getByTestId('practice-view')).toBeVisible({ timeout: 15000 });
    // После перезапуска выбирается первая нерешённая задача (t2), а решённая t1 отмечена в списке задач.
    await expect(page.getByTestId('task-chip-m1-l04-t2')).toHaveAttribute('data-active', 'true');
    await expect(page.getByTestId('task-chip-m1-l04-t1')).toHaveAttribute('data-passed', 'true');
    await page.getByTestId('task-chip-m1-l04-t1').click();
    await expect(page.getByTestId('task-status-m1-l04-t1')).toHaveAttribute('data-status', 'passed');
    await expect(page.locator('.monaco-editor .view-lines')).toContainText('std::cin >> value', {
      timeout: 15000
    });
    await page.getByTestId('tab-theory').click();
    await expect(page.getByTestId('quiz-passed')).toBeVisible();
    await shot(page, '08-restart.png');
    await app.close();
    app = null;
  } finally {
    if (app) await app.close().catch(() => undefined);
    await cleanupUserData(userData);
  }
});

test('многофайловый проект: дерево файлов, сборка и тесты; Code Reading (вывод и UB)', async () => {
  test.setTimeout(240_000);
  mkdirSync(artifactsDir, { recursive: true });
  const userData = mkdtempSync(join(tmpdir(), 'cpplearner e2e multi '));
  let app: ElectronApplication | null = null;
  try {
    const launched = await launchApp(userData);
    app = launched.app;
    const page = launched.page;
    await expect(page.getByTestId('toolchain-label')).toContainText(/gcc|clang/, { timeout: 30000 });

    // 1. Урок 20, итоговый проект: задача t1 состоит из трёх файлов.
    await page.getByTestId('lesson-link-m1-l20').click();
    await page.getByTestId('tab-practice').click();
    await expect(page.getByTestId('practice-view')).toBeVisible({ timeout: 15000 });
    await page.getByTestId('task-chip-m1-l20-t1').click();
    await expect(page.getByTestId('file-tree')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('file-tab-finance.hpp')).toBeVisible();
    await expect(page.getByTestId('file-tab-finance.cpp')).toBeVisible();
    await expect(page.getByTestId('file-tab-main.cpp')).toBeVisible();

    // 2. Заголовок finance.hpp выдан готовым целиком.
    await page.getByTestId('file-tab-finance.hpp').click();
    await expect(page.getByTestId('editor-filename')).toHaveText('finance.hpp');
    await expect(page.locator('.monaco-editor .view-lines')).toContainText('int taxDue(int income);', {
      timeout: 15000
    });

    // 3. Реализуем функцию в finance.cpp и проверяем сборку всех файлов проекта.
    await page.getByTestId('file-tab-finance.cpp').click();
    await expect(page.getByTestId('editor-filename')).toHaveText('finance.cpp');
    await setEditorCode(page, FINANCE_CPP_SOLUTION);
    await shot(page, '10-multifile.png');

    await page.getByTestId('test-button').click();
    await expect(page.locator('[data-testid="tests-view"]')).toHaveAttribute('data-all-passed', 'true', {
      timeout: 60000
    });
    await expect(page.getByTestId('task-status-m1-l20-t1')).toHaveAttribute('data-status', 'passed');
    await expect(page.getByTestId('task-chip-m1-l20-t1')).toHaveAttribute('data-passed', 'true');
    await shot(page, '11-multifile-tests.png');

    // 4. Code Reading «Что выведет код?» (урок 12, задача r1): сначала неверный ответ, затем верный.
    await page.getByTestId('lesson-link-m1-l12').click();
    await page.getByTestId('tab-practice').click();
    await expect(page.getByTestId('practice-view')).toBeVisible({ timeout: 15000 });
    await page.getByTestId('task-chip-m1-l12-r1').click();
    await expect(page.getByTestId('code-reading-view')).toBeVisible({ timeout: 15000 });
    await page.getByTestId('reading-answer-input').fill('12');
    await page.getByTestId('reading-check').click();
    await expect(page.getByTestId('reading-result')).toHaveAttribute('data-correct', 'false', { timeout: 15000 });
    await page.getByTestId('reading-answer-input').fill('13');
    await page.getByTestId('reading-check').click();
    await expect(page.getByTestId('reading-result')).toHaveAttribute('data-correct', 'true', { timeout: 15000 });
    await expect(page.getByTestId('task-status-m1-l12-r1')).toHaveAttribute('data-status', 'passed');
    await shot(page, '12-code-reading.png');

    // 5. Code Reading «Найди UB» (урок 14, задача r1): выбор варианта.
    await page.getByTestId('lesson-link-m1-l14').click();
    await page.getByTestId('tab-practice').click();
    await expect(page.getByTestId('practice-view')).toBeVisible({ timeout: 15000 });
    await page.getByTestId('task-chip-m1-l14-r1').click();
    await expect(page.getByTestId('code-reading-view')).toBeVisible({ timeout: 15000 });
    await page.getByTestId('reading-option-0').click();
    await page.getByTestId('reading-check').click();
    await expect(page.getByTestId('reading-result')).toHaveAttribute('data-correct', 'true', { timeout: 15000 });
    await expect(page.getByTestId('task-status-m1-l14-r1')).toHaveAttribute('data-status', 'passed');

    await app.close();
    app = null;
  } finally {
    if (app) await app.close().catch(() => undefined);
    await cleanupUserData(userData);
  }
});

test('пошаговый отладчик: точка останова, стек, переменные, watch, шаги и выход', async () => {
  test.setTimeout(240_000);
  mkdirSync(artifactsDir, { recursive: true });
  const userData = mkdtempSync(join(tmpdir(), 'cpplearner e2e debug '));
  let app: ElectronApplication | null = null;
  try {
    const launched = await launchApp(userData);
    app = launched.app;
    const page = launched.page;
    await expect(page.getByTestId('toolchain-label')).toContainText(/gcc|clang/, { timeout: 30000 });

    // 1. Урок 13 (отладка), задача t1: заменяем код на программу без ввода.
    await page.getByTestId('lesson-link-m1-l13').click();
    await page.getByTestId('tab-practice').click();
    await expect(page.getByTestId('practice-view')).toBeVisible({ timeout: 15000 });
    await page.getByTestId('task-chip-m1-l13-t1').click();
    await expect(page.locator('.monaco-editor .view-lines')).toBeVisible({ timeout: 20000 });
    await setEditorCode(page, DEBUG_PROGRAM);

    // 2. Ставим точку останова на строке 5 (int sum { a + b };) через Ctrl+G и F9.
    await page.locator('.monaco-editor .view-lines').click();
    await page.keyboard.press('Control+G');
    await page.keyboard.type('5');
    await page.keyboard.press('Enter');
    await page.keyboard.press('F9');
    await expect(page.locator('.monaco-editor .bp-glyph')).toHaveCount(1, { timeout: 10000 });

    // 3. Запускаем отладку: программа останавливается на точке останова в add.
    await page.getByTestId('debug-button').click();
    await expect(page.getByTestId('debug-status')).toHaveAttribute('data-status', 'paused', { timeout: 60000 });
    await expect(page.getByTestId('debug-status')).toHaveAttribute('data-reason', 'breakpoint-hit');
    await expect(page.getByTestId('debug-frame-0')).toContainText('add');
    await expect(page.getByTestId('debug-frame-1')).toContainText('main');
    await expect(page.getByTestId('debug-var-a')).toHaveAttribute('data-value', '2');
    await expect(page.getByTestId('debug-var-b')).toHaveAttribute('data-value', '3');
    await expect(page.getByTestId('debug-status')).toContainText('main.cpp:5');
    await shot(page, '13-debug-breakpoint.png');

    // 4. Watch-выражение вычисляется в контексте выбранного кадра.
    await page.getByTestId('debug-watch-input').fill('a + b');
    await page.getByTestId('debug-watch-add').click();
    await expect(
      page.getByTestId('debug-view').locator('li', { hasText: 'a + b' }).first()
    ).toContainText('5', { timeout: 15000 });

    // 5. Переключаемся на кадр main — видны его локальные переменные.
    await page.getByTestId('debug-frame-1').click();
    await expect(page.getByTestId('debug-frame-1')).toHaveAttribute('data-active', 'true');
    await expect(page.getByTestId('debug-var-x')).toHaveAttribute('data-value', '2');
    await expect(page.getByTestId('debug-var-y')).toHaveAttribute('data-value', '3');

    // 6. Возвращаемся в add и делаем шаг через строку: sum становится 5.
    await page.getByTestId('debug-frame-0').click();
    await expect(page.getByTestId('debug-frame-0')).toHaveAttribute('data-active', 'true');
    await page.getByTestId('debug-next').click();
    await expect(page.getByTestId('debug-status')).toHaveAttribute('data-status', 'paused', { timeout: 30000 });
    await expect(page.getByTestId('debug-status')).toContainText('main.cpp:6');
    await expect(page.getByTestId('debug-var-sum')).toHaveAttribute('data-value', '5');
    await shot(page, '14-debug-step.png');

    // 7. Шаг наружу возвращает в main, продолжение доводит программу до выхода.
    await page.getByTestId('debug-finish').click();
    await expect(page.getByTestId('debug-status')).toHaveAttribute('data-status', 'paused', { timeout: 30000 });
    await expect(page.getByTestId('debug-frame-0')).toContainText('main');
    await page.getByTestId('debug-continue').click();
    await expect(page.getByTestId('debug-status')).toHaveAttribute('data-status', 'exited', { timeout: 30000 });
    await expect(page.getByTestId('debug-output')).toContainText('5');
    await shot(page, '15-debug-exited.png');

    // 8. Стоп завершает сессию: возвращается стартовый экран отладчика.
    await page.getByTestId('debug-stop').click();
    await expect(page.getByTestId('debug-start-hint')).toBeVisible({ timeout: 15000 });

    await app.close();
    app = null;
  } finally {
    if (app) await app.close().catch(() => undefined);
    await cleanupUserData(userData);
  }
});

test('бесконечный цикл останавливается по таймауту, приложение остаётся отзывчивым', async () => {
  test.setTimeout(120_000);
  mkdirSync(artifactsDir, { recursive: true });
  const userData = mkdtempSync(join(tmpdir(), 'cpplearner e2e timeout '));
  let app: ElectronApplication | null = null;
  try {
    const launched = await launchApp(userData);
    app = launched.app;
    const page = launched.page;
    await expect(page.getByTestId('toolchain-label')).toContainText(/gcc|clang/, { timeout: 30000 });

    await page.getByTestId('lesson-link-m1-l04').click();
    await page.getByTestId('tab-practice').click();
    await expect(page.locator('.monaco-editor')).toBeVisible({ timeout: 20000 });
    await setEditorCode(page, INFINITE_LOOP);

    const startedAt = Date.now();
    await page.getByTestId('run-button').click();
    await expect(page.locator('[data-testid="run-status"]')).toHaveAttribute('data-status', 'timeout', {
      timeout: 45000
    });
    const elapsed = Date.now() - startedAt;
    expect(elapsed).toBeGreaterThan(3000);
    expect(elapsed).toBeLessThan(40000);

    await expect(page.getByTestId('console-body')).toContainText('принудительно остановлена');
    await expect(page.getByTestId('run-button')).toBeEnabled({ timeout: 15000 });
    await shot(page, '09-timeout.png');

    // Приложение отзывчиво: вкладки переключаются, «зависших» процессов нет
    await page.getByTestId('tab-theory').click();
    await expect(page.getByTestId('theory-view')).toBeVisible();
    await page.getByTestId('tab-practice').click();
    await expect(page.getByTestId('practice-view')).toBeVisible();

    await app.close();
    app = null;
  } finally {
    if (app) await app.close().catch(() => undefined);
    await cleanupUserData(userData);
  }
});

test('ИИ-компаньон с mock-сервером: оверлей и виджет, «Объясни» по Сократу, SRS-колода и мини-квиз', async () => {
  test.setTimeout(300_000);
  mkdirSync(artifactsDir, { recursive: true });
  const userData = mkdtempSync(join(tmpdir(), 'cpplearner e2e companion '));
  const mock = await startMockAiServer(
    'Переменная не объявлена до использования.\n```cpp\nint main() {\n    std::cout << value;\n    return 0;\n}\n```\nНаводящий вопрос: где нужно объявить переменную?'
  );
  let app: ElectronApplication | null = null;
  try {
    const launched = await launchApp(userData);
    app = launched.app;
    const page = launched.page;
    await expect(page.getByTestId('toolchain-label')).toContainText(/gcc|clang/, { timeout: 30000 });

    // 1. Авто-режим на Windows: создаётся отдельное прозрачное окно-оверлей компаньона.
    await expect.poll(() => app?.windows().length ?? 0, { timeout: 20000 }).toBeGreaterThanOrEqual(2);
    const overlay = app.windows().find((win) => win.url().includes('overlay=1'));
    expect(overlay).toBeDefined();
    if (!overlay) return;
    await overlay.waitForSelector('[data-testid="companion-root"][data-mode="overlay"]', { timeout: 25000 });
    // Минимализм: виден только персонаж, меню по умолчанию свёрнуто, верхней ручки нет.
    await expect(overlay.getByTestId('companion-avatar')).toBeVisible();
    await expect(overlay.getByTestId('companion-root')).toHaveAttribute('data-menu-open', 'false');
    await expect(overlay.getByTestId('companion-drag-handle')).toHaveCount(0);
    // ПКМ по аватару открывает контекстное меню с управлением.
    await overlay.getByTestId('companion-avatar').click({ button: 'right' });
    await expect(overlay.getByTestId('companion-root')).toHaveAttribute('data-menu-open', 'true', { timeout: 10000 });
    await expect(overlay.getByTestId('companion-menu')).toBeVisible();
    await expect(overlay.getByTestId('companion-btn-pin')).toBeVisible();
    // Повторный ПКМ закрывает меню обратно до одного персонажа.
    await overlay.getByTestId('companion-avatar').click({ button: 'right' });
    await expect(overlay.getByTestId('companion-root')).toHaveAttribute('data-menu-open', 'false', { timeout: 10000 });
    try {
      await shot(overlay, '20-companion-overlay.png');
    } catch {
      /* скриншот прозрачного окна — необязательный артефакт */
    }

    // 2. Настройки: встроенный виджет (fallback/ручной режим), облачный ИИ и ключ через safeStorage.
    await page.getByTestId('open-settings').click();
    await expect(page.getByTestId('settings-modal')).toBeVisible({ timeout: 15000 });
    await page.getByTestId('companion-mode').selectOption('widget');
    await expect.poll(() => app?.windows().length ?? 0, { timeout: 15000 }).toBe(1);
    await expect(page.getByTestId('companion-root')).toHaveAttribute('data-mode', 'widget', { timeout: 15000 });
    await expect(page.getByTestId('companion-resolved-mode')).toHaveAttribute('data-mode', 'widget');

    // LM Studio — третий вариант провайдера: дефолтные Base URL/модель и подсказка про Model Server.
    await page.getByTestId('ai-provider').selectOption('lmstudio');
    await expect(page.getByTestId('ai-base-url')).toHaveValue('http://127.0.0.1:1234/v1');
    await expect(page.getByTestId('ai-model')).toHaveValue('qwen2.5-coder-7b-instruct');
    await expect(page.getByTestId('ai-provider-hint')).toContainText('Model Server');

    await page.getByTestId('ai-provider').selectOption('cloud');
    await page.getByTestId('ai-base-url').fill(mock.baseUrl);
    await page.getByTestId('ai-model').fill('mock-model');
    await page.getByTestId('ai-api-key').fill('sk-test-secret-123');
    await page.getByTestId('ai-save').click();
    await expect(page.getByTestId('ai-status-message')).toHaveAttribute('data-ok', 'true', { timeout: 15000 });
    await expect(page.getByTestId('ai-key-status')).toHaveAttribute('data-has-key', 'true');
    await page.getByTestId('ai-test-connection').click();
    await expect(page.getByTestId('ai-test-result')).toHaveAttribute('data-ok', 'true', { timeout: 15000 });
    expect(mock.requests.length).toBeGreaterThanOrEqual(1);
    expect(mock.requests[0].headers.authorization).toBe('Bearer sk-test-secret-123');

    // 2b. Своя картинка: загрузка PNG и пикселизация на Canvas (24×24, image-rendering: pixelated).
    const pngPath = join(userData, 'pixel.png');
    writeFileSync(
      pngPath,
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        'base64'
      )
    );
    await page.getByTestId('companion-custom-image').setInputFiles(pngPath);
    await expect(page.getByTestId('companion-custom-preview')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('companion-preset')).toHaveValue('custom');
    await page.getByTestId('companion-custom-remove').click();
    await expect(page.getByTestId('companion-preset')).toHaveValue('cat');
    await shot(page, '21-settings-ai.png');
    await page.getByTestId('modal-close').click();
    await expect(page.getByTestId('settings-modal')).toBeHidden();

    // 3. Контекстное «Объясни»: ошибка компиляции → правило Сократа, без готового кода.
    await page.getByTestId('lesson-link-m1-l04').click();
    await page.getByTestId('tab-practice').click();
    await expect(page.getByTestId('practice-view')).toBeVisible({ timeout: 15000 });
    await page.getByTestId('task-chip-m1-l04-t1').click();
    await expect(page.locator('.monaco-editor .view-lines')).toBeVisible({ timeout: 20000 });
    await setEditorCode(page, '#include <iostream>\n\nint main()\n{\n    std::cout << value;\n    return 0;\n}\n');
    await page.getByTestId('run-button').click();
    await expect(page.getByTestId('compiler-view')).toBeVisible({ timeout: 40000 });
    await expect(page.getByTestId('compiler-view')).toContainText('Ошибок');

    const requestsBeforeExplain = mock.requests.length;
    await page.getByTestId('companion-avatar').click();
    await expect(page.getByTestId('companion-bubble')).toHaveAttribute('data-kind', 'answer', { timeout: 30000 });
    const answerLocator = page.getByTestId('companion-answer-text');
    await expect(answerLocator).toHaveAttribute('data-complete', 'true', { timeout: 20000 });
    const fullAnswer = await page.getByTestId('companion-bubble').innerText();
    expect(fullAnswer).toContain('Переменная не объявлена');
    expect(fullAnswer).toContain('Наводящий вопрос');
    expect(fullAnswer).not.toContain('```');
    expect(fullAnswer).not.toContain('return 0');
    await shot(page, '22-companion-answer.png');

    expect(mock.requests.length).toBeGreaterThan(requestsBeforeExplain);
    const explainBody = JSON.parse(mock.requests[mock.requests.length - 1].body) as {
      messages: Array<{ role: string; content: string }>;
    };
    expect(explainBody.messages[0].content).toContain('ЗАПРЕЩЕНО');
    expect(explainBody.messages[1].content).toContain('std::cout << value');
    expect(explainBody.messages[1].content.toLowerCase()).toContain('ошибки компилятора');

    // 4. state.json: ключ зашифрован (нет открытого текста), карточка SRS добавлена автоматически.
    const statePath = join(userData, 'state.json');
    const rawState = readFileSync(statePath, 'utf8');
    expect(rawState).not.toContain('sk-test-secret-123');
    const stateAfterExplain = JSON.parse(rawState) as {
      settings: { ai: { provider: string; baseUrl: string; model: string } };
      srs: { cards: Array<{ id: string; term: string; answer: string; reps: number; state: string; lastReview: string | null }> };
      aiKeyEncrypted: string | null;
    };
    expect(stateAfterExplain.aiKeyEncrypted).toBeTruthy();
    expect(stateAfterExplain.settings.ai).toMatchObject({ provider: 'cloud', baseUrl: mock.baseUrl, model: 'mock-model' });
    expect(stateAfterExplain.srs.cards).toHaveLength(1);
    const card = stateAfterExplain.srs.cards[0];
    expect(card.term.startsWith('Ошибка компиляции')).toBe(true);
    expect(card.answer).toContain('Переменная не объявлена');

    // 5. Модалка словаря/колоды: карточка на месте.
    await page.getByTestId('open-deck').click();
    await expect(page.getByTestId('deck-modal')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('deck-card')).toHaveCount(1);
    await expect(page.getByTestId('deck-card-term')).toContainText('Ошибка компиляции');
    await expect(page.getByTestId('deck-card-answer')).toContainText('Переменная не объявлена');
    await shot(page, '23-deck.png');
    await page.getByTestId('modal-close').click();
    await expect(page.getByTestId('deck-modal')).toBeHidden();

    // 6. Мини-квиз: 4 варианта и таймер; верный ответ → happy и повторение Good (FSRS).
    await page.getByTestId('companion-quiz-start').click();
    await expect(page.getByTestId('companion-quiz')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('companion-quiz-timer')).toBeVisible();
    const options = page.locator('[data-testid^="companion-quiz-option-"]');
    await expect(options).toHaveCount(4);
    const cardAnswerNorm = card.answer.replace(/\s+/g, ' ').trim();
    let clickedCorrect = false;
    for (let i = 0; i < (await options.count()); i++) {
      const text = (await options.nth(i).innerText()).replace(/\s+/g, ' ').trim();
      if (text === cardAnswerNorm) {
        await options.nth(i).click();
        clickedCorrect = true;
        break;
      }
    }
    expect(clickedCorrect).toBe(true);
    await expect(page.getByTestId('companion-quiz-result')).toHaveAttribute('data-correct', 'true', { timeout: 15000 });
    await expect(page.getByTestId('companion-root')).toHaveAttribute('data-state', 'happy', { timeout: 3000 });
    await shot(page, '24-quiz-result.png');
    const stateAfterQuiz = JSON.parse(readFileSync(statePath, 'utf8')) as {
      srs: { cards: Array<{ reps: number; state: string; lastReview: string | null }> };
    };
    expect(stateAfterQuiz.srs.cards[0].reps).toBe(1);
    expect(stateAfterQuiz.srs.cards[0].state).toBe('learning');
    expect(stateAfterQuiz.srs.cards[0].lastReview).not.toBeNull();
    await page.getByTestId('companion-quiz-continue').click();
    await expect(page.getByTestId('companion-quiz-result')).toBeHidden();

    // 7. Недоступный сервер ИИ: понятное сообщение, приложение не падает.
    await mock.close();
    await page.getByTestId('companion-avatar').click();
    await expect(page.getByTestId('companion-bubble')).toHaveAttribute('data-kind', 'error', { timeout: 30000 });
    await expect(page.getByTestId('companion-error')).toContainText('Нет соединения');
    await shot(page, '25-ai-error.png');

    // 8. Сон при наборе кода: закрываем облачко и печатаем в редакторе.
    await page.getByTestId('companion-bubble-close').click();
    await expect(page.getByTestId('companion-bubble')).toHaveCount(0);
    await page.locator('.monaco-editor .view-lines').click();
    await page.keyboard.type('// ');
    await expect(page.getByTestId('companion-root')).toHaveAttribute('data-state', 'sleep', { timeout: 5000 });
    await shot(page, '26-companion-sleep.png');

    await app.close();
    app = null;
  } finally {
    if (app) await app.close().catch(() => undefined);
    await mock.close().catch(() => undefined);
    await cleanupUserData(userData);
  }
});

test('оверлей компаньона: длинный Markdown-ответ не обрезается при масштабе 120% и прокручивается', async () => {
  test.setTimeout(240_000);
  mkdirSync(artifactsDir, { recursive: true });
  const userData = mkdtempSync(join(tmpdir(), 'cpplearner e2e overlay-long '));
  const longAnswer = [
    'Разберём, почему указатель на локальную переменную опасен.',
    '',
    '**Главная идея**: время жизни объекта заканчивается вместе с блоком, а указатель продолжает хранить старый адрес.',
    '',
    '1. Локальная переменная живёт до закрывающей фигурной скобки.',
    '2. Адрес из `&value` после выхода из блока становится недействительным.',
    '3. Разыменование такого указателя — неопределённое поведение.',
    '',
    'Пример на C++:',
    '```cpp',
    'int* makePointer()',
    '{',
    '    int value = 42;',
    '    return &value;',
    '}',
    '',
    'int main()',
    '{',
    '    int* p = makePointer();',
    '    std::cout << *p;',
    '    return 0;',
    '}',
    '```',
    '',
    'Что произойдёт на практике:',
    '- компилятор обычно предупредит о возврате адреса локальной переменной;',
    '- программа может напечатать 42, мусор или упасть — это зависит от оптимизаций и стека;',
    '- исправление: вернуть значение по значению, использовать `std::optional` или выделить память динамически.',
    '',
    'Запомните правило: указатель не продлевает жизнь объекта. Сначала убедитесь, что объект ещё существует, и только потом разыменовывайте адрес. В следующем уроке мы разберём владение и умные указатели, которые снимают эту ручную ответственность.',
    '',
    'Наводящий вопрос: какую роль играет область видимости при возврате адреса из функции?'
  ].join('\n');
  const mock = await startMockAiServer(longAnswer);
  let app: ElectronApplication | null = null;
  try {
    const launched = await launchApp(userData);
    app = launched.app;
    const page = launched.page;
    await expect(page.getByTestId('toolchain-label')).toContainText(/gcc|clang/, { timeout: 30000 });

    // 1. Авто-режим: оверлей создан, окно стартует свёрнутым (без панели).
    await expect.poll(() => app?.windows().length ?? 0, { timeout: 20000 }).toBeGreaterThanOrEqual(2);
    const overlay = app.windows().find((win) => win.url().includes('overlay=1'));
    expect(overlay).toBeDefined();
    if (!overlay) return;
    await overlay.waitForSelector('[data-testid="companion-root"][data-mode="overlay"]', { timeout: 25000 });
    const collapsedHeight = (await overlay.getByTestId('companion-root').boundingBox())?.height ?? 0;
    expect(collapsedHeight).toBeGreaterThan(100);

    // 2. Облачный mock ИИ.
    await page.getByTestId('open-settings').click();
    await expect(page.getByTestId('settings-modal')).toBeVisible({ timeout: 15000 });
    await page.getByTestId('ai-provider').selectOption('cloud');
    await page.getByTestId('ai-base-url').fill(mock.baseUrl);
    await page.getByTestId('ai-model').fill('mock-model');
    await page.getByTestId('ai-api-key').fill('sk-test-secret-123');
    await page.getByTestId('ai-save').click();
    await expect(page.getByTestId('ai-status-message')).toHaveAttribute('data-ok', 'true', { timeout: 15000 });
    await page.getByTestId('modal-close').click();
    await expect(page.getByTestId('settings-modal')).toBeHidden();

    // 3. Масштаб overlay через ПКМ-меню (1.0 → 1.1 → 1.2): аватар и окно увеличиваются.
    await overlay.getByTestId('companion-avatar').click({ button: 'right' });
    await expect(overlay.getByTestId('companion-menu')).toBeVisible({ timeout: 10000 });
    await overlay.getByTestId('companion-btn-scale-up').click();
    await expect
      .poll(async () => (await overlay.getByTestId('companion-avatar').boundingBox())?.width ?? 0, { timeout: 10000 })
      .toBeGreaterThanOrEqual(140);
    await overlay.getByTestId('companion-btn-scale-up').click();
    await expect
      .poll(async () => (await overlay.getByTestId('companion-avatar').boundingBox())?.width ?? 0, { timeout: 10000 })
      .toBeGreaterThanOrEqual(150);
    // Esc закрывает меню; персонаж стал больше — окно расширилось и осталось внутри workArea.
    await overlay.keyboard.press('Escape');
    await expect(overlay.getByTestId('companion-root')).toHaveAttribute('data-menu-open', 'false', { timeout: 10000 });

    // 4. «Объясни» из главного окна на теории: контекст theory → ответ приходит без фильтра Сократа.
    await page.getByTestId('lesson-link-m1-l04').click();
    await expect(page.getByTestId('theory-view')).toBeVisible();
    await page.keyboard.press('Control+Shift+E');

    // 5. Облачко в overlay: ответ получен, typewriter завершён, Markdown и код отрендерены без сырых ```.
    const bubble = overlay.getByTestId('companion-bubble');
    await expect(bubble).toHaveAttribute('data-kind', 'answer', { timeout: 30000 });
    const answer = overlay.getByTestId('companion-answer-text');
    await expect(answer).toHaveAttribute('data-complete', 'true', { timeout: 20000 });
    const bubbleText = await bubble.innerText();
    expect(bubbleText).not.toContain('```');
    expect(bubbleText).toContain('int* makePointer()');
    expect(bubbleText).toContain('Наводящий вопрос');
    await expect(overlay.getByTestId('companion-code-block')).toBeVisible();

    // 6. Окно выросло; облачко и его шапка (кнопка закрытия) целиком внутри границ окна.
    const openHeight = (await overlay.getByTestId('companion-root').boundingBox())?.height ?? 0;
    expect(openHeight).toBeGreaterThan(collapsedHeight + 100);
    const rootBox = await overlay.getByTestId('companion-root').boundingBox();
    const bubbleBox = await bubble.boundingBox();
    const closeBox = await overlay.getByTestId('companion-bubble-close').boundingBox();
    expect(rootBox).not.toBeNull();
    expect(bubbleBox).not.toBeNull();
    expect(closeBox).not.toBeNull();
    if (!rootBox || !bubbleBox || !closeBox) return;
    expect(bubbleBox.y).toBeGreaterThanOrEqual(rootBox.y);
    expect(bubbleBox.y + bubbleBox.height).toBeLessThanOrEqual(rootBox.y + rootBox.height + 0.5);
    expect(bubbleBox.x).toBeGreaterThanOrEqual(rootBox.x);
    expect(bubbleBox.x + bubbleBox.width).toBeLessThanOrEqual(rootBox.x + rootBox.width + 0.5);
    expect(closeBox.y).toBeGreaterThanOrEqual(bubbleBox.y - 0.5);
    expect(closeBox.y + closeBox.height).toBeLessThanOrEqual(bubbleBox.y + bubbleBox.height + 0.5);

    // 7. Тело ответа прокручивается: контент выше окна, колесо мыши двигает его, шапка остаётся на месте.
    const scrollMetrics = await answer.evaluate((el: HTMLElement) => ({
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      scrollTop: el.scrollTop
    }));
    expect(scrollMetrics.scrollHeight).toBeGreaterThan(scrollMetrics.clientHeight);
    const codeBefore = await overlay.getByTestId('companion-code-block').boundingBox();
    await answer.hover();
    await overlay.mouse.wheel(0, -400);
    await expect
      .poll(async () => (await answer.evaluate((el: HTMLElement) => el.scrollTop)) < scrollMetrics.scrollTop - 20, { timeout: 5000 })
      .toBe(true);
    const codeAfter = await overlay.getByTestId('companion-code-block').boundingBox();
    expect(codeAfter?.y ?? 0).toBeGreaterThan(codeBefore?.y ?? 0);
    await expect(overlay.getByTestId('companion-bubble-close')).toBeVisible();

    try {
      await shot(overlay, '27-overlay-long-answer.png');
    } catch {
      /* скриншот прозрачного окна — необязательный артефакт */
    }

    // 8. Закрытие облачка сворачивает окно обратно (панель закрылась → setBounds с привязкой к низу).
    await overlay.getByTestId('companion-bubble-close').click();
    await expect(bubble).toHaveCount(0);
    await expect
      .poll(async () => (await overlay.getByTestId('companion-root').boundingBox())?.height ?? 0, { timeout: 10000 })
      .toBeLessThan(openHeight - 100);
    expect(await overlay.getByTestId('companion-root').boundingBox().then((box) => box?.height ?? 0)).toBeGreaterThan(100);
  } finally {
    if (app) await app.close().catch(() => undefined);
    await mock.close().catch(() => undefined);
    await cleanupUserData(userData);
  }
});

test('визуализатор памяти: Stack/Heap, шаги, автоплей, подсветка dangling и leak', async () => {
  test.setTimeout(180_000);
  mkdirSync(artifactsDir, { recursive: true });
  const userData = mkdtempSync(join(tmpdir(), 'cpplearner e2e visualizer '));
  let app: ElectronApplication | null = null;
  try {
    const launched = await launchApp(userData);
    app = launched.app;
    const page = launched.page;
    await expect(page.getByTestId('toolchain-label')).toContainText(/gcc|clang/, { timeout: 30000 });

    // 1. Открываем визуализатор из верхней панели: сценарий по умолчанию — stack-frames.
    await page.getByTestId('open-visualizer').click();
    const modal = page.getByTestId('memory-visualizer-modal');
    await expect(modal).toBeVisible({ timeout: 15000 });
    const visualizer = page.getByTestId('memory-visualizer');
    await expect(visualizer).toHaveAttribute('data-scenario', 'stack-frames');
    await expect(page.getByTestId('memory-svg')).toBeVisible();
    await expect(page.getByTestId('memory-frame-main')).toBeVisible();
    await expect(page.getByTestId('memory-step-counter')).toHaveAttribute('data-step', '1');
    await expect(page.getByTestId('memory-code-line-11')).toHaveAttribute('data-active', 'true');

    // 2. Шаг вперёд: ссылка ref связана с value (стрелка reference внутри стека), подсветка на строке 12.
    await page.getByTestId('memory-step-next').click();
    await expect(page.getByTestId('memory-step-counter')).toHaveAttribute('data-step', '2');
    await expect(page.getByTestId('memory-var-main-ref')).toHaveAttribute('data-points-to', 'stack:main:value');
    await expect(page.getByTestId('memory-arrow-main-ref')).toHaveAttribute('data-kind', 'reference');
    await expect(page.getByTestId('memory-code-line-12')).toHaveAttribute('data-active', 'true');
    await expect(page.getByTestId('memory-code-line-11')).toHaveAttribute('data-active', 'false');

    // 3. Ещё шаг: появляется фрейм square, подсветка синхронно переходит на строку 13.
    await page.getByTestId('memory-step-next').click();
    await expect(page.getByTestId('memory-step-counter')).toHaveAttribute('data-step', '3');
    await expect(page.getByTestId('memory-frame-square')).toBeVisible();
    await expect(page.getByTestId('memory-code-line-13')).toHaveAttribute('data-active', 'true');
    await shot(page, '28-memory-stack-frames.png');

    // 3. Висячий указатель: после delete переменная, блок и стрелка подсвечены красным.
    await page.getByTestId('memory-scenario-dangling-pointer').click();
    await expect(visualizer).toHaveAttribute('data-scenario', 'dangling-pointer');
    await expect(page.getByTestId('memory-step-counter')).toHaveAttribute('data-step', '1');
    await page.getByTestId('memory-step-next').click();
    await page.getByTestId('memory-step-next').click();
    await expect(page.getByTestId('memory-step-counter')).toHaveAttribute('data-step', '3');
    await expect(page.getByTestId('memory-dangling-chip')).toBeVisible();
    await expect(page.getByTestId('memory-var-main-p')).toHaveAttribute('data-state', 'dangling');
    await expect(page.getByTestId('memory-heap-h-42')).toHaveAttribute('data-state', 'freed');
    const danglingArrow = page.getByTestId('memory-arrow-main-p');
    await expect(danglingArrow).toHaveAttribute('data-state', 'dangling');
    expect(await danglingArrow.getAttribute('stroke')).toBe('#f87171');
    await expect(page.getByTestId('memory-code-line-7')).toHaveAttribute('data-active', 'true');
    await shot(page, '29-memory-dangling.png');

    // 4. Утечка памяти: блок помечается state="leaked" и показывается красный предупреждающий чип.
    await page.getByTestId('memory-scenario-heap-leak').click();
    await page.getByTestId('memory-step-next').click();
    await page.getByTestId('memory-step-next').click();
    await expect(page.getByTestId('memory-step-counter')).toHaveAttribute('data-step', '3');
    await expect(page.getByTestId('memory-leak-chip')).toBeVisible();
    await expect(page.getByTestId('memory-heap-h-7')).toHaveAttribute('data-state', 'leaked');

    // 5. Реаллокация vector: старый буфер freed, новый new, указатель p стал висячим.
    await page.getByTestId('memory-scenario-vector-reallocation').click();
    await expect(visualizer).toHaveAttribute('data-scenario', 'vector-reallocation');
    for (let i = 0; i < 4; i++) {
      await page.getByTestId('memory-step-next').click();
    }
    await expect(page.getByTestId('memory-step-counter')).toHaveAttribute('data-step', '5');
    await expect(page.getByTestId('memory-heap-h-buf2')).toHaveAttribute('data-state', 'freed');
    await expect(page.getByTestId('memory-heap-h-buf3')).toHaveAttribute('data-state', 'new');
    await expect(page.getByTestId('memory-dangling-chip')).toBeVisible();

    // 6. shared_ptr: счётчик ссылок use_count = 2 при двух владельцах.
    await page.getByTestId('memory-scenario-shared-ptr-refcount').click();
    await page.getByTestId('memory-step-next').click();
    await expect(page.getByTestId('memory-refcount-h-ctrl')).toHaveAttribute('data-refcount', '2');
    await expect(page.getByTestId('memory-heap-h-ctrl')).toBeVisible();
    await shot(page, '30-memory-shared-ptr.png');

    // 7. Автоплей и пауза на сценарии copy-vs-move.
    await page.getByTestId('memory-scenario-copy-vs-move').click();
    await expect(visualizer).toHaveAttribute('data-scenario', 'copy-vs-move');
    await page.getByTestId('memory-step-toggle').click();
    await expect(page.getByTestId('memory-step-toggle')).toHaveAttribute('data-playing', 'true');
    await expect
      .poll(async () => Number(await page.getByTestId('memory-step-counter').getAttribute('data-step')), { timeout: 6000 })
      .toBeGreaterThan(1);
    await page.getByTestId('memory-step-toggle').click();
    await expect(page.getByTestId('memory-step-toggle')).toHaveAttribute('data-playing', 'false');
    const pausedAt = await page.getByTestId('memory-step-counter').getAttribute('data-step');
    await page.waitForTimeout(1500);
    expect(await page.getByTestId('memory-step-counter').getAttribute('data-step')).toBe(pausedAt);
    await expect(page.getByTestId('memory-step-prev')).toBeEnabled();

    // 8. Сброс на первый шаг и закрытие модального окна.
    await page.getByTestId('memory-step-reset').click();
    await expect(page.getByTestId('memory-step-counter')).toHaveAttribute('data-step', '1');
    await expect(page.getByTestId('memory-step-prev')).toBeDisabled();
    await page.getByTestId('modal-close').click();
    await expect(modal).toBeHidden();

    // 9. Встроенный визуализатор в теории урока Модуля 2.
    await page.getByTestId('module-toggle-m2').click();
    await expect(page.getByTestId('module-m2')).toHaveAttribute('data-open', 'true');
    await page.getByTestId('lesson-link-m2-l01').click();
    await expect(page.getByTestId('theory-view')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('theory-visualizer-stack-frames')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('theory-visualizer-stack-frames').getByTestId('memory-svg')).toBeVisible();
  } finally {
    if (app) await app.close().catch(() => undefined);
    await cleanupUserData(userData);
  }
});

const GEOMETRY_MAIN_SOLUTION = `#include <iostream>
import geometry;

int main()
{
    int x { 0 };
    int y { 0 };
    std::cin >> x >> y;
    Point point{ x, y };
    std::cout << point.sum() << '\\n';
    return 0;
}
`;

test('CMake- и модульный проект: дерево файлов, разметка файлов и сборка', async () => {
  test.setTimeout(240_000);
  mkdirSync(artifactsDir, { recursive: true });
  const userData = mkdtempSync(join(tmpdir(), 'cpplearner e2e cmake '));
  let app: ElectronApplication | null = null;
  try {
    const launched = await launchApp(userData);
    app = launched.app;
    const page = launched.page;
    await expect(page.getByTestId('toolchain-label')).toContainText(/gcc|clang/, { timeout: 30000 });

    // 1. Урок про C++20-модули: задача t1 без CMake — два файла, .ixx помечен как module.
    await page.getByTestId('module-toggle-m4').click();
    await expect(page.getByTestId('module-m4')).toHaveAttribute('data-open', 'true');
    await page.getByTestId('lesson-link-m4-l10').click();
    await page.getByTestId('tab-practice').click();
    await expect(page.getByTestId('practice-view')).toBeVisible({ timeout: 15000 });
    await page.getByTestId('task-chip-m4-l10-t1').click();
    await expect(page.getByTestId('file-tree')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('file-tab-math.ixx')).toHaveAttribute('data-file-kind', 'module');
    await expect(page.getByTestId('file-tab-main.cpp')).toHaveAttribute('data-file-kind', 'source');
    await expect(page.getByTestId('file-tree-note')).toContainText('.ixx/.cppm');

    // 2. Задача t2 — CMake-проект: CMakeLists.txt, geometry.ixx и main.cpp.
    await page.getByTestId('task-chip-m4-l10-t2').click();
    await expect(page.getByTestId('file-tab-CMakeLists.txt')).toHaveAttribute('data-file-kind', 'cmake');
    await expect(page.getByTestId('file-tab-geometry.ixx')).toHaveAttribute('data-file-kind', 'module');
    await expect(page.getByTestId('file-tab-main.cpp')).toHaveAttribute('data-file-kind', 'source');
    await expect(page.getByTestId('file-tree-note')).toContainText('CMake + Ninja');

    // 3. CMakeLists.txt открывается в plaintext-редакторе и содержит цель main.
    await page.getByTestId('file-tab-CMakeLists.txt').click();
    await expect(page.getByTestId('editor-filename')).toHaveText('CMakeLists.txt');
    await expect(page.locator('.monaco-editor .view-lines')).toContainText('add_executable(main main.cpp)', {
      timeout: 15000
    });
    await shot(page, '31-cmake-tree.png');

    // 4. Дописываем импорт модуля в main.cpp и собираем проект через CMake + Ninja.
    await page.getByTestId('file-tab-main.cpp').click();
    await expect(page.getByTestId('editor-filename')).toHaveText('main.cpp');
    await setEditorCode(page, GEOMETRY_MAIN_SOLUTION);

    await page.getByTestId('test-button').click();
    await expect(page.locator('[data-testid="tests-view"]')).toHaveAttribute('data-all-passed', 'true', {
      timeout: 120000
    });
    await expect(page.getByTestId('task-status-m4-l10-t2')).toHaveAttribute('data-status', 'passed');
    await expect(page.getByTestId('task-chip-m4-l10-t2')).toHaveAttribute('data-passed', 'true');
    await shot(page, '32-cmake-tests.png');
  } finally {
    if (app) await app.close().catch(() => undefined);
    await cleanupUserData(userData);
  }
});

const BUGGY_SUM_DIGITS = `#include <iostream>
#include <string>

int main()
{
    std::string line;
    std::getline(std::cin, line);
    int sum { 0 };
    for (int i { 0 }; i < static_cast<int>(line.size()) - 1; ++i) {
        if (line[i] >= '0' && line[i] <= '9') {
            sum = sum + (line[i] - '0');
        }
    }
    std::cout << sum << '\\n';
    return 0;
}
`;

const FIXED_SUM_DIGITS = `#include <iostream>
#include <string>

int main()
{
    std::string line;
    std::getline(std::cin, line);
    int sum { 0 };
    for (int i { 0 }; i < static_cast<int>(line.size()); ++i) {
        if (line[i] >= '0' && line[i] <= '9') {
            sum = sum + (line[i] - '0');
        }
    }
    std::cout << sum << '\\n';
    return 0;
}
`;

test('Этап 3B: охота на баги, код-ревью clang-tidy, «Под капотом» и дерево навыков', async () => {
  test.setTimeout(300_000);
  mkdirSync(artifactsDir, { recursive: true });
  const userData = mkdtempSync(join(tmpdir(), 'cpplearner e2e 3b '));
  let app: ElectronApplication | null = null;
  try {
    const launched = await launchApp(userData);
    app = launched.app;
    const page = launched.page;
    await expect(page.getByTestId('toolchain-label')).toContainText(/gcc|clang/, { timeout: 30000 });

    // 1. Задача-«Охота на баги» (m2-l04-t3): бейдж, сломанный код, тесты падают.
    await page.getByTestId('module-toggle-m2').click();
    await expect(page.getByTestId('module-m2')).toHaveAttribute('data-open', 'true');
    await page.getByTestId('lesson-link-m2-l04').click();
    await expect(page.getByTestId('theory-view')).toBeVisible({ timeout: 15000 });
    await page.getByTestId('tab-practice').click();
    await page.getByTestId('task-chip-m2-l04-t3').click();
    await expect(page.getByTestId('bug-hunt-badge')).toBeVisible();
    await expect(page.getByTestId('editor-filename')).toHaveText('main.cpp');
    await setEditorCode(page, BUGGY_SUM_DIGITS);
    await page.getByTestId('stdin-input').fill('a1b2c3');
    await page.getByTestId('run-button').click();
    await expect(page.locator('[data-testid="run-status"]')).toHaveAttribute('data-status', 'ok', { timeout: 30000 });
    // Баг: программа пропускает последний символ «3», поэтому сумма цифр = 1+2 = 3 (а не 6).
    await expect(page.getByTestId('stdout-output')).toContainText('3');

    // Сломанный код не проходит тесты.
    await page.getByTestId('test-button').click();
    await expect(page.locator('[data-testid="tests-view"]')).toHaveAttribute('data-all-passed', 'false', {
      timeout: 60000
    });
    await shot(page, '33-bug-hunt-broken.png');

    // 2. Исправляем баг (граница цикла) — тесты проходят, задача засчитана.
    await setEditorCode(page, FIXED_SUM_DIGITS);
    await page.getByTestId('run-button').click();
    await expect(page.locator('[data-testid="run-status"]')).toHaveAttribute('data-status', 'ok', { timeout: 30000 });
    await expect(page.getByTestId('stdout-output')).toContainText('6');
    await page.getByTestId('test-button').click();
    await expect(page.locator('[data-testid="tests-view"]')).toHaveAttribute('data-all-passed', 'true', {
      timeout: 60000
    });
    await expect(page.getByTestId('task-status-m2-l04-t3')).toHaveAttribute('data-status', 'passed');
    await shot(page, '34-bug-hunt-fixed.png');

    // 3. Код-ревью через clang-tidy: вкладка «Код-ревью» и замечания с правилами.
    await page.getByTestId('review-button').click();
    await expect(page.getByTestId('review-view')).toBeVisible({ timeout: 60000 });
    await shot(page, '35-review.png');
    // На корректном решении clang-tidy может показать замечания или чистый результат — проверяем сам факт ответа.
    await expect(page.getByTestId('review-summary')).toBeVisible();

    // 4. Режим «Под капотом»: ассемблер собирается и показывает сопоставление строк.
    await page.getByTestId('under-hood-button').click();
    await expect(page.getByTestId('under-hood-panel')).toBeVisible({ timeout: 60000 });
    await expect(page.getByTestId('asm-output-pane')).toBeVisible({ timeout: 60000 });
    await shot(page, '36-under-hood.png');
    await page.getByTestId('modal-close').click();

    // 5. Дерево навыков: 5 модулей, первая задача открыта, следующие заблокированы.
    await page.getByTestId('open-skill-tree').click();
    await expect(page.getByTestId('skill-tree-modal')).toBeVisible();
    await expect(page.getByTestId('skill-module-m1')).toBeVisible();
    await expect(page.getByTestId('skill-module-m2')).toBeVisible();
    await expect(page.getByTestId('skill-node-m1-l01')).toHaveAttribute('data-state', 'open');
    await expect(page.getByTestId('skill-node-m1-l04')).toHaveAttribute('data-state', 'locked');
    await shot(page, '37-skill-tree.png');
  } finally {
    if (app) await app.close().catch(() => undefined);
    await cleanupUserData(userData);
  }
});

const UNFORMATTED_CODE = `#include <iostream>
int main(){int value{42};std::cout<<value<<'\\n';return 0;}
`;

const FORMATTED_EXPECTED = `int main()\n{\n    int value{42};\n    std::cout << value << '\\n';\n    return 0;\n}`;

test('Этап 3C: форматирование clang-format и экспорт проекта (ZIP и в папку)', async () => {
  test.setTimeout(240_000);
  mkdirSync(artifactsDir, { recursive: true });
  const userData = mkdtempSync(join(tmpdir(), 'cpplearner e2e 3c '));
  // Экспорт в собственный каталог: нативные диалоги Electron не автоматизируются в Playwright,
  // поэтому IPC-хендлер при CPPLEARNER_E2E_EXPORT_DIR сразу пишет сюда и не открывает проводник.
  const exportDir = mkdtempSync(join(tmpdir(), 'cpplearner e2e 3c export '));
  let app: ElectronApplication | null = null;
  try {
    const launched = await launchApp(userData, { CPPLEARNER_E2E_EXPORT_DIR: exportDir });
    app = launched.app;
    const page = launched.page;
    await expect(page.getByTestId('toolchain-label')).toContainText(/gcc|clang/, { timeout: 30000 });

    // 1. Кнопки форматирования и экспорта присутствуют в практике кодовой задачи.
    await page.getByTestId('lesson-link-m1-l04').click();
    await page.getByTestId('tab-practice').click();
    await expect(page.getByTestId('practice-view')).toBeVisible({ timeout: 15000 });
    await page.getByTestId('task-chip-m1-l04-t1').click();
    await expect(page.locator('.monaco-editor .view-lines')).toBeVisible({ timeout: 20000 });
    await expect(page.getByTestId('format-button')).toBeEnabled();
    await expect(page.getByTestId('export-zip-button')).toBeEnabled();
    await expect(page.getByTestId('export-folder-button')).toBeEnabled();

    // 2. Вводим неотформатированный код и жмём «Формат»: строки разнесены, пробелы расставлены.
    await setEditorCode(page, UNFORMATTED_CODE);
    await page.getByTestId('format-button').click();
    await expect
      .poll(async () => {
        const text = await page.locator('.monaco-editor .view-lines').innerText();
        return text.replace(/\r/g, '').replace(/\u00a0/g, ' ');
      }, { timeout: 20000 })
      .toContain(FORMATTED_EXPECTED);

    // 3. Экспорт в ZIP: создаётся архив с main.cpp, CMakeLists.txt, README.md.
    const probeRes = await page.evaluate(() =>
      (globalThis as unknown as { api: { project: { export: (req: unknown) => Promise<Record<string, unknown>> } } }).api.project.export({
        projectName: 'probe',
        files: [{ name: 'main.cpp', content: 'int main(){return 0;}' }],
        mode: 'zip'
      })
    );
    expect(probeRes.ok).toBe(true);
    expect(existsSync(join(exportDir, 'probe.zip'))).toBe(true);
    await page.getByTestId('export-zip-button').click();
    // Имя архива строится из lesson.id + task.id, поэтому не хардкодим: ищем единственный созданный zip.
    await expect
      .poll(() => readdirSync(exportDir).filter((f) => f.endsWith('.zip')).length, { timeout: 20000 })
      .toBe(2);
    const zipName = readdirSync(exportDir).find((f) => f.endsWith('.zip') && f !== 'probe.zip');
    expect(zipName).toBeTruthy();
    const projectName = zipName ? zipName.replace(/\.zip$/, '') : 'probe';
    const zipPath = join(exportDir, zipName ?? 'probe.zip');
    const zipBytes = readFileSync(zipPath);
    expect(zipBytes.readUInt32LE(0)).toBe(0x04034b50);
    expect(zipBytes.readUInt32LE(zipBytes.length - 22)).toBe(0x06054b50);
    const zipText = zipBytes.toString('utf8');
    expect(zipText).toContain('main.cpp');
    expect(zipText).toContain('CMakeLists.txt');
    expect(zipText).toContain('README.md');
    await shot(page, '38-export-zip.png');

    // 4. Экспорт в папку: создаётся каталог проекта с файлами.
    await page.getByTestId('export-folder-button').click();
    const projectDir = join(exportDir, projectName);
    await expect.poll(() => existsSync(join(projectDir, 'main.cpp')), { timeout: 20000 }).toBe(true);
    expect(existsSync(join(projectDir, 'CMakeLists.txt'))).toBe(true);
    expect(existsSync(join(projectDir, 'README.md'))).toBe(true);
    const cmake = readFileSync(join(projectDir, 'CMakeLists.txt'), 'utf8');
    expect(cmake).toContain('add_executable(main main.cpp)');
    await shot(page, '39-export-folder.png');

    // 5. В ZIP после форматирования попал отформатированный код (main.cpp содержит перенос строки).
    const zipAfterFolder = readFileSync(zipPath, 'utf8');
    expect(zipAfterFolder).toContain('int main()\n{\n');
  } finally {
    if (app) await app.close().catch(() => undefined);
    await cleanupUserData(userData);
    await rmSync(exportDir, { recursive: true, force: true });
  }
});

test('Этап 3D: аккордеон модулей, цветовые темы и контекстное меню оверлея', async () => {
  test.setTimeout(240_000);
  mkdirSync(artifactsDir, { recursive: true });
  const userData = mkdtempSync(join(tmpdir(), 'cpplearner e2e 3d '));
  let app: ElectronApplication | null = null;
  try {
    const launched = await launchApp(userData);
    app = launched.app;
    const page = launched.page;
    await expect(page.getByTestId('toolchain-label')).toContainText(/gcc|clang/, { timeout: 30000 });

    // 1. Аккордеон: по умолчанию раскрыт только модуль активного урока (m1), остальные свёрнуты.
    await expect(page.getByTestId('module-m1')).toHaveAttribute('data-open', 'true', { timeout: 15000 });
    await expect(page.getByTestId('module-m2')).toHaveAttribute('data-open', 'false');
    await expect(page.getByTestId('module-m5')).toHaveAttribute('data-open', 'false');
    // Заголовок модуля кликабелен: m2 раскрывается, m1 можно свернуть.
    await page.getByTestId('module-toggle-m2').click();
    await expect(page.getByTestId('module-m2')).toHaveAttribute('data-open', 'true');
    await expect(page.getByTestId('lesson-link-m2-l01')).toBeVisible({ timeout: 10000 });
    await page.getByTestId('module-toggle-m1').click();
    await expect(page.getByTestId('module-m1')).toHaveAttribute('data-open', 'false');
    await shot(page, '40-accordion.png');

    // «Свернуть все» сворачивает всё, кнопка превращается в «Развернуть все».
    await page.getByTestId('modules-collapse-all').click();
    await expect(page.getByTestId('module-m2')).toHaveAttribute('data-open', 'false');
    await expect(page.getByTestId('modules-collapse-all')).toContainText('Развернуть все');
    await page.getByTestId('modules-collapse-all').click();
    await expect(page.getByTestId('module-m1')).toHaveAttribute('data-open', 'true');
    await expect(page.getByTestId('module-m2')).toHaveAttribute('data-open', 'true');

    // Клик по уроку внутри свёрнутого модуля раскрывает модуль и выбирает урок.
    await page.getByTestId('lesson-link-m1-l04').click();
    await expect(page.getByTestId('module-m1')).toHaveAttribute('data-open', 'true');
    await expect(page.getByTestId('current-lesson-title')).toContainText('Ввод и вывод', { timeout: 15000 });

    // 2. Цветовые темы: кнопки в настройках применяют data-theme и сохраняются.
    await page.getByTestId('open-settings').click();
    await expect(page.getByTestId('settings-modal')).toBeVisible();
    await page.getByTestId('theme-nord').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'nord');
    await shot(page, '41-theme-nord.png');
    await page.getByTestId('theme-forest').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'forest');
    await page.getByTestId('theme-dracula').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dracula');
    await page.getByTestId('theme-dark').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByTestId('modal-close').click();

    // 3. Контекстное меню оверлея: «Объяснить экран/буфер» при пустом буфере показывает подсказку.
    await expect.poll(() => app?.windows().length ?? 0, { timeout: 20000 }).toBeGreaterThanOrEqual(2);
    const overlay = app.windows().find((win) => win.url().includes('overlay=1'));
    expect(overlay).toBeDefined();
    if (!overlay) return;
    await overlay.waitForSelector('[data-testid="companion-root"][data-mode="overlay"]', { timeout: 25000 });
    await overlay.getByTestId('companion-avatar').click({ button: 'right' });
    await expect(overlay.getByTestId('companion-menu')).toBeVisible({ timeout: 10000 });
    await expect(overlay.getByTestId('companion-explain-screen')).toBeVisible();
    // Буфер обмена пуст и Vision выключен → информационное облачко с подсказкой Ctrl+C.
    await app.evaluate(({ clipboard }) => clipboard.writeText(''));
    await overlay.getByTestId('companion-explain-screen').click();
    await expect(overlay.getByTestId('companion-bubble')).toHaveAttribute('data-kind', 'info', { timeout: 20000 });
    await expect(overlay.getByTestId('companion-bubble')).toContainText('Ctrl+C');
    await shot(overlay, '42-companion-menu.png');
    await overlay.getByTestId('companion-bubble-close').click();
    await expect(overlay.getByTestId('companion-bubble')).toHaveCount(0);
  } finally {
    if (app) await app.close().catch(() => undefined);
    await cleanupUserData(userData);
  }
});

test('v0.2.0: песочница — создание, редактирование, запуск и сохранение сниппета', async () => {
  test.setTimeout(240_000);
  mkdirSync(artifactsDir, { recursive: true });
  const userData = mkdtempSync(join(tmpdir(), 'cpplearner e2e scratch '));
  let app: ElectronApplication | null = null;
  try {
    const launched = await launchApp(userData);
    app = launched.app;
    const page = launched.page;
    await expect(page.getByTestId('toolchain-label')).toContainText(/gcc|clang/, { timeout: 30000 });

    // Открываем песочницу из TopBar: пустое состояние и создание из шаблона.
    await page.getByTestId('tab-scratchpad').click();
    await expect(page.getByTestId('scratchpad-empty')).toBeVisible({ timeout: 10000 });
    await page.getByTestId('scratch-create-button').click();
    await expect(page.getByTestId('scratchpad-view')).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId('scratch-filename')).toContainText('main.cpp');

    // Редактируем код и stdin, запускаем.
    const program = `#include <iostream>

int main()
{
    int value { 0 };
    std::cin >> value;
    std::cout << "scratch " << value * 2 << '\\n';
    return 0;
}
`;
    await setEditorCode(page, program);
    await page.getByTestId('stdin-input').fill('21');
    await page.getByTestId('scratch-run-button').click();
    await expect(page.getByTestId('console-panel')).toContainText('scratch 42', { timeout: 30000 });

    // Переименование, дублирование и удаление копии.
    await page.getByTestId('scratch-rename-button').click();
    await page.getByTestId('scratch-name-input').fill('Мой сниппет');
    await page.getByTestId('scratch-name-save').click();
    await expect(page.getByTestId('scratch-rename-button')).toContainText('Мой сниппет');
    await page.getByTestId('scratch-duplicate-button').click();
    await expect(page.locator('[data-testid^="scratch-item-"]')).toHaveCount(2, { timeout: 10000 });
    await page.getByTestId('scratch-delete-button').click();
    await expect(page.locator('[data-testid^="scratch-item-"]')).toHaveCount(1, { timeout: 10000 });
    await shot(page, '43-scratchpad.png');

    // Перезапуск приложения: сниппет, имя и код сохранились (автосохранение в state.json).
    await app.close();
    app = null;
    // Даём Windows освободить файлы userData (иначе Electron может упасть при повторном старте).
    for (let attempt = 0; attempt < 30; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      if (!existsSync(join(userData, 'SingletonLock'))) break;
    }
    const again = await electron.launch({
      args: ['.'],
      cwd: projectRoot,
      env: {
        ...process.env,
        CPPLEARNER_USER_DATA: userData,
        ELECTRON_DISABLE_SECURITY_WARNINGS: 'true'
      }
    });
    app = again;
    let page2 = await again.firstWindow();
    const deadline2 = Date.now() + 45000;
    while (Date.now() < deadline2) {
      for (const candidate of again.windows()) {
        try {
          if (candidate.isClosed() || candidate.url().includes('overlay=1')) continue;
          const ok = await candidate
            .waitForSelector('[data-testid="app-shell"]', { timeout: 1500 })
            .then(() => true)
            .catch(() => false);
          if (ok) {
            page2 = candidate;
            break;
          }
        } catch {
          /* окно ещё открывается */
        }
      }
      if (!page2.isClosed() && (await page2.locator('[data-testid="app-shell"]').count()) > 0) break;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    await expect(page2.getByTestId('toolchain-label')).toContainText(/gcc|clang/, { timeout: 30000 });
    await page2.getByTestId('tab-scratchpad').click();
    await expect(page2.getByTestId('scratchpad-view')).toBeVisible({ timeout: 15000 });
    await expect(page2.getByTestId('scratch-rename-button')).toContainText('Мой сниппет');
    const codeText = (await page2.locator('.monaco-editor .view-lines').innerText()).replace(/\u00a0/g, ' ');
    expect(codeText).toContain('scratch ');
  } finally {
    if (app) await app.close().catch(() => undefined);
    await cleanupUserData(userData);
  }
});

test('v0.2.0: бэкап и перенос — экспорт, сброс и импорт с восстановлением', async () => {
  test.setTimeout(300_000);
  mkdirSync(artifactsDir, { recursive: true });
  const userData = mkdtempSync(join(tmpdir(), 'cpplearner e2e backup '));
  const exportDir = mkdtempSync(join(tmpdir(), 'cpplearner e2e backupfiles '));
  let app: ElectronApplication | null = null;
  try {
    const launched = await launchApp(userData, { CPPLEARNER_E2E_EXPORT_DIR: exportDir });
    app = launched.app;
    const page = launched.page;
    await expect(page.getByTestId('toolchain-label')).toContainText(/gcc|clang/, { timeout: 30000 });
    await expect(page.getByTestId('current-lesson-title')).not.toContainText('Загрузка', { timeout: 15000 });

    // Создаём данные: закладка, заметка, прочитанная теория, сниппет.
    await page.getByTestId('lesson-bookmark-toggle').click();
    await expect(page.getByTestId('lesson-bookmark-toggle')).toHaveAttribute('data-bookmarked', 'true');
    await page.getByTestId('lesson-notes-toggle').click();
    await page.getByTestId('lesson-notes-input').fill('Заметка для бэкапа');
    await expect(page.getByTestId('lesson-notes-status')).toHaveAttribute('data-saved', 'true', { timeout: 8000 });
    await page.getByTestId('mark-theory-read').click();
    await expect(page.getByTestId('practice-view')).toBeVisible({ timeout: 10000 });

    await page.getByTestId('tab-scratchpad').click();
    await expect(page.getByTestId('scratchpad-empty')).toBeVisible({ timeout: 10000 });
    await page.getByTestId('scratch-create-button').click();
    await expect(page.getByTestId('scratchpad-view')).toBeVisible({ timeout: 10000 });
    await page.getByTestId('scratch-rename-button').click();
    await page.getByTestId('scratch-name-input').fill('BackupSnippet');
    await page.getByTestId('scratch-name-save').click();
    await expect(page.getByTestId('scratch-rename-button')).toContainText('BackupSnippet');

    // Экспорт бэкапа через настройки (диалог подменяется E2E-каталогом).
    await page.getByTestId('open-settings').click();
    await expect(page.getByTestId('settings-modal')).toBeVisible();
    await page.getByTestId('backup-export-button').click();
    await expect(page.getByTestId('backup-export-report')).toHaveAttribute('data-ok', 'true', { timeout: 15000 });
    const exported = readdirSync(exportDir).filter((f) => f.endsWith('.cpplearner-backup.json'));
    expect(exported.length).toBe(1);
    const backupPath = join(exportDir, exported[0]);
    const rawBackup = JSON.parse(readFileSync(backupPath, 'utf8'));
    expect(rawBackup.format).toBe('cpplearner-backup');
    expect(rawBackup.formatVersion).toBe(1);
    expect(rawBackup.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(rawBackup.payload.snippets.some((s: { name: string }) => s.name === 'BackupSnippet')).toBe(true);
    expect(rawBackup.payload.notes.some((n: { text: string }) => n.text === 'Заметка для бэкапа')).toBe(true);
    expect(JSON.stringify(rawBackup)).not.toContain('aiKeyEncrypted');

    // Сброс прогресса: перед сбросом автоматически создаётся локальный снимок.
    await page.getByTestId('reset-progress-button').click();
    await page.getByTestId('reset-progress-confirm').click();
    await expect(page.getByTestId('backup-auto-item-0')).toBeVisible({ timeout: 10000 });

    // Импорт: предпросмотр, «Заменить полностью», галочка тулчейна включена по умолчанию.
    await page.getByTestId('backup-import-input').setInputFiles(backupPath);
    await expect(page.getByTestId('backup-preview')).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId('backup-preview')).toContainText('Версия приложения');
    await page.getByTestId('backup-mode-replace').click();
    await expect(page.getByTestId('backup-keep-toolchain')).toBeChecked();
    await page.getByTestId('backup-import-apply').click();
    await expect(page.getByTestId('backup-import-result')).toHaveAttribute('data-ok', 'true', { timeout: 15000 });
    await expect(page.getByTestId('backup-auto-item-1')).toBeVisible({ timeout: 10000 });
    await shot(page, '44-backup.png');
    await page.getByTestId('modal-close').click();

    // Проверяем восстановление: теория прочитана, закладка, заметка и сниппет на месте.
    await page.getByTestId('tab-theory').click();
    await expect(page.getByTestId('theory-view')).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId('go-practice')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('lesson-bookmark-toggle')).toHaveAttribute('data-bookmarked', 'true');
    await page.getByTestId('lesson-notes-toggle').click();
    await expect(page.getByTestId('lesson-notes-input')).toHaveValue('Заметка для бэкапа');
    await page.getByTestId('lesson-notes-toggle').click();
    await page.getByTestId('tab-scratchpad').click();
    await expect(page.getByTestId('scratchpad-view')).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId('scratch-rename-button')).toContainText('BackupSnippet');
  } finally {
    if (app) await app.close().catch(() => undefined);
    await cleanupUserData(userData);
    await rmSync(exportDir, { recursive: true, force: true });
  }
});

test('v0.2.0: закладки, заметки к уроку и сводка обучения', async () => {
  test.setTimeout(240_000);
  mkdirSync(artifactsDir, { recursive: true });
  const userData = mkdtempSync(join(tmpdir(), 'cpplearner e2e study '));
  let app: ElectronApplication | null = null;
  try {
    const launched = await launchApp(userData);
    app = launched.app;
    const page = launched.page;
    await expect(page.getByTestId('toolchain-label')).toContainText(/gcc|clang/, { timeout: 30000 });
    await expect(page.getByTestId('current-lesson-title')).not.toContainText('Загрузка', { timeout: 15000 });

    // Переходим на конкретный урок m1-l04 («Ввод и вывод»), чтобы проверять заметки по его id.
    await page.getByTestId('lesson-link-m1-l04').click();
    await expect(page.getByTestId('current-lesson-title')).toContainText('Ввод и вывод', { timeout: 10000 });

    // Закладок нет: фильтр «Только закладки» показывает пустое состояние.
    await page.getByTestId('bookmarks-filter-toggle').click();
    await expect(page.getByTestId('bookmarks-empty')).toBeVisible({ timeout: 5000 });
    await page.getByTestId('bookmarks-filter-toggle').click();

    // Закладка + заметка + отметка теории.
    await expect(page.getByTestId('lesson-bookmark-toggle')).toHaveAttribute('data-bookmarked', 'false');
    await page.getByTestId('lesson-bookmark-toggle').click();
    await expect(page.getByTestId('lesson-bookmark-toggle')).toHaveAttribute('data-bookmarked', 'true');
    await page.getByTestId('lesson-notes-toggle').click();
    await page.getByTestId('lesson-notes-input').fill('Ключевая мысль урока');
    await expect(page.getByTestId('lesson-notes-status')).toHaveAttribute('data-saved', 'true', { timeout: 8000 });
    await page.getByTestId('mark-theory-read').click();
    await expect(page.getByTestId('practice-view')).toBeVisible({ timeout: 10000 });

    // Заметка привязана к id урока: переключение на другой урок и обратно её сохраняет.
    await page.getByTestId('lesson-link-m1-l05').click();
    await expect(page.getByTestId('current-lesson-title')).not.toContainText('Ввод и вывод', { timeout: 10000 });
    await page.getByTestId('lesson-link-m1-l04').click();
    await expect(page.getByTestId('current-lesson-title')).toContainText('Ввод и вывод', { timeout: 10000 });
    await page.getByTestId('lesson-notes-toggle').click();
    await expect(page.getByTestId('lesson-notes-input')).toHaveValue('Ключевая мысль урока');
    await page.getByTestId('lesson-notes-toggle').click();

    // Фильтр «Только закладки»: виден только закладки (m1-l04), m2 отсутствует.
    await page.getByTestId('bookmarks-filter-toggle').click();
    await expect(page.getByTestId('bookmarks-filter-toggle')).toHaveAttribute('data-active', 'true');
    await expect(page.getByTestId('lesson-link-m1-l04')).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId('lesson-link-m1-l05')).toHaveCount(0);
    await expect(page.getByTestId('module-m2')).toHaveCount(0);
    await shot(page, '45-bookmarks.png');
    await page.getByTestId('bookmarks-filter-toggle').click();

    // Сводка обучения: серия дней, модули, закладки/заметки, переход к бэкапу.
    await page.getByTestId('open-summary').click();
    await expect(page.getByTestId('study-summary')).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId('summary-streak')).toContainText('1');
    await expect(page.getByTestId('summary-extras')).toContainText('закладок: 1');
    await expect(page.getByTestId('summary-notes-count')).toContainText('Заметок к урокам:');
    await expect(page.getByTestId('summary-module-m1')).toBeVisible();
    await expect(page.getByTestId('summary-module-m5')).toBeVisible();
    await shot(page, '46-summary.png');
    await page.getByTestId('summary-open-backup').click();
    await expect(page.getByTestId('settings-modal')).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId('backup-section')).toBeVisible();
  } finally {
    if (app) await app.close().catch(() => undefined);
    await cleanupUserData(userData);
  }
});