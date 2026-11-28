'use client';

import { Check, ChevronDown, type LucideIcon } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Popover } from './Popover';

export type Option<T extends string | number> = {
  value: T;
  label: string;
  icon?: LucideIcon;
  /** ภาพหรือป้ายแทนไอคอน เช่น รูปลายเซ็น */
  media?: ReactNode;
  detail?: string;
};

export function Dropdown<T extends string | number>({
  options,
  value,
  onChange,
  label,
  icon: Icon,
  variant = 'field',
  active,
  disabled,
  className = '',
}: {
  options: Option<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  /** ไอคอนบนปุ่ม ใช้เมื่อตัวเลือกที่เลือกอยู่ไม่มีไอคอนของตัวเอง */
  icon?: LucideIcon;
  variant?: 'field' | 'pill';
  /** เน้นสีเมื่อกำลังกรองอยู่ */
  active?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const selected = options.find((o) => o.value === value);
  const SelectedIcon = selected?.icon ?? Icon;
  const id = useId();

  const shape =
    variant === 'pill'
      ? `min-h-11 rounded-full border px-4 ${
          active ? 'border-accent bg-accent-soft' : 'border-line bg-surface hover:bg-fill'
        }`
      : 'min-h-13 rounded-2xl border border-line bg-surface px-4 hover:bg-fill';

  return (
    <>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={!!anchor}
        aria-controls={anchor ? id : undefined}
        aria-label={`${label} ${selected?.label ?? ''}`}
        disabled={disabled}
        onClick={(event) => setAnchor(event.currentTarget)}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
          event.preventDefault();
          setAnchor(event.currentTarget);
        }}
        className={`press flex min-w-0 items-center gap-3 text-left text-[15px] font-medium disabled:opacity-50 ${shape} ${className}`}
      >
        {selected?.media ??
          (SelectedIcon && (
            <SelectedIcon className={`size-4.5 shrink-0 ${active ? 'text-accent' : 'text-muted'}`} aria-hidden />
          ))}
        <span className="min-w-0 flex-1 truncate">{selected?.label}</span>
        <ChevronDown
          className={`size-4 shrink-0 text-muted transition-transform motion-reduce:transition-none ${
            anchor ? 'rotate-180' : ''
          }`}
          aria-hidden
        />
      </button>
      {anchor && (
        <Popover anchor={anchor} label={label} role="presentation" onClose={() => setAnchor(null)}>
          <Listbox
            id={id}
            label={label}
            options={options}
            value={value}
            onPick={(next) => {
              setAnchor(null);
              anchor.focus({ preventScroll: true });
              if (next !== value) onChange(next);
            }}
          />
        </Popover>
      )}
    </>
  );
}

function Listbox<T extends string | number>({
  id,
  label,
  options,
  value,
  onPick,
}: {
  id: string;
  label: string;
  options: Option<T>[];
  value: T;
  onPick: (value: T) => void;
}) {
  const [cursor, setCursor] = useState(() => Math.max(0, options.findIndex((o) => o.value === value)));
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    list.current?.children[cursor]?.scrollIntoView({ block: 'nearest' });
  }, [cursor]);

  const onKeyDown = (event: KeyboardEvent) => {
    const moves: Record<string, number> = {
      ArrowDown: Math.min(options.length - 1, cursor + 1),
      ArrowUp: Math.max(0, cursor - 1),
      Home: 0,
      End: options.length - 1,
    };
    if (event.key in moves) {
      event.preventDefault();
      setCursor(moves[event.key]);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onPick(options[cursor].value);
    } else if (event.key.length === 1) {
      // พิมพ์ตัวแรกเพื่อกระโดดไปยังตัวเลือก
      const letter = event.key.toLowerCase();
      for (let step = 1; step <= options.length; step++) {
        const i = (cursor + step) % options.length;
        if (options[i].label.toLowerCase().startsWith(letter)) return setCursor(i);
      }
    }
  };

  return (
    <ul
      ref={list}
      id={id}
      role="listbox"
      aria-label={label}
      aria-activedescendant={`${id}-${cursor}`}
      tabIndex={0}
      data-autofocus
      onKeyDown={onKeyDown}
      className="max-h-96 min-h-0 overflow-y-auto overscroll-contain p-2 outline-none"
    >
      {options.map((option, i) => {
        const chosen = option.value === value;
        const Icon = option.icon;
        return (
          <li
            key={option.value}
            id={`${id}-${i}`}
            role="option"
            aria-selected={chosen}
            onPointerMove={() => setCursor(i)}
            onClick={() => onPick(option.value)}
            className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl px-3 py-1.5 text-[15px] ${
              i === cursor ? 'bg-fill' : ''
            } ${chosen ? 'font-semibold' : ''}`}
          >
            {option.media ??
              (Icon && (
                <span
                  className={`grid size-9 shrink-0 place-items-center rounded-full ${
                    chosen ? 'bg-ink text-on-ink' : i === cursor ? 'bg-surface' : 'bg-fill'
                  }`}
                >
                  <Icon className="size-4.5" strokeWidth={1.8} aria-hidden />
                </span>
              ))}
            <span className="min-w-0 flex-1">
              <span className="block truncate">{option.label}</span>
              {option.detail && <span className="block truncate text-xs font-medium text-muted">{option.detail}</span>}
            </span>
            <Check
              className={`size-4.5 shrink-0 text-accent ${chosen ? '' : 'invisible'}`}
              strokeWidth={3}
              aria-hidden
            />
          </li>
        );
      })}
    </ul>
  );
}
