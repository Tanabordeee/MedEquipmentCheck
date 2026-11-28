/**
 * การตั้งค่าการแสดงตาราง: ขนาดตัวอักษร และความกว้างคอลัมน์ที่ยืดเอง
 * เก็บในเบราว์เซอร์ ถ้าเก็บไม่ได้จะจำไว้ในหน่วยความจำแทน
 */
import { useSyncExternalStore } from 'react';

function createPref<T>(key: string, fallback: T, valid: (value: unknown) => boolean) {
  const listeners = new Set<() => void>();
  let current: T | undefined;

  const read = (): T => {
    if (current !== undefined) return current;
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
      current = valid(stored) ? (stored as T) : fallback;
    } catch {
      current = fallback;
    }
    return current;
  };

  return {
    get: read,
    set(next: T) {
      current = next;
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // ใช้ค่าในหน่วยความจำ
      }
      listeners.forEach((listener) => listener());
    },
    use: () =>
      useSyncExternalStore(
        (listener) => {
          listeners.add(listener);
          return () => void listeners.delete(listener);
        },
        read,
        () => fallback,
      ),
  };
}

/** ขนาดตาราง: ตัวอักษร ตัวเลขหัวตาราง ความสูงแถว ความกว้างคอลัมน์ต่ำสุด และเครื่องหมาย (px) */
export const TABLE_SIZES = [
  { name: 'เล็ก', text: 13, head: 13, row: 38, column: 30, mark: 18 },
  { name: 'กลาง', text: 15, head: 15, row: 44, column: 32, mark: 22 },
  { name: 'ใหญ่', text: 17, head: 17, row: 52, column: 40, mark: 26 },
  { name: 'ใหญ่มาก', text: 19, head: 19, row: 60, column: 48, mark: 30 },
] as const;

export const tableSize = createPref<number>(
  'check-table-size',
  1,
  (v) => Number.isInteger(v) && (v as number) >= 0 && (v as number) < TABLE_SIZES.length,
);

/** ความกว้างของทุกคอลัมน์ในตาราง (ตัวแรกคือคอลัมน์ชื่อรายการ) มีเมื่อผู้ใช้เคยยืดเท่านั้น */
export type Widths = { base: number[]; now: number[] };

export const columnWidths = createPref<Record<string, Widths>>(
  'check-column-widths',
  {},
  (v) => !!v && typeof v === 'object' && !Array.isArray(v),
);
