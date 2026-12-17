import type { Transition, Variants } from 'framer-motion';

export const springSoft: Transition = { type: 'spring', stiffness: 260, damping: 26, mass: 0.9 };
export const springSnappy: Transition = { type: 'spring', stiffness: 420, damping: 32 };

export const pageVariants: Variants = {
  initial: (direction: number) => ({ opacity: 0, x: direction >= 0 ? 28 : -28 }),
  animate: { opacity: 1, x: 0, transition: { duration: 0.28, ease: [0.22, 1, 0.36, 1] } },
  exit: (direction: number) => ({ opacity: 0, x: direction >= 0 ? -28 : 28, transition: { duration: 0.18 } })
};

export const listContainer: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.045, delayChildren: 0.05 } }
};

export const listItem: Variants = {
  hidden: { opacity: 0, y: 10 },
  show: { opacity: 1, y: 0, transition: { duration: 0.25, ease: 'easeOut' } }
};

export const modalVariants: Variants = {
  hidden: { opacity: 0, scale: 0.94, x: '-50%', y: '-46%' },
  show: { opacity: 1, scale: 1, x: '-50%', y: '-50%', transition: springSoft },
  exit: { opacity: 0, scale: 0.96, x: '-50%', y: '-50%', transition: { duration: 0.15 } }
};