export function formatMs(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  if (value < 1000) return `${Math.round(value)} мс`;
  return `${(value / 1000).toFixed(2)} с`;
}

export function formatMemory(kb: number | null | undefined): string {
  if (kb === null || kb === undefined) return 'н/д';
  if (kb < 1024) return `${kb} КБ`;
  return `${(kb / 1024).toFixed(1)} МБ`;
}

export function shortPath(path: string, max = 46): string {
  if (path.length <= max) return path;
  return `…${path.slice(path.length - max + 1)}`;
}

/** Возвращает только имя файла из абсолютного пути компилятора (Windows или POSIX). */
export function baseName(path: string | null | undefined): string | null {
  if (!path) return null;
  const normalized = path.replace(/\\/g, '/');
  const index = normalized.lastIndexOf('/');
  return index >= 0 ? normalized.slice(index + 1) : normalized;
}