import React, { useEffect, useRef, useState } from 'react';
import {
  ArchiveRestore,
  CheckCircle2,
  Download,
  FileJson,
  History,
  RefreshCw,
  ShieldCheck,
  Upload,
  XCircle
} from 'lucide-react';
import type {
  AutoBackupInfo,
  BackupExportReport,
  BackupImportOptions,
  BackupImportPreviewResult,
  BackupImportResult
} from '@shared/domain';
import { useCourseStore } from '../../store/useCourseStore';
import { cn } from '../../lib/cn';
import { Button } from '../ui/Button';
import { SettingsSection } from './SettingsSection';

function formatBytes(size: number): string {
  if (size < 1024) return `${size} Б`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} КБ`;
  return `${(size / (1024 * 1024)).toFixed(2)} МБ`;
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

const REASON_LABEL: Record<string, string> = {
  'before-import': 'перед импортом',
  'before-reset': 'перед сбросом прогресса',
  'before-restore': 'перед откатом',
  manual: 'вручную'
};

function reasonLabel(reason: string): string {
  return REASON_LABEL[reason] ?? reason;
}

export function BackupSection({ open }: { open: boolean }): React.JSX.Element {
  const progress = useCourseStore((s) => s.progress);
  const showToast = useCourseStore((s) => s.showToast);
  const reloadAfterImport = useCourseStore((s) => s.reloadAfterImport);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [exportReport, setExportReport] = useState<BackupExportReport | null>(null);
  const [exporting, setExporting] = useState(false);

  const [pendingText, setPendingText] = useState<string | null>(null);
  const [preview, setPreview] = useState<BackupImportPreviewResult | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [mode, setMode] = useState<BackupImportOptions['mode']>('replace');
  const [keepToolchain, setKeepToolchain] = useState(true);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<BackupImportResult | null>(null);

  const [autoList, setAutoList] = useState<AutoBackupInfo[]>([]);
  const [restoring, setRestoring] = useState<string | null>(null);
  const [autoError, setAutoError] = useState<string | null>(null);

  const loadAuto = async (): Promise<void> => {
    try {
      const list = await window.api.backup.listAuto();
      setAutoList(list);
      setAutoError(null);
    } catch (error) {
      setAutoError(error instanceof Error ? error.message : String(error));
    }
  };

  useEffect(() => {
    if (!open) return;
    void loadAuto();
  }, [open, progress]);

  const handleExport = async (): Promise<void> => {
    setExporting(true);
    setExportReport(null);
    try {
      const report = await window.api.backup.export();
      setExportReport(report);
      if (report.ok) {
        showToast(`Бэкап сохранён: ${report.fileName ?? 'backup'}`, 'success');
      } else if (report.canceled) {
        showToast('Экспорт бэкапа отменён', 'info');
      } else {
        showToast(report.error ?? 'Не удалось экспортировать бэкап', 'error');
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setExportReport({ ok: false, error: message });
      showToast(`Не удалось экспортировать бэкап: ${message}`, 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleFileChosen = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    setFileName(file.name);
    setImportResult(null);
    setPreview(null);
    try {
      const text = await file.text();
      setPendingText(text);
      const res = await window.api.backup.preview(text);
      setPreview(res);
    } catch (error) {
      setPendingText(null);
      setPreview({ ok: false, error: error instanceof Error ? error.message : String(error) });
    }
  };

  const handleImport = async (): Promise<void> => {
    if (!pendingText || !preview?.ok) return;
    setImporting(true);
    setImportResult(null);
    try {
      const res = await window.api.backup.import({ text: pendingText, mode, keepToolchainPaths: keepToolchain });
      setImportResult(res);
      if (res.ok) {
        await reloadAfterImport();
        setPendingText(null);
        setPreview(null);
        setFileName(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
        await loadAuto();
        showToast(mode === 'merge' ? 'Бэкап объединён с текущими данными' : 'Данные восстановлены из бэкапа', 'success');
      } else {
        showToast(res.error ?? 'Не удалось импортировать бэкап', 'error');
      }
    } catch (error) {
      setImportResult({ ok: false, error: error instanceof Error ? error.message : String(error) });
    } finally {
      setImporting(false);
    }
  };

  const handleRestore = async (item: AutoBackupInfo): Promise<void> => {
    setRestoring(item.fileName);
    setImportResult(null);
    try {
      const res = await window.api.backup.restoreAuto({
        fileName: item.fileName,
        mode: 'replace',
        keepToolchainPaths: true
      });
      setImportResult(res);
      if (res.ok) {
        await reloadAfterImport();
        await loadAuto();
        showToast('Состояние восстановлено из автобэкапа', 'success');
      } else {
        showToast(res.error ?? 'Не удалось восстановить автобэкап', 'error');
      }
    } catch (error) {
      setImportResult({ ok: false, error: error instanceof Error ? error.message : String(error) });
    } finally {
      setRestoring(null);
    }
  };

  return (
    <div id="backup-section" data-testid="backup-section">
      <SettingsSection icon={ShieldCheck} title="Бэкап и перенос">
        <p className="text-xs leading-relaxed text-muted">
          Файл <span className="font-mono text-fg/80">.cpplearner-backup.json</span> содержит прогресс уроков и задач,
          черновики решений, колоду FSRS, сниппеты песочницы, закладки, заметки, статистику активности и настройки
          интерфейса. Целостность защищена контрольной суммой SHA-256. API-ключи (safeStorage) в бэкап{' '}
          <span className="font-medium text-fg/80">не включаются</span> и не перезаписываются при импорте.
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            size="sm"
            data-testid="backup-export-button"
            loading={exporting}
            onClick={() => void handleExport()}
          >
            {!exporting && <Download size={14} />} Экспортировать бэкап
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,.cpplearner-backup.json,application/json"
            data-testid="backup-import-input"
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              void handleFileChosen(file);
            }}
          />
          <Button
            variant="secondary"
            size="sm"
            data-testid="backup-import-choose"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={14} /> Импортировать из файла…
          </Button>
        </div>

        {exportReport && (
          <div
            data-testid="backup-export-report"
            data-ok={exportReport.ok ? 'true' : 'false'}
            className={cn(
              'mt-3 rounded-xl border p-3 text-xs',
              exportReport.ok ? 'border-success/35 bg-success/5' : 'border-danger/40 bg-danger/10'
            )}
          >
            {exportReport.ok ? (
              <>
                <div className="flex items-start gap-2">
                  <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-success" />
                  <div className="min-w-0">
                    <div className="font-medium text-fg">Бэкап сохранён</div>
                    <div className="selectable mt-0.5 break-all font-mono text-[11px] text-muted">{exportReport.path}</div>
                    <div className="mt-1 text-[11px] text-muted">
                      SHA-256: <span className="selectable break-all font-mono">{exportReport.checksum}</span>
                    </div>
                  </div>
                </div>
                {exportReport.counts && (
                  <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] text-muted">
                    <span className="rounded-md bg-surface-2 px-1.5 py-0.5">уроков: {exportReport.counts.progressLessons}</span>
                    <span className="rounded-md bg-surface-2 px-1.5 py-0.5">задач: {exportReport.counts.progressTasks}</span>
                    <span className="rounded-md bg-surface-2 px-1.5 py-0.5">черновиков: {exportReport.counts.drafts}</span>
                    <span className="rounded-md bg-surface-2 px-1.5 py-0.5">карточек FSRS: {exportReport.counts.cards}</span>
                    <span className="rounded-md bg-surface-2 px-1.5 py-0.5">сниппетов: {exportReport.counts.snippets}</span>
                    <span className="rounded-md bg-surface-2 px-1.5 py-0.5">закладок: {exportReport.counts.bookmarks}</span>
                    <span className="rounded-md bg-surface-2 px-1.5 py-0.5">заметок: {exportReport.counts.notes}</span>
                  </div>
                )}
              </>
            ) : (
              <div className="flex items-start gap-2 text-danger">
                <XCircle size={15} className="mt-0.5 shrink-0" />
                <span>{exportReport.error ?? 'Не удалось экспортировать бэкап'}</span>
              </div>
            )}
          </div>
        )}

        {fileName && (
          <div className="mt-3 rounded-xl border border-border bg-surface p-3 text-xs" data-testid="backup-preview">
            <div className="flex items-center gap-2 font-medium text-fg">
              <FileJson size={14} className="text-accent" /> {fileName}
            </div>
            {!preview && <div className="mt-2 text-muted">Проверяем файл…</div>}
            {preview && !preview.ok && (
              <div className="mt-2 flex items-start gap-2 text-danger" data-testid="backup-preview-error">
                <XCircle size={15} className="mt-0.5 shrink-0" />
                <div>
                  <div className="font-medium">Файл отклонён</div>
                  <div className="mt-0.5 leading-relaxed">{preview.error}</div>
                </div>
              </div>
            )}
            {preview?.ok && preview.preview && (
              <>
                <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                  <div className="text-muted">
                    Версия приложения: <span className="font-mono text-fg/85">{preview.preview.appVersion || '—'}</span>
                  </div>
                  <div className="text-muted">
                    Дата экспорта: <span className="text-fg/85">{formatDate(preview.preview.exportedAt)}</span>
                  </div>
                  <div className="text-muted sm:col-span-2">
                    Состав: уроков <span className="font-mono text-fg/85">{preview.preview.progressLessons}</span>, задач{' '}
                    <span className="font-mono text-fg/85">{preview.preview.progressTasks}</span>, черновиков{' '}
                    <span className="font-mono text-fg/85">{preview.preview.drafts}</span>, карточек FSRS{' '}
                    <span className="font-mono text-fg/85">{preview.preview.cards}</span>, сниппетов{' '}
                    <span className="font-mono text-fg/85">{preview.preview.snippets}</span>, закладок{' '}
                    <span className="font-mono text-fg/85">{preview.preview.bookmarks}</span>, заметок{' '}
                    <span className="font-mono text-fg/85">{preview.preview.notes}</span>.
                  </div>
                </div>

                <label className="mt-2.5 flex items-center gap-2 text-xs text-fg/85">
                  <input
                    type="checkbox"
                    data-testid="backup-keep-toolchain"
                    checked={keepToolchain}
                    onChange={(e) => setKeepToolchain(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[rgb(var(--accent))]"
                  />
                  Не перезаписывать пути к тулчейну (компилятор, clang-tidy, clang-format)
                </label>

                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <span className="text-[11px] uppercase tracking-wider text-muted">Режим:</span>
                  <button
                    type="button"
                    data-testid="backup-mode-replace"
                    data-active={mode === 'replace' ? 'true' : 'false'}
                    onClick={() => setMode('replace')}
                    className={cn(
                      'rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors',
                      mode === 'replace' ? 'border-accent/60 bg-accent/10 text-fg' : 'border-border bg-surface text-muted hover:text-fg'
                    )}
                  >
                    Заменить полностью
                  </button>
                  <button
                    type="button"
                    data-testid="backup-mode-merge"
                    data-active={mode === 'merge' ? 'true' : 'false'}
                    onClick={() => setMode('merge')}
                    className={cn(
                      'rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors',
                      mode === 'merge' ? 'border-accent/60 bg-accent/10 text-fg' : 'border-border bg-surface text-muted hover:text-fg'
                    )}
                  >
                    Объединить (Merge)
                  </button>
                </div>
                <div className="mt-1 text-[11px] text-muted">
                  {mode === 'replace'
                    ? 'Текущие прогресс, черновики, колода, сниппеты, закладки и заметки будут заменены данными бэкапа. Перед импортом автоматически создаётся локальный снимок.'
                    : 'Данные бэкапа объединятся с текущими: более свежий прогресс сохранится, конфликтующие имена сниппетов получат копию с суффиксом, заметки — по более свежей дате. Перед импортом создаётся локальный снимок.'}
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    data-testid="backup-import-apply"
                    loading={importing}
                    onClick={() => void handleImport()}
                  >
                    <ArchiveRestore size={14} /> Импортировать
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setPendingText(null);
                      setPreview(null);
                      setFileName(null);
                      if (fileInputRef.current) fileInputRef.current.value = '';
                    }}
                  >
                    Отмена
                  </Button>
                </div>
              </>
            )}
          </div>
        )}

        {importResult && (
          <div
            data-testid="backup-import-result"
            data-ok={importResult.ok ? 'true' : 'false'}
            className={cn(
              'mt-3 flex items-start gap-2 rounded-xl border px-3 py-2 text-xs',
              importResult.ok ? 'border-success/35 bg-success/5 text-success' : 'border-danger/40 bg-danger/10 text-danger'
            )}
          >
            {importResult.ok ? <CheckCircle2 size={15} className="mt-0.5 shrink-0" /> : <XCircle size={15} className="mt-0.5 shrink-0" />}
            <span className="min-w-0 break-words">
              {importResult.ok
                ? `Импорт выполнен (${importResult.mode === 'merge' ? 'объединение' : 'замена'}).`
                : (importResult.error ?? 'Не удалось импортировать бэкап')}
              {importResult.ok && importResult.applied && (
                <>
                  {' '}
                  Итого: уроков {importResult.applied.progressLessons}, задач {importResult.applied.progressTasks}, карточек{' '}
                  {importResult.applied.cards}, сниппетов {importResult.applied.snippets}, закладок {importResult.applied.bookmarks},
                  заметок {importResult.applied.notes}.
                </>
              )}
            </span>
          </div>
        )}

        <div className="mt-4 border-t border-border pt-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">
              <History size={13} /> Локальные автобэкапы (последние 7)
            </div>
            <Button size="sm" variant="ghost" data-testid="backup-auto-refresh" onClick={() => void loadAuto()}>
              <RefreshCw size={13} /> Обновить
            </Button>
          </div>
          {autoError && <div className="text-xs text-danger">{autoError}</div>}
          {autoList.length === 0 ? (
            <div className="text-[11px] text-muted" data-testid="backup-auto-empty">
              Снимков пока нет. Они создаются автоматически перед импортом бэкапа и перед сбросом прогресса.
            </div>
          ) : (
            <ul className="space-y-1.5" data-testid="backup-auto-list">
              {autoList.map((item, index) => (
                <li
                  key={item.fileName}
                  data-testid={`backup-auto-item-${index}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="selectable truncate font-mono text-[11px] text-fg/85" title={item.fileName}>
                      {item.fileName}
                    </div>
                    <div className="mt-0.5 text-[11px] text-muted">
                      {formatDate(item.createdAt)} · {formatBytes(item.sizeBytes)} · {reasonLabel(item.reason)}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    data-testid={`backup-auto-restore-${index}`}
                    loading={restoring === item.fileName}
                    disabled={restoring !== null && restoring !== item.fileName}
                    onClick={() => void handleRestore(item)}
                  >
                    <ArchiveRestore size={13} /> Откатить
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </SettingsSection>
    </div>
  );
}
