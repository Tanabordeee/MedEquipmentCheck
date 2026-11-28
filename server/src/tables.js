/**
 * การเพิ่ม ลบ และแก้ชื่อ "ตาราง" (เครื่องแต่ละเครื่องในชีต) เก็บอยู่ใน cells ของแต่ละใบ
 *
 * - ตารางที่เพิ่มเอง:   "<sheet>!tbl.<N>"   = "from:<รหัสตารางต้นแบบ>"
 * - ชื่อตารางที่แก้:    "<sheet>!title.<รหัสตาราง>" = "t:<ชื่อ>"
 * - ตารางเดิมที่ลบ:     "<sheet>!block.<รหัสตาราง>" = "deleted"
 *
 * ตารางที่เพิ่มเองคือสำเนาของตารางต้นแบบ รหัสตาราง = 100 + N และช่องของมัน
 * ใช้ ref เดียวกับต้นแบบแต่เลื่อนเลขแถวไป N * 1000 (เช่น B4 เป็น B1004)
 * จึงเก็บค่าในช่องได้ด้วยรูปแบบ key เดิม และไม่ชนกับช่องของตารางอื่น
 */
import { blockKey } from './extra.js';

export const CLONE_KEY_BASE = 100;
export const CLONE_STRIDE = 1000;
export const MAX_CLONES = 20;
export const MAX_TITLE = 80;
export const DELETED = 'deleted';

const TABLE_REF = /^(tbl|title|block)\.(0|[1-9]\d*)$/;
const FROM = /^from:(0|[1-9]\d*)$/;

/** @returns {{kind:'tbl'|'title'|'block', id:number}|null} */
export function parseTableRef(ref) {
  const match = TABLE_REF.exec(ref);
  return match ? { kind: match[1], id: Number(match[2]) } : null;
}

export const cloneKey = (n) => CLONE_KEY_BASE + n;
export const isCloneKey = (key) => key > CLONE_KEY_BASE;

export const shiftRef = (ref, rows) => ref.replace(/\d+$/, (n) => String(Number(n) + rows));

const shiftRange = ([from, to], rows) => [from + rows, to + rows];

/** ชื่อตารางที่แสดง: ชื่อที่แก้ หรือชื่อตามแบบฟอร์ม */
export const titleOf = (cells, sheetIndex, block) =>
  cells[`${sheetIndex}!title.${block.key}`]?.slice(2) ?? block.title;

/** สำเนาของตารางต้นแบบ ใช้ช่องชุดใหม่ที่เลื่อนเลขแถวแล้ว */
function cloneBlock(source, n) {
  const offset = n * CLONE_STRIDE;
  return {
    ...source,
    key: cloneKey(n),
    clone: n,
    from: source.key,
    title: `${source.title} (สำเนา)`,
    titleCell: shiftRef(source.titleCell, offset),
    range: shiftRange(source.range, offset),
    sourceRange: source.range,
    rows: source.rows.map((row) => ({
      ...row,
      cells: row.cells.map((ref) => shiftRef(ref, offset)),
      ...(row.labelCell && { labelCell: shiftRef(row.labelCell, offset) }),
    })),
  };
}

/**
 * ตารางทั้งหมดของชีตหนึ่งตามที่ผู้ใช้ปรับไว้
 * @returns {{blocks: object[], clones: object[]}}
 *   blocks = ตารางเดิม (ใส่ key ครบ ติด deleted ถ้าถูกลบ) ตามด้วยตารางที่เพิ่ม ลำดับตามเลข N
 */
export function sheetTables(sheet, cells) {
  const originals = sheet.blocks.map((block, index) => {
    const key = blockKey(block, index);
    const deleted = cells[`${sheet.index}!block.${key}`] === DELETED;
    return { ...block, key, deleted };
  });
  const retired = new Set(sheet.retiredBlocks ?? []);
  const clones = [];
  const prefix = `${sheet.index}!tbl.`;
  for (const [key, value] of Object.entries(cells)) {
    if (!key.startsWith(prefix)) continue;
    const n = Number(key.slice(prefix.length));
    const from = FROM.exec(value)?.[1];
    const source = originals.find((block) => block.key === Number(from));
    if (!Number.isInteger(n) || n < 1 || n > MAX_CLONES || !source || retired.has(source.key)) continue;
    clones.push({ ...cloneBlock(source, n), deleted: false });
  }
  clones.sort((a, b) => a.clone - b.clone);
  return { blocks: [...originals, ...clones], clones };
}

/** ตารางที่ยังใช้อยู่ (ไม่ถูกลบ) */
export const liveTables = (sheet, cells) => sheetTables(sheet, cells).blocks.filter((b) => !b.deleted);

/** ฟอร์มที่รวมตารางที่เพิ่มเองแล้ว สำหรับตรวจสอบ ref ของช่อง */
export function expandForm(form, cells) {
  return {
    ...form,
    sheets: form.sheets.map((sheet) => ({ ...sheet, blocks: sheetTables(sheet, cells).blocks })),
  };
}

/** แถวที่ตารางหนึ่งกินอยู่ในไฟล์ Excel ต้นฉบับ (ใช้ตอนลบตาราง) */
export function blockRowNumbers(block) {
  const [from, to] = block.range;
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}
