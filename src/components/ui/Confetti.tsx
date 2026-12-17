import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';

interface Piece {
  id: string;
  x: number;
  dx: number;
  rot: number;
  color: string;
  delay: number;
  size: number;
}

const COLORS = ['#58a6ff', '#7fe0ce', '#fbbf24', '#f87171', '#a78bfa', '#4ade80'];

/** Небольшой праздничный эффект искр при зачёте задачи (без внешних библиотек). */
export function Confetti({ trigger }: { trigger: number }): React.JSX.Element {
  const [pieces, setPieces] = useState<Piece[]>([]);

  useEffect(() => {
    if (trigger === 0) return;
    const items: Piece[] = Array.from({ length: 26 }, (_, index) => ({
      id: `${trigger}-${index}`,
      x: 10 + Math.random() * 80,
      dx: (Math.random() - 0.5) * 180,
      rot: (Math.random() - 0.5) * 540,
      color: COLORS[index % COLORS.length],
      delay: Math.random() * 0.12,
      size: 5 + Math.random() * 5
    }));
    setPieces(items);
    const timer = setTimeout(() => setPieces([]), 1600);
    return () => clearTimeout(timer);
  }, [trigger]);

  if (pieces.length === 0) return <></>;

  return (
    <div className="pointer-events-none fixed inset-0 z-[60] overflow-hidden" aria-hidden="true">
      {pieces.map((piece) => (
        <motion.span
          key={piece.id}
          className="absolute block rounded-sm"
          style={{ left: `${piece.x}vw`, top: '-4vh', width: piece.size, height: piece.size * 1.7, backgroundColor: piece.color }}
          initial={{ y: 0, x: 0, opacity: 1, rotate: 0 }}
          animate={{ y: '110vh', x: piece.dx, opacity: [1, 1, 0], rotate: piece.rot }}
          transition={{ duration: 1.35, delay: piece.delay, ease: 'easeOut' }}
        />
      ))}
    </div>
  );
}