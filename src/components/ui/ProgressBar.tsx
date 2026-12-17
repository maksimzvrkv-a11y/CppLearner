import React from 'react';
import { motion } from 'framer-motion';

export function ProgressBar({ value, className }: { value: number; className?: string }): React.JSX.Element {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div className={`h-2 w-full overflow-hidden rounded-full bg-surface-2 ring-1 ring-inset ring-border/60 ${className ?? ''}`}>
      <motion.div
        className="h-full rounded-full bg-gradient-to-r from-accent to-accent-2"
        initial={{ width: 0 }}
        animate={{ width: `${clamped}%` }}
        transition={{ type: 'spring', stiffness: 120, damping: 22 }}
      />
    </div>
  );
}