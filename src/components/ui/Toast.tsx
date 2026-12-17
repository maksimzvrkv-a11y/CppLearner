import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, Info, TriangleAlert } from 'lucide-react';
import { useCourseStore } from '../../store/useCourseStore';

const ICONS = {
  info: Info,
  success: CheckCircle2,
  error: TriangleAlert
} as const;

const STYLES = {
  info: 'border-border bg-surface text-fg',
  success: 'border-success/40 bg-surface text-fg',
  error: 'border-danger/50 bg-surface text-fg'
} as const;

export function Toast(): React.JSX.Element {
  const toast = useCourseStore((s) => s.toast);
  const dismiss = useCourseStore((s) => s.dismissToast);
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-6 z-[70] flex justify-center px-4">
      <AnimatePresence>
        {toast && (
          <motion.button
            key={toast.id}
            type="button"
            data-testid="toast"
            data-kind={toast.kind}
            onClick={dismiss}
            initial={{ opacity: 0, y: 18, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 380, damping: 28 }}
            className={`pointer-events-auto flex max-w-[560px] items-center gap-2.5 rounded-2xl border px-4 py-2.5 text-sm shadow-xl shadow-black/30 ${STYLES[toast.kind]}`}
          >
            {React.createElement(ICONS[toast.kind], {
              size: 17,
              className:
                toast.kind === 'success'
                  ? 'shrink-0 text-success'
                  : toast.kind === 'error'
                    ? 'shrink-0 text-danger'
                    : 'shrink-0 text-accent'
            })}
            <span className="min-w-0 text-fg">{toast.text}</span>
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}