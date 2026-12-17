import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookMarked,
  Brain,
  CheckCircle2,
  Maximize2,
  MessageCircle,
  Minimize2,
  Minus,
  Monitor,
  Pin,
  PinOff,
  Plus,
  Settings,
  Sparkles,
  Timer,
  X,
  XCircle
} from 'lucide-react';
import type { CompanionVisualState } from '@shared/domain';
import { useCompanionStore } from '../../store/useCompanionStore';
import { useReducedMotionPreference } from '../../lib/theme';
import { drawPreset, SPRITE_SIZE, type SpriteId } from '../../lib/pixelArt';
import { cn } from '../../lib/cn';
import { CompanionMarkdown } from './CompanionMarkdown';

interface CompanionProps {
  variant: 'widget' | 'overlay';
}

const STATE_LABEL: Record<CompanionVisualState, string> = {
  idle: 'наблюдает',
  sleep: 'дремлет, пока вы печатаете',
  thinking: 'думает',
  talking: 'отвечает',
  happy: 'радуется'
};

function StateDecor({ state }: { state: CompanionVisualState }): React.JSX.Element | null {
  if (state === 'sleep') {
    return (
      <div className="pointer-events-none absolute -right-1 -top-2 flex flex-col font-mono text-[11px] font-bold text-accent-2">
        <span className="companion-zzz">z</span>
        <span className="companion-zzz companion-zzz-2">z</span>
        <span className="companion-zzz companion-zzz-3">Z</span>
      </div>
    );
  }
  if (state === 'happy') {
    return (
      <div className="pointer-events-none absolute -right-2 -top-2 text-warning">
        <Sparkles size={20} className="companion-sparkle" />
      </div>
    );
  }
  if (state === 'thinking') {
    return (
      <div className="pointer-events-none absolute -right-1 -top-1 flex gap-0.5">
        <span className="companion-thought-dot h-1.5 w-1.5 rounded-full bg-accent" />
        <span className="companion-thought-dot companion-thought-dot-2 h-1.5 w-1.5 rounded-full bg-accent" />
        <span className="companion-thought-dot companion-thought-dot-3 h-2 w-2 rounded-full bg-accent" />
      </div>
    );
  }
  return null;
}

/**
 * Тело ответа с эффектом печатного текста и рендером Markdown.
 * Автопрокрутка вниз идёт, пока пользователь сам не прокрутит ответ вверх.
 */
function AnswerContent({ text, animate, overlay }: { text: string; animate: boolean; overlay: boolean }): React.JSX.Element {
  const [shown, setShown] = useState(animate ? 0 : text.length);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const followRef = useRef(true);

  useEffect(() => {
    followRef.current = true;
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    if (!animate) {
      setShown(text.length);
      return;
    }
    setShown(0);
    const step = Math.max(2, Math.ceil(text.length / 110));
    const timer = setInterval(() => {
      setShown((prev) => {
        if (prev + step >= text.length) {
          clearInterval(timer);
          return text.length;
        }
        return prev + step;
      });
    }, 16);
    return () => clearInterval(timer);
  }, [text, animate]);

  useEffect(() => {
    if (!followRef.current) return;
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [shown, text]);

  const handleScroll = (): void => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    followRef.current = distance <= 16;
  };

  const complete = shown >= text.length;
  return (
    <div
      ref={scrollRef}
      onScroll={handleScroll}
      data-testid="companion-answer-text"
      data-complete={complete ? 'true' : 'false'}
      className={cn(
        'selectable text-xs leading-relaxed text-fg/90',
        overlay ? 'min-h-0 flex-1 overflow-y-auto' : 'max-h-56 overflow-y-auto'
      )}
    >
      <CompanionMarkdown text={complete ? text : text.slice(0, shown)} />
      {!complete && <span className="companion-caret">▍</span>}
    </div>
  );
}

export function Companion({ variant }: CompanionProps): React.JSX.Element | null {
  const status = useCompanionStore((s) => s.status);
  const visualState = useCompanionStore((s) => s.visualState);
  const bubble = useCompanionStore((s) => s.bubble);
  const quiz = useCompanionStore((s) => s.quiz);
  const quizResult = useCompanionStore((s) => s.quizResult);
  const quizRemainingMs = useCompanionStore((s) => s.quizRemainingMs);
  const deck = useCompanionStore((s) => s.deck);
  const triggerExplain = useCompanionStore((s) => s.triggerExplain);
  const explainScreen = useCompanionStore((s) => s.explainScreen);
  const triggerMiniQuiz = useCompanionStore((s) => s.triggerMiniQuiz);
  const answerQuiz = useCompanionStore((s) => s.answerQuiz);
  const closeQuiz = useCompanionStore((s) => s.closeQuiz);
  const dismissBubble = useCompanionStore((s) => s.dismissBubble);
  const openDeck = useCompanionStore((s) => s.openDeck);
  const openSettings = useCompanionStore((s) => s.openSettings);
  const updateCompanionSettings = useCompanionStore((s) => s.updateCompanionSettings);

  const reducedMotion = useReducedMotionPreference();
  const [blink, setBlink] = useState(false);
  const [menuOpen, setMenuOpenLocal] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ pointerId: number; lastX: number; lastY: number; moved: boolean } | null>(null);
  const dragSuppressNextClickRef = useRef(false);

  const settings = status?.settings;
  const preset = settings?.preset ?? 'cat';
  const spriteId: SpriteId = preset === 'fox' ? 'fox' : preset === 'owl' ? 'owl' : 'cat';
  const usesCustomImage = preset === 'custom' && Boolean(settings?.customImage);

  const isOverlay = variant === 'overlay';
  // Панель = облачко/квиз/результат либо индикатор «Думаю…». В overlay её открытие влияет на высоту окна.
  const hasPanel = Boolean(bubble || quiz || quizResult || visualState === 'thinking');

  // Окно-оверлей: синхронизируем состояние панели и контекстного меню с main (для высоты окна).
  useEffect(() => {
    if (!isOverlay) return;
    void window.api.companion.setPanelOpen(hasPanel).catch(() => undefined);
  }, [isOverlay, hasPanel]);

  useEffect(() => {
    if (!isOverlay) return;
    void window.api.companion.setMenuOpen(menuOpen).catch(() => undefined);
  }, [isOverlay, menuOpen]);

  const setMenuOpen = useCallback(
    (open: boolean) => {
      setMenuOpenLocal(open);
    },
    []
  );

  // Закрытие меню: повторный ПКМ, клик вне панели, Esc.
  useEffect(() => {
    if (!isOverlay || !menuOpen) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    // Клик вне корня оверлея (например, по рабочему столу) скрывает меню.
    const onPointerDown = (event: PointerEvent): void => {
      if (!rootRef.current) return;
      if (!rootRef.current.contains(event.target as Node)) setMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [isOverlay, menuOpen, setMenuOpen]);

  useEffect(() => {
    if (reducedMotion) {
      setBlink(false);
      return;
    }
    let closeTimer: ReturnType<typeof setTimeout> | null = null;
    const interval = setInterval(() => {
      if (visualState === 'talking' || visualState === 'happy' || visualState === 'thinking') return;
      setBlink(true);
      closeTimer = setTimeout(() => setBlink(false), 160);
    }, 3200);
    return () => {
      clearInterval(interval);
      if (closeTimer) clearTimeout(closeTimer);
    };
  }, [reducedMotion, visualState]);

  useEffect(() => {
    if (usesCustomImage) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    drawPreset(ctx, spriteId, blink || visualState === 'sleep');
  }, [usesCustomImage, spriteId, blink, visualState]);

  if (!status || !settings || !settings.enabled) return null;
  if (variant === 'widget' && status.resolvedMode !== 'widget') return null;
  if (variant === 'overlay' && status.resolvedMode !== 'overlay') return null;

  const scale = settings.scale;
  const avatarSize = Math.max(40, Math.round((settings.compact ? 64 : 112) * scale));
  const showToolbar = variant === 'widget' ? !settings.compact || hasPanel : false;
  const canStartQuiz = Boolean(deck && deck.stats.total > 0);

  const bubbleText = bubble?.text ?? '';
  const timerSeconds = Math.max(0, Math.ceil((quizRemainingMs ?? quiz?.timeLimitMs ?? 0) / 1000));
  const timerFraction = quiz && quiz.timeLimitMs > 0 ? Math.max(0, Math.min(1, (quizRemainingMs ?? 0) / quiz.timeLimitMs)) : 0;
  const dueCount = deck?.stats.due ?? 0;

  const handleAvatarClick = (): void => {
    if (dragSuppressNextClickRef.current) {
      dragSuppressNextClickRef.current = false;
      return;
    }
    // Клик (без перетаскивания) запускает «Объясни»; управление — ПКМ-меню.
    void triggerExplain();
  };

  const handleContextMenu = (event: React.MouseEvent): void => {
    event.preventDefault();
    setMenuOpen(!menuOpen);
  };

  // Перетаскивание аватара: движем окно через IPC (основной кнопкой мыши), без CSS-drag-зоны,
  // чтобы клик и ПКМ продолжали работать на том же элементе.
  const handleAvatarPointerDown = (event: React.PointerEvent): void => {
    if (event.button !== 0) return;
    dragRef.current = { pointerId: event.pointerId, lastX: event.screenX, lastY: event.screenY, moved: false };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const handleAvatarPointerMove = (event: React.PointerEvent): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.screenX - drag.lastX;
    const dy = event.screenY - drag.lastY;
    if (Math.abs(dx) + Math.abs(dy) > 0) {
      drag.lastX = event.screenX;
      drag.lastY = event.screenY;
      if (Math.abs(dx) + Math.abs(dy) > 1) drag.moved = true;
      void window.api.companion.moveBy(dx, dy).catch(() => undefined);
    }
  };

  const handleAvatarPointerUp = (event: React.PointerEvent): void => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    const wasDrag = dragRef.current.moved;
    dragRef.current = null;
    // Если это был именно drag, не запускаем «Объясни» по клику.
    if (wasDrag) dragSuppressNextClickRef.current = true;
  };

  const scrollableBody = cn(
    'selectable text-xs leading-relaxed',
    isOverlay ? 'min-h-0 flex-1 overflow-y-auto' : 'max-h-56 overflow-y-auto'
  );

  const panel = (
    <>
      {quiz && !quizResult && (
        <div
          data-testid="companion-quiz"
          className="companion-pop max-h-full overflow-y-auto rounded-2xl border border-accent/40 bg-surface/95 p-3 shadow-xl shadow-black/30 backdrop-blur"
        >
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-accent">
              <Brain size={13} /> Мини-квиз · {timerSeconds} с
            </span>
            <div className="flex items-center gap-1.5">
              <span data-testid="companion-quiz-timer" data-seconds={timerSeconds} className="inline-flex items-center gap-1 font-mono text-[11px] text-muted">
                <Timer size={12} /> {timerSeconds} с
              </span>
              <button
                type="button"
                data-testid="companion-quiz-close"
                onClick={closeQuiz}
                aria-label="Закрыть мини-квиз"
                className="grid h-5 w-5 place-items-center rounded text-muted hover:bg-surface-2 hover:text-fg"
              >
                <X size={12} />
              </button>
            </div>
          </div>
          <div className="mb-2 h-1 overflow-hidden rounded-full bg-surface-2">
            <div className="h-full rounded-full bg-accent transition-[width] duration-200" style={{ width: `${Math.round(timerFraction * 100)}%` }} />
          </div>
          <div className="mb-1 text-[11px] text-muted">Тема: {quiz.term}</div>
          <div className="mb-2.5 text-[13px] font-medium leading-snug text-fg" data-testid="companion-quiz-question">
            {quiz.question}
          </div>
          <div className="space-y-1.5">
            {quiz.options.map((option, index) => (
              <button
                key={index}
                type="button"
                data-testid={`companion-quiz-option-${index}`}
                onClick={() => void answerQuiz(index)}
                className="block w-full rounded-xl border border-border bg-surface px-2.5 py-1.5 text-left text-xs leading-snug text-fg/90 transition-colors hover:border-accent/50 hover:bg-accent/10"
              >
                {option}
              </button>
            ))}
          </div>
        </div>
      )}

      {quiz && quizResult && (
        <div
          data-testid="companion-quiz-result"
          data-correct={quizResult.correct ? 'true' : 'false'}
          className={cn(
            'companion-pop max-h-full overflow-y-auto rounded-2xl border bg-surface/95 p-3 shadow-xl shadow-black/30 backdrop-blur',
            quizResult.correct ? 'border-success/50' : 'border-danger/50'
          )}
        >
          <div className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-fg">
            {quizResult.correct ? (
              <CheckCircle2 size={15} className="text-success" />
            ) : (
              <XCircle size={15} className="text-danger" />
            )}
            {quizResult.correct ? 'Верно!' : 'Неверно'}
          </div>
          <div className="mb-2 text-xs leading-relaxed text-fg/85">{quizResult.explanation}</div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] text-muted">
              {quizResult.stats ? `В колоде: ${quizResult.stats.total} · к повторению: ${quizResult.stats.due}` : 'Карточка обновлена'}
            </span>
            <button
              type="button"
              data-testid="companion-quiz-continue"
              onClick={closeQuiz}
              className="rounded-lg border border-border px-2.5 py-1 text-[11px] font-medium text-fg hover:bg-surface-2"
            >
              Продолжить
            </button>
          </div>
        </div>
      )}

      {!quiz && !quizResult && bubble && (
        <div
          data-testid="companion-bubble"
          data-kind={bubble.kind}
          className={cn(
            'companion-pop relative rounded-2xl border bg-surface/95 p-3 shadow-xl shadow-black/30 backdrop-blur',
            isOverlay && 'flex min-h-0 max-h-full flex-col overflow-hidden',
            bubble.kind === 'error'
              ? 'border-danger/50'
              : bubble.kind === 'happy'
                ? 'border-success/50'
                : bubble.kind === 'answer'
                  ? 'border-accent/40'
                  : 'border-border'
          )}
        >
          <div className="mb-1 flex shrink-0 items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted">
              {bubble.kind === 'answer' && (
                <>
                  <MessageCircle size={11} className="text-accent" /> Наставник
                </>
              )}
              {bubble.kind === 'error' && <span className="text-danger">Ошибка</span>}
              {bubble.kind === 'happy' && (
                <>
                  <Sparkles size={11} className="text-success" /> Отлично!
                </>
              )}
              {bubble.kind === 'info' && 'Подсказка'}
            </span>
            <button
              type="button"
              data-testid="companion-bubble-close"
              onClick={dismissBubble}
              aria-label="Закрыть сообщение"
              className="grid h-5 w-5 shrink-0 place-items-center rounded text-muted hover:bg-surface-2 hover:text-fg"
            >
              <X size={12} />
            </button>
          </div>
          {bubble.kind === 'answer' ? (
            <AnswerContent text={bubbleText} animate={!reducedMotion} overlay={isOverlay} />
          ) : bubble.kind === 'error' ? (
            <div data-testid="companion-error" className={cn(scrollableBody, 'whitespace-pre-wrap text-danger')}>
              {bubbleText}
            </div>
          ) : bubble.kind === 'happy' ? (
            <div data-testid="companion-happy" className={cn(scrollableBody, 'font-medium text-fg')}>
              {bubbleText}
            </div>
          ) : (
            <div data-testid="companion-info" className={cn(scrollableBody, 'whitespace-pre-wrap text-fg/85')}>
              {bubbleText}
            </div>
          )}
        </div>
      )}

      {!bubble && !quiz && !quizResult && visualState === 'thinking' && (
        <div
          data-testid="companion-thinking"
          className="companion-pop max-h-full overflow-y-auto rounded-2xl border border-border bg-surface/95 px-3 py-2 text-xs text-muted shadow-lg"
        >
          Думаю над ответом<span className="companion-dots">…</span>
        </div>
      )}
    </>
  );

  return (
    <div
      ref={rootRef}
      data-testid="companion-root"
      data-state={visualState}
      data-mode={variant}
      data-compact={settings.compact ? 'true' : 'false'}
      data-menu-open={menuOpen ? 'true' : 'false'}
      aria-label={`Пиксельный компаньон: ${STATE_LABEL[visualState]}`}
      className={cn(
        'companion-enter pointer-events-none flex select-none flex-col items-end gap-2',
        variant === 'overlay' ? 'h-full w-full justify-end overflow-hidden p-2' : 'fixed bottom-5 right-5 z-30 w-[320px] max-w-[calc(100vw-2rem)]',
        settings.compact && variant === 'widget' && 'w-[230px]'
      )}
    >
      {isOverlay && menuOpen && (
        <div
          data-testid="companion-menu"
          className="companion-pop app-no-drag pointer-events-auto w-full rounded-2xl border border-border/70 bg-surface/95 p-2 shadow-xl shadow-black/30 backdrop-blur"
        >
          <div className="mb-1 flex items-center justify-between gap-2 px-1">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted">
              CppLearner — наставник
            </span>
            <div className="app-no-drag flex items-center gap-1">
              <button
                type="button"
                data-testid="companion-btn-scale-down"
                onClick={() => void updateCompanionSettings({ scale: Math.max(0.7, Math.round((scale - 0.1) * 10) / 10) })}
                title="Уменьшить"
                className="grid h-5 w-5 place-items-center rounded hover:bg-surface-2 hover:text-fg"
              >
                <Minus size={11} />
              </button>
              <button
                type="button"
                data-testid="companion-btn-scale-up"
                onClick={() => void updateCompanionSettings({ scale: Math.min(1.6, Math.round((scale + 0.1) * 10) / 10) })}
                title="Увеличить"
                className="grid h-5 w-5 place-items-center rounded hover:bg-surface-2 hover:text-fg"
              >
                <Plus size={11} />
              </button>
              <button
                type="button"
                data-testid="companion-btn-pin"
                onClick={() => void updateCompanionSettings({ alwaysOnTop: !settings.alwaysOnTop })}
                title={settings.alwaysOnTop ? 'Поверх всех окон (вкл.)' : 'Поверх всех окон (выкл.)'}
                className={cn('grid h-5 w-5 place-items-center rounded hover:bg-surface-2', settings.alwaysOnTop ? 'text-accent' : 'hover:text-fg')}
              >
                {settings.alwaysOnTop ? <Pin size={11} /> : <PinOff size={11} />}
              </button>
              <button
                type="button"
                data-testid="companion-btn-compact"
                onClick={() => void updateCompanionSettings({ compact: !settings.compact })}
                title={settings.compact ? 'Развернуть' : 'Свернуть в компактный режим'}
                className="grid h-5 w-5 place-items-center rounded hover:bg-surface-2 hover:text-fg"
              >
                {settings.compact ? <Maximize2 size={11} /> : <Minimize2 size={11} />}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1">
            <button
              type="button"
              data-testid="companion-explain"
              onClick={() => {
                setMenuOpen(false);
                void triggerExplain();
              }}
              title="Объясни текущий урок или выделенное (Ctrl+Shift+E)"
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-[11px] font-medium text-fg/85 transition-colors hover:bg-surface-2 hover:text-fg"
            >
              <MessageCircle size={13} className="text-accent" /> Объясни
            </button>
            <button
              type="button"
              data-testid="companion-explain-screen"
              onClick={() => {
                setMenuOpen(false);
                void explainScreen();
              }}
              title="Объяснить экран (Vision) или текст из буфера обмена (~Ctrl+C)"
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-[11px] font-medium text-fg/85 transition-colors hover:bg-surface-2 hover:text-fg"
            >
              <Monitor size={13} className="text-accent-2" /> Экран / буфер
            </button>
            <button
              type="button"
              data-testid="companion-quiz-start"
              onClick={() => {
                setMenuOpen(false);
                void triggerMiniQuiz(true);
              }}
              title="Мини-квиз по колоде"
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-[11px] font-medium transition-colors hover:bg-surface-2 hover:text-fg',
                canStartQuiz ? 'text-fg/85' : 'text-muted'
              )}
            >
              <Brain size={13} className="text-accent-2" /> Квиз
            </button>
            <button
              type="button"
              data-testid="companion-btn-settings"
              onClick={() => {
                setMenuOpen(false);
                openSettings();
              }}
              title="Настройки компаньона и ИИ"
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-[11px] font-medium text-fg/85 transition-colors hover:bg-surface-2 hover:text-fg"
            >
              <Settings size={13} /> Настройки
            </button>
          </div>
        </div>
      )}

      {hasPanel && (
        <div
          data-testid="companion-panel-slot"
          className={cn(
            'app-no-drag pointer-events-auto w-full',
            isOverlay && 'flex min-h-0 flex-1 flex-col justify-end'
          )}
        >
          {panel}
        </div>
      )}

      <div className="pointer-events-auto flex flex-col items-end gap-1.5">
        <button
          type="button"
          data-testid="companion-avatar"
          onClick={handleAvatarClick}
          onContextMenu={handleContextMenu}
          onPointerDown={handleAvatarPointerDown}
          onPointerMove={handleAvatarPointerMove}
          onPointerUp={handleAvatarPointerUp}
          title="Клик — спросить · Перетащить мышью · ПКМ — меню"
          aria-label="Объясни (клик) · меню — ПКМ"
          className={cn(
            'companion-avatar relative grid place-items-center rounded-3xl border border-border/80 bg-surface/90 shadow-xl shadow-black/30 backdrop-blur transition-transform active:scale-95',
            isOverlay ? 'cursor-grab touch-none active:cursor-grabbing' : 'hover:scale-[1.03]'
          )}
          style={{ width: avatarSize + 20, height: avatarSize + 20 }}
        >
          <span
            className={cn('companion-sprite relative grid place-items-center', `companion-state-${visualState}`)}
            style={{ width: avatarSize, height: avatarSize }}
          >
            <StateDecor state={visualState} />
            {usesCustomImage && settings.customImage ? (
              <img
                data-testid="companion-custom-image"
                src={settings.customImage}
                alt="Пользовательский пиксельный персонаж"
                width={avatarSize}
                height={avatarSize}
                draggable={false}
                style={{ imageRendering: 'pixelated', width: avatarSize, height: avatarSize }}
              />
            ) : (
              <canvas
                ref={canvasRef}
                data-testid="companion-avatar-canvas"
                width={SPRITE_SIZE}
                height={SPRITE_SIZE}
                style={{ imageRendering: 'pixelated', width: avatarSize, height: avatarSize }}
              />
            )}
          </span>
        </button>

        {showToolbar && (
          <div className="app-no-drag flex items-center gap-0.5 rounded-xl border border-border/70 bg-surface/85 p-1 shadow backdrop-blur">
            <button
              type="button"
              data-testid="companion-explain"
              onClick={() => void triggerExplain()}
              title="Объясни выделенное или ошибку (Ctrl+Shift+E)"
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-fg/85 transition-colors hover:bg-surface-2 hover:text-fg"
            >
              <MessageCircle size={13} className="text-accent" /> Объясни
            </button>
            <button
              type="button"
              data-testid="companion-explain-screen"
              onClick={() => void explainScreen()}
              title="Объяснить экран/буфер обмена"
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-fg/85 transition-colors hover:bg-surface-2 hover:text-fg"
            >
              <Monitor size={13} className="text-accent-2" /> Экран / буфер
            </button>
            <button
              type="button"
              data-testid="companion-quiz-start"
              onClick={() => void triggerMiniQuiz(true)}
              title="Мини-квиз по колоде"
              className={cn(
                'inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition-colors hover:bg-surface-2 hover:text-fg',
                canStartQuiz ? 'text-fg/85' : 'text-muted'
              )}
            >
              <Brain size={13} className="text-accent-2" /> Квиз
            </button>
            {variant === 'widget' && (
              <button
                type="button"
                data-testid="companion-btn-deck"
                onClick={() => void openDeck()}
                title="Словарь и колода повторения"
                className="relative inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-fg/85 transition-colors hover:bg-surface-2 hover:text-fg"
              >
                <BookMarked size={13} className="text-warning" /> Словарь
                {dueCount > 0 && (
                  <span className="rounded-full bg-accent/20 px-1.5 font-mono text-[10px] text-accent">{dueCount}</span>
                )}
              </button>
            )}
            <button
              type="button"
              data-testid="companion-btn-settings"
              onClick={openSettings}
              title="Настройки компаньона и ИИ"
              className="grid h-6 w-6 place-items-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-fg"
              aria-label="Настройки компаньона и ИИ"
            >
              <Settings size={13} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}