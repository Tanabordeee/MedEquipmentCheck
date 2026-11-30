import express from 'express';
import { createConnection } from './connection.js';
import { randomUUID } from 'node:crypto';
import { AUDIT_ACTIONS, createAudit } from './audit.js';
import { AppError, badRequest } from './errors.js';
import { createExporter } from './exporter.js';
import { monthName } from './thai.js';

export const APP_ID = 'med-equipment-check';

const LOCAL_HOST = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/;
const LOCAL_ORIGIN = /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_IMAGE_BYTES = 1_500_000;
const SIGNATURE_MODES = ['none', 'fit', 'tall'];
const STATUS = {
  empty: (s) => s.checks + s.crosses + s.days === 0,
  filled: (s) => s.days > 0,
  issues: (s) => s.crosses > 0,
  unsigned: (s) => s.unsigned > 0,
  complete: (s) => s.days > 0 && s.unsigned === 0,
};

function integer(value, name, min = 1, max = Number.MAX_SAFE_INTEGER) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw badRequest(`${name}ไม่ถูกต้อง`);
  return n;
}
const optional = (value, parse) => (value === undefined || value === '' ? undefined : parse(value));
const month = (v) => integer(v, 'เดือน', 1, 12);
const year = (v) => integer(v, 'ปี พ.ศ. ', 2400, 2800);
const recordId = (v) => integer(v, 'รหัสบันทึก');

function text(value, name, max, { required = false } = {}) {
  if (value === undefined || value === null) value = '';
  if (typeof value !== 'string') throw badRequest(`${name}ไม่ถูกต้อง`);
  const trimmed = value.trim();
  if (trimmed.length > max) throw badRequest(`${name}ยาวเกิน ${max} ตัวอักษร`);
  if (required && !trimmed) throw badRequest(`กรุณาใส่${name}`);
  return trimmed;
}

function png(dataUrl) {
  const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl ?? '');
  const bytes = match && Buffer.from(match[1], 'base64');
  if (!bytes || bytes.length < 24 || !bytes.subarray(0, 8).equals(PNG_MAGIC)) {
    throw badRequest('รูปลายเซ็นต้องเป็นไฟล์ PNG');
  }
  if (bytes.length > MAX_IMAGE_BYTES) throw badRequest('รูปลายเซ็นมีขนาดใหญ่เกินไป');
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  if (!width || !height || width > 4000 || height > 4000) throw badRequest('ขนาดรูปลายเซ็นไม่ถูกต้อง');
  return { bytes, width, height };
}

const publicSignature = ({ png: _png, pngVertical: _vertical, ...signature }) => signature;

function sendFile(res, { name, bytes }, type) {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  res.set({
    'Content-Type': type,
    'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
    'Cache-Control': 'no-store',
  });
  res.send(Buffer.from(bytes));
}

/** auth = ผลจาก createAuth ถ้าไม่ส่งมา เข้าใช้ได้เลยโดยไม่ต้องเข้าสู่ระบบ */
export function createApp({ store, forms, auth, connection = createConnection(), middleware = [] }) {
  const exporter = createExporter({ store, forms });
  const { recordEvent, signatureEvent, cellChanges, changes: fieldChanges } = createAudit({ store, forms });
  const audit = (req, action, work, describe) => store.withAudit(req.user, action, work, (result) => {
    const event = describe(result);
    return event ? { ...event, details: { activity: AUDIT_ACTIONS[action], request: { method: req.method, path: req.path }, ...event.details } } : null;
  });
  const app = express();
  app.disable('x-powered-by');

  // โปรแกรมนี้ใช้เฉพาะเครื่องตัวเอง: กันเว็บภายนอกแอบเรียก API ผ่านเบราว์เซอร์
  app.use((req, res, next) => {
    const origin = req.get('origin');
    if (!LOCAL_HOST.test(req.get('host') ?? '') || (origin && !LOCAL_ORIGIN.test(origin))) {
      return res.status(403).json({ error: 'ไม่อนุญาตให้เรียกจากภายนอกเครื่อง' });
    }
    if (['POST', 'PUT', 'PATCH'].includes(req.method) && !req.is('application/json')) {
      return res.status(415).json({ error: 'ต้องส่งข้อมูลแบบ JSON' });
    }
    next();
  });
  // ตัวเสริมที่ต้องทำงานก่อนอ่านฐานข้อมูล เช่นซิงก์กับ Google Sheet (sheets-sync.js)
  for (const handler of middleware) app.use(handler);
  if (auth) app.use(auth.guard);
  app.use(express.json({ limit: '6mb' }));

  if (auth) {
    app.get('/api/auth/me', auth.me);
    app.post('/api/auth/register', auth.register);
    app.post('/api/auth/login', auth.login);
    app.post('/api/auth/logout', auth.logout);
  } else {
    app.get('/api/auth/me', (req, res) => res.json({ required: false, user: null }));
  }

  /** ใบอ้างอิง: ชื่อกำกับเดียวกันก่อน แล้วเลือกเดือนที่ใกล้ที่สุดที่ไม่เกินเดือนของใบใหม่ */
  const previousRecord = ({ formId, month, year, label }) => {
    const all = store.listRecords({ formId }); // เรียงเดือนใหม่ไปเก่า
    const same = all.filter((record) => record.label === label);
    const pool = same.length ? same : all;
    return pool.find((r) => r.year * 12 + r.month <= year * 12 + month) ?? pool[0];
  };

  const searchRecords = (query) => {
    const records = store
      .listRecords({
        formId: optional(query.formId, (v) => forms.get(v).id),
        month: optional(query.month, month),
        year: optional(query.year, year),
        signatureId: optional(query.signatureId, (v) => integer(v, 'รหัสลายเซ็น')),
        deleted: query.deleted === '1',
      })
      // แบบฟอร์มที่เลิกใช้แล้วยังอยู่ในฐานข้อมูล แต่ไม่แสดง
      .filter((record) => forms.has(record.formId));
    const status = optional(query.status, (v) => {
      if (!Object.hasOwn(STATUS, v)) throw badRequest('สถานะไม่ถูกต้อง');
      return STATUS[v];
    });
    const userId = optional(query.userId, (v) => integer(v, 'รหัสผู้ใช้'));
    const signer = userId ? store.listUsers().find((user) => user.id === userId) : null;
    const signerValues = new Set(signer ? [
      `t:${signer.name}`,
      ...store.listSignatures().filter((signature) => signature.ownerId === userId).map((signature) => `sig:${signature.id}`),
    ] : []);
    const words = String(query.q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    return records.filter((record) => {
      if (status && !status(record.stats)) return false;
      if (userId) {
        if (!signer) return false;
        const { cells } = store.getVersion(record.id, record.version);
        if (!forms.signerValues(record.formId, cells).some((value) => signerValues.has(value))) return false;
      }
      const form = forms.get(record.formId);
      const haystack = [
        record.label,
        record.note,
        form.name,
        form.short,
        form.area,
        form.fileName,
        monthName(record.month),
        record.year,
      ]
        .join(' ')
        .toLowerCase();
      return words.every((word) => haystack.includes(word));
    });
  };

  const mode = (value = 'fit') => {
    if (!SIGNATURE_MODES.includes(value)) throw badRequest('ตัวเลือกลายเซ็นไม่ถูกต้อง');
    return value;
  };
  const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

  app.get('/api/health', (req, res) => res.json({ app: APP_ID, ok: true }));
  app.get('/api/connection', (req,res) => { res.set('Cache-Control','no-store');res.json(connection.status()); });
  app.get('/api/connection/qr.svg', async (req,res) => {
    const svg = await connection.qr('svg'); if (!svg) throw new AppError(409,'QR ยังไม่พร้อม รอให้ Cloudflare เชื่อมต่อสำเร็จ');
    res.set({'Content-Type':'image/svg+xml','Cache-Control':'no-store'});res.send(svg);
  });
  app.get('/api/connection/qr.png', async (req,res) => {
    const png = await connection.qr('png'); if (!png) throw new AppError(409,'QR ยังไม่พร้อม รอให้ Cloudflare เชื่อมต่อสำเร็จ');
    res.set({'Content-Type':'image/png','Cache-Control':'no-store','Content-Disposition':'attachment; filename="medical-equipment-qr.png"'});res.send(png);
  });


  app.get('/api/audit', (req, res) => {
    const date = (value, end = false) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw badRequest('วันที่ไม่ถูกต้อง');
      const parsed = new Date(`${value}T00:00:00+07:00`);
      if (!Number.isFinite(parsed.getTime()) || new Date(parsed.getTime() + 7 * 3600000).toISOString().slice(0, 10) !== value) throw badRequest('วันที่ไม่ถูกต้อง');
      return new Date(parsed.getTime() + (end ? 86400000 : 0)).toISOString();
    };
    const action = optional(req.query.action, (value) => {
      if (!Object.hasOwn(AUDIT_ACTIONS, value)) throw badRequest('ประเภทกิจกรรมไม่ถูกต้อง');
      return value;
    });
    const from = optional(req.query.from, (value) => date(value));
    const to = optional(req.query.to, (value) => date(value, true));
    if (from && to && from >= to) throw badRequest('ช่วงวันที่ไม่ถูกต้อง');
    res.json({ ...store.listAudit({
      userId: optional(req.query.userId, (v) => integer(v, 'รหัสผู้ใช้')),
      action, q: text(req.query.q, 'คำค้นหา', 200), from, to,
      before: optional(req.query.before, (v) => integer(v, 'ตำแหน่งรายการ')),
      limit: optional(req.query.limit, (v) => integer(v, 'จำนวนรายการ', 1, 100)),
    }), actions: Object.entries(AUDIT_ACTIONS).map(([value, label]) => ({ value, label })) });
  });

  app.get('/api/users', (req, res) => res.json(store.listUsers()));

  app.get('/api/forms', (req, res) => res.json(forms.list()));

  const icon = (value) => {
    const choices = ['f01','f02','f03','f05','f06','f07','f09','f10','f11','clipboard','medical'];
    if (!choices.includes(value)) throw badRequest('ไอคอนไม่ถูกต้อง');
    return value;
  };
  app.post('/api/forms', (req, res) => {
    if (store.listCustomForms().length >= 50) throw badRequest('เพิ่มแท็บได้ไม่เกิน 50 แท็บ');
    const name = text(req.body?.name, 'ชื่อแท็บ', 80, { required: true });
    const short = text(req.body?.short ?? name, 'ชื่อย่อ', 40, { required: true });
    const base = forms.newFormBase();
    const form = { ...base, id: `custom-${randomUUID()}`, no: 100 + store.listCustomForms().length,
      name, short, icon: icon(req.body?.icon ?? 'clipboard'), custom: true, templateId: 'f01', fileName: name,
      area: 'แบบฟอร์มที่สร้างเอง', defaultConfigured: false, blankCells: {} };
    for (const sheet of form.sheets) {
      sheet.name = name;
      sheet.blocks.forEach((block, index) => {
        block.title = name;
        form.blankCells[`${sheet.index}!title.${block.key ?? index}`] = `t:${name}`;
        for (const row of block.rows) if (row.kind !== 'signer') {
          row.label = '';
          form.blankCells[row.labelCell ? `${sheet.index}!${row.labelCell}` : `${sheet.index}!row.${row.cells[0]}`] = 't:';
        }
      });
    }
    const created = audit(req, 'form.create', () => store.addCustomForm(form), () => ({ entityType: 'form', entityName: name, details: { formId: form.id, icon: form.icon, configured: false } }));
    res.status(201).json(created);
  });
  app.delete('/api/forms/:id', (req, res) => {
    const form = forms.get(req.params.id);
    if (!form.hidden && forms.list().filter(item => !item.hidden).length <= 1) throw badRequest('ต้องเหลืออย่างน้อย 1 แท็บ');
    audit(req, 'form.delete', () => store.setFormHidden(form.id, true), () => ({ entityType: 'form', entityName: form.name, details: { formId: form.id, recordsPreserved: true } }));
    res.sendStatus(204);
  });
  app.post('/api/forms/:id/restore', (req, res) => {
    const form = forms.get(req.params.id);
    if (form.id === 'f04') throw badRequest('แท็บนี้เลิกใช้งานแล้ว');
    audit(req, 'form.restore', () => store.setFormHidden(form.id, false), () => ({ entityType: 'form', entityName: form.name, details: { formId: form.id } }));
    res.sendStatus(204);
  });
  app.delete('/api/forms/:id/permanent', (req, res) => {
    const form = forms.get(req.params.id);
    if (!form.hidden) throw badRequest('ลบแท็บออกจากเมนูก่อนลบถาวร');
    audit(req, 'form.destroy', () => store.destroyForm(form.id), (result) => ({
      entityType: 'form', entityName: form.name, details: { formId: form.id, deletedRecords: result.records },
    }));
    res.sendStatus(204);
  });
  app.get('/api/forms/:id/default', (req, res) => res.json(forms.defaults(forms.get(req.params.id).id)));
  app.put('/api/forms/:id/default', (req, res) => {
    const form = forms.get(req.params.id);
    const before = forms.defaults(form.id);
    const input = {
      name: text(req.body?.name, 'ชื่อแท็บ', 80, { required: true }),
      short: text(req.body?.short, 'ชื่อย่อ', 40, { required: true }), icon: icon(req.body?.icon),
      baseRevision: integer(req.body?.baseRevision, 'เวอร์ชัน default', 0),
      cells: forms.structure(form.id, forms.validateCells(form.id, req.body?.cells).cells),
    };
    if (form.custom) {
      const named = form.sheets.some(sheet => forms.tables(form.id, input.cells, sheet.index).some(block => block.rows.some(row => {
        if (row.kind === 'signer') return false;
        const value = input.cells[row.labelCell ? `${sheet.index}!${row.labelCell}` : `${sheet.index}!row.${row.cells[0]}`];
        return value?.startsWith('t:') && !!value.slice(2).trim();
      }))) || Object.entries(input.cells).some(([key,value]) => /!x\d+\.\d+\.label$/.test(key) && value.slice(2).trim());
      if (!named) throw badRequest('เพิ่มชื่อรายการอย่างน้อย 1 รายการก่อนบันทึก default');
    }
    const saved = audit(req, 'form.default.update', () => store.saveFormDefault(form.id, input), (saved) => ({
      entityType: 'form', entityName: saved.name, details: { formId: form.id, revision: saved.revision,
        changes: [...fieldChanges(before, saved, { name: 'ชื่อแท็บ', short: 'ชื่อย่อ', icon: 'ไอคอน' }), ...cellChanges(form.id, before.cells, saved.cells)] },
    }));
    res.json({ ...saved, configured: true });
  });
  app.post('/api/forms/:id/records/ensure', (req, res) => {
    const form = forms.get(req.params.id);
    if (form.hidden) throw badRequest('แท็บนี้ถูกลบแล้ว กู้คืนแท็บก่อนสร้างใบตรวจใหม่');
    const defaults = forms.defaults(form.id);
    if (!defaults.configured) throw new AppError(409, 'สร้าง default ของแท็บนี้ก่อนเริ่มใช้งาน');
    const input = { formId: form.id, month: month(req.body?.month), year: year(req.body?.year), label: '', note: '' };
    const result = audit(req, 'record.create', () => {
      const existing = store.listRecords(input)[0];
      if (existing) return { record: existing, created: false };
      const cells = defaults.cells;
      return { record: store.createRecord({ ...input, cells, stats: forms.stats(form.id, cells) }), created: true };
    }, (result) => result.created ? recordEvent(result.record, { fromDefaultRevision: defaults.revision }) : null);
    res.status(result.created ? 201 : 200).json(result.record);
  });

  app.get('/api/records', (req, res) => res.json(searchRecords(req.query)));

  app.post('/api/records', (req, res) => {
    const body = req.body ?? {};
    const formId = forms.get(body.formId).id;
    if (forms.get(formId).hidden) throw badRequest('แท็บนี้ถูกลบแล้ว กู้คืนแท็บก่อนสร้างใบตรวจใหม่');
    const defaults = forms.defaults(formId);
    if (!defaults.configured) throw new AppError(409, 'สร้าง default ของแท็บนี้ก่อนเริ่มใช้งาน');
    const input = {
      formId,
      month: month(body.month),
      year: year(body.year),
      label: text(body.label, 'ชื่อกำกับ', 60),
      note: text(body.note, 'หมายเหตุ', 500),
    };
    // ใบใหม่ใช้รายการตามใบล่าสุดของแบบฟอร์มนี้ (ไม่ยกเครื่องหมายและลายเซ็นมา)
    const source = previousRecord(input);
    const usesDefault = !!store.getFormDefault(formId) || forms.get(formId).custom;
    const cells = usesDefault ? defaults.cells : source
      ? forms.structure(formId, store.getVersion(source.id, source.version).cells)
      : {};
    const record = audit(req, 'record.create', () => store.createRecord({ ...input, cells, stats: forms.stats(formId, cells) }), (record) => recordEvent(record, { copiedFromRecordId: usesDefault ? null : source?.id ?? null, fromDefaultRevision: usesDefault ? defaults.revision : null }));
    res.status(201).json(record);
  });

  app.get('/api/records/:id', (req, res) => {
    const record = store.getRecord(recordId(req.params.id));
    res.json({ ...record, cells: store.getVersion(record.id, record.version).cells });
  });

  app.patch('/api/records/:id', (req, res) => {
    const body = req.body ?? {};
    const changes = {};
    if (body.month !== undefined) changes.month = month(body.month);
    if (body.year !== undefined) changes.year = year(body.year);
    if (body.label !== undefined) changes.label = text(body.label, 'ชื่อกำกับ', 60);
    if (body.note !== undefined) changes.note = text(body.note, 'หมายเหตุ', 500);
    const before = store.getRecord(recordId(req.params.id));
    res.json(audit(req, 'record.update', () => store.updateRecord(before.id, changes), (record) => {
      const changes = fieldChanges(before, record, { month: 'เดือน', year: 'ปี พ.ศ.', label: 'ชื่อกำกับ', note: 'หมายเหตุ' });
      return changes.length ? recordEvent(record, { changes }) : null;
    }));
  });

  app.put('/api/records/:id/cells', (req, res) => {
    const id = recordId(req.params.id);
    const { formId } = store.getRecord(id);
    const { cells, signatureIds, signerKeys } = forms.validateCells(formId, req.body?.cells);
    if (req.user) {
      const previous = store.getVersion(id, store.getRecord(id).version).cells;
      for (const key of signerKeys) {
        const value = cells[key];
        if (!value || previous[key] === value) continue;
        if (value.startsWith('sig:')) {
          const signature = store.getSignature(Number(value.slice(4)));
          if (signature.ownerId !== req.user.id || signature.archived) {
            throw new AppError(403, 'ใช้ได้เฉพาะลายเซ็นของตัวเองที่ยังไม่ถูกซ่อน');
          }
        } else if (value !== `t:${req.user.name}`) {
          throw new AppError(403, 'ลงชื่อได้เฉพาะชื่อบัญชีของตัวเอง');
        }
      }
    }
    signatureIds.forEach((signatureId) => store.getSignature(signatureId));
    const previous = store.getRecord(id);
    const beforeCells = store.getVersion(id, previous.version).cells;
    const { record, created } = audit(req, 'record.save', () => store.saveCells(id, {
      cells,
      stats: forms.stats(formId, cells),
      baseVersion: integer(req.body?.baseVersion, 'เวอร์ชันอ้างอิง'),
      comment: text(req.body?.comment, 'บันทึกช่วยจำ', 120),
    }), (result) => result.created ? recordEvent(result.record, { previousVersion: previous.version, changes: cellChanges(formId, beforeCells, cells), comment: req.body?.comment?.trim() ?? '' }) : null);
    res.json({ ...record, cells, created });
  });

  app.delete('/api/records/:id', (req, res) => {
    const id = recordId(req.params.id);
    if (req.query.permanent === '1') {
      const before = store.getRecord(id);
      audit(req, 'record.delete', () => store.destroyRecord(id), () => recordEvent(before));
      return res.status(204).end();
    }
    res.json(audit(req, 'record.trash', () => store.trashRecord(id), (record) => recordEvent(record)));
  });

  app.post('/api/records/:id/untrash', (req, res) => {
    res.json(audit(req, 'record.restore', () => store.untrashRecord(recordId(req.params.id)), (record) => recordEvent(record)));
  });

  app.get('/api/records/:id/versions', (req, res) => {
    res.json(store.listVersions(recordId(req.params.id)));
  });

  app.get('/api/records/:id/versions/:version', (req, res) => {
    res.json(
      store.getVersion(recordId(req.params.id), integer(req.params.version, 'เวอร์ชัน')),
    );
  });

  app.post('/api/records/:id/versions/:version/restore', (req, res) => {
    const before = store.getRecord(recordId(req.params.id));
    const version = integer(req.params.version, 'เวอร์ชัน');
    const previousCells = store.getVersion(before.id, before.version).cells;
    const record = audit(req, 'record.restore_version', () => store.restoreVersion(before.id, version), (record) => recordEvent(record, {
      restoredFromVersion: version, previousVersion: before.version,
      changes: cellChanges(record.formId, previousCells, store.getVersion(record.id, record.version).cells),
    }));
    res.json({ ...record, cells: store.getVersion(record.id, record.version).cells });
  });

  app.get('/api/records/:id/export', (req, res) => {
    const file = exporter.one(recordId(req.params.id), {
      version: optional(req.query.version, (v) => integer(v, 'เวอร์ชัน')),
      signatureMode: mode(req.query.signature),
    });
    const target = store.getRecord(recordId(req.params.id));
    audit(req, 'export.record', () => null, () => recordEvent(target, { exportedVersion: req.query.version ? Number(req.query.version) : target.version, signatureMode: mode(req.query.signature) }));
    sendFile(res, file, XLSX);
  });

  // ids=1,2,3 หรือใช้ตัวกรองเดียวกับ GET /api/records
  app.get('/api/export', (req, res) => {
    const ids = req.query.ids
      ? String(req.query.ids).split(',').map(recordId)
      : searchRecords(req.query).map((record) => record.id);
    if (!ids.length) throw badRequest('ไม่มีบันทึกให้ export');
    const file = exporter.many(ids, { signatureMode: mode(req.query.signature) });
    audit(req, 'export.batch', () => null, () => ({ entityType: 'export', entityName: `ส่งออกใบตรวจ ${ids.length} ใบ`, details: { recordIds: ids, signatureMode: mode(req.query.signature), records: ids.map((id) => recordEvent(store.getRecord(id)).details.record) } }));
    sendFile(res, file, 'application/zip');
  });

  app.get('/api/signatures', (req, res) => res.json(store.listSignatures()));

  app.post('/api/signatures', (req, res) => {
    const image = png(req.body?.image);
    const vertical = png(req.body?.imageVertical);
    if (vertical.width !== image.height || vertical.height !== image.width) {
      throw badRequest('รูปแนวตั้งไม่ตรงกับรูปแนวนอน');
    }
    const signature = audit(req, 'signature.create', () => store.addSignature({
      name: req.user?.name ?? text(req.body?.name, 'ชื่อเจ้าของลายเซ็น', 60, { required: true }),
      ownerId: req.user?.id ?? null,
      png: image.bytes,
      pngVertical: vertical.bytes,
      width: image.width,
      height: image.height,
    }), (signature) => signatureEvent(signature));
    res.status(201).json(publicSignature(signature));
  });

  app.patch('/api/signatures/:id', (req, res) => {
    const id = integer(req.params.id, 'รหัสลายเซ็น');
    let signature = store.getSignature(id);
    if (req.user && signature.ownerId !== req.user.id) {
      throw new AppError(403, 'แก้ไขได้เฉพาะลายเซ็นของตัวเอง');
    }
    const before = signature;
    const action = req.body?.archived !== undefined ? (req.body.archived ? 'signature.archive' : 'signature.restore') : 'signature.update';
    signature = audit(req, action, () => {
      if (req.body?.name !== undefined) {
        signature = store.renameSignature(
          id,
          text(req.body.name, 'ชื่อเจ้าของลายเซ็น', 60, { required: true }),
        );
      }
      if (req.body?.archived !== undefined) {
        signature = store.setSignatureArchived(id, Boolean(req.body.archived));
      }
      return signature;
    }, (signature) => {
      const changes = fieldChanges(before, signature, { name: 'ชื่อเจ้าของลายเซ็น', archived: 'สถานะลบ' });
      return changes.length ? signatureEvent(signature, { changes }) : null;
    });
    res.json(publicSignature(signature));
  });

  const ownedSignature = (req) => {
    const signature = store.getSignature(integer(req.params.id, 'รหัสลายเซ็น'));
    if (req.user && signature.ownerId !== req.user.id) {
      throw new AppError(403, 'จัดการได้เฉพาะลายเซ็นของตัวเอง');
    }
    return signature;
  };

  const signatureUses = (id) => {
    const grouped = new Map();
    for (const use of store.signatureUses(id)) {
      const record = store.getRecord(use.recordId);
      if (!grouped.has(record.id)) grouped.set(record.id, {
        recordId: record.id, formId: record.formId, formName: forms.has(record.formId) ? forms.get(record.formId).name : record.formId,
        month: record.month, year: record.year, label: record.label, deletedAt: record.deletedAt,
        latestVersion: record.version, versions: [],
      });
      const { cells } = store.getVersion(record.id, use.version);
      const locations = Object.entries(cells).filter(([, value]) => value === `sig:${id}`).map(([key]) => {
        const [sheetIndex, ref] = key.split('!');
        if (forms.has(record.formId)) {
          const form = forms.get(record.formId);
          const sheet = form.sheets.find((s) => s.index === Number(sheetIndex));
          if (sheet) for (const block of forms.tables(record.formId, cells, sheet.index)) {
            for (const row of block.rows) {
              const index = row.cells.indexOf(ref);
              if (index < 0) continue;
              const column = block.columns[index];
              return { key, sheetIndex: sheet.index, label: `${sheet.name} · ${block.title} · ${row.label} · วันที่ ${column.day}${column.shift ? ` เวร${column.shift}` : ''}` };
            }
          }
        }
        return { key, sheetIndex: Number(sheetIndex), label: `ช่อง ${ref} · ชีต ${Number(sheetIndex) + 1}` };
      });
      grouped.get(record.id).versions.push({ version: use.version, locations });
    }
    return [...grouped.values()];
  };

  app.get('/api/signatures/:id/uses', (req, res) => {
    const signature = ownedSignature(req);
    res.json(signatureUses(signature.id));
  });

  app.delete('/api/signatures/:id/uses/:recordId', (req, res) => {
    const signature = ownedSignature(req);
    if (!signature.archived) throw new AppError(409, 'ต้องลบลายเซ็นก่อนจึงจะเอาออกจากประวัติได้');
    const target = store.getRecord(recordId(req.params.recordId));
    const versions = store.signatureUses(signature.id).filter((use) => use.recordId === target.id).map((use) => {
      const before = store.getVersion(target.id, use.version).cells;
      const after = Object.fromEntries(Object.entries(before).filter(([, value]) => value !== `sig:${signature.id}`));
      return { version: use.version, changes: cellChanges(target.formId, before, after) };
    });
    res.json(audit(req, 'signature.clear_uses', () => store.removeSignatureUses(signature.id, target.id, (formId, cells) => forms.stats(formId, cells)), (result) => result.cells ? recordEvent(store.getRecord(target.id), { signatureId: signature.id, signatureName: signature.name, affectedVersions: versions, ...result }) : null));
  });

  app.delete('/api/signatures/:id', (req, res) => {
    const id = integer(req.params.id, 'รหัสลายเซ็น');
    const signature = store.getSignature(id);
    if (req.user && signature.ownerId !== req.user.id) {
      throw new AppError(403, 'ลบถาวรได้เฉพาะลายเซ็นของตัวเอง');
    }
    audit(req, 'signature.delete', () => store.destroySignature(id), () => signatureEvent(signature));
    res.status(204).end();
  });

  app.get('/api/signatures/:id/image', (req, res) => {
    const signature = store.getSignature(integer(req.params.id, 'รหัสลายเซ็น'));
    res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=31536000, immutable' });
    res.send(Buffer.from(signature.png));
  });

  app.use('/api', (req, res) => res.status(404).json({ error: 'ไม่พบคำสั่งนี้' }));

  app.use((error, req, res, _next) => {
    if (error instanceof AppError) {
      return res.status(error.status).json({ error: error.message, details: error.details });
    }
    if (error.type === 'entity.too.large') return res.status(413).json({ error: 'ข้อมูลใหญ่เกินไป' });
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'รูปแบบข้อมูลไม่ถูกต้อง' });
    console.error(error);
    res.status(500).json({ error: 'เกิดข้อผิดพลาดในระบบ ดูรายละเอียดในหน้าต่างโปรแกรม' });
  });

  return app;
}
