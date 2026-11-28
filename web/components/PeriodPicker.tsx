'use client';

import { Calendar, CalendarCheck, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { THAI_MONTHS, periodName, shiftPeriod, today, type Period } from '@/lib/thai';
import { Popover } from './Popover';
import { Button, IconButton } from './ui';

/** ตารางเลือกเดือนและปีในกล่องเดียว */
function MonthGrid({ value, onPick }: { value: Period; onPick: (value: Period) => void }) {
  const [year, setYear] = useState(value.year);
  const now = today();
  return (
    <div className="overflow-y-auto p-4">
      <div className="mb-3 flex items-center justify-between">
        <IconButton label="ปีก่อนหน้า" tip={false} className="bg-fill" onClick={() => setYear(year - 1)}>
          <ChevronLeft className="size-5" aria-hidden />
        </IconButton>
        <p className="text-lg font-bold tabular-nums" aria-live="polite">
          {year}
        </p>
        <IconButton label="ปีถัดไป" tip={false} className="bg-fill" onClick={() => setYear(year + 1)}>
          <ChevronRight className="size-5" aria-hidden />
        </IconButton>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {THAI_MONTHS.map((name, i) => {
          const selected = value.year === year && value.month === i + 1;
          const current = now.year === year && now.month === i + 1;
          return (
            <button
              key={name}
              type="button"
              aria-pressed={selected}
              data-autofocus={selected || undefined}
              onClick={() => onPick({ month: i + 1, year })}
              className={`press min-h-12 rounded-2xl px-1 text-sm font-semibold ${
                selected ? 'bg-ink text-on-ink' : current ? 'bg-accent-soft text-accent' : 'hover:bg-fill'
              }`}
            >
              {name}
            </button>
          );
        })}
      </div>
      <Button className="mt-3 w-full" onClick={() => onPick({ month: now.month, year: now.year })}>
        <CalendarCheck className="size-4" aria-hidden /> เดือนนี้
      </Button>
    </div>
  );
}

/** ปุ่มเดียวแสดงเดือนปี กดแล้วเปิดตารางเลือก */
export function MonthField({
  value,
  onChange,
  className = '',
}: {
  value: Period;
  onChange: (value: Period) => void;
  className?: string;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={!!anchor}
        aria-label={`เลือกเดือน ${periodName(value)}`}
        onClick={(event) => setAnchor(event.currentTarget)}
        className={`press flex min-w-0 items-center gap-3 text-[15px] font-semibold ${className}`}
      >
        <Calendar className="size-4.5 shrink-0 text-muted" aria-hidden />
        <span className="min-w-0 flex-1 truncate text-left tabular-nums">{periodName(value)}</span>
        <ChevronDown
          className={`size-4 shrink-0 text-muted transition-transform motion-reduce:transition-none ${
            anchor ? 'rotate-180' : ''
          }`}
          aria-hidden
        />
      </button>
      {anchor && (
        <Popover anchor={anchor} label="เลือกเดือน" width={336} onClose={() => setAnchor(null)}>
          <MonthGrid
            value={value}
            onPick={(next) => {
              setAnchor(null);
              anchor.focus({ preventScroll: true });
              onChange({ month: next.month, year: next.year });
            }}
          />
        </Popover>
      )}
    </>
  );
}

export function PeriodPicker({ value, onChange }: { value: Period; onChange: (value: Period) => void }) {
  return (
    <div className="period-picker flex min-w-0 flex-1 items-center gap-1 rounded-full p-1 sm:flex-none">
      <IconButton
        label="เดือนก่อนหน้า"
        className="hover:!bg-surface max-sm:!size-10"
        onClick={() => onChange(shiftPeriod(value, -1))}
      >
        <ChevronLeft className="size-5" />
      </IconButton>
      <MonthField
        value={value}
        onChange={onChange}
        className="min-h-11 flex-1 rounded-full bg-surface px-4 shadow-card sm:w-60 sm:flex-none"
      />
      <IconButton
        label="เดือนถัดไป"
        tipSide="end"
        className="hover:!bg-surface max-sm:!size-10"
        onClick={() => onChange(shiftPeriod(value, 1))}
      >
        <ChevronRight className="size-5" />
      </IconButton>
    </div>
  );
}
