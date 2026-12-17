import { describe, expect, it } from 'vitest';
import {
  getLessonNote,
  isLessonBookmarked,
  sanitizeBookmarks,
  sanitizeNotes,
  setLessonNote,
  toggleBookmark
} from '../../electron/shared/lessonExtras';

describe('Закладки учебных уроков', () => {
  it('добавляет закладку и снимает её повторным toggle', () => {
    let list = toggleBookmark([], 'm1-l01', '2026-01-01T00:00:00.000Z');
    expect(list).toEqual([{ lessonId: 'm1-l01', createdAt: '2026-01-01T00:00:00.000Z' }]);
    expect(isLessonBookmarked(list, 'm1-l01')).toBe(true);
    list = toggleBookmark(list, 'm2-l01', '2026-01-02T00:00:00.000Z');
    expect(list).toHaveLength(2);
    list = toggleBookmark(list, 'm1-l01');
    expect(list.map((b) => b.lessonId)).toEqual(['m2-l01']);
  });

  it('санитизация отбрасывает мусор и дубли', () => {
    const cleaned = sanitizeBookmarks([
      { lessonId: 'm1-l01', createdAt: 'x' },
      { lessonId: 'm1-l01', createdAt: 'y' },
      { lessonId: '' },
      null,
      { lessonId: 123 }
    ]);
    expect(cleaned).toHaveLength(1);
    expect(cleaned[0].lessonId).toBe('m1-l01');
  });
});

describe('Личные заметки к урокам', () => {
  it('сохраняет текст и перезаписывает существующую заметку', () => {
    let notes = setLessonNote([], 'm1-l01', 'первая строка', '2026-01-01T00:00:00.000Z');
    expect(getLessonNote(notes, 'm1-l01')).toBe('первая строка');
    notes = setLessonNote(notes, 'm1-l01', 'обновлённая', '2026-01-02T00:00:00.000Z');
    expect(notes).toHaveLength(1);
    expect(getLessonNote(notes, 'm1-l01')).toBe('обновлённая');
    expect(notes[0].updatedAt).toBe('2026-01-02T00:00:00.000Z');
  });

  it('пустой или пробельный текст удаляет заметку', () => {
    let notes = setLessonNote([], 'm1-l01', 'текст');
    notes = setLessonNote(notes, 'm1-l01', '   \n ');
    expect(notes).toEqual([]);
    expect(getLessonNote(notes, 'm1-l01')).toBe('');
  });

  it('санитизация оставляет только непустые заметки с уникальным lessonId', () => {
    const cleaned = sanitizeNotes([
      { lessonId: 'm1-l01', text: 'aaa', updatedAt: 'x' },
      { lessonId: 'm1-l01', text: 'bbb', updatedAt: 'y' },
      { lessonId: 'm2-l01', text: '   ', updatedAt: 'z' },
      null
    ]);
    expect(cleaned).toHaveLength(1);
    expect(cleaned[0].text).toBe('bbb');
  });
});
