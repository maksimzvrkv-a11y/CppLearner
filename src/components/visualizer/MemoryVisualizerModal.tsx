import React from 'react';
import { Modal } from '../ui/Modal';
import { MemoryVisualizer } from './MemoryVisualizer';

interface MemoryVisualizerModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Модальное окно визуализатора памяти с выбором сценария. */
export function MemoryVisualizerModal({ open, onOpenChange }: MemoryVisualizerModalProps): React.JSX.Element {
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Визуализатор памяти C++"
      subtitle="Стек и куча, фреймы функций, адреса, указатели и ссылки — пошагово"
      className="w-[min(1180px,96vw)]"
    >
      <div data-testid="memory-visualizer-modal">
        <MemoryVisualizer />
      </div>
    </Modal>
  );
}
