import { useCallback, useState } from 'react';
import type { Cells } from '@/lib/types';

type History = { past: Cells[]; present: Cells; future: Cells[] };
const LIMIT = 100;

export function setCell(cells: Cells, key: string, value: string | null): Cells {
  if ((cells[key] ?? null) === value) return cells;
  const next = { ...cells };
  if (value === null) delete next[key];
  else next[key] = value;
  return next;
}

export const changedKeys = (a: Cells, b: Cells) =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((key) => a[key] !== b[key]).length;

/** ค่าช่องพร้อมเลิกทำ/ทำซ้ำ การลากหนึ่งครั้งนับเป็นการแก้ไขหนึ่งครั้ง */
export function useCellHistory() {
  const [history, setHistory] = useState<History>({ past: [], present: {}, future: [] });

  const edit = useCallback((change: (cells: Cells) => Cells, { merge = false } = {}) => {
    setHistory((h) => {
      const present = change(h.present);
      if (present === h.present) return h;
      if (merge) return { ...h, present, future: [] };
      return { past: [...h.past.slice(-LIMIT), h.present], present, future: [] };
    });
  }, []);

  /** จุดเริ่มการลาก: จดสภาพก่อนลากไว้หนึ่งครั้ง */
  const checkpoint = useCallback(() => {
    setHistory((h) =>
      h.past.at(-1) === h.present ? h : { ...h, past: [...h.past.slice(-LIMIT), h.present] },
    );
  }, []);

  const undo = useCallback(() => {
    setHistory((h) => {
      // ข้ามจุดที่ไม่มีอะไรเปลี่ยน
      let end = h.past.length;
      while (end && h.past[end - 1] === h.present) end--;
      if (!end) return h;
      return { past: h.past.slice(0, end - 1), present: h.past[end - 1], future: [h.present, ...h.future] };
    });
  }, []);

  const redo = useCallback(() => {
    setHistory((h) =>
      h.future.length
        ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) }
        : h,
    );
  }, []);

  const reset = useCallback((present: Cells, previous?: Cells) => {
    setHistory({ past: previous ? [previous] : [], present, future: [] });
  }, []);

  return {
    cells: history.present,
    canUndo: history.past.some((p) => p !== history.present),
    canRedo: history.future.length > 0,
    edit,
    checkpoint,
    undo,
    redo,
    reset,
  };
}
