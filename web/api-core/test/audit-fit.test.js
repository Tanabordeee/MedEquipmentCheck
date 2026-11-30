import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AUDIT_DETAILS_MAX, fitDetails } from '../src/audit.js';

const change = (i, text = 'ปกติ ✓') => ({ key: `0!B${i}`, label: `ใบตรวจ · ตาราง · รายการ ${i} · วันที่ ${i}`, before: null, after: 'check', beforeText: 'ว่าง', afterText: text });

test('details ที่เล็กอยู่แล้วไม่ถูกแก้', () => {
  const details = { changes: [change(1)] };
  assert.equal(fitDetails(details), JSON.stringify(details));
});

test('details ที่ใหญ่เกินถูกลดให้พอดีช่อง Sheet และบอกจำนวนที่ตัด', () => {
  const changes = Array.from({ length: 2000 }, (_, i) => change(i, `ข้อความยาว ${'ก'.repeat(200)}`));
  const out = JSON.parse(fitDetails({ activity: 'x', changes }));
  assert.ok(JSON.stringify(out).length <= AUDIT_DETAILS_MAX);
  assert.equal(out.changes.length + out.omittedChanges, 2000);
  assert.ok(out.changes.every((c) => !('before' in c) && c.beforeText && c.afterText));
});

test('ตัดค่าดิบที่ซ้ำก่อน ถ้าพอแล้วไม่ตัดรายการ', () => {
  const big = 'ก'.repeat(20000);
  const changes = Array.from({ length: 3 }, (_, i) => ({ ...change(i), before: big, after: big, beforeText: 'ย่อ', afterText: 'ย่อ' }));
  const out = JSON.parse(fitDetails({ changes }));
  assert.equal(out.changes.length, 3);
  assert.equal(out.omittedChanges, undefined);
});

test('ข้อความเดี่ยวที่ยาวมากถูกย่อ', () => {
  const out = JSON.parse(fitDetails({ changes: [change(1, 'ข'.repeat(100000))] }));
  assert.ok(out.changes[0].afterText.length < 400);
});
