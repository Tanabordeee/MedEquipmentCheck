import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/app.js';
import { loadForms } from '../src/forms.js';
import { createSheetsClient } from '../src/sheets-client.js';
import { CHUNK, SyncConflict, columnName, createSheetsPersistence, sheetsMiddleware } from '../src/sheets-sync.js';
import { openStore } from '../src/store.js';
import { fakeGoogle } from './fake-google.js';

describe('Google Sheet persistence', () => {
  const google = fakeGoogle(); const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  let base; const instances = [];
  before(async () => { google.server.listen(0, '127.0.0.1'); await new Promise((r) => google.server.once('listening', r)); base = `http://127.0.0.1:${google.server.address().port}`; });
  after(() => { google.server.close(); instances.forEach((i) => i.store.close()); });

  const makeInstance = async () => {
    const store = openStore(':memory:');
    const client = createSheetsClient({ spreadsheetId: 'sheet1', clientEmail: 'bot@example.iam.gserviceaccount.com', privateKey: pem, apiBase: base, tokenUrl: `${base}/token`, retryDelayMs: 1 });
    const persistence = createSheetsPersistence({ store, client, ttlMs: 0 });
    await persistence.init();
    const instance = { store, persistence }; instances.push(instance); return instance;
  };
  const record = (store, label = '') => store.createRecord({ formId: 'f01', month: 1, year: 2026, label, cells: { a: '1' }, stats: { total: 1 } });

  test('เริ่มจาก Sheet ว่าง: สร้างแท็บ + หัวตาราง และอีก instance เห็นข้อมูลที่บันทึก', async () => {
    const a = await makeInstance();
    assert.ok(google.tabs.has('records') && google.tabs.has('_meta') && google.tabs.has('signatures'));
    assert.deepEqual(google.tabs.get('records')[0].slice(0, 3), ['id', 'form_id', 'month']);
    assert.ok(google.tabs.get('signatures')[0].includes('png#2'));
    const saved = record(a.store, 'ชุดแรก'); await a.persistence.commit();
    const b = await makeInstance();
    assert.equal(b.store.getRecord(saved.id).label, 'ชุดแรก');
    assert.deepEqual(b.store.getVersion(saved.id, 1).cells, { a: '1' });
  });

  test('ลายเซ็นขนาดใหญ่แบ่งเก็บหลายช่องและโหลดกลับครบทุกไบต์', async () => {
    const a = await makeInstance();
    const png = Buffer.alloc(100_000, 7); png[0] = 137; png[99_999] = 9;
    const sig = a.store.addSignature({ name: 'หมอ ก', png, pngVertical: Buffer.from([1, 2, 3]), width: 10, height: 5 });
    await a.persistence.commit();
    const row = google.tabs.get('signatures').find((r) => r[1] === 'หมอ ก');
    assert.ok(row.slice(3, 11).filter(Boolean).length >= 3, 'ต้องแบ่งหลายช่อง');
    assert.ok(row.every((cell) => String(cell).length <= CHUNK));
    const b = await makeInstance();
    assert.deepEqual(Buffer.from(b.store.getSignature(sig.id).png), png);
    assert.deepEqual(Buffer.from(b.store.getSignature(sig.id).pngVertical), Buffer.from([1, 2, 3]));
  });

  test('เขียนเฉพาะแถวที่เปลี่ยน ไม่เขียนทั้งตาราง', async () => {
    const a = await makeInstance(); const saved = record(a.store, 'เปลี่ยนทีละแถว'); await a.persistence.commit();
    google.log.length = 0;
    a.store.updateRecord(saved.id, { note: 'แก้โน้ต' }); await a.persistence.commit();
    const writes = google.log.filter((e) => e.writes).flatMap((e) => e.writes);
    assert.equal(writes.length, 2, JSON.stringify(writes)); // แถว records + revision
    assert.match(writes[0], /records'!A\d+$/); assert.match(writes[1], /_meta/);
    google.log.length = 0; await a.persistence.commit();
    assert.equal(google.log.filter((e) => e.writes).length, 0, 'ไม่มีอะไรเปลี่ยนต้องไม่เขียน');
  });

  test('ลบแถว: เขียนตารางใหม่และไม่เหลือแถวผี', async () => {
    const a = await makeInstance(); const saved = record(a.store, 'จะถูกลบ'); await a.persistence.commit();
    a.store.trashRecord(saved.id); a.store.destroyRecord(saved.id); await a.persistence.commit();
    const b = await makeInstance();
    assert.ok(!b.store.listRecords({ deleted: true }).some((r) => r.id === saved.id));
    assert.ok(!b.store.listRecords().some((r) => r.label === 'จะถูกลบ'));
    assert.ok(!google.tabs.get('versions').some((r) => r.includes('{"a":"1"}') && r[1] === saved.id));
  });

  test('สองเครื่องบันทึกพร้อมกัน: คนที่ช้ากว่าได้ conflict และถูกโหลดข้อมูลล่าสุดให้', async () => {
    const a = await makeInstance(); const b = await makeInstance();
    record(a.store, 'จาก A'); await a.persistence.commit();
    record(b.store, 'จาก B (ข้อมูลเก่า)');
    await assert.rejects(b.persistence.commit({ strict: true }), SyncConflict);
    assert.ok(b.store.listRecords().some((r) => r.label === 'จาก A'));
    assert.ok(!b.store.listRecords().some((r) => r.label === 'จาก B (ข้อมูลเก่า)'));
    // refresh จากฝั่งอ่านก็ต้องเห็นของใหม่
    const c = await makeInstance(); record(c.store, 'จาก C'); await c.persistence.commit();
    await a.persistence.refresh({ force: true });
    assert.ok(a.store.listRecords().some((r) => r.label === 'จาก C'));
  });

  test('ค่าที่ใหญ่เกินที่ Sheet เก็บได้ถูกปฏิเสธ (413) ไม่ทำให้ Sheet เสีย', async () => {
    const a = await makeInstance();
    a.store.addSignature({ name: 'ใหญ่มาก', png: Buffer.alloc(300_000, 1), pngVertical: Buffer.from([1]), width: 1, height: 1 });
    await assert.rejects(a.persistence.commit(), (e) => e.status === 413);
  });

  test('คอลัมน์ A1', () => { assert.deepEqual([0, 25, 26, 51].map(columnName), ['A', 'Z', 'AA', 'AZ']); });

  describe('ผ่าน Express', () => {
    let app, server, root, instance;
    const templates = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'templates');
    before(async () => {
      instance = await makeInstance();
      const forms = loadForms(templates, { store: instance.store });
      app = createApp({ store: instance.store, forms, middleware: [sheetsMiddleware(instance.persistence)] });
      server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
      root = `http://localhost:${server.address().port}`;
    });
    after(() => server.close());
    const post = (body) => fetch(`${root}/api/records`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

    test('บันทึกสำเร็จเมื่อเขียนลง Sheet แล้ว และ instance ใหม่เห็น', async () => {
      const response = await post({ formId: 'f01', month: 3, year: 2569, label: 'ผ่าน API' });
      assert.equal(response.status, 201);
      const fresh = await makeInstance();
      assert.ok(fresh.store.listRecords().some((r) => r.label === 'ผ่าน API'));
    });

    test('เขียน Sheet ไม่สำเร็จ: ตอบ 503 และข้อมูลที่ยังไม่ถูกเก็บไม่ค้างในเครื่อง', async () => {
      google.state.failUpdates = 10;
      const response = await post({ formId: 'f01', month: 4, year: 2569, label: 'ไม่ควรค้าง' });
      google.state.failUpdates = 0;
      assert.equal(response.status, 503);
      assert.match((await response.json()).error, /Google Sheet/);
      assert.ok(!instance.store.listRecords().some((r) => r.label === 'ไม่ควรค้าง'));
      assert.equal((await post({ formId: 'f01', month: 4, year: 2569, label: 'ลองใหม่' })).status, 201);
    });

    test('คำขออ่านเห็นข้อมูลที่อีก instance เพิ่งบันทึก', async () => {
      const other = await makeInstance(); record(other.store, 'เพิ่มจากอีกเครื่อง'); await other.persistence.commit();
      const list = await (await fetch(`${root}/api/records?formId=f01`)).json();
      assert.ok(JSON.stringify(list).includes('เพิ่มจากอีกเครื่อง'));
    });
  });
});
