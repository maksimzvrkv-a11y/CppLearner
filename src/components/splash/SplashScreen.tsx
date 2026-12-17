import React from 'react';
import { motion } from 'framer-motion';

/** Заставка запуска: прорисовка SVG-логотипа C++ с неоновым свечением (~1 секунда). */
export function SplashScreen({ reduced }: { reduced: boolean }): React.JSX.Element {
  const delay = reduced ? 0 : 0.32;
  return (
    <motion.div
      data-testid="splash-screen"
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-bg"
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: reduced ? 0.05 : 0.28, ease: 'easeOut' } }}
    >
      <div
        className="absolute h-64 w-64 rounded-full opacity-40 blur-3xl"
        style={{ background: 'radial-gradient(circle, rgb(var(--accent) / 0.55), transparent 70%)' }}
      />
      <div className="relative flex h-44 w-44 items-center justify-center">
        <svg width="176" height="176" viewBox="0 0 176 176" fill="none" aria-hidden="true">
          <motion.path
            d="M52 20 H124 A32 32 0 0 1 156 52 V124 A32 32 0 0 1 124 156 H52 A32 32 0 0 1 20 124 V52 A32 32 0 0 1 52 20 Z"
            stroke="rgb(var(--accent))"
            strokeWidth="3"
            strokeLinecap="round"
            fill="none"
            strokeDasharray="520"
            initial={{ strokeDashoffset: reduced ? 0 : 520, opacity: 0.95 }}
            animate={{ strokeDashoffset: 0 }}
            transition={{ duration: reduced ? 0 : 0.8, ease: 'easeInOut' }}
            style={{ filter: 'drop-shadow(0 0 10px rgb(var(--accent) / 0.8))' }}
          />
          <motion.rect
            x="34"
            y="34"
            width="108"
            height="108"
            rx="24"
            stroke="rgb(var(--accent-2))"
            strokeOpacity="0.35"
            strokeWidth="1.5"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: reduced ? 0 : 0.4, duration: 0.4 }}
          />
        </svg>
        <motion.div
          className="absolute font-mono text-[44px] font-bold leading-none tracking-tight text-fg"
          style={{ textShadow: '0 0 26px rgb(var(--accent) / 0.55)' }}
          initial={{ opacity: 0, scale: reduced ? 1 : 0.8 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay, duration: reduced ? 0 : 0.35, type: 'spring', stiffness: 260, damping: 18 }}
        >
          C<span className="text-accent">++</span>
        </motion.div>
      </div>
      <motion.p
        className="mt-6 text-xs uppercase tracking-[0.34em] text-muted"
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: reduced ? 0 : 0.55, duration: 0.3 }}
      >
        современный C++ с нуля
      </motion.p>
      <motion.div
        className="mt-8 h-1 w-40 overflow-hidden rounded-full bg-surface-2 ring-1 ring-inset ring-border"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: reduced ? 0 : 0.45 }}
      >
        <motion.div
          className="h-full w-1/2 rounded-full bg-accent"
          animate={reduced ? { x: '25%' } : { x: ['-100%', '200%'] }}
          transition={{ repeat: reduced ? 0 : Infinity, duration: 1.05, ease: 'easeInOut' }}
        />
      </motion.div>
    </motion.div>
  );
}