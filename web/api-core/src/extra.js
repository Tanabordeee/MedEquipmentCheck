/**
 * การปรับแถวรายการโดยผู้ใช้ เก็บอยู่ใน cells ของแต่ละใบ
 *
 * - แถวที่เพิ่มเอง:        "<sheet>!x<blockKey>.<ลำดับแถว>.<คอลัมน์ | label>"
 * - แถวเดิมของแบบฟอร์ม:    "<sheet>!row.<ref ช่องแรกของแถว>" = "t:<ชื่อใหม่>" หรือ "deleted"
 *
 * ตอน export จะแก้ข้อความ ลบแถว หรือแทรกแถวจริงในไฟล์ Excel ตามนี้
 */
export const MAX_EXTRA_ROWS = 20;
export const MAX_ROW_LABEL = 160;
export const DELETED = 'deleted';

const EXTRA_REF = /^x(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*|label)$/;
const ROW_REF = /^row\.([A-Z]+[1-9]\d*)$/;

/** รหัสประจำตาราง ใช้ค่าเดิมแม้ตารางอื่นถูกตัดออกจากแบบฟอร์ม */
export const blockKey = (block, index) => block.key ?? index;

/** @returns {{block:number,row:number,column:number|'label'}|null} */
export function parseExtraRef(ref) {
  const match = EXTRA_REF.exec(ref);
  if (!match) return null;
  return {
    block: Number(match[1]),
    row: Number(match[2]),
    column: match[3] === 'label' ? 'label' : Number(match[3]),
  };
}

/** @returns {string|null} ref ช่องแรกของแถวที่ถูกแก้ */
export const parseRowRef = (ref) => ROW_REF.exec(ref)?.[1] ?? null;

export const rowOverride = (cells, sheetIndex, row) => cells[`${sheetIndex}!row.${row.cells[0]}`];

/**
 * แถวเพิ่มของตารางหนึ่ง เรียงตามลำดับ ข้ามแถวที่ไม่มีข้อมูลเลย
 * @returns {{label: string, values: string[]}[]}
 */
export function extraRows(cells, sheetIndex, key, columnCount) {
  const prefix = `${sheetIndex}!x${key}.`;
  const rows = new Map();
  for (const [cellKey, value] of Object.entries(cells)) {
    if (!cellKey.startsWith(prefix)) continue;
    const ref = parseExtraRef(cellKey.slice(cellKey.indexOf('!') + 1));
    if (!ref) continue;
    if (!rows.has(ref.row)) rows.set(ref.row, { label: '', values: Array(columnCount).fill('') });
    const row = rows.get(ref.row);
    if (ref.column === 'label') row.label = value;
    else row.values[ref.column] = value;
  }
  return [...rows.entries()].sort(([a], [b]) => a - b).map(([, row]) => row);
}
