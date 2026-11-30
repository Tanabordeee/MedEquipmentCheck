import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/app.js';
import { createAuth } from '../src/auth.js';
import { loadForms } from '../src/forms.js';
import { openStore } from '../src/store.js';

const forms = loadForms(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'templates'));
const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';

describe('Audit log API', () => {
  const store = openStore(':memory:');
  const secret = 'audit-test-password';
  let server, base, cookie, actorId, otherCookie;
  const call = async (method, url, body, session = cookie) => {
    const response = await fetch(base + url, { method, headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(session ? { Cookie: session } : {}),
    }, body: body === undefined ? undefined : JSON.stringify(body) });
    const cookie = response.headers.get('set-cookie')?.split(';')[0];
    return { status: response.status, body: await response.json().catch(() => null), cookie };
  };
  const logs = async (query = '') => (await call('GET', `/audit?limit=100&${query}`)).body;
  before(async () => {
    server = createApp({ store, forms, auth: createAuth({ store }) }).listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}/api`;
  });
  after(() => { server.close(); store.close(); });

  test('ต้อง login ก่อนดู และบันทึกสมัคร/เข้าใช้/ออกโดยไม่เก็บรหัสหรือ token', async () => {
    assert.equal((await call('GET', '/audit', undefined, '')).status, 401);
    const registered = await call('POST', '/auth/register', { name: 'ผู้ทดสอบ audit', password: secret }, '');
    cookie = registered.cookie; actorId = registered.body.user.id;
    const second = await call('POST', '/auth/register', { name: 'ผู้ทดสอบอีกบัญชี', password: secret }, '');
    otherCookie = second.cookie;
    assert.equal((await call('POST', '/auth/login', { name: 'ผู้ทดสอบ audit', password: 'wrong' }, '')).status, 401);
    const login = await call('POST', '/auth/login', { name: 'ผู้ทดสอบ audit', password: secret }, '');
    await call('POST', '/auth/logout', {}, login.cookie);
    const result = await logs();
    for (const action of ['account.register', 'auth.login', 'auth.login_failed', 'auth.logout']) assert.ok(result.items.some((entry) => entry.action === action), action);
    const failed = result.items.find((entry) => entry.action === 'auth.login_failed');
    assert.equal(failed.actorId, null);
    assert.equal(failed.details.attemptedName, 'ผู้ทดสอบ audit');
    const serialized = JSON.stringify(result);
    assert.ok(!serialized.includes(secret));
    assert.ok(!serialized.includes(login.cookie));
    assert.ok(!serialized.includes('password_hash'));
  });

  test('ติดตามผู้ใช้จริงและค่าก่อนหลัง พร้อมตำแหน่ง และไม่สร้าง log การบันทึกที่ไม่เปลี่ยนหรือไม่สำเร็จ', async () => {
    const record = (await call('POST', '/records', { formId: 'f01', month: 11, year: 2569, label: 'audit-ตำแหน่ง', actorId: 999, actorName: 'ปลอม' })).body;
    await call('PATCH', `/records/${record.id}`, { note: 'หมายเหตุ audit' });
    const cells = { '0!B5': 'check', '0!B9': 't:ผู้ทดสอบ audit', '0!x0.0.label': 't:รายการ audit เพิ่ม', '0!x0.0.1': 'cross' };
    const saved = await call('PUT', `/records/${record.id}/cells`, { cells, baseVersion: 1 });
    assert.equal(saved.status, 200);
    const before = await logs('action=record.save');
    const entry = before.items.find((entry) => entry.entityId === record.id);
    assert.equal(entry.actorId, actorId); assert.equal(entry.actorName, 'ผู้ทดสอบ audit');
    assert.equal(entry.details.previousVersion, 1); assert.equal(entry.details.record.version, 2);
    const changed = entry.details.changes.find((change) => change.key === '0!B5');
    assert.equal(changed.before, null); assert.equal(changed.after, 'check');
    assert.match(changed.label, /วันที่ 1 เวรด/);
    assert.match(entry.details.changes.find((change) => change.key === '0!x0.0.1').label, /รายการ audit เพิ่ม.*วันที่ 1 เวรช/);
    assert.equal((await call('PUT', `/records/${record.id}/cells`, { cells, baseVersion: 2 })).body.created, false);
    assert.equal((await call('PUT', `/records/${record.id}/cells`, { cells: {}, baseVersion: 1 })).status, 409);
    assert.equal((await logs('action=record.save')).total, before.total);
    await call('POST', `/records/${record.id}/versions/1/restore`, {});
    const restored = (await logs('action=record.restore_version')).items.find((entry) => entry.entityId === record.id);
    assert.equal(restored.details.restoredFromVersion, 1);
    assert.ok(restored.details.changes.some((change) => change.key === '0!B5' && change.before === 'check' && change.after === null));
    await call('DELETE', `/records/${record.id}`);
    await call('POST', `/records/${record.id}/untrash`, {});
    const exported = await fetch(`${base}/records/${record.id}/export`, { headers: { Cookie: cookie } });
    assert.equal(exported.status, 200); await exported.arrayBuffer();
    await call('DELETE', `/records/${record.id}`); await call('DELETE', `/records/${record.id}?permanent=1`);
    const all = (await logs('q=audit-ตำแหน่ง')).items;
    for (const action of ['record.create', 'record.update', 'record.save', 'record.restore_version', 'record.trash', 'record.restore', 'export.record', 'record.delete']) assert.ok(all.some((entry) => entry.action === action), action);
    assert.ok(all.every((entry) => !entry.available));
    assert.ok(all.find((entry) => entry.action === 'record.update').details.changes.some((change) => change.label === 'หมายเหตุ' && change.after === 'หมายเหตุ audit'));
  });

  test('คงหลักฐานการเอาลายเซ็นออกจากประวัติและลบถาวร โดยไม่เก็บรูปภาพ', async () => {
    const signature = (await call('POST', '/signatures', { image, imageVertical: image })).body;
    const record = (await call('POST', '/records', { formId: 'f01', month: 10, year: 2569, label: 'audit-ลายเซ็น' })).body;
    await call('PUT', `/records/${record.id}/cells`, { cells: { '0!B9': `sig:${signature.id}` }, baseVersion: 1 });
    await call('PATCH', `/signatures/${signature.id}`, { archived: true });
    await call('PATCH', `/signatures/${signature.id}`, { archived: false });
    await call('PATCH', `/signatures/${signature.id}`, { name: 'ลายเซ็น audit เปลี่ยนชื่อ', archived: true });
    await call('DELETE', `/signatures/${signature.id}/uses/${record.id}`);
    await call('DELETE', `/signatures/${signature.id}`);
    const cleared = (await logs('action=signature.clear_uses')).items.find((entry) => entry.entityId === record.id);
    assert.equal(cleared.actorId, actorId); assert.equal(cleared.details.signatureId, signature.id);
    assert.equal(cleared.details.affectedVersions[0].version, 2);
    assert.equal(cleared.details.affectedVersions[0].changes[0].before, `sig:${signature.id}`);
    assert.equal(cleared.details.affectedVersions[0].changes[0].after, null);
    const originalSave = (await logs('action=record.save')).items.find((entry) => entry.entityId === record.id);
    assert.equal(originalSave.details.changes[0].after, `sig:${signature.id}`, 'หลักฐานเดิมไม่ถูกแก้ตามการล้างประวัติ');
    const events = (await logs()).items.filter((entry) => entry.entityType === 'signature' && entry.entityId === signature.id);
    for (const action of ['signature.create', 'signature.archive', 'signature.restore', 'signature.delete']) assert.ok(events.some((entry) => entry.action === action), action);
    assert.ok(events.every((entry) => !entry.available));
    assert.ok(!JSON.stringify(events).includes(image));
    assert.ok(!JSON.stringify(events).includes('pngVertical'));
  });

  test('กรองผู้ใช้ กิจกรรม คำค้น และแบ่งหน้าโดยไม่มีรายการซ้ำแม้มี log ใหม่', async () => {
    const record = (await call('POST', '/records', { formId: 'f01', month: 9, year: 2569, label: 'audit-pagination' })).body;
    for (let i = 0; i < 5; i++) await call('PATCH', `/records/${record.id}`, { note: `เปลี่ยน ${i}` });
    await call('PATCH', `/records/${record.id}`, { note: 'อีกบัญชีแก้' }, otherCookie);
    const own = await logs(`q=audit-pagination&userId=${actorId}&action=record.update`);
    assert.equal(own.total, 5); assert.ok(own.items.every((entry) => entry.actorId === actorId));
    const baseline = await logs('q=audit-pagination');
    const first = (await call('GET', '/audit?q=audit-pagination&limit=2')).body;
    assert.equal(first.items.length, 2); assert.ok(first.nextCursor);
    await call('PATCH', `/records/${record.id}`, { note: 'แทรก log ใหม่' });
    const collected = [...first.items]; let cursor = first.nextCursor;
    while (cursor) {
      const result = (await call('GET', `/audit?q=audit-pagination&limit=2&before=${cursor}`)).body;
      collected.push(...result.items); cursor = result.nextCursor;
    }
    assert.deepEqual(collected.map((entry) => entry.id), baseline.items.map((entry) => entry.id));
    assert.equal((await logs(`q=${encodeURIComponent("' OR 1=1 --")}`)).total, 0);
    for (const query of ['limit=101', 'before=bad', 'userId=bad', 'action=invalid', 'from=2026-02-30', 'from=2026-11-03&to=2026-11-01']) assert.equal((await call('GET', `/audit?${query}`)).status, 400, query);
    for (const method of ['POST', 'PATCH', 'DELETE']) assert.equal((await call(method, '/audit', method === 'DELETE' ? undefined : {})).status, 404);
  });
});

describe('Audit storage guarantees', () => {
  test('หากเขียน log ไม่สำเร็จ การแก้ข้อมูลต้อง rollback ไปด้วย', () => {
    const store = openStore(':memory:');
    try {
      assert.throws(() => store.withAudit(null, 'record.create', () => store.createRecord({ formId: 'f01', month: 1, year: 2569, stats: forms.stats('f01', {}) }), () => ({ entityName: 'invalid missing entity type' })));
      assert.equal(store.listRecords().length, 0);
      assert.equal(store.listAudit().total, 0);
    } finally { store.close(); }
  });
  test('log อยู่หลังปิดเปิดฐานข้อมูล และห้าม UPDATE/DELETE แม้ข้อมูลต้นทางหายไป', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'med-audit-test-')); const file = path.join(dir, 'app.db');
    let store = openStore(file, { now: () => '2026-11-01T00:00:00.000Z' });
    try {
      store.addAudit({ id: 999, name: 'ชื่อเดิม' }, 'record.delete', { entityType: 'record', entityId: 42, entityName: 'ใบที่ลบแล้ว' });
      const startedAt = store.listAudit().startedAt;
      store.close(); store = openStore(file, { now: () => '2026-11-02T00:00:00.000Z' });
      assert.equal(store.listAudit().startedAt, startedAt);
      assert.equal(store.listAudit().items[0].actorName, 'ชื่อเดิม');
      assert.equal(store.listAudit().items[0].available, false);
      const db = new DatabaseSync(file);
      try {
        assert.throws(() => db.exec("UPDATE audit_logs SET actor_name = 'แก้หลักฐาน'"), /append-only/);
        assert.throws(() => db.exec('DELETE FROM audit_logs'), /append-only/);
      } finally { db.close(); }
    } finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
  });
  test('ขอบเขตวันที่ใช้เวลาไทยและครอบคลุมจนถึงก่อนเที่ยงคืนของวันถัดไป', () => {
    let stamp = '2026-11-02T16:59:59.000Z';
    const store = openStore(':memory:', { now: () => stamp });
    try {
      store.addAudit(null, 'export.batch', { entityType: 'export', entityName: '23:59 น. ไทย' });
      stamp = '2026-11-02T17:00:00.000Z';
      store.addAudit(null, 'export.batch', { entityType: 'export', entityName: '00:00 น. ไทย วันถัดไป' });
      const found = store.listAudit({ from: new Date('2026-11-02T00:00:00+07:00').toISOString(), to: new Date('2026-11-03T00:00:00+07:00').toISOString() });
      assert.equal(found.total, 1); assert.equal(found.items[0].entityName, '23:59 น. ไทย');
    } finally { store.close(); }
  });
});
