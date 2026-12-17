import React, { useEffect, useState } from 'react';
import { AlertTriangle, Keyboard, Save } from 'lucide-react';
import type { HotkeyStatus } from '@shared/domain';
import { useCourseStore } from '../../store/useCourseStore';
import { cn } from '../../lib/cn';
import { Button } from '../ui/Button';
import { SettingsSection } from './SettingsSection';

function humanize(accelerator: string): string {
  return accelerator
    .replace('CommandOrControl', 'Ctrl')
    .replace('CmdOrCtrl', 'Ctrl')
    .replace(/\+/g, ' + ');
}

export function HotkeysSection(): React.JSX.Element {
  const settings = useCourseStore((s) => s.settings.hotkeys);
  const updateSettings = useCourseStore((s) => s.updateSettings);
  const showToast = useCourseStore((s) => s.showToast);
  const [status, setStatus] = useState<HotkeyStatus | null>(null);
  const [enabled, setEnabled] = useState(settings.enabled);
  const [toggleOverlay, setToggleOverlay] = useState(settings.toggleOverlay);
  const [explainScreen, setExplainScreen] = useState(settings.explainScreen);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setEnabled(settings.enabled);
    setToggleOverlay(settings.toggleOverlay);
    setExplainScreen(settings.explainScreen);
  }, [settings.enabled, settings.toggleOverlay, settings.explainScreen]);

  useEffect(() => {
    let cancelled = false;
    void window.api.hotkeys
      .status()
      .then((res) => {
        if (!cancelled) setStatus(res);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [settings.enabled, settings.toggleOverlay, settings.explainScreen]);

  const save = async (): Promise<void> => {
    setSaving(true);
    try {
      await updateSettings({ hotkeys: { enabled, toggleOverlay: toggleOverlay.trim(), explainScreen: explainScreen.trim() } });
      const res = await window.api.hotkeys.update({ enabled, toggleOverlay: toggleOverlay.trim(), explainScreen: explainScreen.trim() });
      setStatus(res);
      if (res.warning) showToast(res.warning, 'error');
      else showToast('Горячие клавиши сохранены', 'success');
    } catch (error) {
      showToast(`Не удалось сохранить хоткеи: ${error instanceof Error ? error.message : String(error)}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  const warning = status?.warning ?? null;

  return (
    <SettingsSection icon={Keyboard} title="Глобальные горячие клавиши" testId="hotkeys-section">
      <p className="text-xs leading-relaxed text-muted">
        Работают даже когда CppLearner свёрнут. Указывайте сочетание в формате Electron, например{' '}
        <span className="font-mono text-fg/80">CommandOrControl+Shift+Space</span>. Если сочетание занято другой программой,
        оно не регистрируется — появится предупреждение.
      </p>

      <div className="mt-3 flex items-center justify-between gap-4 rounded-xl border border-border bg-surface p-3">
        <div>
          <div className="text-xs font-medium text-fg">Включить глобальные хоткеи</div>
          <div className="mt-0.5 text-[11px] text-muted">Отключите, чтобы не регистрировать сочетания в системе.</div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Включить глобальные горячие клавиши"
          data-testid="hotkeys-enabled-toggle"
          onClick={() => setEnabled(!enabled)}
          className={cn(
            'relative h-6 w-11 shrink-0 rounded-full border transition-colors',
            enabled ? 'border-accent/60 bg-accent/70' : 'border-border bg-surface-2'
          )}
        >
          <span
            className={cn(
              'absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all',
              enabled ? 'left-[22px]' : 'left-0.5'
            )}
          />
        </button>
      </div>

      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <div>
          <label htmlFor="hotkey-toggle-overlay" className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-muted">
            Вызов / скрытие оверлея
          </label>
          <input
            id="hotkey-toggle-overlay"
            data-testid="hotkey-toggle-overlay-input"
            value={toggleOverlay}
            onChange={(e) => setToggleOverlay(e.target.value)}
            spellCheck={false}
            placeholder="CommandOrControl+Shift+Space"
            className="w-full rounded-xl border border-border bg-surface px-3 py-2 font-mono text-xs text-fg outline-none focus:border-accent/60"
          />
          <div className="mt-1 flex items-center gap-2 text-[11px] text-muted">
            <span>{humanize(toggleOverlay)}</span>
            {status && status.enabled && (
              <StateBadge state={status.toggleOverlayState} testId="hotkey-toggle-overlay-state" />
            )}
          </div>
        </div>
        <div>
          <label htmlFor="hotkey-explain-screen" className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-muted">
            «Объяснить экран / буфер»
          </label>
          <input
            id="hotkey-explain-screen"
            data-testid="hotkey-explain-screen-input"
            value={explainScreen}
            onChange={(e) => setExplainScreen(e.target.value)}
            spellCheck={false}
            placeholder="CommandOrControl+Shift+E"
            className="w-full rounded-xl border border-border bg-surface px-3 py-2 font-mono text-xs text-fg outline-none focus:border-accent/60"
          />
          <div className="mt-1 flex items-center gap-2 text-[11px] text-muted">
            <span>{humanize(explainScreen)}</span>
            {status && status.enabled && (
              <StateBadge state={status.explainScreenState} testId="hotkey-explain-screen-state" />
            )}
          </div>
        </div>
      </div>

      {warning && (
        <div
          data-testid="hotkeys-warning"
          className="mt-2.5 flex items-start gap-2 rounded-xl border border-warning/35 bg-warning/10 px-3 py-2 text-[11px] leading-relaxed text-warning"
        >
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          <span>{warning}</span>
        </div>
      )}

      <div className="mt-3">
        <Button size="sm" variant="primary" data-testid="hotkeys-save" loading={saving} onClick={() => void save()}>
          {!saving && <Save size={14} />} Сохранить хоткеи
        </Button>
      </div>
    </SettingsSection>
  );
}

function StateBadge({
  state,
  testId
}: {
  state: HotkeyStatus['toggleOverlayState'];
  testId: string;
}): React.JSX.Element {
  const map: Record<typeof state, { label: string; cls: string }> = {
    ok: { label: 'зарегистрировано', cls: 'bg-success/15 text-success ring-success/30' },
    conflict: { label: 'занято', cls: 'bg-danger/15 text-danger ring-danger/30' },
    invalid: { label: 'некорректно', cls: 'bg-warning/15 text-warning ring-warning/30' },
    disabled: { label: 'выключено', cls: 'bg-surface-2 text-muted ring-border' }
  };
  const cfg = map[state];
  return (
    <span data-testid={testId} data-state={state} className={cn('rounded-full px-1.5 py-0.5 text-[10px] font-medium ring-1', cfg.cls)}>
      {cfg.label}
    </span>
  );
}
