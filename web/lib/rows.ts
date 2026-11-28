/** การเพิ่ม แก้ชื่อ และลบแถวรายการ (รูปแบบ key ต้องตรงกับ server/src/extra.js) */
import type { Block, Cells, Row } from './types';

export const MAX_EXTRA_ROWS = 20;
export const MAX_ROW_LABEL = 160;
export const DELETED = 'deleted';

export const blockKey = (block: Block, index: number) => block.key ?? index;

/** key ของการแก้แถวเดิม ค่าเป็น "t:<ชื่อใหม่>" หรือ DELETED */
export const rowKey = (sheet: number, row: Row) => `${sheet}!row.${row.cells[0]}`;

export const isDeleted = (cells: Cells, sheet: number, row: Row) => cells[rowKey(sheet, row)] === DELETED;

/** ชื่อรายการที่แสดง: ชื่อที่แก้ ชื่อที่พิมพ์เอง หรือชื่อตามแบบฟอร์ม */
export function rowLabel(cells: Cells, sheet: number, row: Row) {
  if (row.labelCell) return cells[`${sheet}!${row.labelCell}`]?.slice(2) ?? '';
  return cells[rowKey(sheet, row)]?.slice(2) ?? row.label.trim();
}

const prefixOf = (sheet: number, block: number) => `${sheet}!x${block}.`;

/** จำนวนแถวเพิ่มที่มีข้อมูลอยู่ นับถึงลำดับสูงสุด */
export function extraCount(cells: Cells, sheet: number, block: number) {
  const prefix = prefixOf(sheet, block);
  let count = 0;
  for (const key in cells) {
    if (key.startsWith(prefix)) count = Math.max(count, Number.parseInt(key.slice(prefix.length), 10) + 1);
  }
  return count;
}

export function extraRow(block: Block, blockIndex: number, n: number): Row {
  return {
    kind: 'blank',
    label: '',
    cells: block.columns.map((_, i) => `x${blockIndex}.${n}.${i}`),
    labelCell: `x${blockIndex}.${n}.label`,
    extra: n,
  };
}

/** แถวทั้งหมดของตาราง โดยแถวเพิ่มอยู่เหนือแถวผู้ตรวจ */
export function blockRows(block: Block, blockIndex: number, extras: number): Row[] {
  if (!extras) return block.rows;
  const added = Array.from({ length: extras }, (_, n) => extraRow(block, blockIndex, n));
  const signer = block.rows.findIndex((row) => row.kind === 'signer');
  return [...block.rows.slice(0, signer), ...added, ...block.rows.slice(signer)];
}

/** ลบแถวเพิ่มลำดับที่ n แล้วเลื่อนแถวถัดไปขึ้นมาแทน */
export function removeExtraRow(cells: Cells, sheet: number, block: number, n: number): Cells {
  const prefix = prefixOf(sheet, block);
  const next: Cells = {};
  let changed = false;
  for (const [key, value] of Object.entries(cells)) {
    const stylePrefix = `${sheet}!fill.`;
    if (key.startsWith(stylePrefix)) {
      const ref = key.slice(stylePrefix.length);
      const match = /^(?:(row|label)\.)?x(\d+)\.(\d+)\.(.+)$/.exec(ref);
      if (match && Number(match[2]) === block && Number(match[3]) >= n) {
        changed = true;
        if (Number(match[3]) > n) next[`${stylePrefix}${match[1] ? `${match[1]}.` : ''}x${block}.${Number(match[3])-1}.${match[4]}`] = value;
        continue;
      }
    }
    if (!key.startsWith(prefix)) {
      next[key] = value;
      continue;
    }
    const [row, column] = key.slice(prefix.length).split('.');
    if (Number(row) >= n) changed = true;
    if (Number(row) === n) continue;
    next[Number(row) > n ? `${prefix}${Number(row) - 1}.${column}` : key] = value;
  }
  // ไม่มีอะไรเปลี่ยน คืนของเดิมเพื่อไม่ให้เกิดประวัติเลิกทำเปล่า ๆ
  return changed ? next : cells;
}
