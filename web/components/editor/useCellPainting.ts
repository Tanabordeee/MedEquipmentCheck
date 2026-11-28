/**
 * การกด/ลากบนช่องตาราง
 * - เมาส์และปากกา: ทำงานตั้งแต่กดลง และลากต่อเนื่องได้
 * - นิ้วสัมผัสและคีย์บอร์ด: ทำงานตอน click (เพื่อให้ปัดเลื่อนตารางได้)
 */
import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react';

export type CellTarget = { key: string; type: 'mark' | 'signer'; element: HTMLElement };

const STEP = 10;

function targetFrom(node: Element | null): CellTarget | null {
  const element = node?.closest<HTMLButtonElement>('button[data-key]');
  if (!element || element.disabled) return null;
  return {
    key: element.dataset.key!,
    type: element.dataset.type as CellTarget['type'],
    element,
  };
}

/**
 * @param press เรียกเมื่อกดช่องแรก คืนฟังก์ชันสำหรับใช้กับช่องถัด ๆ ไปขณะลาก (หรือ null ถ้าลากไม่ได้)
 */
export function useCellPainting(press: (target: CellTarget) => ((next: CellTarget) => void) | null) {
  const pointer = useRef('');
  const touch = useRef<{x:number;y:number;id:number;moved:boolean}|null>(null);
  const stop = useRef<() => void>(null);

  useEffect(() => () => stop.current?.(), []);

  return {
    onPointerDown(event: PointerEvent) {
      pointer.current = event.pointerType;
      if (event.pointerType === 'touch') {
        if (!event.isPrimary && touch.current) touch.current.moved = true;
        else touch.current = {x:event.clientX,y:event.clientY,id:event.pointerId,moved:false};
        return;
      }
      if (event.button !== 0) return;
      const target = targetFrom(event.target as Element);
      if (!target) return;
      event.preventDefault();
      target.element.focus({ preventScroll: true });
      stop.current?.();

      const paint = press(target);
      if (!paint) return;
      let last = { x: event.clientX, y: event.clientY, key: target.key };

      const move = (e: globalThis.PointerEvent) => {
        // เก็บจุดระหว่างทาง เพื่อไม่ให้ข้ามช่องเมื่อลากเร็ว
        const dx = e.clientX - last.x;
        const dy = e.clientY - last.y;
        const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / STEP));
        for (let i = 1; i <= steps; i++) {
          const next = targetFrom(
            document.elementFromPoint(last.x + (dx * i) / steps, last.y + (dy * i) / steps),
          );
          if (next && next.key !== last.key) {
            last.key = next.key;
            paint(next);
          }
        }
        last = { x: e.clientX, y: e.clientY, key: last.key };
      };
      const end = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', end);
        window.removeEventListener('pointercancel', end);
        stop.current = null;
      };
      stop.current = end;
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', end);
    },

    onPointerMove(event: PointerEvent) {
      const start=touch.current;
      if(event.pointerType==='touch'&&start&&Math.hypot(event.clientX-start.x,event.clientY-start.y)>10) start.moved=true;
    },
    onPointerCancel() { if(touch.current)touch.current.moved=true; },

    onClick(event: MouseEvent) {
      const fromKeyboard = event.detail === 0;
      if (!fromKeyboard && pointer.current !== 'touch') return; // จัดการไปแล้วตอนกดลง
      if(!fromKeyboard&&pointer.current==='touch'&&touch.current?.moved)return;
      const target = targetFrom(event.target as Element);
      if (target) press(target);
    },
  };
}
