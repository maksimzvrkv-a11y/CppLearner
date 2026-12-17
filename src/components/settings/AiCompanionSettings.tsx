import React, { useEffect, useRef, useState } from 'react';
import { Bot, CheckCircle2, ImagePlus, KeyRound, PawPrint, PlugZap, Save, Trash2, XCircle } from 'lucide-react';
import {
  AI_PROVIDER_DEFAULTS,
  type AiProviderKind,
  type AiStatus,
  type CompanionModeSetting,
  type CompanionPreset
} from '@shared/domain';
import { useCourseStore } from '../../store/useCourseStore';
import { useCompanionStore } from '../../store/useCompanionStore';
import { drawPreset, SPRITE_SIZE, SPRITE_NAMES, type SpriteId } from '../../lib/pixelArt';
import { loadImageFile, pixelizeImageToDataUrl } from '../../lib/pixelizeCanvas';
import { cn } from '../../lib/cn';
import { Button } from '../ui/Button';
import { SettingsSection } from './SettingsSection';

const PRESETS: { id: CompanionPreset; label: string }[] = [
  { id: 'cat', label: 'Кот' },
  { id: 'fox', label: 'Лиса' },
  { id: 'owl', label: 'Сова' },
  { id: 'custom', label: 'Своя картинка' }
];

function Toggle({
  checked,
  onChange,
  testId,
  label
}: {
  checked: boolean;
  onChange: () => void;
  testId: string;
  label: string;
}): React.JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      data-testid={testId}
      onClick={onChange}
      className={cn(
        'relative h-6 w-11 shrink-0 rounded-full border transition-colors',
        checked ? 'border-accent/60 bg-accent/70' : 'border-border bg-surface-2'
      )}
    >
      <span
        className={cn(
          'absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all',
          checked ? 'left-[22px]' : 'left-0.5'
        )}
      />
    </button>
  );
}

export function CompanionSettingsSection(): React.JSX.Element {
  const settings = useCourseStore((s) => s.settings.companion);
  const resolved = useCompanionStore((s) => s.status);
  const updateCompanionSettings = useCompanionStore((s) => s.updateCompanionSettings);
  const [customError, setCustomError] = useState<string | null>(null);
  const [customBusy, setCustomBusy] = useState(false);
  const previewRef = useRef<HTMLCanvasElement | null>(null);

  const usesCustom = settings.preset === 'custom' && Boolean(settings.customImage);
  const spriteId: SpriteId = settings.preset === 'fox' ? 'fox' : settings.preset === 'owl' ? 'owl' : 'cat';
  const resolvedMode = resolved?.resolvedMode ?? (settings.mode === 'widget' ? 'widget' : 'overlay');
  const overlaySupported = resolved?.overlaySupported ?? true;

  useEffect(() => {
    if (usesCustom) return;
    const canvas = previewRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    drawPreset(ctx, spriteId, false);
  }, [usesCustom, spriteId]);

  const handleFile = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    setCustomError(null);
    setCustomBusy(true);
    try {
      const img = await loadImageFile(file);
      const dataUrl = pixelizeImageToDataUrl(img, 24);
      await updateCompanionSettings({ preset: 'custom', customImage: dataUrl });
    } catch (error) {
      setCustomError(error instanceof Error ? error.message : String(error));
    } finally {
      setCustomBusy(false);
    }
  };

  return (
    <SettingsSection icon={PawPrint} title="Пиксельный компаньон" testId="companion-settings-section">
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="text-sm text-fg">Показывать компаньона</div>
          <div className="mt-0.5 text-xs text-muted">
            Пиксельный наставник живёт поверх окон или во встроенном виджете. Клик по нему или Ctrl+Shift+E — «Объясни».
          </div>
        </div>
        <Toggle
          checked={settings.enabled}
          onChange={() => void updateCompanionSettings({ enabled: !settings.enabled })}
          testId="companion-enabled"
          label="Показывать компаньона"
        />
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <div>
          <label htmlFor="companion-mode" className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-muted">
            Режим отображения
          </label>
          <select
            id="companion-mode"
            data-testid="companion-mode"
            value={settings.mode}
            onChange={(event) =>
              void updateCompanionSettings({ mode: event.target.value as CompanionModeSetting })
            }
            className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-xs text-fg outline-none focus:border-accent/60"
          >
            <option value="auto">Авто (оверлей, иначе виджет)</option>
            <option value="overlay">Оверлей поверх окон</option>
            <option value="widget">Встроенный виджет</option>
          </select>
          <div className="mt-1 text-[11px] text-muted" data-testid="companion-resolved-mode" data-mode={resolvedMode}>
            Сейчас: {resolvedMode === 'overlay' ? 'прозрачный оверлей поверх окон' : 'встроенный виджет'}
            {!overlaySupported && settings.mode !== 'widget'
              ? ' — автоматический fallback: ОС не поддерживает прозрачные оверлеи (Wayland)'
              : ''}
          </div>
        </div>

        <div>
          <label htmlFor="companion-preset" className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-muted">
            Персонаж
          </label>
          <div className="flex items-center gap-2">
            <select
              id="companion-preset"
              data-testid="companion-preset"
              value={settings.preset}
              onChange={(event) => {
                setCustomError(null);
                void updateCompanionSettings({ preset: event.target.value as CompanionPreset });
              }}
              className="min-w-0 flex-1 rounded-xl border border-border bg-surface px-3 py-2 text-xs text-fg outline-none focus:border-accent/60"
            >
              {PRESETS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
            <div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl border border-border bg-surface">
              {usesCustom && settings.customImage ? (
                <img
                  src={settings.customImage}
                  alt="Пиксельный персонаж"
                  data-testid="companion-custom-preview"
                  className="h-9 w-9"
                  style={{ imageRendering: 'pixelated' }}
                />
              ) : (
                <canvas
                  ref={previewRef}
                  width={SPRITE_SIZE}
                  height={SPRITE_SIZE}
                  data-testid="companion-preset-preview"
                  className="h-9 w-9"
                  style={{ imageRendering: 'pixelated' }}
                  aria-label={`Пресет: ${settings.preset !== 'custom' ? SPRITE_NAMES[spriteId] : 'Кот'}`}
                />
              )}
            </div>
          </div>
          <div className="mt-1 text-[11px] text-muted">Встроенные: {PRESETS.slice(0, 3).map((p) => p.label).join(', ')}</div>
        </div>
      </div>

      <div className="mt-4">
        <label className="mb-1 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-muted" htmlFor="companion-custom-file">
          <ImagePlus size={13} /> Своя картинка (пикселизируется на Canvas до 24×24)
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <input
            id="companion-custom-file"
            type="file"
            accept="image/*"
            data-testid="companion-custom-image"
            disabled={customBusy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              void handleFile(file).finally(() => {
                event.target.value = '';
              });
            }}
            className="min-w-0 flex-1 rounded-xl border border-border bg-surface px-2.5 py-2 text-xs text-muted file:mr-2 file:rounded-lg file:border-0 file:bg-surface-2 file:px-2 file:py-1 file:text-xs file:text-fg"
          />
          {settings.customImage && (
            <Button
              size="sm"
              variant="ghost"
              data-testid="companion-custom-remove"
              onClick={() => void updateCompanionSettings({ preset: 'cat', customImage: null })}
            >
              <Trash2 size={13} /> Убрать
            </Button>
          )}
        </div>
        {customError && (
          <div data-testid="companion-custom-error" className="mt-1.5 text-xs text-danger">
            {customError}
          </div>
        )}
        {usesCustom && <div className="mt-1.5 text-[11px] text-success">Своя картинка применена (image-rendering: pixelated).</div>}
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface p-3">
          <div>
            <div className="text-xs font-medium text-fg">Поверх всех окон</div>
            <div className="mt-0.5 text-[11px] text-muted">Окно компаньона остаётся видимым в браузере и VS Code.</div>
          </div>
          <Toggle
            checked={settings.alwaysOnTop}
            onChange={() => void updateCompanionSettings({ alwaysOnTop: !settings.alwaysOnTop })}
            testId="companion-always-on-top"
            label="Поверх всех окон"
          />
        </div>
        <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface p-3">
          <div>
            <div className="text-xs font-medium text-fg">Компактный режим</div>
            <div className="mt-0.5 text-[11px] text-muted">Только персонаж, чтобы не мешать коду.</div>
          </div>
          <Toggle
            checked={settings.compact}
            onChange={() => void updateCompanionSettings({ compact: !settings.compact })}
            testId="companion-compact"
            label="Компактный режим"
          />
        </div>
      </div>

      <div className="mt-4 flex items-center gap-3">
        <label htmlFor="companion-scale" className="shrink-0 text-xs text-muted">
          Масштаб: <span className="font-mono text-fg/80">{Math.round(settings.scale * 100)}%</span>
        </label>
        <input
          id="companion-scale"
          data-testid="companion-scale"
          type="range"
          min={0.7}
          max={1.6}
          step={0.1}
          value={settings.scale}
          onChange={(event) => void updateCompanionSettings({ scale: Number(event.target.value) })}
          className="h-1.5 flex-1 accent-[rgb(var(--accent))]"
        />
      </div>
    </SettingsSection>
  );
}

export function AiSettingsSection(): React.JSX.Element {
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null);
  const [provider, setProvider] = useState<AiProviderKind>('ollama');
  const [baseUrl, setBaseUrl] = useState('');
  const [model, setModel] = useState('');
  const [timeoutMs, setTimeoutMs] = useState(30000);
  const [visionEnabled, setVisionEnabled] = useState(false);
  const [keyInput, setKeyInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [keyBusy, setKeyBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void window.api.ai
      .status()
      .then((status) => {
        if (cancelled) return;
        setAiStatus(status);
        setProvider(status.settings.provider);
        setBaseUrl(status.settings.baseUrl);
        setModel(status.settings.model);
        setTimeoutMs(status.settings.timeoutMs);
        setVisionEnabled(status.settings.visionEnabled);
      })
      .catch((error: unknown) => {
        if (!cancelled) setMessage({ ok: false, text: error instanceof Error ? error.message : String(error) });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const applyStatus = (status: AiStatus): void => {
    setAiStatus(status);
    useCourseStore.setState((state) => ({ settings: { ...state.settings, ai: status.settings } }));
  };

  const handleProviderChange = (next: AiProviderKind): void => {
    const prevDefaults = AI_PROVIDER_DEFAULTS[provider];
    const nextDefaults = AI_PROVIDER_DEFAULTS[next];
    // Подставляем дефолты нового провайдера, если пользователь не вводил свои значения.
    if (!baseUrl.trim() || baseUrl.trim() === prevDefaults.baseUrl) setBaseUrl(nextDefaults.baseUrl);
    if (!model.trim() || model.trim() === prevDefaults.model) setModel(nextDefaults.model);
    setProvider(next);
    setTestResult(null);
    setMessage(null);
  };

  const handleSave = async (): Promise<void> => {
    setSaving(true);
    setMessage(null);
    try {
      let status = await window.api.ai.update({ provider, baseUrl, model, timeoutMs, visionEnabled });
      if (keyInput.trim().length > 0) {
        status = await window.api.ai.setApiKey(keyInput.trim());
        setKeyInput('');
      }
      applyStatus(status);
      setMessage({ ok: true, text: 'Настройки ИИ сохранены.' });
    } catch (error) {
      setMessage({ ok: false, text: error instanceof Error ? error.message : String(error) });
      // Обновим статус, чтобы показать актуальное состояние ключа (например, отказ safeStorage).
      try {
        applyStatus(await window.api.ai.status());
      } catch {
        /* игнорируем вторичную ошибку */
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSaveKey = async (): Promise<void> => {
    if (keyInput.trim().length === 0) return;
    setKeyBusy(true);
    setMessage(null);
    try {
      const status = await window.api.ai.setApiKey(keyInput.trim());
      applyStatus(status);
      setKeyInput('');
      setMessage({ ok: true, text: 'API-ключ сохранён в зашифрованном виде (safeStorage).' });
    } catch (error) {
      setMessage({ ok: false, text: error instanceof Error ? error.message : String(error) });
    } finally {
      setKeyBusy(false);
    }
  };

  const handleClearKey = async (): Promise<void> => {
    setKeyBusy(true);
    setMessage(null);
    try {
      const status = await window.api.ai.setApiKey(null);
      applyStatus(status);
      setMessage({ ok: true, text: 'API-ключ удалён.' });
    } catch (error) {
      setMessage({ ok: false, text: error instanceof Error ? error.message : String(error) });
    } finally {
      setKeyBusy(false);
    }
  };

  const handleTest = async (): Promise<void> => {
    setTesting(true);
    setTestResult(null);
    try {
      // Перед проверкой сохраняем введённые параметры, чтобы тестировать именно их.
      const status = await window.api.ai.update({ provider, baseUrl, model, timeoutMs });
      applyStatus(status);
      const res = await window.api.ai.testConnection();
      setTestResult({ ok: res.ok, text: res.message });
    } catch (error) {
      setTestResult({ ok: false, text: error instanceof Error ? error.message : String(error) });
    } finally {
      setTesting(false);
    }
  };

  const hasKey = Boolean(aiStatus?.hasApiKey);
  const encryptionAvailable = aiStatus?.encryptionAvailable ?? true;

  return (
    <SettingsSection icon={Bot} title="ИИ-наставник: Ollama или облачный API-ключ" testId="ai-settings-section">
      <p className="mb-3 text-xs leading-relaxed text-muted">
        Единый OpenAI-совместимый клиент. Локальные Ollama и LM Studio работают офлайн и бесплатно; облачный провайдер
        (DeepSeek, OpenRouter, Gemini и др.) требует Base URL, модель и API-ключ. Ключ шифруется средствами ОС
        (safeStorage) и не хранится в открытом виде.
      </p>

      <div className="grid gap-3 md:grid-cols-[160px_1fr_1fr]">
        <div>
          <label htmlFor="ai-provider" className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-muted">
            Провайдер
          </label>
          <select
            id="ai-provider"
            data-testid="ai-provider"
            value={provider}
            onChange={(event) => handleProviderChange(event.target.value as AiProviderKind)}
            className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-xs text-fg outline-none focus:border-accent/60"
          >
            <option value="ollama">Локальная Ollama</option>
            <option value="lmstudio">LM Studio (локально)</option>
            <option value="cloud">Облачный API</option>
          </select>
        </div>
        <div>
          <label htmlFor="ai-base-url" className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-muted">
            Base URL
          </label>
          <input
            id="ai-base-url"
            data-testid="ai-base-url"
            value={baseUrl}
            onChange={(event) => setBaseUrl(event.target.value)}
            placeholder={AI_PROVIDER_DEFAULTS[provider].baseUrl}
            spellCheck={false}
            className="w-full rounded-xl border border-border bg-surface px-3 py-2 font-mono text-xs text-fg outline-none focus:border-accent/60"
          />
        </div>
        <div>
          <label htmlFor="ai-model" className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-muted">
            Модель
          </label>
          <input
            id="ai-model"
            data-testid="ai-model"
            value={model}
            onChange={(event) => setModel(event.target.value)}
            placeholder={AI_PROVIDER_DEFAULTS[provider].model}
            spellCheck={false}
            className="w-full rounded-xl border border-border bg-surface px-3 py-2 font-mono text-xs text-fg outline-none focus:border-accent/60"
          />
        </div>
      </div>

      {provider === 'lmstudio' && (
        <div
          data-testid="ai-provider-hint"
          className="mt-2.5 rounded-xl border border-border bg-surface px-3 py-2 text-[11px] leading-relaxed text-muted"
        >
          LM Studio: откройте вкладку <span className="font-medium text-fg/80">Model Server</span> (Developer → Local
          Server), включите локальный сервер и загрузите модель. Base URL по умолчанию —{' '}
          <span className="font-mono text-fg/80">http://127.0.0.1:1234/v1</span>; адрес без <span className="font-mono">/v1</span>{' '}
          нормализуется автоматически. API-ключ необязателен: без него запросы идут без заголовка Authorization.
        </div>
      )}

      <div className="mt-3 grid gap-3 md:grid-cols-[1fr_180px]">
        <div>
          <label htmlFor="ai-api-key" className="mb-1 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-muted">
            <KeyRound size={12} /> API-ключ{' '}
            {provider === 'cloud'
              ? '(обязателен для облачного провайдера)'
              : provider === 'lmstudio'
                ? '(необязателен для LM Studio)'
                : '(необязателен для локальной Ollama)'}
          </label>
          <input
            id="ai-api-key"
            data-testid="ai-api-key"
            type="password"
            autoComplete="off"
            value={keyInput}
            onChange={(event) => setKeyInput(event.target.value)}
            placeholder={
              hasKey
                ? 'Ключ сохранён — введите новый, чтобы заменить'
                : provider === 'cloud'
                  ? 'sk-...'
                  : 'необязательно'
            }
            spellCheck={false}
            className="w-full rounded-xl border border-border bg-surface px-3 py-2 font-mono text-xs text-fg outline-none focus:border-accent/60"
          />
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              data-testid="ai-save-key"
              loading={keyBusy}
              disabled={keyInput.trim().length === 0}
              onClick={() => void handleSaveKey()}
            >
              Сохранить ключ
            </Button>
            {hasKey && (
              <Button size="sm" variant="ghost" data-testid="ai-clear-key" loading={keyBusy} onClick={() => void handleClearKey()}>
                <Trash2 size={13} /> Удалить ключ
              </Button>
            )}
            <span
              data-testid="ai-key-status"
              data-has-key={hasKey ? 'true' : 'false'}
              className={cn('text-[11px]', hasKey ? 'text-success' : 'text-muted')}
            >
              {hasKey ? 'Ключ сохранён (зашифрован)' : 'Ключ не задан'}
            </span>
          </div>
          {!encryptionAvailable && (
            <div className="mt-1.5 text-[11px] text-warning" data-testid="ai-encryption-warning">
              Шифрование ОС (safeStorage) недоступно — ключ не будет сохранён. Настройте системное хранилище ключей или
              используйте локальную Ollama.
            </div>
          )}
        </div>
        <div>
          <label htmlFor="ai-timeout" className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-muted">
            Таймаут ответа
          </label>
          <select
            id="ai-timeout"
            data-testid="ai-timeout"
            value={timeoutMs}
            onChange={(event) => setTimeoutMs(Number(event.target.value))}
            className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-xs text-fg outline-none focus:border-accent/60"
          >
            {Array.from(new Set([15000, 30000, 60000, 120000, timeoutMs]))
              .sort((a, b) => a - b)
              .map((value) => (
                <option key={value} value={value}>
                  {value / 1000} с
                </option>
              ))}
          </select>
        </div>
      </div>

      <div className="mt-3 flex items-center justify-between gap-4 rounded-xl border border-border bg-surface p-3">
        <div>
          <div className="text-xs font-medium text-fg">Модель поддерживает изображения (Vision)</div>
          <div className="mt-0.5 text-[11px] leading-relaxed text-muted">
            Включите, если модель принимает картинки (например, gpt-4o / qwen2.5-vl). Тогда «Объяснить экран/буфер»
            отправит скриншот экрана как image_url. Для текстовых моделей вместо скриншота используется текст из буфера обмена.
          </div>
        </div>
        <Toggle
          checked={visionEnabled}
          onChange={() => setVisionEnabled(!visionEnabled)}
          testId="ai-vision-toggle"
          label="Модель поддерживает изображения (Vision)"
        />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="primary" data-testid="ai-save" loading={saving} onClick={() => void handleSave()}>
          {!saving && <Save size={14} />} Сохранить настройки ИИ
        </Button>
        <Button size="sm" variant="secondary" data-testid="ai-test-connection" loading={testing} onClick={() => void handleTest()}>
          {!testing && <PlugZap size={14} />} Проверить подключение
        </Button>
      </div>

      {message && (
        <div
          data-testid="ai-status-message"
          data-ok={message.ok ? 'true' : 'false'}
          className={cn(
            'mt-2.5 flex items-start gap-2 rounded-xl border px-3 py-2 text-xs',
            message.ok ? 'border-success/35 bg-success/5 text-success' : 'border-danger/40 bg-danger/10 text-danger'
          )}
        >
          {message.ok ? <CheckCircle2 size={14} className="mt-0.5 shrink-0" /> : <XCircle size={14} className="mt-0.5 shrink-0" />}
          <span className="min-w-0 break-words">{message.text}</span>
        </div>
      )}

      {testResult && (
        <div
          data-testid="ai-test-result"
          data-ok={testResult.ok ? 'true' : 'false'}
          className={cn(
            'mt-2.5 flex items-start gap-2 rounded-xl border px-3 py-2 text-xs',
            testResult.ok ? 'border-success/35 bg-success/5 text-success' : 'border-danger/40 bg-danger/10 text-danger'
          )}
        >
          {testResult.ok ? <CheckCircle2 size={14} className="mt-0.5 shrink-0" /> : <XCircle size={14} className="mt-0.5 shrink-0" />}
          <span className="min-w-0 break-words">{testResult.text}</span>
        </div>
      )}
    </SettingsSection>
  );
}
