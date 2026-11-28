'use client';
import { useState, type PointerEvent } from 'react';
import { Paintbrush, X } from 'lucide-react';
import { Button, Segmented } from '../ui';
import type { Cells } from '@/lib/types';
import type { CellTarget } from './useCellPainting';
import { setCell } from './useCellHistory';

type Edit = (change: (cells: Cells) => Cells, options?: { merge?: boolean }) => void;
export function useAppearance(edit: Edit, checkpoint: () => void) {
  const [color, setColor] = useState<'gray' | 'white' | null>(null);
  const [scope, setScope] = useState<'cell' | 'row' | 'label'>('cell');
  const apply = (key: string, rowKey: string, merge = false) => {
    if (!color) return;
    const [sheet, ref] = key.split('!');
    const row = rowKey.split('!')[1];
    const target = `${sheet}!fill.${scope === 'cell' ? ref : `${scope}.${row}`}`;
    edit((current) => setCell(current, target, color), { merge });
  };
  return {
    active: color !== null,
    paint(target: CellTarget, merge = false) { apply(target.key, target.element.closest('tr')?.dataset.rowKey ?? target.key, merge); },
    onCapture(event: PointerEvent) {
      if (!color) return;
      const label = (event.target as HTMLElement).closest<HTMLElement>('[data-label-target]');
      if (!label) return;
      event.preventDefault(); event.stopPropagation(); checkpoint();
      const rowKey = label.dataset.labelTarget!;
      const [sheet, ref] = rowKey.split('!');
      edit((current) => setCell(current, `${sheet}!fill.${scope === 'row' ? 'row' : 'label'}.${ref}`, color));
    },
    toolbar: <div className="mobile-hidden flex flex-wrap items-center gap-3 rounded-3xl border border-line p-4">
      <Button aria-pressed={!!color} onClick={() => setColor(color ? null : 'gray')}><Paintbrush className="size-4" aria-hidden /> ตกแต่งตาราง</Button>
      {color && <>
        <Segmented label="พื้นที่ลงสี" value={scope} onChange={setScope} options={[{value:'cell',label:'ช่อง'},{value:'row',label:'ทั้งแถว'},{value:'label',label:'ชื่อรายการ'}]} />
        <Segmented label="สีพื้น" value={color} onChange={setColor} options={[{value:'gray',label:'เทา'},{value:'white',label:'ขาว'}]} />
        <span className="text-xs text-muted">กดหรือลากในตารางเพื่อเปลี่ยนสี · กดชื่อรายการเพื่อลงสีชื่อ</span>
        <Button onClick={() => setColor(null)}><X className="size-4" aria-hidden /> เสร็จแล้ว</Button>
      </>}
    </div>,
  };
}
