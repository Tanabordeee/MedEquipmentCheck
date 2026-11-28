'use client';

import { RotateCcw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { Row } from '@/lib/types';
import { Popover } from '../Popover';
import { Button } from '../ui';

/** ปุ่มท้ายตารางสำหรับเรียกรายการที่ลบกลับมา */
export function DeletedRows({ rows, onRestore }: { rows: Row[]; onRestore: (rows: Row[]) => void }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={!!anchor}
        className="press mr-2 flex min-h-10 shrink-0 items-center gap-2 rounded-full bg-fill px-4 text-sm text-muted hover:bg-fill-strong hover:text-ink"
        onClick={(event) => setAnchor(event.currentTarget)}
      >
        <Trash2 className="size-4" aria-hidden />
        ที่ลบ {rows.length}
      </button>
      {anchor && (
        <Popover anchor={anchor} label="รายการที่ลบ" width={360} onClose={() => setAnchor(null)}>
          <ul className="min-h-0 overflow-y-auto p-2">
            {rows.map((row) => (
              <li key={row.cells[0]}>
                <button
                  type="button"
                  className="press flex min-h-12 w-full items-center gap-3 rounded-2xl px-3 py-2 text-left text-sm hover:bg-fill"
                  onClick={() => {
                    if (rows.length === 1) setAnchor(null);
                    onRestore([row]);
                  }}
                >
                  <span className="min-w-0 flex-1">{row.label.trim() || 'แถวว่าง'}</span>
                  <RotateCcw className="size-4.5 shrink-0 text-accent" aria-label="กู้คืน" />
                </button>
              </li>
            ))}
          </ul>
          {rows.length > 1 && (
            <div className="border-t border-line p-3">
              <Button
                variant="primary"
                className="w-full"
                onClick={() => {
                  setAnchor(null);
                  onRestore(rows);
                }}
              >
                <RotateCcw className="size-4" aria-hidden /> กู้คืนทั้งหมด
              </Button>
            </div>
          )}
        </Popover>
      )}
    </>
  );
}
