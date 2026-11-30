/**
 * Forms: ความรู้ทั้งหมดเกี่ยวกับ "ใบตรวจ" แต่ละแบบ
 *
 * ค่าในช่อง (cells) เก็บเป็น { "<sheetIndex>!<ref>": value } โดย value คือ
 *   "check" | "cross" | "sig:<signatureId>" | "t:<ข้อความ>"
 * การเพิ่ม แก้ชื่อ และลบแถวใช้ ref รูปแบบเฉพาะ (ดู extra.js)
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { badRequest, notFound } from './errors.js';
import {
  DELETED,
  MAX_EXTRA_ROWS,
  MAX_ROW_LABEL,
  blockKey,
  extraRows,
  parseExtraRef,
  parseRowRef,
  rowOverride,
} from './extra.js';
import { MAX_CLONES, MAX_TITLE, expandForm, liveTables, parseTableRef } from './tables.js';

const MAX_TEXT = 60;
const SIG_VALUE = /^sig:([1-9]\d*)$/;
const FROM = /^from:(0|[1-9]\d*)$/;

/** @returns {Map<string, {type:'mark'|'signer'|'label'}>} ช่องทั้งหมดที่กรอกได้ของฟอร์ม */
function indexCells(form) {
  const index = new Map();
  for (const sheet of form.sheets) {
    for (const block of sheet.blocks) {
      for (const row of block.rows) {
        const type = row.kind === 'signer' ? 'signer' : 'mark';
        for (const ref of row.cells) index.set(`${sheet.index}!${ref}`, { type });
        if (row.labelCell) index.set(`${sheet.index}!${row.labelCell}`, { type: 'label' });
      }
    }
  }
  return index;
}

/** @returns {Map<string, object>} แถวที่แก้ชื่อหรือลบได้ (ทุกแถวยกเว้นผู้ตรวจ) */
function indexRows(form) {
  const index = new Map();
  for (const sheet of form.sheets) {
    for (const block of sheet.blocks) {
      for (const row of block.rows) {
        if (row.kind !== 'signer') index.set(`${sheet.index}!row.${row.cells[0]}`, row);
      }
    }
  }
  return index;
}

/** ค่าของส่วนที่ตัดออกจากแบบฟอร์มแล้ว ให้ทิ้งเงียบ ๆ แทนการปฏิเสธการบันทึก */
function isRetired(form, key) {
  const [sheetIndex, ref = ''] = key.split('!');
  if (form.retiredSheets?.some((index) => String(index) === sheetIndex)) return true;
  const sheet = form.sheets.find((s) => String(s.index) === sheetIndex);
  if (!sheet) return false;
  const extra = parseExtraRef(ref);
  if (extra) return !!sheet.retiredBlocks?.includes(extra.block);
  const table = parseTableRef(ref);
  if (table) return table.kind !== 'tbl' && !!sheet.retiredBlocks?.includes(table.id);
  const row = Number(/[A-Z]+(\d+)$/.exec(ref)?.[1]);
  return !!sheet.removedRows?.some(([from, to]) => row >= from && row <= to);
}

/**
 * ตรวจสอบค่าที่บอกโครงตาราง (เพิ่ม ลบ แก้ชื่อ) แล้วคืนเฉพาะส่วนนี้ที่ทำความสะอาดแล้ว
 * @returns {Record<string,string>}
 */
function validateTables(form, input) {
  const structure = {};
  const titles = [];
  const sheetsWithClones = new Map();
  for (const [key, value] of Object.entries(input)) {
    const [sheetIndex, ref = ''] = key.split('!');
    const table = parseTableRef(ref);
    if (!table || isRetired(form, key)) continue;
    const sheet = form.sheets.find((s) => String(s.index) === sheetIndex);
    if (!sheet) throw badRequest(`ไม่มีชีต ${sheetIndex} ในแบบฟอร์ม`);
    if (typeof value !== 'string') throw badRequest(`ค่าของ ${key} ไม่ถูกต้อง`);
    const original = (blockId) =>
      sheet.blocks.some((b, i) => blockKey(b, i) === blockId) && !sheet.retiredBlocks?.includes(blockId);

    if (table.kind === 'tbl') {
      const from = FROM.exec(value)?.[1];
      if (table.id < 1 || table.id > MAX_CLONES) throw badRequest(`เพิ่มตารางได้ไม่เกิน ${MAX_CLONES} ตาราง`);
      if (from === undefined || !original(Number(from))) throw badRequest(`ตารางต้นแบบของ ${key} ไม่ถูกต้อง`);
      structure[key] = value;
      sheetsWithClones.set(sheetIndex, (sheetsWithClones.get(sheetIndex) ?? 0) + 1);
    } else if (table.kind === 'block') {
      if (value !== DELETED || !original(table.id)) throw badRequest(`ค่าของ ${key} ไม่ถูกต้อง`);
      structure[key] = value;
    } else {
      if (!value.startsWith('t:')) throw badRequest(`ชื่อตารางของ ${key} ไม่ถูกต้อง`);
      const text = value.slice(2).trim();
      if (text.length > MAX_TITLE) throw badRequest(`ชื่อตารางยาวเกิน ${MAX_TITLE} ตัวอักษร`);
      titles.push([sheet, table.id, key, text]);
    }
  }
  const layout = expandForm(form, structure);
  for (const [sheet, blockId, key, text] of titles) {
    const known = layout.sheets
      .find((s) => s.index === sheet.index)
      .blocks.some((b) => b.key === blockId);
    if (!known) throw badRequest(`ไม่มีตารางสำหรับ ${key}`);
    if (text) structure[key] = `t:${text}`;
  }
  for (const sheet of layout.sheets) {
    if (!sheet.blocks.some((b) => !b.deleted)) throw badRequest('ต้องเหลืออย่างน้อย 1 ตารางในแต่ละชีต');
  }
  return structure;
}

export function loadForms(templatesDir, { store } = {}) {
  const forms = JSON.parse(readFileSync(path.join(templatesDir, 'forms.json'), 'utf8'));
  const byId = new Map(forms.map((form) => [form.id, { form }]));

  /** ชนิดของช่องในแถวที่ผู้ใช้เพิ่มเอง คืน null ถ้า key ไม่ถูกต้อง */
  const extraCell = (form, key) => {
    const [sheetIndex, ref = ''] = key.split('!');
    const extra = parseExtraRef(ref);
    const sheet = form.sheets.find((s) => String(s.index) === sheetIndex);
    const block = extra && sheet?.blocks.find((b, i) => blockKey(b, i) === extra.block);
    if (!block || extra.row >= MAX_EXTRA_ROWS) return null;
    if (extra.column === 'label') return { type: 'label' };
    return extra.column < block.columns.length ? { type: 'mark' } : null;
  };

  const entry = (id) => {
    if (store?.deletedFormIds().includes(id)) throw notFound('แท็บนี้ถูกลบถาวรแล้ว');
    const found = byId.get(id) ?? (store?.getCustomForm(id) ? { form: store.getCustomForm(id) } : null);
    if (!found) throw notFound('ไม่พบแบบฟอร์มนี้');
    const settings = store?.getFormDefault(id);
    return { form: { ...found.form, ...(settings ? { name: settings.name, short: settings.short, icon: settings.icon } : {}), hidden: store?.hiddenFormIds().includes(id) ?? false, defaultConfigured: !found.form.custom || !!settings } };
  };

  return {
    list: () => [...forms.filter((form) => form.id !== 'f04'), ...(store?.listCustomForms() ?? [])].filter(form => !store?.deletedFormIds().includes(form.id)).map((form) => entry(form.id).form),

    newFormBase: () => structuredClone(byId.get('f01').form),

    get: (id) => entry(id).form,

    has: (id) => !store?.deletedFormIds().includes(id) && (byId.has(id) || !!store?.getCustomForm(id)),

    defaults(id) {
      const form = entry(id).form;
      const saved = store?.getFormDefault(id);
      return { cells: saved?.cells ?? form.blankCells ?? {}, revision: saved?.revision ?? 0, configured: !form.custom || !!saved, name: form.name, short: form.short, icon: form.icon ?? form.id };
    },

    template: (id) => readFileSync(path.join(templatesDir, `${entry(id).form.templateId ?? entry(id).form.id}.xlsx`)),

    /**
     * ตรวจสอบและทำความสะอาดค่าที่หน้าเว็บส่งมา
     * @returns {{cells: Record<string,string>, signatureIds: number[]}}
     */
    validateCells(id, input) {
      const { form } = entry(id);
      if (!input || typeof input !== 'object' || Array.isArray(input)) {
        throw badRequest('ข้อมูลช่องไม่ถูกต้อง');
      }
      const cells = validateTables(form, input);
      // ตารางที่เพิ่มเองมีช่องของตัวเอง จึงต้องรู้ตารางทั้งหมดก่อนตรวจช่อง
      const layout = expandForm(form, cells);
      const index = indexCells(layout);
      const rows = indexRows(layout);
      const deleted = [];
      for (const [key, value] of Object.entries(input)) {
        if (isRetired(form, key)) continue;
        if (typeof value !== 'string') throw badRequest(`ค่าในช่อง ${key} ไม่ถูกต้อง`);
        const style = /^(\d+)!fill\.(?:(row|label)\.)?(.+)$/.exec(key);
        if (style) {
          const target = `${style[1]}!${style[3]}`;
          if ((value !== 'gray' && value !== 'white') || (!index.has(target) && !extraCell(layout, target))) throw badRequest(`รูปแบบสีของ ${key} ไม่ถูกต้อง`);
          cells[key] = value;
          continue;
        }
        if (parseTableRef(key.slice(key.indexOf('!') + 1))) continue; // ตรวจไปแล้วด้านบน

        if (parseRowRef(key.slice(key.indexOf('!') + 1))) {
          const row = rows.get(key);
          if (!row) throw badRequest(`ไม่มีแถว ${key} ในแบบฟอร์ม`);
          if (value === DELETED) {
            deleted.push([key.split('!')[0], row]);
          } else if (!value.startsWith('t:')) {
            throw badRequest(`ค่าของแถว ${key} ไม่ถูกต้อง`);
          } else if (value.slice(2).trim().length > MAX_ROW_LABEL) {
            throw badRequest(`ชื่อรายการยาวเกิน ${MAX_ROW_LABEL} ตัวอักษร`);
          }
          cells[key] = value === DELETED ? value : `t:${value.slice(2).trim()}`;
          continue;
        }

        const cell = index.get(key) ?? extraCell(layout, key);
        if (!cell) throw badRequest(`ไม่มีช่อง ${key} ในแบบฟอร์ม`);

        const signature = SIG_VALUE.exec(value);
        if (value.startsWith('t:')) {
          const text = value.slice(2).trim();
          if (text.length > MAX_TEXT) throw badRequest(`ข้อความยาวเกิน ${MAX_TEXT} ตัวอักษร`);
          if (text) cells[key] = `t:${text}`;
        } else if (signature && cell.type === 'signer') {
          cells[key] = value;
        } else if ((value === 'check' || value === 'cross') && cell.type === 'mark') {
          cells[key] = value;
        } else {
          throw badRequest(`ค่า "${value}" ใส่ในช่อง ${key} ไม่ได้`);
        }
      }
      // แถวที่ลบแล้วต้องไม่เหลือค่าค้าง
      for (const [sheet, row] of deleted) {
        for (const ref of [...row.cells, row.labelCell]) delete cells[`${sheet}!${ref}`];
      }
      // ตารางที่ลบแล้วก็เช่นกัน
      for (const sheet of layout.sheets) {
        for (const block of sheet.blocks.filter((b) => b.deleted)) {
          const refs = new Set(
            block.rows.flatMap((row) => [...row.cells, row.labelCell, `row.${row.cells[0]}`]).filter(Boolean),
          );
          refs.add(`title.${block.key}`);
          for (const key of Object.keys(cells)) {
            const [sheetIndex, ref = ''] = key.split('!');
            if (sheetIndex === String(sheet.index) && (refs.has(ref) || ref.startsWith(`x${block.key}.`))) {
              delete cells[key];
            }
          }
        }
      }
      const signatureIds = new Set(
        Object.values(cells).flatMap((value) => SIG_VALUE.exec(value)?.[1] ?? []),
      );
      return { cells, signatureIds: [...signatureIds].map(Number),
        signerKeys: [...index].filter(([, cell]) => cell.type === 'signer').map(([key]) => key) };
    },

    /** ส่วนที่เป็นโครงรายการ (ชื่อที่แก้ แถวที่ลบ และแถวที่เพิ่ม) สำหรับยกไปใบใหม่ */
    structure(id, cells) {
      const picked = Object.entries(cells).filter(([key]) =>
        /!(fill\.|row\.|x\d+\.\d+\.label$|tbl\.|title\.|block\.)/.test(key),
      );
      return this.validateCells(id, Object.fromEntries(picked)).cells;
    },

    tables(id, cells, sheetIndex) {
      const sheet = entry(id).form.sheets.find((sheet) => sheet.index === sheetIndex);
      return sheet ? liveTables(sheet, cells) : [];
    },

    signerValues(id, cells) {
      return entry(id).form.sheets.flatMap((sheet) =>
        liveTables(sheet, cells).flatMap((block) =>
          block.rows.filter((row) => row.kind === 'signer').flatMap((row) =>
            row.cells.map((ref) => cells[`${sheet.index}!${ref}`]).filter(Boolean),
          ),
        ),
      );
    },

    /** สรุปความคืบหน้า ใช้แสดงผลและกรองในหน้าแฟ้มบันทึก */
    stats(id, cells) {
      const form = entry(id).form;
      const result = { checks: 0, crosses: 0, signed: 0, unsigned: 0 };
      const days = new Set();
      for (const sheet of form.sheets) {
        const value = (ref) => cells[`${sheet.index}!${ref}`];
        for (const block of liveTables(sheet, cells)) {
          const signer = block.rows.find((row) => row.kind === 'signer');
          const body = [
            ...block.rows
              .filter((row) => row !== signer && rowOverride(cells, sheet.index, row) !== DELETED)
              .map((row) => row.cells.map(value)),
            ...extraRows(cells, sheet.index, block.key, block.columns.length).map(
              (row) => row.values,
            ),
          ];
          block.columns.forEach((column, i) => {
            let marked = false;
            for (const values of body) {
              const v = values[i];
              if (!v) continue;
              marked = true;
              if (v === 'check') result.checks += 1;
              if (v === 'cross') result.crosses += 1;
            }
            const signature = value(signer.cells[i]);
            if (signature?.startsWith('sig:') || signature?.startsWith('t:')) result.signed += 1;
            if (marked) {
              days.add(column.day);
              if (!signature) result.unsigned += 1;
            }
          });
        }
      }
      return { ...result, days: days.size };
    },
  };
}
