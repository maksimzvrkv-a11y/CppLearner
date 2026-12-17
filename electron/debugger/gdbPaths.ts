import { spawnSync } from 'node:child_process';
import { basename, dirname, join } from 'node:path';

function shortWinDir(dir: string): string {
  try {
    const comspec = process.env.ComSpec ?? 'cmd.exe';
    const res = spawnSync(
      comspec,
      ['/d', '/s', '/c', 'for %I in ("%CPPLEARNER_GDB_TARGET%") do @echo %~sI'],
      {
        encoding: 'utf8',
        windowsHide: true,
        windowsVerbatimArguments: true,
        timeout: 5000,
        env: { ...process.env, CPPLEARNER_GDB_TARGET: dir }
      }
    );
    const line =
      (res.stdout ?? '')
        .trim()
        .split(/\r?\n/)
        .pop()
        ?.trim() ?? '';
    if (line && /^[\x20-\x7E]+$/.test(line)) return line;
  } catch {
    /* fallback на исходный путь */
  }
  return dir;
}

/**
 * GDB для MinGW на Windows не открывает файлы с кириллицей в пути (UTF-8 из MI
 * трактуется как ANSI). Для таких каталогов берём короткое 8.3-имя (ASCII).
 */
export function gdbSafeDir(dir: string): string {
  if (process.platform !== 'win32') return dir;
  if (!/[^\x00-\x7F]/.test(dir)) return dir;
  return shortWinDir(dir);
}

/** ASCII-безопасный путь к исполняемому файлу для GDB (короткий каталог + имя файла). */
export function gdbSafeExePath(exePath: string): string {
  if (process.platform !== 'win32') return exePath;
  if (!/[^\x00-\x7F]/.test(exePath)) return exePath;
  return join(gdbSafeDir(dirname(exePath)), basename(exePath));
}