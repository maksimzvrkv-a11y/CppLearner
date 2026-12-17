import React from 'react';
import { BookMarked, Brain, CheckCircle2, RotateCcw, Trash2 } from 'lucide-react';
import type { SrsCard, SrsRating } from '@shared/domain';
import { useCompanionStore } from '../../store/useCompanionStore';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { cn } from '../../lib/cn';

const STATE_LABEL: Record<SrsCard['state'], string> = {
  new: 'новая',
  learning: 'изучается',
  review: 'повторение',
  relearning: 'переучивание'
};

const RATINGS: { value: SrsRating; label: string; testId: string }[] = [
  { value: 1, label: 'Снова', testId: 'again' },
  { value: 2, label: 'Трудно', testId: 'hard' },
  { value: 3, label: 'Хорошо', testId: 'good' },
  { value: 4, label: 'Легко', testId: 'easy' }
];

function formatDue(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

/** Модалка словаря и SRS-колоды: карточки, статистика FSRS, оценки повторения. */
export function DeckModal(): React.JSX.Element {
  const open = useCompanionStore((s) => s.deckOpen);
  const deck = useCompanionStore((s) => s.deck);
  const closeDeck = useCompanionStore((s) => s.closeDeck);
  const refreshDeck = useCompanionStore((s) => s.refreshDeck);
  const reviewCard = useCompanionStore((s) => s.reviewCard);
  const removeCard = useCompanionStore((s) => s.removeCard);
  const triggerMiniQuiz = useCompanionStore((s) => s.triggerMiniQuiz);

  const cards = deck?.cards ?? [];
  const stats = deck?.stats;
  const sorted = [...cards].sort((a, b) => new Date(a.due).getTime() - new Date(b.due).getTime());

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) closeDeck();
      }}
      title="Словарь и колода повторения"
      subtitle="Разобранные с наставником темы автоматически попадают сюда. FSRS планирует следующий показ карточки."
      className="w-[min(860px,94vw)]"
    >
      <div className="space-y-4" data-testid="deck-modal">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-accent/10 px-2.5 py-1 text-xs font-medium text-accent ring-1 ring-accent/30">
            <BookMarked size={13} /> Карточек: {stats?.total ?? 0}
          </span>
          <span className="rounded-full bg-warning/10 px-2.5 py-1 text-xs font-medium text-warning ring-1 ring-warning/30" data-testid="deck-due-count">
            К повторению сейчас: {stats?.due ?? 0}
          </span>
          {stats && (
            <span className="text-[11px] text-muted">
              новых: {stats.newCount} · изучается: {stats.learning} · повторение: {stats.review} · переучивание: {stats.relearning}
            </span>
          )}
          <div className="ml-auto flex items-center gap-1.5">
            <Button size="sm" variant="ghost" data-testid="deck-refresh" onClick={() => void refreshDeck()}>
              <RotateCcw size={13} /> Обновить
            </Button>
            <Button
              size="sm"
              variant="primary"
              data-testid="deck-start-quiz"
              disabled={cards.length === 0}
              onClick={() => {
                closeDeck();
                void triggerMiniQuiz(true);
              }}
            >
              <Brain size={14} /> Мини-квиз
            </Button>
          </div>
        </div>

        {sorted.length === 0 ? (
          <div className="rounded-2xl border border-border bg-surface p-6 text-center text-sm text-muted" data-testid="deck-empty">
            Колода пока пуста. Нажмите на компаньона или Ctrl+Shift+E, чтобы разобрать термин, ошибку или задачу — карточка
            появится здесь автоматически.
          </div>
        ) : (
          <ul className="space-y-2.5" data-testid="deck-list">
            {sorted.map((card) => {
              const dueNow = new Date(card.due).getTime() <= Date.now();
              return (
                <li
                  key={card.id}
                  data-testid="deck-card"
                  data-card-id={card.id}
                  data-term={card.term}
                  data-state={card.state}
                  className="rounded-2xl border border-border bg-surface p-3.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-fg" data-testid="deck-card-term">
                        {card.term}
                      </div>
                      <div className="mt-0.5 text-[11px] text-muted">{card.question}</div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={cn(
                          'rounded-full px-2 py-0.5 text-[10px] font-medium ring-1',
                          dueNow
                            ? 'bg-warning/10 text-warning ring-warning/30'
                            : 'bg-surface-2 text-muted ring-border'
                        )}
                      >
                        {STATE_LABEL[card.state]} · {dueNow ? 'пора повторить' : `до ${formatDue(card.due)}`}
                      </span>
                      <button
                        type="button"
                        data-testid={`deck-remove-${card.id}`}
                        onClick={() => void removeCard(card.id)}
                        aria-label={`Удалить карточку ${card.term}`}
                        title="Удалить карточку"
                        className="grid h-6 w-6 place-items-center rounded-lg text-muted hover:bg-danger/10 hover:text-danger"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>

                  <div className="mt-2 rounded-xl bg-surface-2/60 p-2.5 text-xs leading-relaxed text-fg/85" data-testid="deck-card-answer">
                    {card.answer}
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    {RATINGS.map((rating) => (
                      <button
                        key={rating.value}
                        type="button"
                        data-testid={`deck-review-${card.id}-${rating.testId}`}
                        onClick={() => void reviewCard(card.id, rating.value)}
                        className="rounded-lg border border-border bg-surface px-2.5 py-1 text-[11px] font-medium text-fg/85 transition-colors hover:border-accent/50 hover:bg-accent/10 hover:text-fg"
                      >
                        {rating.label}
                      </button>
                    ))}
                    <span className="ml-auto text-[10px] text-muted">
                      повторений: {card.reps} · забываний: {card.lapses} · стабильность: {card.stability.toFixed(1)} дн.
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <div className="flex items-start gap-2 rounded-xl border border-border bg-surface-2/40 p-3 text-[11px] leading-relaxed text-muted">
          <CheckCircle2 size={13} className="mt-0.5 shrink-0 text-success" />
          <span>
            Автоматическое пополнение: каждое «Объясни» сохраняет разобранную тему в колоду. Верный ответ в мини-квизе
            оценивается как «Хорошо», неверный — как «Снова»; дальше интервалы считает алгоритм FSRS.
          </span>
        </div>
      </div>
    </Modal>
  );
}
