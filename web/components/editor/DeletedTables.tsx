'use client';

import { RotateCcw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { Table } from '@/lib/tables';
import { Popover } from '../Popover';

/** ปุ่มท้ายชีตสำหรับเรียกตารางเดิมที่ลบกลับมา */
export function DeletedTables({ tables, onRestore }: { tables: Table[]; onRestore: (tables: Table[]) => void }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={!!anchor}
        className="press flex min-h-14 shrink-0 items-center gap-2 rounded-[28px] bg-fill px-6 text-sm font-semibold text-muted hover:bg-fill-strong hover:text-ink"
        onClick={(event) => setAnchor(event.currentTarget)}
      >
        <Trash2 className="size-4.5" aria-hidden />
        ตารางที่ลบ {tables.length}
      </button>
      {anchor && (
        <Popover anchor={anchor} label="ตารางที่ลบ" width={360} onClose={() => setAnchor(null)}>
          <ul className="min-h-0 overflow-y-auto p-2">
            {tables.map((table) => (
              <li key={table.key}>
                <button
                  type="button"
                  className="press flex min-h-12 w-full items-center gap-3 rounded-2xl px-3 py-2 text-left text-sm hover:bg-fill"
                  onClick={() => {
                    if (tables.length === 1) setAnchor(null);
                    onRestore([table]);
                  }}
                >
                  <span className="min-w-0 flex-1">{table.title}</span>
                  <RotateCcw className="size-4.5 shrink-0 text-accent" aria-label="กู้คืน" />
                </button>
              </li>
            ))}
          </ul>
        </Popover>
      )}
    </>
  );
}
