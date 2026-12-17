import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import type { ExportRequest, ExportResult } from '@shared/ipc-contracts';
import { buildExportFiles } from '../toolchain/projectExport';
import { writeZipFile } from '../toolchain/zip';

/** Санитизация имени проекта: только безопасные символы для имени файла/папки. */
export function sanitizeProjectName(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, '-')
    .slice(0, 80);
  return cleaned.length > 0 ? cleaned : 'cpplearner-project';
}

export interface ExportDeps {
  /** Диалог сохранения файла (Electron). Возвращает путь или null при отмене. */
  showSaveDialog: (defaultName: string) => Promise<string | null>;
  /** Открыть путь в проводнике ОС. */
  openPath: (path: string) => Promise<string>;
  /** Выбор папки для экспорта. Возвращает путь или null при отмене. */
  showOpenDirectoryDialog: () => Promise<string | null>;
}

async function prepareExportFiles(req: ExportRequest, projectName: string): Promise<{ entries: { name: string; data: Buffer }[] }> {
  const files = buildExportFiles({ projectName, files: req.files });
  // Имя папки внутри архива = имя проекта; README и CMake в корне архива.
  // Разделитель пути в ZIP — всегда «/» (POSIX), даже на Windows: бэкслеш превратил бы
  // запись в один файл с «\» в имени и сломал бы кросс-платформенную распаковку.
  return {
    entries: files.map((file) => ({
      name: `${projectName}/${file.name}`,
      data: Buffer.from(file.content, 'utf8')
    }))
  };
}

export async function exportProjectZip(req: ExportRequest, deps: ExportDeps): Promise<ExportResult> {
  try {
    const projectName = sanitizeProjectName(req.projectName);
    const defaultName = `${projectName}.zip`;
    const target = await deps.showSaveDialog(defaultName);
    if (!target) return { ok: false, error: 'Экспорт отменён' };
    const { entries } = await prepareExportFiles(req, projectName);
    writeZipFile(target, entries);
    return { ok: true, path: target, fileName: basename(target) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export async function exportProjectFolder(req: ExportRequest, deps: ExportDeps): Promise<ExportResult> {
  try {
    const projectName = sanitizeProjectName(req.projectName);
    const targetRoot = await deps.showOpenDirectoryDialog();
    if (!targetRoot) return { ok: false, error: 'Экспорт отменён' };
    const targetDir = join(targetRoot, projectName);
    mkdirSync(targetDir, { recursive: true });
    const { entries } = await prepareExportFiles(req, projectName);
    for (const entry of entries) {
      const relative = entry.name.replace(/^[^/\\]*[\\/]/, ''); // убираем имя проекта из начала
      writeFileSync(join(targetDir, relative), entry.data);
    }
    await deps.openPath(targetDir);
    return { ok: true, path: targetDir };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/** Вспомогательная функция: папка во временном каталоге (для тестов без Electron). */
export function makeExportTempDir(prefix = 'cpplearner-export-'): string {
  const root = join(tmpdir(), 'cpplearner-runs');
  mkdirSync(root, { recursive: true });
  return mkdtempSync(join(root, prefix));
}

export function cleanupExportTempDir(dir: string): void {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    /* несущественно */
  }
}