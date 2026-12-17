// Закладки и личные заметки к урокам: чистые операции без Electron/Node.

import type { LessonBookmark, LessonNote } from '@shared/domain';

export function isLessonBookmarked(bookmarks: LessonBookmark[], lessonId: string): boolean {
  return bookmarks.some((item) => item.lessonId === lessonId);
}

export function toggleBookmark(
  bookmarks: LessonBookmark[],
  lessonId: string,
  now = new Date().toISOString()
): LessonBookmark[] {
  if (bookmarks.some((item) => item.lessonId === lessonId)) {
    return bookmarks.filter((item) => item.lessonId !== lessonId);
  }
  return [...bookmarks, { lessonId, createdAt: now }];
}

export function getLessonNote(notes: LessonNote[], lessonId: string): string {
  return notes.find((item) => item.lessonId === lessonId)?.text ?? '';
}

/** Автосохранение заметки: пустой текст (или только пробелы) удаляет запись. */
export function setLessonNote(
  notes: LessonNote[],
  lessonId: string,
  text: string,
  now = new Date().toISOString()
): LessonNote[] {
  const trimmed = text.trim();
  const rest = notes.filter((item) => item.lessonId !== lessonId);
  if (trimmed.length === 0) return rest;
  return [...rest, { lessonId, text: text.slice(0, 20000), updatedAt: now }];
}

export function sanitizeBookmarks(raw: unknown): LessonBookmark[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: LessonBookmark[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    if (typeof record.lessonId !== 'string' || record.lessonId.length === 0) continue;
    if (seen.has(record.lessonId)) continue;
    seen.add(record.lessonId);
    result.push({
      lessonId: record.lessonId.slice(0, 80),
      createdAt: typeof record.createdAt === 'string' ? record.createdAt : new Date().toISOString()
    });
  }
  return result;
}

export function sanitizeNotes(raw: unknown): LessonNote[] {
  if (!Array.isArray(raw)) return [];
  const map = new Map<string, LessonNote>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    if (typeof record.lessonId !== 'string' || record.lessonId.length === 0) continue;
    if (typeof record.text !== 'string' || record.text.trim().length === 0) continue;
    map.set(record.lessonId.slice(0, 80), {
      lessonId: record.lessonId.slice(0, 80),
      text: record.text.slice(0, 20000),
      updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : new Date().toISOString()
    });
  }
  return [...map.values()];
}
