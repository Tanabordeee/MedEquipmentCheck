/**
 * ร่างที่ยังไม่บันทึก: เก็บในเบราว์เซอร์ เพื่อให้สลับแท็บหรือปิดหน้าแล้วไม่หาย
 * ถ้าเบราว์เซอร์ไม่ให้เก็บ (โหมดส่วนตัว ฯลฯ) จะเก็บในหน่วยความจำแทน
 */
import { useSyncExternalStore } from 'react';
import type { Cells } from './types';

export type Draft = { formId: string; baseVersion: number; cells: Cells };

const KEY = 'check-drafts';
const listeners = new Set<() => void>();
let drafts: Record<string, Draft> | null = null;

function all(): Record<string, Draft> {
  if (drafts) return drafts;
  try {
    drafts = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Draft>;
  } catch {
    drafts = {};
  }
  return drafts;
}

function commit(next: Record<string, Draft>) {
  drafts = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // ใช้หน่วยความจำต่อไป
  }
  listeners.forEach((listener) => listener());
}

export const getDraft = (recordId: number): Draft | undefined => all()[recordId];

export const setDraft = (recordId: number, draft: Draft) => commit({ ...all(), [recordId]: draft });

export function clearDraft(recordId: number) {
  if (!all()[recordId]) return;
  const { [recordId]: _removed, ...rest } = all();
  commit(rest);
}

export function clearFormDrafts(formId: string) {
  commit(Object.fromEntries(Object.entries(all()).filter(([, draft]) => draft.formId !== formId)));
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** รายชื่อ formId ที่มีงานค้าง (คั่นด้วยจุลภาค) */
export function useDraftForms(): string {
  return useSyncExternalStore(
    subscribe,
    () => [...new Set(Object.values(all()).map((d) => d.formId))].sort().join(','),
    () => '',
  );
}
