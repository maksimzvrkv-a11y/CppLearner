import React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { cn } from '../../lib/cn';
import { modalVariants } from '../../animations/variants';

interface ModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  subtitle?: string;
  className?: string;
  children: React.ReactNode;
}

/** Модальное окно: Radix Dialog (фокус-трап, Escape) + spring-анимация Framer Motion. */
export function Modal({ open, onOpenChange, title, subtitle, className, children }: ModalProps): React.JSX.Element {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild forceMount>
              <motion.div
                className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
              />
            </Dialog.Overlay>
            <Dialog.Content asChild forceMount>
              <motion.div
                variants={modalVariants}
                initial="hidden"
                animate="show"
                exit="exit"
                className={cn(
                  'fixed left-1/2 top-1/2 z-50 flex max-h-[88vh] w-[min(780px,94vw)] flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl shadow-black/50',
                  className
                )}
              >
                <div className="flex items-start justify-between gap-4 border-b border-border px-6 py-4">
                  <div className="min-w-0">
                    <Dialog.Title className="text-lg font-semibold text-fg">{title}</Dialog.Title>
                    {subtitle && <Dialog.Description className="mt-0.5 text-sm text-muted">{subtitle}</Dialog.Description>}
                  </div>
                  <Dialog.Close asChild>
                    <button
                      type="button"
                      data-testid="modal-close"
                      className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-fg"
                      aria-label="Закрыть окно"
                    >
                      <X size={18} />
                    </button>
                  </Dialog.Close>
                </div>
                <div className="selectable overflow-y-auto px-6 py-5">{children}</div>
              </motion.div>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}