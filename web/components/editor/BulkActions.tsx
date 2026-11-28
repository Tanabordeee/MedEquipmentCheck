'use client';

import { CalendarCheck, CalendarDays, CheckCheck, Eraser } from 'lucide-react';
import { useState } from 'react';
import { today, type Period } from '@/lib/thai';
import { Popover } from '../Popover';
import { Button } from '../ui';

/**
 * ติ๊กทั้งหมด และล้างทั้งหมด
 * เดือนปัจจุบันจะถามก่อนว่าติ๊กถึงวันนี้หรือทั้งเดือน กันติ๊กวันที่ยังมาไม่ถึงโดยไม่ตั้งใจ
 */
export function BulkActions({
  period,
  every,
  onTick,
  onClear,
}: {
  period: Period;
  /** ใช้กับทุกตารางในชีต */
  every?: boolean;
  /** upTo = วันสุดท้ายที่ติ๊ก (null = ทั้งเดือน) */
  onTick: (upTo: number | null) => void;
  onClear: () => void;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const now = today();
  const current = now.month === period.month && now.year === period.year;

  const pick = (upTo: number | null) => {
    setAnchor(null);
    onTick(upTo);
  };

  return (
    <div className="flex flex-wrap gap-2">
      <Button
        aria-haspopup={current ? 'dialog' : undefined}
        aria-expanded={current ? !!anchor : undefined}
        onClick={(event) => (current ? setAnchor(event.currentTarget) : onTick(null))}
      >
        <CheckCheck className="size-4.5 text-ok" strokeWidth={2.6} aria-hidden />
        {every ? 'ติ๊กทุกตาราง' : 'ติ๊กทั้งหมด'}
      </Button>
      <Button onClick={onClear}>
        <Eraser className="size-4.5 text-bad" aria-hidden />
        {every ? 'ล้างทุกตาราง' : 'ล้างทั้งหมด'}
      </Button>
      {anchor && (
        <Popover anchor={anchor} label="ติ๊กทั้งหมด" width={264} onClose={() => setAnchor(null)}>
          <div className="space-y-2 p-3">
            <Button variant="primary" data-autofocus className="min-h-13 w-full" onClick={() => pick(now.day)}>
              <CalendarCheck className="size-4.5" aria-hidden /> ถึงวันที่ {now.day}
            </Button>
            <Button className="min-h-13 w-full" onClick={() => pick(null)}>
              <CalendarDays className="size-4.5" aria-hidden /> ทั้งเดือน
            </Button>
          </div>
        </Popover>
      )}
    </div>
  );
}
