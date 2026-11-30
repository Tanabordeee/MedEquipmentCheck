import { parseExtraRef, parseRowRef } from './extra.js';
import { monthName } from './thai.js';

export const AUDIT_ACTIONS = {
  'audit.retention': 'ล้าง audit log อัตโนมัติ',
  'form.delete': 'ลบแท็บแบบฟอร์ม',
  'form.destroy': 'ลบแท็บแบบฟอร์มถาวร',
  'form.restore': 'กู้คืนแท็บแบบฟอร์ม',
  'form.create': 'เพิ่มแท็บแบบฟอร์ม',
  'form.default.update': 'แก้ไข default แบบฟอร์ม',
  'account.register': 'สมัครบัญชี',
  'auth.login': 'เข้าสู่ระบบ',
  'auth.login_failed': 'เข้าสู่ระบบไม่สำเร็จ',
  'auth.logout': 'ออกจากระบบ',
  'record.create': 'สร้างใบตรวจ',
  'record.update': 'แก้ข้อมูลใบตรวจ',
  'record.save': 'บันทึกช่องตรวจ',
  'record.trash': 'ย้ายใบตรวจลงถังขยะ',
  'record.restore': 'กู้คืนใบตรวจ',
  'record.delete': 'ลบใบตรวจถาวร',
  'record.restore_version': 'กู้คืนเวอร์ชัน',
  'signature.create': 'เพิ่มลายเซ็น',
  'signature.update': 'แก้ชื่อลายเซ็น',
  'signature.archive': 'ลบลายเซ็น',
  'signature.restore': 'นำลายเซ็นกลับมา',
  'signature.clear_uses': 'เอาลายเซ็นออกจากใบตรวจและประวัติ',
  'signature.delete': 'ลบลายเซ็นถาวร',
  'export.record': 'ส่งออกใบตรวจ',
  'export.batch': 'ส่งออกหลายใบตรวจ',
};

// คอลัมน์ audit_logs.details ใน Google Sheet เก็บได้ WIDE.audit_logs.details × CHUNK = 90,000 ตัวอักษร เผื่อไว้ให้เหลือที่ว่าง
export const AUDIT_DETAILS_MAX = 80000;
const TEXT_CLIP = 300;

/**
 * แปลง details เป็น JSON ที่ยาวไม่เกิน max ตัวอักษร (บันทึกหลายช่องพร้อมกันได้ เช่น บันทึกทั้งเดือนครั้งแรก)
 * ลำดับการลด: ตัดค่าดิบ before/after ที่ซ้ำกับข้อความ → ย่อข้อความยาว → ตัดรายการเปลี่ยนแปลงท้ายสุด (เก็บจำนวนที่ตัดไว้ใน omittedChanges)
 */
export function fitDetails(details, max = AUDIT_DETAILS_MAX) {
  let json = JSON.stringify(details ?? {});
  if (json.length <= max) return json;
  const copy = JSON.parse(json);
  const lists = [copy.changes, ...(copy.affectedVersions ?? []).map((version) => version.changes)].filter(Array.isArray);
  const each = (fn) => lists.forEach((list) => list.forEach(fn));
  each((change) => { delete change.before; delete change.after; });
  json = JSON.stringify(copy);
  if (json.length <= max) return json;
  const clip = (text) => (typeof text === 'string' && text.length > TEXT_CLIP ? `${text.slice(0, TEXT_CLIP)}… (ตัดข้อความที่ยาวเกิน)` : text);
  each((change) => { change.beforeText = clip(change.beforeText); change.afterText = clip(change.afterText); });
  json = JSON.stringify(copy);
  let omitted = 0;
  while (json.length > max && lists.some((list) => list.length)) {
    const longest = lists.reduce((a, b) => (b.length > a.length ? b : a));
    const drop = Math.max(1, Math.ceil(longest.length * 0.1));
    longest.splice(longest.length - drop, drop); omitted += drop;
    copy.omittedChanges = omitted;
    json = JSON.stringify(copy);
  }
  return json;
}

export function createAudit({ store, forms }) {
  const recordSnapshot = (record) => Object.fromEntries(
    ['id', 'formId', 'month', 'year', 'label', 'note', 'version', 'deletedAt'].map((key) => [key, record[key]]),
  );
  const recordEvent = (record, details = {}) => ({
    entityType: 'record', entityId: record.id,
    entityName: `${forms.has(record.formId) ? forms.get(record.formId).name : record.formId} · ${monthName(record.month)} ${record.year}${record.label ? ` · ${record.label}` : ''}`,
    details: { record: recordSnapshot(record), ...details },
  });
  const signatureEvent = (signature, details = {}) => ({
    entityType: 'signature', entityId: signature.id, entityName: `ลายเซ็นของ ${signature.name}`,
    details: { signature: Object.fromEntries(['id', 'name', 'ownerId', 'width', 'height', 'archived'].map((key) => [key, signature[key]])), ...details },
  });
  const valueText = (value) => {
    if (!value) return 'ว่าง';
    if (value === 'check') return 'ปกติ ✓';
    if (value === 'cross') return 'ผิดปกติ ✗';
    if (value.startsWith('t:')) return value.slice(2);
    if (value.startsWith('sig:')) {
      try { return `ลายเซ็นของ ${store.getSignature(Number(value.slice(4))).name}`; }
      catch { return `ลายเซ็น #${value.slice(4)}`; }
    }
    if (value === 'gray') return 'สีเทา';
    if (value === 'white') return 'สีขาว';
    if (value === 'deleted') return 'ลบแล้ว';
    return value;
  };
  const location = (formId, cells, key) => {
    const [sheetIndex, ref] = key.split('!');
    if (ref.startsWith('fill.')) {
      const target = ref.slice(5).replace(/^(row|label)\./, '');
      return `สีพื้น${ref.startsWith('fill.row.') ? 'ทั้งแถว' : ref.startsWith('fill.label.') ? 'ชื่อรายการ' : 'ช่อง'} · ${location(formId, cells, `${sheetIndex}!${target}`)}`;
    }
    if (forms.has(formId)) {
      const sheet = forms.get(formId).sheets.find((s) => s.index === Number(sheetIndex));
      if (sheet) for (const block of forms.tables(formId, cells, sheet.index)) {
        if (ref === `title.${block.key}` || ref === `block.${block.key}`) return `${sheet.name} · ตาราง ${block.title}`;
        const extra = parseExtraRef(ref);
        if (extra && extra.block === block.key) {
          const name = cells[`${sheet.index}!x${block.key}.${extra.row}.label`]?.slice(2) || `รายการเพิ่มเติม ${extra.row + 1}`;
          const col = typeof extra.column === 'number' ? block.columns[extra.column] : null;
          return `${sheet.name} · ${block.title} · ${name}${col ? ` · วันที่ ${col.day}${col.shift ? ` เวร${col.shift}` : ''}` : ' · ชื่อรายการ'}`;
        }
        for (const row of block.rows) {
          if (ref === row.labelCell || parseRowRef(ref) === row.cells[0]) return `${sheet.name} · ${block.title} · ชื่อ/สถานะรายการ ${row.label || 'แถวว่าง'}`;
          const index = row.cells.indexOf(ref);
          if (index < 0) continue;
          const col = block.columns[index];
          const renamed = cells[`${sheet.index}!row.${row.cells[0]}`];
          const label = renamed?.startsWith('t:') ? renamed.slice(2) : row.label;
          return `${sheet.name} · ${block.title} · ${label || 'แถวว่าง'} · วันที่ ${col.day}${col.shift ? ` เวร${col.shift}` : ''}`;
        }
      }
    }
    return `ช่อง ${key}`;
  };
  const cellChanges = (formId, before, after) => [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((key) => before[key] !== after[key])
    .map((key) => ({ key, label: location(formId, after[key] ? after : before, key),
      before: before[key] ?? null, after: after[key] ?? null,
      beforeText: valueText(before[key]), afterText: valueText(after[key]),
    }));
  const changes = (before, after, labels) => Object.entries(labels)
    .filter(([key]) => before[key] !== after[key])
    .map(([key, label]) => ({ label, before: before[key] ?? null, after: after[key] ?? null,
      beforeText: key === 'archived' ? (before[key] ? 'ลบแล้ว' : 'ใช้งานอยู่') : String(before[key] ?? 'ว่าง'), afterText: key === 'archived' ? (after[key] ? 'ลบแล้ว' : 'ใช้งานอยู่') : String(after[key] ?? 'ว่าง') }));
  return { recordEvent, signatureEvent, cellChanges, changes };
}
