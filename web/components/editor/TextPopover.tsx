'use client';

import { Check, Eraser, Minus, Slash, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { Popover } from '../Popover';
import { Button, IconButton, inputClass } from '../ui';

const QUICK: { value: string; label: string; icon?: LucideIcon }[] = [
  { value: '-', label: 'ขีด', icon: Minus },
  { value: '/', label: 'ทับ', icon: Slash },
  { value: 'N/A', label: 'N/A' },
  { value: 'ซ่อม', label: 'ซ่อม' },
  { value: 'ยืม', label: 'ยืม' },
];

export type TextTarget = { key: string; value: string; anchor: HTMLElement };

/** กล่องพิมพ์ข้อความที่งอกออกจากช่องที่กด */
export function TextPopover({
  target,
  onApply,
  onClose,
}: {
  target: TextTarget;
  onApply: (value: string | null) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(target.value.startsWith('t:') ? target.value.slice(2) : '');
  const { title, day } = target.anchor.dataset;

  const apply = (value: string) => onApply(value.trim() ? `t:${value.trim()}` : null);

  return (
    <Popover anchor={target.anchor} label="พิมพ์ข้อความในช่อง" width={336} onClose={onClose}>
      <form
        className="overflow-y-auto"
        onSubmit={(e) => {
          e.preventDefault();
          apply(text);
        }}
      >
        <header className="border-b border-line px-5 py-3">
          <p className="text-[15px] font-bold">{day}</p>
          <p className="truncate text-[13px] font-medium text-muted">{title}</p>
        </header>
        <div className="space-y-4 p-4">
          <input
            data-autofocus
            aria-label="ข้อความ"
            className={inputClass}
            maxLength={60}
            placeholder="พิมพ์ข้อความ"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
              e.preventDefault();
              apply(text);
            }}
          />
          <div className="grid grid-cols-5 gap-2">
            {QUICK.map(({ value, label, icon: Icon }) => (
              <Button key={value} aria-label={label} className="!px-0" onClick={() => apply(value)}>
                {Icon ? <Icon className="size-4.5" aria-hidden /> : label}
              </Button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <IconButton label="ล้างช่อง" tip={false} className="bg-fill" onClick={() => onApply(null)}>
              <Eraser className="size-4.5" aria-hidden />
            </IconButton>
            <Button variant="primary" type="submit" className="flex-1">
              <Check className="size-4" aria-hidden /> ใส่
            </Button>
          </div>
        </div>
      </form>
    </Popover>
  );
}
