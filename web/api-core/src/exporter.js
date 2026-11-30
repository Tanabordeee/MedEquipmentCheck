/** Exporter: ประกอบไฟล์ดาวน์โหลดจากบันทึก (ไฟล์เดียว หรือหลายไฟล์เป็น zip) */
import { zipSync } from 'fflate';
import { monthName } from './thai.js';
import { renderWorkbook } from './workbook.js';

const safeName = (name) => name.replace(/[\\/:*?"<>|\u0000-\u001F]+/g, '-').trim();

export function createExporter({ store, forms }) {
  /** @returns {{name: string, bytes: Uint8Array}} */
  function one(recordId, { version, signatureMode }) {
    const record = store.getRecord(recordId);
    const { cells } = store.getVersion(recordId, version ?? record.version);
    const form = forms.get(record.formId);

    const signatures = new Map();
    for (const value of Object.values(cells)) {
      if (signatureMode === 'none' || !value.startsWith('sig:')) continue;
      const id = Number(value.slice(4));
      if (!signatures.has(id)) signatures.set(id, store.getSignature(id));
    }

    const bytes = renderWorkbook({
      template: forms.template(form.id),
      form,
      month: record.month,
      year: record.year,
      cells,
      signatures,
      signatureMode,
    });
    const parts = [form.fileName, `${monthName(record.month)} ${record.year}`];
    if (record.label) parts.push(record.label);
    if (version) parts.push(`เวอร์ชัน ${version}`);
    if (signatureMode === 'none') parts.push('ไม่มีลายเซ็น');
    return { name: `${safeName(parts.join(' - '))}.xlsx`, bytes };
  }

  return {
    one,

    /** รวมหลายบันทึกเป็น zip แยกโฟลเดอร์ตามเดือน */
    many(recordIds, { signatureMode }) {
      const files = {};
      for (const id of recordIds) {
        const record = store.getRecord(id);
        const folder = `${record.year}-${String(record.month).padStart(2, '0')} ${monthName(record.month)}`;
        const { name, bytes } = one(id, { signatureMode });
        let path = `${folder}/${name}`;
        // ชื่อกำกับต่างกันแต่กลายเป็นชื่อไฟล์เดียวกันได้ หลังตัดอักขระต้องห้าม
        for (let n = 2; files[path]; n++) {
          path = `${folder}/${name.replace(/\.xlsx$/, ` (${n}).xlsx`)}`;
        }
        files[path] = bytes;
      }
      // xlsx ถูกบีบอัดแล้ว ไม่ต้องบีบซ้ำ
      return { name: `ใบตรวจเครื่องมือ ${recordIds.length} ไฟล์.zip`, bytes: zipSync(files, { level: 0 }) };
    },
  };
}
