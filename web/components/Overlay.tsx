'use client';

import { X, type LucideIcon } from 'lucide-react';
import { AnimatePresence, motion, useDragControls } from 'motion/react';
import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { flickSpring, project } from '@/lib/motion';

const FOCUSABLE =
  'a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])';

const stack: symbol[] = [];

/** จัดการโฟกัส ปุ่ม Esc และล็อกการเลื่อนพื้นหลัง สำหรับหน้าต่างซ้อน */
function useModal(open: boolean, onClose: () => void) {
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    if (!open) return;
    const token = Symbol();
    stack.push(token);
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const frame = requestAnimationFrame(() => {
      const node = panel.current;
      (node?.querySelector<HTMLElement>('[data-autofocus]') ?? node)?.focus();
    });

    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || stack.at(-1) !== token) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        close.current();
      }
      if (event.key !== 'Tab' || !panel.current) return;
      const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (!items.length) return;
      const edge = event.shiftKey ? items[0] : items.at(-1);
      if (document.activeElement === edge || !panel.current.contains(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? items.at(-1) : items[0])?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKey);
      stack.splice(stack.indexOf(token), 1);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, [open]);

  return panel;
}

function Scrim({ onClose }: { onClose: () => void }) {
  return (
    <motion.div
      className="absolute inset-0 bg-scrim backdrop-blur-md"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
    />
  );
}

function CloseButton({ onClose, className = '' }: { onClose: () => void; className?: string }) {
  return (
    <button
      type="button"
      aria-label="ปิด"
      onClick={onClose}
      className={`press grid size-10 shrink-0 place-items-center rounded-full bg-fill text-muted hover:bg-fill-strong hover:text-ink ${className}`}
    >
      <X className="size-4.5" strokeWidth={2.4} aria-hidden />
    </button>
  );
}

function Portal({ children }: { children: ReactNode }) {
  if (typeof document === 'undefined') return null;
  return createPortal(children, document.body);
}

type OverlayProps = { open: boolean; onClose: () => void; title: string; children: ReactNode };

const TONES = {
  ink: 'bg-ink text-on-ink',
  accent: 'bg-accent-soft text-accent',
  bad: 'bg-bad/10 text-bad',
};

/**
 * หน้าต่างกลางจอ (บนมือถือเด้งจากด้านล่าง)
 * alert = คำถามยืนยันสั้น ๆ จัดกลาง ส่วนแบบปกติมีหัวเรื่องชิดซ้าย เนื้อหาเลื่อนได้ และปุ่มท้ายเห็นตลอด
 */
export function Dialog({
  open,
  onClose,
  title,
  subtitle,
  icon: Icon,
  tone = 'ink',
  wide,
  alert,
  children,
}: OverlayProps & {
  subtitle?: string;
  icon?: LucideIcon;
  tone?: keyof typeof TONES;
  wide?: boolean;
  alert?: boolean;
}) {
  const panel = useModal(open, onClose);
  return (
    <Portal>
      <AnimatePresence>
        {open && (
          <div className="fixed inset-0 z-[60] flex items-end justify-center p-3 sm:items-center sm:p-8">
            <Scrim onClose={onClose} />
            <motion.div
              ref={panel}
              role={alert ? 'alertdialog' : 'dialog'}
              aria-modal="true"
              aria-label={title}
              tabIndex={-1}
              initial={{ opacity: 0, scale: 0.95, y: 24 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 16 }}
              className={`relative flex max-h-full w-full flex-col overflow-hidden rounded-[32px] bg-surface shadow-float ${
                alert ? 'max-w-sm' : wide ? 'max-w-xl' : 'max-w-lg'
              }`}
            >
              {alert ? (
                <div className="overflow-y-auto px-6 pt-9 pb-6 sm:px-8 sm:pb-8">
                  <header className="mb-3 flex flex-col items-center gap-5 text-center">
                    {Icon && (
                      <span className={`grid size-18 place-items-center rounded-full ${TONES[tone]}`}>
                        <Icon className="size-8" strokeWidth={1.8} aria-hidden />
                      </span>
                    )}
                    <h2 className="text-[22px] leading-snug font-bold text-balance">{title}</h2>
                  </header>
                  {children}
                </div>
              ) : (
                <>
                  <header className="flex shrink-0 items-center gap-4 border-b border-line px-6 py-5 sm:px-8">
                    {Icon && (
                      <span className={`grid size-13 shrink-0 place-items-center rounded-2xl ${TONES[tone]}`}>
                        <Icon className="size-6" strokeWidth={1.8} aria-hidden />
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <h2 className="text-xl leading-snug font-bold">{title}</h2>
                      {subtitle && <p className="truncate text-[13px] font-medium text-muted">{subtitle}</p>}
                    </div>
                    <CloseButton onClose={onClose} />
                  </header>
                  {children}
                </>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </Portal>
  );
}

/** เนื้อหาที่เลื่อนได้ของหน้าต่างแบบปกติ */
export function DialogBody({ children }: { children: ReactNode }) {
  return <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-6 sm:px-8">{children}</div>;
}

/** แถวปุ่มท้ายหน้าต่าง กว้างเท่ากัน */
export function DialogActions({ alert, children }: { alert?: boolean; children: ReactNode }) {
  return (
    <div
      className={`grid shrink-0 grid-cols-2 gap-3 [&>button]:min-h-13 [&>button]:text-[15px] ${
        alert ? 'mt-7' : 'border-t border-line px-6 py-5 sm:px-8'
      }`}
    >
      {children}
    </div>
  );
}

/** แผงด้านขวา: ลากที่หัวแผงเพื่อปัดปิดได้ เข้าและออกทางเดียวกัน */
export function Sheet({ open, onClose, title, icon: Icon, children }: OverlayProps & { icon?: LucideIcon }) {
  const panel = useModal(open, onClose);
  const drag = useDragControls();
  return (
    <Portal>
      <AnimatePresence>
        {open && (
          <div className="fixed inset-0 z-50 flex justify-end p-3">
            <Scrim onClose={onClose} />
            <motion.div
              ref={panel}
              role="dialog"
              aria-modal="true"
              aria-label={title}
              tabIndex={-1}
              initial={{ x: '110%' }}
              animate={{ x: 0 }}
              exit={{ x: '110%' }}
              transition={flickSpring}
              drag="x"
              dragListener={false}
              dragControls={drag}
              dragConstraints={{ left: 0, right: 0 }}
              dragElastic={{ left: 0.04, right: 1 }}
              onDragEnd={(_, info) => {
                const landing = info.offset.x + project(info.velocity.x, 0.99);
                if (landing > (panel.current?.offsetWidth ?? 400) / 2) onClose();
              }}
              className="relative flex h-full w-full max-w-md flex-col overflow-hidden rounded-[32px] bg-surface shadow-float"
            >
              <header
                onPointerDown={(event) => {
                  if (!(event.target as HTMLElement).closest('button')) drag.start(event);
                }}
                className="flex cursor-grab touch-none items-center gap-4 border-b border-line px-6 py-5 select-none active:cursor-grabbing sm:px-7"
              >
                {Icon && (
                  <span className="grid size-12 shrink-0 place-items-center rounded-full bg-ink text-on-ink">
                    <Icon className="size-5" aria-hidden />
                  </span>
                )}
                <h2 className="flex-1 text-xl font-bold">{title}</h2>
                <CloseButton onClose={onClose} />
              </header>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-6 sm:px-7">
                {children}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </Portal>
  );
}
