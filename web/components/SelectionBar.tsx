'use client';

import { X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { ReactNode } from 'react';

/** แถบลอยด้านล่างเมื่อเลือกไว้อย่างน้อยหนึ่งใบ */
export function SelectionBar({
  count,
  onClear,
  children,
}: {
  count: number;
  onClear: () => void;
  children: ReactNode;
}) {
  return (
    <AnimatePresence>
      {count > 0 && (
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center px-3 pb-5">
          <motion.div
            role="toolbar"
            aria-label="จัดการรายการที่เลือก"
            initial={{ y: 96, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 96, opacity: 0 }}
            className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-2 rounded-[38px] bg-ink p-3 text-on-ink shadow-float"
          >
            <button
              type="button"
              aria-label="ยกเลิกการเลือก"
              onClick={onClear}
              className="press grid size-12 place-items-center rounded-full hover:bg-on-ink-soft"
            >
              <X className="size-5" aria-hidden />
            </button>
            <p className="mr-3 text-sm font-semibold tabular-nums" aria-live="polite">
              เลือก {count} ใบ
            </p>
            {children}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

const TONES = {
  soft: 'bg-on-ink-soft',
  light: 'bg-surface text-ink',
  danger: 'bg-bad text-on-ink',
};

export function SelectionButton({
  tone = 'soft',
  disabled,
  onClick,
  children,
}: {
  tone?: keyof typeof TONES;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`press flex min-h-12 items-center gap-2 rounded-full px-5 text-sm font-bold disabled:opacity-50 ${TONES[tone]}`}
    >
      {children}
    </button>
  );
}
