import React, { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { useCourseStore } from '../../store/useCourseStore';

/** Панель заметок к уроку: автосохранение текста по id урока. */
export function LessonNotesPanel({ lessonId }: { lessonId: string }): React.JSX.Element {
  const notes = useCourseStore((s) => s.notes);
  const saveNote = useCourseStore((s) => s.saveNote);
  const stored = notes.find((item) => item.lessonId === lessonId)?.text ?? '';
  const [text, setText] = useState(stored);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // При переключении урока подхватываем его сохранённую заметку.
  useEffect(() => {
    setText(stored);
    setSavedAt(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lessonId]);

  // Внешнее изменение (например, импорт бэкапа) при пустом локальном вводе — подтягиваем.
  useEffect(() => {
    if (!timerRef.current) setText(stored);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stored]);

  const schedule = (value: string): void => {
    setText(value);
    setSavedAt(null);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void saveNote(lessonId, value).then(() => setSavedAt(new Date().toISOString()));
    }, 500);
  };

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  return (
    <div className="rounded-2xl border border-border bg-surface p-4" data-testid="lesson-notes-panel">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="text-sm font-semibold text-fg">Личные заметки</div>
        <div className="text-[11px] text-muted" data-testid="lesson-notes-status" data-saved={savedAt ? 'true' : 'false'}>
          {savedAt ? (
            <span className="inline-flex items-center gap-1 text-success">
              <Check size={12} /> Сохранено
            </span>
          ) : (
            'Автосохранение'
          )}
        </div>
      </div>
      <textarea
        data-testid="lesson-notes-input"
        value={text}
        onChange={(e) => schedule(e.target.value)}
        placeholder="Ваши мысли, вопросы, шпаргалка по уроку…"
        spellCheck={false}
        rows={6}
        className="w-full resize-y rounded-xl border border-border bg-bg/40 px-3 py-2 text-sm text-fg outline-none transition-colors placeholder:text-muted/60 focus:border-accent/60"
      />
      {!text.trim() && (
        <div className="mt-1.5 text-[11px] text-muted">Пустые заметки не сохраняются. Поддерживается обычный текст и Markdown.</div>
      )}
    </div>
  );
}
