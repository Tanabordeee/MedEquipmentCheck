'use client';

import { motion } from 'motion/react';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const GAP = 8;
const EDGE = 12;

type Place = { left: number; top: number; maxHeight: number; above: boolean };

/**
 * กล่องลอยที่เกาะกับปุ่มต้นทาง (ใช้กับ drop down และตัวเลือกเดือน)
 * พลิกขึ้นบนเมื่อที่ด้านล่างไม่พอ ปิดด้วย Esc หรือกดนอกกล่อง แล้วคืนโฟกัสให้ปุ่ม
 */
export function Popover({
  anchor,
  onClose,
  label,
  width,
  role = 'dialog',
  children,
}: {
  anchor: HTMLElement;
  onClose: () => void;
  label: string;
  /** ไม่ส่งมา = กว้างอย่างน้อยเท่าปุ่มต้นทาง */
  width?: number;
  role?: 'dialog' | 'presentation';
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const size = Math.min(
    width ?? Math.max(anchor.offsetWidth, 224),
    typeof window === 'undefined' ? 9999 : window.innerWidth - EDGE * 2,
  );

  useLayoutEffect(() => {
    const update = () => {
      const box = anchor.getBoundingClientRect();
      const height = panel.current?.scrollHeight ?? 0;
      const below = window.innerHeight - box.bottom - GAP - EDGE;
      const over = box.top - GAP - EDGE;
      const above = height > below && over > below;
      const maxHeight = Math.max(160, above ? over : below);
      setPlace({
        left: Math.max(EDGE, Math.min(box.left, window.innerWidth - size - EDGE)),
        top: above ? box.top - GAP - Math.min(height, maxHeight) : box.bottom + GAP,
        maxHeight,
        above,
      });
    };
    update();
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [anchor, size]);

  const ready = !!place;
  useEffect(() => {
    if (!ready) return;
    const node = panel.current;
    (node?.querySelector<HTMLElement>('[data-autofocus]') ?? node)?.focus({ preventScroll: true });
  }, [ready]);

  const close = () => {
    onClose();
    anchor.focus({ preventScroll: true });
  };

  const onKeyDown = (event: KeyboardEvent) => {
    // กันไม่ให้ปุ่มไปถึงหน้าต่างที่ซ้อนอยู่ด้านหลังหรือคีย์ลัดของหน้า
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
    if (event.key !== 'Tab') return;
    const items = [
      ...(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled)') ?? []),
    ].filter((item) => item.tabIndex >= 0);
    event.preventDefault();
    if (!items.length) return close();
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[(at + (event.shiftKey ? -1 : 1) + items.length) % items.length].focus();
  };

  return createPortal(
    <div className="fixed inset-0 z-[80]" onClick={close}>
      <motion.div
        ref={panel}
        role={role}
        aria-label={role === 'dialog' ? label : undefined}
        tabIndex={-1}
        initial={{ opacity: 0, scale: 0.94 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.16, ease: 'easeOut' }}
        style={{
          left: place?.left ?? 0,
          top: place?.top ?? 0,
          width: size,
          maxHeight: place?.maxHeight,
          visibility: place ? 'visible' : 'hidden',
          transformOrigin: place?.above ? 'bottom left' : 'top left',
        }}
        className="fixed flex flex-col overflow-hidden rounded-3xl border border-line bg-surface shadow-float outline-none"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        {children}
      </motion.div>
    </div>,
    document.body,
  );
}
