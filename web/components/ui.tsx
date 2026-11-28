'use client';

import { LoaderCircle, type LucideIcon } from 'lucide-react';
import { motion } from 'motion/react';
import { useId, type ButtonHTMLAttributes, type ReactNode } from 'react';

type Variant = 'primary' | 'plain' | 'ghost' | 'danger';

const VARIANTS: Record<Variant, string> = {
  primary: 'primary-button text-on-ink font-semibold',
  plain: 'secondary-button text-ink font-semibold',
  ghost: 'text-accent font-medium hover:bg-accent-soft',
  danger: 'bg-bad text-on-ink font-semibold hover:opacity-90',
};

export function Button({
  variant = 'plain',
  small,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; small?: boolean }) {
  return (
    <button
      type="button"
      className={`press inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full disabled:opacity-40 ${
        small ? 'min-h-9 px-4 text-[13px]' : 'min-h-11 px-5 text-sm'
      } ${VARIANTS[variant]} ${className}`}
      {...props}
    />
  );
}

/** ปุ่มไอคอนล้วน ชื่อปุ่มแสดงเมื่อชี้ */
export function IconButton({
  label,
  tip = true,
  tipSide,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; tip?: boolean; tipSide?: 'top' | 'end' }) {
  return (
    <button
      type="button"
      aria-label={label}
      data-tip={tip ? label : undefined}
      data-tip-side={tipSide}
      className={`icon-button press inline-grid size-11 shrink-0 place-items-center rounded-full text-ink hover:bg-fill disabled:opacity-30 ${className}`}
      {...props}
    />
  );
}

export const inputClass =
  'min-h-12 w-full rounded-2xl border border-line bg-surface px-4 text-base text-ink placeholder:text-muted/70 sm:text-[15px]';

/** group = ใช้กับตัวควบคุมที่เป็นปุ่ม (drop down) ซึ่งห้ามครอบด้วย label */
export function Field({ label, group, children }: { label: string; group?: boolean; children: ReactNode }) {
  const Tag = group ? 'div' : 'label';
  return (
    <Tag className="block space-y-2" {...(group && { role: 'group', 'aria-label': label })}>
      <span className="block px-1 text-[13px] font-medium text-muted">{label}</span>
      <span className="flex flex-col">{children}</span>
    </Tag>
  );
}

export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: ReactNode; icon?: LucideIcon }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  const id = useId();
  return (
    <div
      role="group"
      aria-label={label}
      className="no-scrollbar inline-flex max-w-full gap-1 overflow-x-auto rounded-full bg-fill p-1"
    >
      {options.map(({ value: option, label: text, icon: Icon }) => {
        const active = option === value;
        return (
          <button
            key={option}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option)}
            className={`press relative min-h-9 whitespace-nowrap rounded-full px-4 text-[13px] font-semibold ${
              active ? 'text-ink' : 'text-muted'
            }`}
          >
            {active && (
              <motion.span layoutId={id} className="absolute inset-0 rounded-full bg-surface shadow-card" />
            )}
            <span className="relative flex items-center gap-2">
              {Icon && <Icon className="size-4" aria-hidden />}
              {text}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function Badge({
  tone = 'neutral',
  icon: Icon,
  tip,
  children,
}: {
  tone?: 'neutral' | 'ok' | 'bad' | 'warn' | 'accent';
  icon?: LucideIcon;
  tip?: string;
  children: ReactNode;
}) {
  const tones = {
    neutral: 'bg-fill text-muted',
    ok: 'bg-ok/10 text-ok',
    bad: 'bg-bad/10 text-bad',
    warn: 'bg-warn/12 text-warn',
    accent: 'bg-accent-soft text-accent',
  };
  return (
    <span
      data-tip={tip}
      data-tip-side="top"
      className={`inline-flex min-h-7 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-semibold tabular-nums ${tones[tone]}`}
    >
      {Icon && <Icon className="size-3.5" strokeWidth={2.4} aria-hidden />}
      {children}
    </span>
  );
}

export function Spinner({ label = 'กำลังโหลด', className = '' }: { label?: string; className?: string }) {
  return (
    <div role="status" className={`grid place-items-center py-16 text-muted ${className}`}>
      <LoaderCircle className="size-7 animate-spin motion-reduce:animate-none" aria-hidden />
      <span className="sr-only">{label}</span>
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-5 rounded-[32px] bg-fill px-6 py-20 text-center">
      <span className="grid size-20 place-items-center rounded-full bg-surface shadow-card">
        <Icon className="size-8" strokeWidth={1.6} aria-hidden />
      </span>
      <p className="text-lg font-semibold text-balance">{title}</p>
      {children}
    </div>
  );
}
