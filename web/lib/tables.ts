/**
 * การเพิ่ม ลบ และแก้ชื่อตาราง (รูปแบบ key ต้องตรงกับ server/src/tables.js)
 *
 * - ตารางที่เพิ่มเอง:   "<sheet>!tbl.<N>"   = "from:<รหัสตารางต้นแบบ>"
 * - ชื่อตารางที่แก้:    "<sheet>!title.<รหัสตาราง>" = "t:<ชื่อ>"
 * - ตารางเดิมที่ลบ:     "<sheet>!block.<รหัสตาราง>" = "deleted"
 *
 * ตารางที่เพิ่มเองคือสำเนาของตารางต้นแบบ รหัส = 100 + N ช่องใช้ ref ของต้นแบบเลื่อนเลขแถว N * 1000
 */
import { DELETED, blockKey } from './rows';
import type { Block, Cells, FormSheet } from './types';

export const CLONE_KEY_BASE = 100;
export const CLONE_STRIDE = 1000;
export const MAX_CLONES = 20;
export const MAX_TITLE = 80;

/** ตารางหนึ่งตารางของชีต ตามที่ผู้ใช้ปรับไว้ */
export type Table = Block & {
  key: number;
  /** เลข N ของตารางที่เพิ่มเอง (ตารางเดิมไม่มี) */
  clone?: number;
  /** ชื่อตามแบบฟอร์ม ใช้เมื่อผู้ใช้ไม่ได้แก้ */
  baseTitle: string;
};
export type SheetTables = {
  /** ตารางที่ใช้อยู่ เรียงตารางเดิมก่อน แล้วตารางที่เพิ่มตามเลข N */
  live: Table[];
  /** ตารางเดิมที่ผู้ใช้ลบ (เรียกกลับได้) */
  removed: Table[];
};

export const titleKey = (sheet: number, key: number) => `${sheet}!title.${key}`;
export const blockStateKey = (sheet: number, key: number) => `${sheet}!block.${key}`;
export const cloneStateKey = (sheet: number, n: number) => `${sheet}!tbl.${n}`;

const shiftRef = (ref: string, rows: number) => ref.replace(/\d+$/, (n) => String(Number(n) + rows));
const STRUCTURE = /^\d+!(?:tbl|title|block)\./;

function cloneOf(source: Table, n: number, title: string): Table {
  const offset = n * CLONE_STRIDE;
  return {
    ...source,
    key: CLONE_KEY_BASE + n,
    clone: n,
    baseTitle: `${source.baseTitle} (สำเนา)`,
    title,
    rows: source.rows.map((row) => ({
      ...row,
      cells: row.cells.map((ref) => shiftRef(ref, offset)),
      ...(row.labelCell && { labelCell: shiftRef(row.labelCell, offset) }),
    })),
  };
}

function build(sheet: FormSheet, cells: Cells): SheetTables {
  const titled = (key: number, base: string) => cells[titleKey(sheet.index, key)]?.slice(2) || base;
  const originals: Table[] = sheet.blocks.map((block, index) => {
    const key = blockKey(block, index);
    return { ...block, key, baseTitle: block.title, title: titled(key, block.title) };
  });
  const live = originals.filter((t) => cells[blockStateKey(sheet.index, t.key)] !== DELETED);
  const removed = originals.filter((t) => cells[blockStateKey(sheet.index, t.key)] === DELETED);

  const prefix = `${sheet.index}!tbl.`;
  const clones: Table[] = [];
  for (const [key, value] of Object.entries(cells)) {
    if (!key.startsWith(prefix)) continue;
    const n = Number(key.slice(prefix.length));
    const source = originals.find((t) => `from:${t.key}` === value);
    if (!Number.isInteger(n) || n < 1 || n > MAX_CLONES || !source) continue;
    const clone = cloneOf(source, n, '');
    clones.push({ ...clone, title: titled(clone.key, clone.baseTitle) });
  }
  clones.sort((a, b) => a.clone! - b.clone!);
  return { live: [...live, ...clones], removed };
}

const byCells = new WeakMap<Cells, Map<FormSheet, SheetTables>>();
const bySheet = new WeakMap<FormSheet, { signature: string; value: SheetTables }>();

/** ตารางของชีตตามข้อมูลล่าสุด คืนค่าเดิมซ้ำเมื่อโครงตารางไม่เปลี่ยน (แก้ช่องธรรมดาไม่ทำให้เปลี่ยน) */
export function sheetTables(sheet: FormSheet, cells: Cells): SheetTables {
  let perCells = byCells.get(cells);
  if (!perCells) byCells.set(cells, (perCells = new Map()));
  const hit = perCells.get(sheet);
  if (hit) return hit;

  const prefix = `${sheet.index}!`;
  let signature = '';
  for (const key in cells) {
    if (key.startsWith(prefix) && STRUCTURE.test(key)) signature += `${key}=${cells[key]}|`;
  }
  const cached = bySheet.get(sheet);
  let value = cached?.value;
  if (!value || cached?.signature !== signature) {
    value = build(sheet, cells);
    bySheet.set(sheet, { signature, value });
  }
  perCells.set(sheet, value);
  return value;
}

/** ชื่อใหม่สำหรับตารางที่เพิ่ม: เลขท้ายชื่อต้นแบบบวกขึ้นไปจนไม่ซ้ำ ถ้าไม่มีเลขใช้ "ชื่อ 2" */
export function nextTitle(source: string, used: string[]) {
  const taken = new Set(used);
  const match = /^(.*?)(\d+)(\D*)$/.exec(source);
  for (let n = match ? Number(match[2]) + 1 : 2; n < 1000; n++) {
    const title = match ? `${match[1]}${n}${match[3]}` : `${source} ${n}`;
    if (!taken.has(title)) return title;
  }
  return `${source} (สำเนา)`;
}

/** key ทั้งหมดที่เป็นของตารางหนึ่ง (ช่อง รายการที่แก้ แถวเพิ่ม และชื่อ) */
function keysOf(sheet: number, table: Table, cells: Cells) {
  const refs = new Set(
    table.rows
      .flatMap((row) => [...row.cells, row.labelCell, `row.${row.cells[0]}`])
      .filter((ref): ref is string => !!ref),
  );
  const extras = `x${table.key}.`;
  return Object.keys(cells).filter((key) => {
    const [index, ref = ''] = key.split('!');
    const target = ref.startsWith('fill.') ? ref.slice(5).replace(/^(row|label)\./, '') : ref;
    return Number(index) === sheet && (refs.has(target) || target.startsWith(extras) || ref === `title.${table.key}`);
  });
}

const without = (cells: Cells, drop: string[]) => {
  const next = { ...cells };
  for (const key of drop) delete next[key];
  return next;
};

export const hasData = (sheet: number, table: Table, cells: Cells) =>
  keysOf(sheet, table, cells).some((key) => !key.includes('!title.'));

/** เพิ่มตารางใหม่ท้ายชีต (สำเนาของตารางต้นแบบสุดท้าย) คืน null ถ้าเพิ่มไม่ได้ */
export function addTable(cells: Cells, sheet: FormSheet): { cells: Cells; table: Table } | null {
  const { live } = sheetTables(sheet, cells);
  const source = build(sheet, {}).live.at(-1);
  if (!source) return null;
  const used = new Set(live.filter((t) => t.clone).map((t) => t.clone));
  let n = 1;
  while (used.has(n)) n++;
  if (n > MAX_CLONES) return null;
  const title = nextTitle(
    source.baseTitle,
    live.map((t) => t.title),
  );
  const next = {
    ...cells,
    [cloneStateKey(sheet.index, n)]: `from:${source.key}`,
    [titleKey(sheet.index, CLONE_KEY_BASE + n)]: `t:${title}`,
  };
  const table = sheetTables(sheet, next).live.find((t) => t.clone === n);
  return table ? { cells: next, table } : null;
}

/** ลบตาราง: ตารางที่เพิ่มเองหายไปเลย ตารางเดิมจดว่าลบ (กู้คืนได้) พร้อมล้างค่าในตาราง */
export function removeTable(cells: Cells, sheet: FormSheet, table: Table): Cells {
  const cleared = without(cells, keysOf(sheet.index, table, cells));
  if (table.clone) {
    delete cleared[cloneStateKey(sheet.index, table.clone)];
    return cleared;
  }
  return { ...cleared, [blockStateKey(sheet.index, table.key)]: DELETED };
}

export function restoreTables(cells: Cells, sheet: FormSheet, tables: Table[]): Cells {
  return without(
    cells,
    tables.map((t) => blockStateKey(sheet.index, t.key)),
  );
}

/** แก้ชื่อตาราง: ชื่อว่างหรือเท่าชื่อตามแบบฟอร์ม = เลิกใช้ชื่อที่แก้ */
export function renameTable(cells: Cells, sheet: FormSheet, table: Table, title: string): Cells {
  const text = title.trim().slice(0, MAX_TITLE);
  const key = titleKey(sheet.index, table.key);
  if (!text || text === table.baseTitle) return without(cells, [key]);
  return cells[key] === `t:${text}` ? cells : { ...cells, [key]: `t:${text}` };
}
