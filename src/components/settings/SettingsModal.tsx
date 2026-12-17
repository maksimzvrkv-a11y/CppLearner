import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  FileSearch,
  FolderSearch,
  Gauge,
  Info,
  Palette,
  RefreshCw,
  Save,
  ShieldAlert,
  Trash2,
  XCircle
} from 'lucide-react';
import type { AppInfo, ToolchainValidation } from '@shared/ipc-contracts';
import type { ThemeMode } from '@shared/domain';
import { useCourseStore } from '../../store/useCourseStore';
import { useToolsStore } from '../../store/useToolsStore';
import { courseStats } from '../../lib/progress';
import { shortPath } from '../../lib/format';
import { cn } from '../../lib/cn';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { SettingsSection as Section } from './SettingsSection';
import { AiSettingsSection, CompanionSettingsSection } from './AiCompanionSettings';
import { BackupSection } from './BackupSection';
import { HotkeysSection } from './HotkeysSection';

const THEMES: { id: ThemeMode; label: string; hint?: string }[] = [
  { id: 'dark', label: 'Тёмная' },
  { id: 'light', label: 'Светлая' },
  { id: 'system', label: 'Системная' },
  { id: 'nord', label: 'Nord', hint: 'холодный север' },
  { id: 'dracula', label: 'Dracula', hint: 'графит + фиолетовый' },
  { id: 'monokai', label: 'Monokai', hint: 'янтарь + зелень' },
  { id: 'forest', label: 'Forest', hint: 'изумруд' }
];

export function SettingsModal({
  open,
  onOpenChange
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}): React.JSX.Element {
  const settings = useCourseStore((s) => s.settings);
  const toolchain = useCourseStore((s) => s.toolchain);
  const course = useCourseStore((s) => s.course);
  const progress = useCourseStore((s) => s.progress);
  const updateSettings = useCourseStore((s) => s.updateSettings);
  const refreshToolchain = useCourseStore((s) => s.refreshToolchain);
  const setCompilerPath = useCourseStore((s) => s.setCompilerPath);
  const setToolPath = useCourseStore((s) => s.setToolPath);
  const validateCompilerPath = useCourseStore((s) => s.validateCompilerPath);
  const resetProgress = useCourseStore((s) => s.resetProgress);
  const sanitizers = useToolsStore((s) => s.sanitizers);
  const sanitizersChecked = useToolsStore((s) => s.sanitizersChecked);
  const checkSanitizers = useToolsStore((s) => s.checkSanitizers);

  const [pathInput, setPathInput] = useState('');
  const [tidyPathInput, setTidyPathInput] = useState('');
  const [formatPathInput, setFormatPathInput] = useState('');
  const [validation, setValidation] = useState<ToolchainValidation | null>(null);
  const [validating, setValidating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);

  useEffect(() => {
    if (!open) return;
    setValidation(null);
    setConfirmReset(false);
    setPathInput(settings.compilerPath ?? toolchain?.compiler?.path ?? '');
    setTidyPathInput(settings.clangTidyPath ?? toolchain?.clangTidy?.path ?? '');
    setFormatPathInput(settings.clangFormatPath ?? toolchain?.clangFormat?.path ?? '');
    void window.api.app
      .info()
      .then(setAppInfo)
      .catch(() => setAppInfo(null));
    if (!sanitizersChecked) void checkSanitizers();
    // Переход к разделу «Бэкап и перенос» из сводки обучения.
    const timer = window.setTimeout(() => {
      if (!backupScrollRef.current) return;
      backupScrollRef.current = false;
      document.getElementById('backup-section')?.scrollIntoView({ block: 'start' });
    }, 160);
    return () => window.clearTimeout(timer);
  }, [open, settings.compilerPath, settings.clangTidyPath, settings.clangFormatPath, toolchain?.compiler?.path, toolchain?.clangTidy?.path, toolchain?.clangFormat?.path]);

  const backupScrollRef = useRef(false);
  useEffect(() => {
    const onOpenBackup = (): void => {
      backupScrollRef.current = true;
    };
    window.addEventListener('cpplearner:open-backup', onOpenBackup);
    return () => window.removeEventListener('cpplearner:open-backup', onOpenBackup);
  }, []);

  const toolsSanitizers = sanitizers;

  const stats = courseStats(course, progress);

  const handleValidate = async (): Promise<void> => {
    const path = pathInput.trim();
    if (!path) {
      setValidation({ ok: false, error: 'Укажите путь к g++ или clang++' });
      return;
    }
    setValidating(true);
    setValidation(null);
    const res = await validateCompilerPath(path);
    setValidation(res);
    setValidating(false);
  };

  const handleSavePath = async (): Promise<void> => {
    const path = pathInput.trim();
    if (!path) return;
    let res = validation;
    if (!res || res.compiler?.path !== path) {
      setValidating(true);
      res = await validateCompilerPath(path);
      setValidation(res);
      setValidating(false);
    }
    if (!res.ok) return;
    setSaving(true);
    await setCompilerPath(path);
    setSaving(false);
    useCourseStore.getState().showToast('Путь к компилятору сохранён', 'success');
  };

  const handleAuto = async (): Promise<void> => {
    setSaving(true);
    await setCompilerPath(null);
    setSaving(false);
    useCourseStore.getState().showToast('Включено автоопределение компилятора', 'info');
  };

  const timeoutOptions = Array.from(new Set([3000, 5000, 10000, settings.runTimeoutMs])).sort((a, b) => a - b);

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Настройки"
      subtitle="Компилятор, оформление, ИИ-компаньон, таймауты и прогресс — всё хранится локально"
    >
      <div className="space-y-4" data-testid="settings-modal">
        <Section icon={Palette} title="Оформление и доступность">
          <div className="flex flex-wrap items-center gap-2">
            {THEMES.map((theme) => (
              <button
                key={theme.id}
                type="button"
                data-testid={`theme-${theme.id}`}
                onClick={() => void updateSettings({ theme: theme.id })}
                className={cn(
                  'rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors',
                  settings.theme === theme.id
                    ? 'border-accent/60 bg-accent/10 text-fg'
                    : 'border-border bg-surface text-muted hover:text-fg'
                )}
              >
                {theme.label}
                {theme.hint && <span className="ml-1 text-[10px] text-muted">{theme.hint}</span>}
              </button>
            ))}
          </div>
          <div className="mt-4 flex items-center justify-between gap-4">
            <div>
              <div className="text-sm text-fg">Упрощённые анимации</div>
              <div className="mt-0.5 text-xs text-muted">
                Быстрые переходы без пружин. Системная настройка «уменьшить движение» учитывается всегда.
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.reducedMotion}
              aria-label="Упрощённые анимации"
              data-testid="reduced-motion-toggle"
              onClick={() => void updateSettings({ reducedMotion: !settings.reducedMotion })}
              className={cn(
                'relative h-6 w-11 shrink-0 rounded-full border transition-colors',
                settings.reducedMotion ? 'border-accent/60 bg-accent/70' : 'border-border bg-surface-2'
              )}
            >
              <span
                className={cn(
                  'absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all',
                  settings.reducedMotion ? 'left-[22px]' : 'left-0.5'
                )}
              />
            </button>
          </div>
        </Section>

        <Section icon={Cpu} title="Компилятор C++">
          {toolchain?.compiler ? (
            <div
              className="flex items-start gap-2.5 rounded-xl border border-success/30 bg-success/5 p-3"
              data-testid="compiler-detected"
            >
              <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-success" />
              <div className="min-w-0 text-xs">
                <div className="text-sm font-medium text-fg">
                  {toolchain.compiler.kind === 'gcc' ? 'GCC (g++)' : 'Clang (clang++)'} {toolchain.compiler.version} ·
                  C++23 поддерживается
                </div>
                <div className="selectable mt-0.5 break-all font-mono text-[11px] text-muted">
                  {toolchain.compiler.path}
                </div>
                <div className="mt-1 text-[11px] text-muted">
                  Режим: {toolchain.compiler.mode === 'wsl' ? `WSL (${toolchain.compiler.distro ?? 'ubuntu'})` : 'локальный'}
                  {' · '}флаги: -std=c++23 -Wall -Wextra -Wpedantic
                </div>
              </div>
            </div>
          ) : toolchain ? (
            <div
              className="flex items-start gap-2.5 rounded-xl border border-danger/40 bg-danger/10 p-3 text-xs"
              data-testid="compiler-missing"
            >
              <XCircle size={16} className="mt-0.5 shrink-0 text-danger" />
              <div>
                <div className="text-sm font-medium text-fg">Компилятор не найден</div>
                <p className="mt-1 leading-relaxed text-fg/80">{toolchain.message}</p>
              </div>
            </div>
          ) : (
            <div className="text-xs text-muted">Поиск компилятора…</div>
          )}

          <div
            className="mt-2.5 flex items-start gap-2.5 rounded-xl border border-border bg-surface p-3 text-xs"
            data-testid="debugger-info"
          >
            {toolchain?.debugger ? (
              <>
                <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-success" />
                <div className="min-w-0">
                  <div className="text-sm font-medium text-fg">
                    Отладчик: gdb {toolchain.debugger.version}
                  </div>
                  <div className="selectable mt-0.5 break-all font-mono text-[11px] text-muted">
                    {toolchain.debugger.path}
                  </div>
                </div>
              </>
            ) : (
              <>
                <XCircle size={15} className="mt-0.5 shrink-0 text-warning" />
                <div className="min-w-0">
                  <div className="text-sm font-medium text-fg">Отладчик gdb не найден</div>
                  <div className="mt-0.5 text-[11px] text-muted">
                    Пошаговая отладка недоступна. MSYS2:{' '}
                    <span className="font-mono">pacman -S mingw-w64-ucrt-x86_64-gdb</span>
                  </div>
                </div>
              </>
            )}
          </div>

          <div className="mt-3 flex flex-col gap-2">
            <label
              htmlFor="compiler-path-input"
              className="text-[11px] font-medium uppercase tracking-wider text-muted"
            >
              Путь к компилятору
            </label>
            <div className="flex flex-wrap gap-2">
              <input
                id="compiler-path-input"
                data-testid="compiler-path-input"
                value={pathInput}
                onChange={(event) => {
                  setPathInput(event.target.value);
                  setValidation(null);
                }}
                placeholder="C:\msys64\ucrt64\bin\g++.exe или /usr/bin/g++"
                spellCheck={false}
                className="min-w-0 flex-1 rounded-xl border border-border bg-surface px-3 py-2 font-mono text-xs text-fg outline-none transition-colors focus:border-accent/60"
              />
              <Button
                size="sm"
                variant="secondary"
                data-testid="compiler-validate-button"
                loading={validating}
                onClick={() => void handleValidate()}
              >
                Проверить
              </Button>
              <Button
                size="sm"
                variant="primary"
                data-testid="compiler-save-button"
                loading={saving}
                onClick={() => void handleSavePath()}
              >
                {!saving && <Save size={14} />} Использовать
              </Button>
            </div>

            {validation && (
              <div
                data-testid="compiler-validation"
                data-ok={validation.ok ? 'true' : 'false'}
                className={cn(
                  'rounded-xl border px-3 py-2 text-xs',
                  validation.ok
                    ? 'border-success/35 bg-success/5 text-success'
                    : 'border-danger/40 bg-danger/10 text-danger'
                )}
              >
                {validation.ok && validation.compiler
                  ? `Компилятор подходит: ${validation.compiler.kind} ${validation.compiler.version} (C++23)`
                  : validation.error}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="ghost"
                data-testid="compiler-refresh-button"
                onClick={() => void refreshToolchain()}
              >
                <RefreshCw size={14} /> Найти заново
              </Button>
              {settings.compilerPath !== null && (
                <Button
                  size="sm"
                  variant="ghost"
                  data-testid="compiler-auto-button"
                  loading={saving}
                  onClick={() => void handleAuto()}
                >
                  <FolderSearch size={14} /> Автоопределение
                </Button>
              )}
              {settings.compilerPath !== null && (
                <span className="text-[11px] text-muted">Сейчас используется ручной путь</span>
              )}
            </div>

            {toolchain && toolchain.candidates.length > 1 && (
              <div className="text-[11px] text-muted">
                Найдено подходящих компиляторов: {toolchain.candidates.length} — выбирается gcc с наибольшей версией.
              </div>
            )}

            {toolchain && toolchain.searched.length > 0 && (
              <details className="text-[11px] text-muted">
                <summary className="cursor-pointer select-none hover:text-fg">
                  Где искали компилятор ({toolchain.searched.length})
                </summary>
                <ul className="mt-1.5 space-y-0.5 font-mono text-[10px]">
                  {toolchain.searched.map((searchedPath, index) => (
                    <li key={`${searchedPath}-${index}`} className="break-all">
                      {shortPath(searchedPath, 96)}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        </Section>

        <Section icon={FileSearch} title="Код-ревью и режим «Под капотом»">
          <div className="grid gap-2.5 text-xs md:grid-cols-2">
            <div
              data-testid="clang-tidy-info"
              className={cn(
                'flex items-start gap-2.5 rounded-xl border p-3',
                toolchain?.clangTidy ? 'border-success/30 bg-success/5' : 'border-border bg-surface'
              )}
            >
              {toolchain?.clangTidy ? (
                <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-success" />
              ) : (
                <XCircle size={15} className="mt-0.5 shrink-0 text-muted" />
              )}
              <div className="min-w-0">
                <div className="text-sm font-medium text-fg">
                  clang-tidy {toolchain?.clangTidy ? `v${toolchain.clangTidy.version}` : 'не найден'}
                </div>
                <div className="mt-0.5 text-[11px] leading-relaxed text-muted">
                  {toolchain?.clangTidy
                    ? `Код-ревью с C++ Core Guidelines: ${toolchain.clangTidy.path}`
                    : 'Код-ревью недоступно. MSYS2: pacman -S mingw-w64-ucrt-x86_64-clang-tools-extra'}
                </div>
              </div>
            </div>

            <div
              data-testid="clang-format-info"
              className={cn(
                'flex items-start gap-2.5 rounded-xl border p-3',
                toolchain?.clangFormat ? 'border-success/30 bg-success/5' : 'border-border bg-surface'
              )}
            >
              {toolchain?.clangFormat ? (
                <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-success" />
              ) : (
                <XCircle size={15} className="mt-0.5 shrink-0 text-muted" />
              )}
              <div className="min-w-0">
                <div className="text-sm font-medium text-fg">
                  clang-format {toolchain?.clangFormat ? `v${toolchain.clangFormat.version}` : 'не найден'}
                </div>
                <div className="mt-0.5 text-[11px] leading-relaxed text-muted">
                  {toolchain?.clangFormat
                    ? `Форматирование: ${toolchain.clangFormat.path}`
                    : 'Форматирование недоступно. Установите clang-tools-extra в MSYS2.'}
                </div>
              </div>
            </div>
          </div>

          <div className="mt-3 grid gap-2 md:grid-cols-2">
            <div>
              <label
                htmlFor="clang-tidy-path-input"
                className="text-[11px] font-medium uppercase tracking-wider text-muted"
              >
                Путь к clang-tidy
              </label>
              <div className="mt-1 flex gap-1.5">
                <input
                  id="clang-tidy-path-input"
                  data-testid="clang-tidy-path-input"
                  value={tidyPathInput}
                  onChange={(event) => setTidyPathInput(event.target.value)}
                  placeholder="C:\msys64\ucrt64\bin\clang-tidy.exe или /usr/bin/clang-tidy"
                  spellCheck={false}
                  className="min-w-0 flex-1 rounded-xl border border-border bg-surface px-3 py-1.5 font-mono text-[11px] text-fg outline-none transition-colors focus:border-accent/60"
                />
                <Button
                  size="sm"
                  variant="secondary"
                  data-testid="clang-tidy-path-save"
                  onClick={() => {
                    const value = tidyPathInput.trim();
                    void setToolPath('clangTidyPath', value.length > 0 ? value : null);
                    useCourseStore.getState().showToast(value ? 'Путь к clang-tidy сохранён' : 'clang-tidy: автоопределение', 'info');
                  }}
                >
                  <Save size={13} />
                </Button>
              </div>
            </div>
            <div>
              <label
                htmlFor="clang-format-path-input"
                className="text-[11px] font-medium uppercase tracking-wider text-muted"
              >
                Путь к clang-format
              </label>
              <div className="mt-1 flex gap-1.5">
                <input
                  id="clang-format-path-input"
                  data-testid="clang-format-path-input"
                  value={formatPathInput}
                  onChange={(event) => setFormatPathInput(event.target.value)}
                  placeholder="C:\msys64\ucrt64\bin\clang-format.exe или /usr/bin/clang-format"
                  spellCheck={false}
                  className="min-w-0 flex-1 rounded-xl border border-border bg-surface px-3 py-1.5 font-mono text-[11px] text-fg outline-none transition-colors focus:border-accent/60"
                />
                <Button
                  size="sm"
                  variant="secondary"
                  data-testid="clang-format-path-save"
                  onClick={() => {
                    const value = formatPathInput.trim();
                    void setToolPath('clangFormatPath', value.length > 0 ? value : null);
                    useCourseStore.getState().showToast(value ? 'Путь к clang-format сохранён' : 'clang-format: автоопределение', 'info');
                  }}
                >
                  <Save size={13} />
                </Button>
              </div>
            </div>
          </div>

          <div className="mt-3 flex items-center justify-between gap-4 rounded-xl border border-border bg-surface p-3">
            <div>
              <div className="flex items-center gap-2 text-sm text-fg">
                <ShieldAlert size={14} className="text-accent" /> Санитайзеры ASan/UBSan
              </div>
              <div className="mt-1 text-xs leading-relaxed text-muted">
                Добавлять <span className="font-mono">-fsanitize=address,undefined</span> при компиляции и запуске.
                Ловит утечки памяти, выход за границы массива и неопределённое поведение.
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.sanitizersEnabled}
              aria-label="Санитайзеры ASan/UBSan"
              data-testid="sanitizers-toggle"
              onClick={() => void updateSettings({ sanitizersEnabled: !settings.sanitizersEnabled })}
              disabled={!toolsSanitizers.supported}
              className={cn(
                'relative h-6 w-11 shrink-0 rounded-full border transition-colors',
                settings.sanitizersEnabled && toolsSanitizers.supported
                  ? 'border-accent/60 bg-accent/70'
                  : 'border-border bg-surface-2',
                !toolsSanitizers.supported && 'cursor-not-allowed opacity-40'
              )}
            >
              <span
                className={cn(
                  'absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all',
                  settings.sanitizersEnabled && toolsSanitizers.supported ? 'left-[22px]' : 'left-0.5'
                )}
              />
            </button>
          </div>
          {!toolsSanitizers.supported && (
            <div className="mt-2 rounded-xl border border-warning/35 bg-warning/10 px-3 py-2 text-[11px] leading-relaxed text-warning" data-testid="sanitizers-unsupported">
              Текущий компилятор не поддерживает санитайзеры (ASan/UBSan недоступны для этой платформы или версии
              toolchain). Запуск будет выполняться без них.
            </div>
          )}
          {toolsSanitizers.supported && (
            <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] text-muted" data-testid="sanitizers-supported">
              <span className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono">
                ASan: {toolsSanitizers.address ? 'доступен' : 'нет'}
              </span>
              <span className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono">
                UBSan: {toolsSanitizers.undefined ? 'доступен' : 'нет'}
              </span>
            </div>
          )}
        </Section>

        <CompanionSettingsSection />
        <AiSettingsSection />
        <HotkeysSection />

        <div className="grid gap-4 md:grid-cols-2">
          <Section icon={Gauge} title="Запуск программы">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-sm text-fg">Лимит времени выполнения</div>
                <div className="mt-0.5 text-xs text-muted">
                  Программа, не уложившаяся в лимит, принудительно останавливается (защита от бесконечных циклов).
                </div>
              </div>
              <select
                data-testid="run-timeout-select"
                value={settings.runTimeoutMs}
                onChange={(event) => void updateSettings({ runTimeoutMs: Number(event.target.value) })}
                className="shrink-0 rounded-xl border border-border bg-surface px-3 py-1.5 text-xs text-fg outline-none focus:border-accent/60"
              >
                {timeoutOptions.map((value) => (
                  <option key={value} value={value}>
                    {value / 1000} с
                  </option>
                ))}
              </select>
            </div>
          </Section>

          <Section icon={Trash2} title="Прогресс">
            <div className="text-xs text-muted">
              Пройдено уроков: <span className="font-mono text-fg/80">{stats.completedLessons}/{stats.totalLessons}</span> ·
              решено задач: <span className="font-mono text-fg/80">{stats.passedTasks}/{stats.totalTasks}</span>
            </div>
            <div className="mt-3">
              {!confirmReset ? (
                <Button
                  size="sm"
                  variant="danger"
                  data-testid="reset-progress-button"
                  disabled={stats.completedLessons === 0 && stats.passedTasks === 0 && Object.keys(progress.lessons).length === 0}
                  onClick={() => setConfirmReset(true)}
                >
                  <Trash2 size={14} /> Сбросить прогресс
                </Button>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-danger">Сбросить весь прогресс? Черновики кода останутся.</span>
                  <Button
                    size="sm"
                    variant="danger"
                    data-testid="reset-progress-confirm"
                    onClick={() => {
                      void resetProgress().then(() => setConfirmReset(false));
                    }}
                  >
                    Да, сбросить
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setConfirmReset(false)}>
                    Отмена
                  </Button>
                </div>
              )}
            </div>
          </Section>
        </div>

        <BackupSection open={open} />

        <Section icon={Info} title="О приложении">
          <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs text-muted md:grid-cols-4">
            <div>
              Версия: <span className="font-mono text-fg/80">{appInfo?.version ?? '…'}</span>
            </div>
            <div>
              Electron: <span className="font-mono text-fg/80">{appInfo?.electron ?? '…'}</span>
            </div>
            <div>
              Chromium: <span className="font-mono text-fg/80">{appInfo?.chrome ?? '…'}</span>
            </div>
            <div>
              Node: <span className="font-mono text-fg/80">{appInfo?.node ?? '…'}</span>
            </div>
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-muted">
            Приложение полностью локальное: компиляция выполняется установленным в системе g++/clang++ через
            child_process, а прогресс и черновики хранятся в JSON-файле в каталоге данных приложения. Содержимое уроков
            основано на LearnCpp.com, cppreference.com (CC-BY-SA 3.0) и C++ Core Guidelines.
          </p>
        </Section>
      </div>
    </Modal>
  );
}