import React from 'react';
import { Bookmark, BookmarkCheck } from 'lucide-react';
import { useCourseStore } from '../../store/useCourseStore';
import { cn } from '../../lib/cn';

/** Переключатель закладки в шапке урока (теория/практика). */
export function LessonBookmarkToggle({ lessonId }: { lessonId: string }): React.JSX.Element {
  const bookmarks = useCourseStore((s) => s.bookmarks);
  const toggleBookmark = useCourseStore((s) => s.toggleBookmark);
  const active = bookmarks.some((item) => item.lessonId === lessonId);
  return (
    <button
      type="button"
      data-testid="lesson-bookmark-toggle"
      data-bookmarked={active ? 'true' : 'false'}
      aria-pressed={active}
      onClick={() => void toggleBookmark(lessonId)}
      title={active ? 'Убрать из закладок' : 'Добавить в закладки'}
      className={cn(
        'flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors',
        active
          ? 'border-accent/60 bg-accent/10 text-fg'
          : 'border-border bg-surface text-muted hover:text-fg'
      )}
    >
      {active ? <BookmarkCheck size={14} className="text-accent" /> : <Bookmark size={14} />}
      {active ? 'В закладках' : 'Закладка'}
    </button>
  );
}
