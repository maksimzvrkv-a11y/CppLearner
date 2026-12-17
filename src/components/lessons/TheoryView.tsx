import React, { useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Code2,
  Cpu,
  ExternalLink,
  Info,
  Library,
  Lightbulb,
  NotebookPen,
  OctagonAlert,
  RotateCcw,
  TriangleAlert,
  XCircle
} from 'lucide-react';
import type { QuizAnswer, QuizQuestion, SourceRef, TheoryBlock } from '@shared/domain';
import { useCourseStore } from '../../store/useCourseStore';
import { Markdown } from '../../lib/markdown';
import { TokenizedCode } from '../../lib/highlight';
import { cn } from '../../lib/cn';
import { Button } from '../ui/Button';
import { MemoryVisualizer } from '../visualizer/MemoryVisualizer';
import { LessonNotesPanel } from '../lessons/LessonNotesPanel';
import { LessonBookmarkToggle } from '../lessons/LessonBookmarkToggle';
import { listContainer, listItem } from '../../animations/variants';

const KIND_LABEL: Record<string, string> = {
  learncpp: 'LearnCpp',
  cppreference: 'cppreference',
  coreguidelines: 'Core Guidelines',
  isocpp: 'isocpp.org',
  standard: 'ISO C++',
  book: 'Книга'
};

export function TheoryView(): React.JSX.Element {
  const activeLessonId = useCourseStore((s) => s.activeLessonId);
  const course = useCourseStore((s) => s.course);
  const progress = useCourseStore((s) => s.progress);
  const markTheoryRead = useCourseStore((s) => s.markTheoryRead);
  const setTab = useCourseStore((s) => s.setTab);

  const [notesTabOpen, setNotesTabOpen] = useState(false);
  const lesson = activeLessonId && course ? course.lessons[activeLessonId] : undefined;
  if (!lesson) {
    return <div className="p-8 text-sm text-muted">Урок не выбран.</div>;
  }
  const lessonProgress = progress.lessons[lesson.id];
  const theoryRead = lessonProgress?.theoryRead ?? false;
  const quizPassed = lessonProgress?.quizPassed ?? false;

  return (
    <div className="h-full overflow-y-auto" data-testid="theory-view">
      <motion.article
        variants={listContainer}
        initial="hidden"
        animate="show"
        className="mx-auto max-w-3xl space-y-6 px-6 py-8 md:px-10"
      >
        <motion.header variants={listItem} className="space-y-1.5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-[0.22em] text-accent">
                Урок {lesson.order} · теория
              </div>
              <h1 className="text-2xl font-semibold leading-tight text-fg md:text-[28px]">{lesson.title}</h1>
              <p className="text-xs text-muted">
                ≈ {lesson.estMinutes} мин · в конце урока — обязательный блок «Первоисточники и стандарт» и мини-квиз
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <LessonBookmarkToggle lessonId={lesson.id} />
              <button
                type="button"
                data-testid="lesson-notes-toggle"
                aria-expanded={notesTabOpen}
                onClick={() => setNotesTabOpen((v) => !v)}
                className={cn(
                  'flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors',
                  notesTabOpen
                    ? 'border-accent/60 bg-accent/10 text-fg'
                    : 'border-border bg-surface text-muted hover:text-fg'
                )}
                title="Личные заметки к уроку (автосохранение)"
              >
                <NotebookPen size={14} /> Заметки
              </button>
            </div>
          </div>
        </motion.header>

        {notesTabOpen && (
          <motion.div variants={listItem}>
            <LessonNotesPanel lessonId={lesson.id} />
          </motion.div>
        )}

        {lesson.theory.map((block, index) => (
          <motion.div key={`${block.type}-${index}`} variants={listItem}>
            <TheoryBlockView block={block} />
          </motion.div>
        ))}

        <motion.div variants={listItem}>
          <QuizSection lessonId={lesson.id} quiz={lesson.quiz} alreadyPassed={quizPassed} />
        </motion.div>

        <motion.div
          variants={listItem}
          className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-surface p-5"
        >
          <div>
            <div className="text-sm font-semibold text-fg">
              {theoryRead ? 'Теория изучена' : 'Готовы применить знания?'}
            </div>
            <div className="mt-0.5 text-xs text-muted">
              {theoryRead
                ? 'Переходите к практике — задачи проверяются настоящим локальным компилятором.'
                : 'Отметьте теорию изученной и переходите к задачам.'}
            </div>
          </div>
          {theoryRead ? (
            <Button variant="primary" onClick={() => setTab('practice')} data-testid="go-practice">
              К практике <ArrowRight size={16} />
            </Button>
          ) : (
            <Button
              variant="primary"
              data-testid="mark-theory-read"
              onClick={async () => {
                await markTheoryRead();
                setTab('practice');
              }}
            >
              Я изучил теорию <ArrowRight size={16} />
            </Button>
          )}
        </motion.div>
      </motion.article>
    </div>
  );
}

function TheoryBlockView({ block }: { block: TheoryBlock }): React.JSX.Element {
  if (block.type === 'paragraph') {
    return <Markdown text={block.markdown} className="space-y-3 text-[15px]" />;
  }
  if (block.type === 'code') {
    return (
      <div className="overflow-hidden rounded-2xl border border-border bg-[#101722] shadow-lg shadow-black/10">
        <div className="flex items-center justify-between gap-3 border-b border-white/5 bg-white/[0.03] px-4 py-2.5">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
            <Code2 size={14} className="text-sky-300" /> {block.title}
          </div>
          {block.expect === 'compile-fail' ? (
            <span className="rounded-full bg-red-400/10 px-2 py-0.5 text-[11px] font-medium text-red-300 ring-1 ring-red-400/30">
              не скомпилируется
            </span>
          ) : (
            <span className="rounded-full bg-emerald-400/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300 ring-1 ring-emerald-400/20">
              пример
            </span>
          )}
        </div>
        <TokenizedCode code={block.code} />
        {block.expect === 'compile-fail' && block.compileFailNote && (
          <div className="flex gap-2 border-t border-white/5 bg-white/[0.02] px-4 py-2.5 text-xs text-slate-400">
            <TriangleAlert size={14} className="mt-0.5 shrink-0 text-red-300" />
            <span>{block.compileFailNote}</span>
          </div>
        )}
        {block.expect === 'ok' && block.expectedStdout !== undefined && (
          <div className="border-t border-white/5 bg-white/[0.02] px-4 py-2.5 text-[11px] text-slate-400">
            <span className="font-mono">stdout:</span>{' '}
            <span className="whitespace-pre-wrap font-mono text-emerald-300">
              {block.expectedStdout.length > 0 ? block.expectedStdout.replace(/\n/g, '↵\n') : '(пусто)'}
            </span>
          </div>
        )}
        {block.outputNote && (
          <div className="border-t border-white/5 bg-white/[0.02] px-4 py-2 text-xs text-slate-400">
            {block.outputNote}
          </div>
        )}
      </div>
    );
  }
  if (block.type === 'callout') {
    const cfg = {
      info: { icon: Info, box: 'border-accent/30 bg-accent/5', iconCls: 'text-accent' },
      warning: { icon: TriangleAlert, box: 'border-warning/35 bg-warning/5', iconCls: 'text-warning' },
      success: { icon: CheckCircle2, box: 'border-success/30 bg-success/5', iconCls: 'text-success' },
      danger: { icon: OctagonAlert, box: 'border-danger/40 bg-danger/5', iconCls: 'text-danger' }
    }[block.variant];
    const Icon = cfg.icon;
    return (
      <div className={cn('flex gap-3 rounded-2xl border p-4', cfg.box)}>
        <Icon size={18} className={cn('mt-0.5 shrink-0', cfg.iconCls)} />
        <div className="min-w-0 flex-1">
          {block.title && <div className="mb-1 text-sm font-semibold text-fg">{block.title}</div>}
          <Markdown text={block.markdown} className="space-y-2 text-sm" />
        </div>
      </div>
    );
  }
  if (block.type === 'visualizer') {
    return (
      <div className="rounded-2xl border border-border bg-surface p-4" data-testid={`theory-visualizer-${block.scenarioId}`}>
        <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-fg">
          <Cpu size={16} className="text-accent" /> {block.title ?? 'Визуализатор памяти'}
        </div>
        <MemoryVisualizer scenarioId={block.scenarioId} embedded />
      </div>
    );
  }
  return <SourcesCard references={block.references} />;
}

function SourcesCard({ references }: { references: SourceRef[] }): React.JSX.Element {
  return (
    <div className="rounded-2xl border border-border bg-surface p-5" data-testid="sources-card">
      <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-fg">
        <Library size={16} className="text-accent" /> Первоисточники и стандарт
      </div>
      <ul className="space-y-1">
        {references.map((ref, index) => (
          <li key={`${ref.url}-${index}`}>
            <a
              href={ref.url}
              target="_blank"
              rel="noreferrer"
              data-testid="source-link"
              className="group flex items-start gap-2.5 rounded-lg px-2 py-1.5 text-sm text-muted transition-colors hover:bg-surface-2 hover:text-fg"
            >
              <span className="mt-0.5 shrink-0 rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wide text-accent-2 ring-1 ring-border">
                {KIND_LABEL[ref.kind] ?? ref.kind}
              </span>
              <span className="flex-1 leading-snug underline-offset-2 group-hover:underline">{ref.title}</span>
              <ExternalLink size={13} className="mt-1 shrink-0 opacity-50 group-hover:opacity-100" />
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

function QuizSection({
  lessonId,
  quiz,
  alreadyPassed
}: {
  lessonId: string;
  quiz: QuizQuestion[];
  alreadyPassed: boolean;
}): React.JSX.Element {
  const [selections, setSelections] = useState<Record<string, number>>({});
  const [result, setResult] = useState<{ passed: boolean; answers: Record<string, QuizAnswer> } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [retaking, setRetaking] = useState(false);

  const showQuiz = !alreadyPassed || retaking || result?.passed === true;
  const allAnswered = quiz.every((question) => selections[question.id] !== undefined);

  const reset = (): void => {
    setSelections({});
    setResult(null);
    setRetaking(true);
  };

  const submit = async (): Promise<void> => {
    if (!allAnswered || submitting) return;
    setSubmitting(true);
    try {
      const res = await window.api.progress.submitQuiz(lessonId, selections);
      setResult({ passed: res.passed, answers: res.answers });
      useCourseStore.setState({ progress: res.progress });
      if (res.passed) {
        useCourseStore.getState().showToast('Квиз пройден!', 'success');
      }
    } catch (error) {
      useCourseStore
        .getState()
        .showToast(`Не удалось проверить квиз: ${error instanceof Error ? error.message : String(error)}`, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (!showQuiz) {
    return (
      <div
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-success/30 bg-success/5 p-5"
        data-testid="quiz-passed"
      >
        <div className="flex items-center gap-2.5">
          <CheckCircle2 size={18} className="text-success" />
          <div>
            <div className="text-sm font-semibold text-fg">Квиз пройден</div>
            <div className="text-xs text-muted">Вы верно ответили на все вопросы урока.</div>
          </div>
        </div>
        <Button size="sm" variant="secondary" onClick={reset} data-testid="quiz-retake">
          <RotateCcw size={14} /> Пройти заново
        </Button>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-border bg-surface p-5" data-testid="quiz">
      <div className="mb-4 flex items-center gap-2">
        <Lightbulb size={17} className="text-accent" />
        <h2 className="text-base font-semibold text-fg">Проверьте себя</h2>
        <span className="text-xs text-muted">мини-квиз по уроку</span>
      </div>

      <div className="space-y-5">
        {quiz.map((question, qi) => {
          const answer = result?.answers[question.id];
          return (
            <div key={question.id} data-testid={`quiz-question-${question.id}`}>
              <div className="mb-2 flex gap-2 text-sm font-medium text-fg">
                <span className="font-mono text-xs leading-6 text-muted">{qi + 1}.</span>
                <Markdown text={question.question} className="min-w-0 flex-1 [&_p]:text-sm [&_p]:font-medium" />
              </div>
              <div className="space-y-1.5">
                {question.options.map((option, oi) => {
                  const selected = selections[question.id] === oi;
                  const isCorrectOption = answer ? answer.correctIndex === oi : false;
                  const isWrongSelected = Boolean(answer) && selected && !isCorrectOption;
                  const locked = Boolean(answer?.correct) || submitting;
                  return (
                    <button
                      key={oi}
                      type="button"
                      data-testid={`quiz-option-${question.id}-${oi}`}
                      disabled={locked}
                      onClick={() => setSelections((prev) => ({ ...prev, [question.id]: oi }))}
                      className={cn(
                        'flex w-full items-start gap-2.5 rounded-xl border px-3 py-2 text-left text-sm transition-colors',
                        answer
                          ? isCorrectOption
                            ? 'border-success/50 bg-success/10 text-fg'
                            : isWrongSelected
                              ? 'border-danger/50 bg-danger/10 text-fg'
                              : 'border-border bg-surface text-muted'
                          : selected
                            ? 'border-accent/60 bg-accent/10 text-fg'
                            : 'border-border bg-surface text-muted hover:border-accent/30 hover:text-fg'
                      )}
                    >
                      <span
                        className={cn(
                          'mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full border',
                          selected || isCorrectOption ? 'border-current' : 'border-border'
                        )}
                      >
                        {selected && <span className="h-2 w-2 rounded-full bg-current" />}
                      </span>
                      <span className="flex-1 leading-snug">{option}</span>
                      {answer && isCorrectOption && <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-success" />}
                      {isWrongSelected && <XCircle size={15} className="mt-0.5 shrink-0 text-danger" />}
                    </button>
                  );
                })}
              </div>
              {answer && (
                <div
                  className={cn(
                    'mt-2 rounded-xl border p-3 text-xs',
                    answer.correct ? 'border-success/30 bg-success/5' : 'border-danger/30 bg-danger/5'
                  )}
                >
                  <div className="font-semibold text-fg">{answer.correct ? 'Верно' : 'Неверно'}</div>
                  <div className="mt-0.5 leading-relaxed text-fg/85">{answer.explanation}</div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        {result?.passed ? (
          <>
            <span className="inline-flex items-center gap-1.5 text-sm font-medium text-success">
              <CheckCircle2 size={16} /> Квиз пройден!
            </span>
            <Button size="sm" variant="ghost" onClick={reset} data-testid="quiz-retake">
              <RotateCcw size={14} /> Пройти заново
            </Button>
          </>
        ) : (
          <>
            <Button
              variant="primary"
              data-testid="quiz-submit"
              disabled={!allAnswered}
              loading={submitting}
              onClick={() => void submit()}
            >
              {result ? 'Проверить ещё раз' : 'Проверить ответы'}
            </Button>
            {!allAnswered && <span className="text-xs text-muted">Ответьте на все вопросы, чтобы проверить себя.</span>}
          </>
        )}
      </div>

      <div className="mt-4 flex items-start gap-2 text-[11px] text-muted">
        <BookOpen size={13} className="mt-0.5 shrink-0" />
        <span>Если тема осталась неясной — вернитесь к абзацу выше или откройте первоисточник из блока «Первоисточники и стандарт».</span>
      </div>
    </div>
  );
}