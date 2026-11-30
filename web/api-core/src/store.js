/**
 * Store: ที่เก็บข้อมูลทั้งหมดใน SQLite ไฟล์เดียว (ใช้ node:sqlite ที่มากับ Node)
 *
 * กติกาสำคัญ
 * - ทุกครั้งที่บันทึกแล้วข้อมูลเปลี่ยน จะเกิด "เวอร์ชันใหม่" และเวอร์ชันเก่าไม่ถูกแก้อีก ยกเว้นคำสั่งเอาลายเซ็นออกจากประวัติที่ผู้ใช้ยืนยัน
 * - ลบบันทึก = ย้ายไปถังขยะ (กู้คืนได้) ต้องสั่งลบถาวรแยกต่างหาก
 * - ลบลายเซ็น = ซ่อน รูปยังอยู่เพื่อให้บันทึกเก่าแสดงและ export ได้
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fitDetails } from './audit.js';
import { conflict, notFound } from './errors.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS signatures (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  png BLOB NOT NULL,
  png_vertical BLOB NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  archived_at TEXT
);
CREATE TABLE IF NOT EXISTS records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  form_id TEXT NOT NULL,
  month INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
  year INTEGER NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS records_unique_live
  ON records (form_id, month, year, label) WHERE deleted_at IS NULL;
CREATE TABLE IF NOT EXISTS versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  record_id INTEGER NOT NULL REFERENCES records(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  cells TEXT NOT NULL,
  stats TEXT NOT NULL,
  comment TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE (record_id, version)
);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS hidden_forms (form_id TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS deleted_forms (form_id TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS form_definitions (id TEXT PRIMARY KEY, definition TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS form_defaults (
  form_id TEXT PRIMARY KEY, cells TEXT NOT NULL, name TEXT NOT NULL, short TEXT NOT NULL,
  icon TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id INTEGER,
  actor_name TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id INTEGER,
  entity_name TEXT NOT NULL,
  details TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS audit_actor_id ON audit_logs(actor_id, id);
CREATE INDEX IF NOT EXISTS audit_action_id ON audit_logs(action, id);
CREATE INDEX IF NOT EXISTS audit_created_at ON audit_logs(created_at);
CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit_logs BEGIN
  SELECT RAISE(ABORT, 'audit logs are append-only');
END;
DROP TRIGGER IF EXISTS audit_no_delete;
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_logs
WHEN OLD.created_at >= COALESCE((SELECT value FROM app_meta WHERE key = 'audit_purge_before'), '') BEGIN
  SELECT RAISE(ABORT, 'audit logs are append-only');
END;
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);
`;

/** ลำดับตารางสำหรับสำรอง/โหลดคืน (ตารางที่ถูกอ้างถึงอยู่ก่อน) */
export const TABLES = ['users', 'signatures', 'records', 'versions', 'sessions', 'app_meta', 'hidden_forms', 'deleted_forms', 'form_definitions', 'form_defaults', 'audit_logs'];

const DUPLICATE = 'มีบันทึกของแบบฟอร์ม เดือน และชื่อกำกับนี้อยู่แล้ว กรุณาใช้ชื่อกำกับอื่น';

const canonical = (cells) =>
  JSON.stringify(Object.fromEntries(Object.entries(cells).sort(([a], [b]) => (a < b ? -1 : 1))));

const toRecord = (row) => ({
  id: row.id,
  formId: row.form_id,
  month: row.month,
  year: row.year,
  label: row.label,
  note: row.note,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  deletedAt: row.deleted_at,
  version: row.version,
  savedAt: row.saved_at,
  stats: JSON.parse(row.stats),
});

const toVersion = (row) => ({
  version: row.version,
  comment: row.comment,
  createdAt: row.created_at,
  stats: JSON.parse(row.stats),
});

const toSignature = (row) => ({
  id: row.id,
  name: row.name,
  ownerId: row.owner_id ?? null,
  width: row.width,
  height: row.height,
  createdAt: row.created_at,
  archived: row.archived_at !== null,
});

const LATEST = `
  SELECT r.*, v.version, v.stats, v.created_at AS saved_at
  FROM records r
  JOIN versions v ON v.record_id = r.id
   AND v.version = (SELECT MAX(version) FROM versions WHERE record_id = r.id)
`;

export function openStore(dbPath, { now = () => new Date().toISOString() } = {}) {
  if (dbPath !== ':memory:') mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  db.prepare("INSERT OR IGNORE INTO app_meta (key, value) VALUES ('audit_started_at', ?)").run(now());
  // ลายเซ็นเดิมยังเปิดดูได้ แต่ไม่ผูกเจ้าของจากชื่อที่แก้ไขได้
  if (!db.prepare('PRAGMA table_info(signatures)').all().some((column) => column.name === 'owner_id')) {
    db.exec('ALTER TABLE signatures ADD COLUMN owner_id INTEGER REFERENCES users(id)');
  }

  let transactionDepth = 0;
  const transaction = (work) => {
    if (transactionDepth) return work();
    db.exec('BEGIN IMMEDIATE');
    transactionDepth++;
    try {
      const result = work();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    } finally { transactionDepth--; }
  };

  const unique = (work) => {
    try {
      return work();
    } catch (error) {
      if (String(error.message).includes('UNIQUE constraint failed: records.')) throw conflict(DUPLICATE);
      throw error;
    }
  };

  const getRecord = (id) => {
    const row = db.prepare(`${LATEST} WHERE r.id = ?`).get(id);
    if (!row) throw notFound('ไม่พบบันทึกนี้');
    return toRecord(row);
  };

  const getLiveRecord = (id) => {
    const record = getRecord(id);
    if (record.deletedAt) throw conflict('บันทึกนี้อยู่ในถังขยะ กู้คืนก่อนจึงจะแก้ไขได้');
    return record;
  };

  const getVersion = (recordId, version) => {
    const row = db
      .prepare('SELECT * FROM versions WHERE record_id = ? AND version = ?')
      .get(recordId, version);
    if (!row) throw notFound('ไม่พบเวอร์ชันนี้');
    return { ...toVersion(row), cells: JSON.parse(row.cells) };
  };

  const insertVersion = (recordId, version, cells, stats, comment) => {
    const time = now();
    db.prepare(
      'INSERT INTO versions (record_id, version, cells, stats, comment, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(recordId, version, canonical(cells), JSON.stringify(stats), comment, time);
    db.prepare('UPDATE records SET updated_at = ? WHERE id = ?').run(time, recordId);
  };

  return {
    deletedFormIds: () => db.prepare('SELECT form_id FROM deleted_forms').all().map(row => row.form_id),
    destroyForm(id) {
      return transaction(() => {
        const { changes: records } = db.prepare('DELETE FROM records WHERE form_id = ?').run(id);
        db.prepare('DELETE FROM form_defaults WHERE form_id = ?').run(id);
        db.prepare('DELETE FROM form_definitions WHERE id = ?').run(id);
        db.prepare('DELETE FROM hidden_forms WHERE form_id = ?').run(id);
        db.prepare('INSERT INTO deleted_forms (form_id) VALUES (?)').run(id);
        return { records };
      });
    },
    hiddenFormIds: () => db.prepare('SELECT form_id FROM hidden_forms').all().map(row => row.form_id),
    setFormHidden(id, hidden) {
      if (hidden) db.prepare('INSERT OR IGNORE INTO hidden_forms (form_id) VALUES (?)').run(id);
      else db.prepare('DELETE FROM hidden_forms WHERE form_id = ?').run(id);
    },
    listCustomForms: () => db.prepare('SELECT definition FROM form_definitions ORDER BY rowid').all().map((row) => JSON.parse(row.definition)),
    getCustomForm(id) { const row = db.prepare('SELECT definition FROM form_definitions WHERE id = ?').get(id); return row ? JSON.parse(row.definition) : null; },
    addCustomForm(form) { db.prepare('INSERT INTO form_definitions (id, definition) VALUES (?, ?)').run(form.id, JSON.stringify(form)); return form; },
    getFormDefault(id) {
      const row = db.prepare('SELECT * FROM form_defaults WHERE form_id = ?').get(id);
      return row ? { cells: JSON.parse(row.cells), name: row.name, short: row.short, icon: row.icon, revision: row.revision, updatedAt: row.updated_at } : null;
    },
    saveFormDefault(id, { cells, name, short, icon, baseRevision }) {
      const previous = this.getFormDefault(id);
      if ((previous?.revision ?? 0) !== baseRevision) throw conflict('default ถูกแก้ไขจากหน้าต่างอื่นแล้ว กรุณาโหลดใหม่');
      db.prepare(`INSERT INTO form_defaults (form_id, cells, name, short, icon, revision, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(form_id) DO UPDATE SET cells = excluded.cells, name = excluded.name, short = excluded.short, icon = excluded.icon, revision = excluded.revision, updated_at = excluded.updated_at`)
        .run(id, canonical(cells), name, short, icon, baseRevision + 1, now());
      return this.getFormDefault(id);
    },
    runAuditRetention(date = new Date()) {
      return transaction(() => {
        const local = new Date(date.getTime() + 7 * 3600000);
        const bucket = `${local.getUTCFullYear()}-${Math.floor(local.getUTCMonth() / 2)}`;
        const last = db.prepare("SELECT value FROM app_meta WHERE key = 'audit_retention_bucket'").get()?.value;
        if (last === bucket) return { deleted: 0, skipped: true };
        const y = local.getUTCFullYear(), m = local.getUTCMonth() - 2;
        const day = Math.min(local.getUTCDate(), new Date(Date.UTC(y, m + 1, 0)).getUTCDate());
        const cutoff = new Date(Date.UTC(y, m, day) - 7 * 3600000).toISOString();
        const meta = db.prepare('INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
        meta.run('audit_purge_before', cutoff);
        const { changes: deleted } = db.prepare('DELETE FROM audit_logs WHERE created_at < ?').run(cutoff);
        meta.run('audit_purge_before', '');
        meta.run('audit_retention_bucket', bucket);
        meta.run('audit_retention_last', date.toISOString());
        this.addAudit(null, 'audit.retention', { entityType: 'system', entityName: 'ล้าง audit log อัตโนมัติทุก 2 เดือน', details: { deleted, cutoff, schedule: '0 3 1 */2 *' } });
        return { deleted, cutoff, skipped: false };
      });
    },

    addAudit(actor, action, event) {
      const actorId = event.actorId ?? actor?.id ?? null;
      const actorName = event.actorName ?? actor?.name ?? 'ระบบ';
      db.prepare(`INSERT INTO audit_logs (actor_id, actor_name, action, entity_type, entity_id, entity_name, details, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(actorId, actorName, action, event.entityType, event.entityId ?? null, event.entityName, fitDetails(event.details), now());
    },

    withAudit(actor, action, work, describe) {
      return transaction(() => {
        const result = work();
        const event = describe(result);
        if (event) this.addAudit(actor, action, event);
        return result;
      });
    },

    listAudit({ userId, action, q = '', from, to, before, limit = 30 } = {}) {
      const where = [], params = [];
      if (userId) { where.push('a.actor_id = ?'); params.push(userId); }
      if (action) { where.push('a.action = ?'); params.push(action); }
      if (from) { where.push('a.created_at >= ?'); params.push(from); }
      if (to) { where.push('a.created_at < ?'); params.push(to); }
      for (const word of q.trim().split(/\s+/).filter(Boolean)) {
        where.push("instr(lower(a.actor_name || ' ' || a.entity_name || ' ' || a.action || ' ' || a.details), lower(?)) > 0");
        params.push(word);
      }
      const filter = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const total = db.prepare(`SELECT COUNT(*) AS total FROM audit_logs a ${filter}`).get(...params).total;
      if (before) { where.push('a.id < ?'); params.push(before); }
      const rows = db.prepare(`SELECT a.*, CASE a.entity_type
        WHEN 'record' THEN EXISTS(SELECT 1 FROM records WHERE id = a.entity_id)
        WHEN 'signature' THEN EXISTS(SELECT 1 FROM signatures WHERE id = a.entity_id)
        ELSE 1 END AS available
        FROM audit_logs a ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY a.id DESC LIMIT ?`)
        .all(...params, limit + 1);
      const hasMore = rows.length > limit;
      const items = rows.slice(0, limit).map((row) => ({
        id: row.id, actorId: row.actor_id, actorName: row.actor_name, action: row.action,
        entityType: row.entity_type, entityId: row.entity_id, entityName: row.entity_name,
        details: JSON.parse(row.details), createdAt: row.created_at, available: Boolean(row.available),
      }));
      return { retentionMonths: 2, lastCleanupAt: db.prepare("SELECT value FROM app_meta WHERE key = 'audit_retention_last'").get()?.value ?? null, items, total, nextCursor: hasMore ? items.at(-1).id : null,
        startedAt: db.prepare("SELECT value FROM app_meta WHERE key = 'audit_started_at'").get().value };
    },

    createRecord({ formId, month, year, label = '', note = '', cells = {}, stats }) {
      return unique(() =>
        transaction(() => {
          const time = now();
          const { lastInsertRowid } = db
            .prepare(
              'INSERT INTO records (form_id, month, year, label, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
            )
            .run(formId, month, year, label, note, time, time);
          const id = Number(lastInsertRowid);
          insertVersion(id, 1, cells, stats, 'สร้างบันทึก');
          return getRecord(id);
        }),
      );
    },

    getRecord,

    listRecords({ formId, month, year, deleted = false, signatureId } = {}) {
      const where = [deleted ? 'r.deleted_at IS NOT NULL' : 'r.deleted_at IS NULL'];
      const params = [];
      if (formId) (where.push('r.form_id = ?'), params.push(formId));
      if (month) (where.push('r.month = ?'), params.push(month));
      if (year) (where.push('r.year = ?'), params.push(year));
      if (signatureId) {
        where.push('EXISTS (SELECT 1 FROM json_each(v.cells) WHERE json_each.value = ?)');
        params.push(`sig:${signatureId}`);
      }
      return db
        .prepare(
          `${LATEST} WHERE ${where.join(' AND ')} ORDER BY r.year DESC, r.month DESC, r.form_id, r.label`,
        )
        .all(...params)
        .map(toRecord);
    },

    updateRecord(id, changes) {
      const next = { ...getLiveRecord(id), ...changes };
      return unique(() => {
        db.prepare(
          'UPDATE records SET month = ?, year = ?, label = ?, note = ?, updated_at = ? WHERE id = ?',
        ).run(next.month, next.year, next.label, next.note, now(), id);
        return getRecord(id);
      });
    },

    /** บันทึกค่าช่อง ถ้า baseVersion ไม่ใช่เวอร์ชันล่าสุดจะปฏิเสธ (กันเขียนทับกัน) */
    saveCells(id, { cells, stats, baseVersion, comment = '' }) {
      return transaction(() => {
        const record = getLiveRecord(id);
        if (record.version !== baseVersion) {
          throw conflict('มีการบันทึกเวอร์ชันใหม่กว่าจากหน้าต่างอื่นแล้ว', {
            latestVersion: record.version,
          });
        }
        if (canonical(getVersion(id, record.version).cells) === canonical(cells)) {
          return { record, created: false };
        }
        insertVersion(id, record.version + 1, cells, stats, comment);
        return { record: getRecord(id), created: true };
      });
    },

    listVersions(id) {
      getRecord(id);
      return db
        .prepare('SELECT * FROM versions WHERE record_id = ? ORDER BY version DESC')
        .all(id)
        .map(toVersion);
    },

    getVersion(id, version) {
      getRecord(id);
      return getVersion(id, version);
    },

    /** นำเวอร์ชันเก่ากลับมาเป็นเวอร์ชันล่าสุด (ประวัติเดิมยังอยู่ครบ) */
    restoreVersion(id, version) {
      return transaction(() => {
        const record = getLiveRecord(id);
        const source = getVersion(id, version);
        insertVersion(id, record.version + 1, source.cells, source.stats, `กู้คืนจากเวอร์ชัน ${version}`);
        return getRecord(id);
      });
    },

    trashRecord(id) {
      getRecord(id);
      db.prepare('UPDATE records SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL').run(now(), id);
      return getRecord(id);
    },

    untrashRecord(id) {
      getRecord(id);
      return unique(() => {
        db.prepare('UPDATE records SET deleted_at = NULL WHERE id = ?').run(id);
        return getRecord(id);
      });
    },

    destroyRecord(id) {
      const record = getRecord(id);
      if (!record.deletedAt) throw conflict('ต้องย้ายลงถังขยะก่อนจึงจะลบถาวรได้');
      db.prepare('DELETE FROM records WHERE id = ?').run(id);
    },

    addSignature({ name, png, pngVertical, width, height, ownerId = null }) {
      const { lastInsertRowid } = db
        .prepare(
          'INSERT INTO signatures (name, png, png_vertical, width, height, created_at, owner_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
        )
        .run(name, png, pngVertical, width, height, now(), ownerId);
      return this.getSignature(Number(lastInsertRowid));
    },

    /** รวมลายเซ็นที่ซ่อนแล้วด้วย (มี archived: true) เพื่อใช้แสดงบันทึกเก่า */
    listSignatures() {
      return db
        .prepare('SELECT id, name, owner_id, width, height, created_at, archived_at FROM signatures ORDER BY name, id')
        .all()
        .map(toSignature);
    },

    getSignature(id) {
      const row = db.prepare('SELECT * FROM signatures WHERE id = ?').get(id);
      if (!row) throw notFound('ไม่พบลายเซ็นนี้');
      return { ...toSignature(row), png: row.png, pngVertical: row.png_vertical };
    },

    renameSignature(id, name) {
      this.getSignature(id);
      db.prepare('UPDATE signatures SET name = ? WHERE id = ?').run(name, id);
      return this.getSignature(id);
    },

    setSignatureArchived(id, archived) {
      this.getSignature(id);
      db.prepare('UPDATE signatures SET archived_at = ? WHERE id = ?').run(archived ? now() : null, id);
      return this.getSignature(id);
    },

    signatureUses(id) {
      this.getSignature(id);
      return db.prepare(`
        SELECT DISTINCT v.record_id, v.version FROM versions v, json_each(v.cells) cell
        WHERE cell.value = ? ORDER BY v.record_id, v.version DESC
      `).all(`sig:${id}`).map((row) => ({ recordId: row.record_id, version: row.version }));
    },

    removeSignatureUses(id, recordId, calculateStats) {
      return transaction(() => {
        this.getSignature(id);
        const record = getRecord(recordId);
        const uses = this.signatureUses(id).filter((use) => use.recordId === recordId);
        if (!uses.length) return { versions: 0, cells: 0 };
        let removed = 0;
        for (const use of uses) {
          const { cells } = getVersion(recordId, use.version);
          for (const [key, value] of Object.entries(cells)) {
            if (value !== `sig:${id}`) continue;
            delete cells[key];
            removed++;
          }
          const stats = calculateStats(record.formId, cells);
          db.prepare('UPDATE versions SET cells = ?, stats = ? WHERE record_id = ? AND version = ?')
            .run(canonical(cells), JSON.stringify(stats), recordId, use.version);
        }
        // เวอร์ชันใหม่ทำให้หน้าต่างหรือร่างเดิมบันทึกทับโดยไม่รู้ตัวไม่ได้
        const latest = getVersion(recordId, record.version);
        insertVersion(recordId, record.version + 1, latest.cells, latest.stats, `เอาลายเซ็น ${id} ออกจากใบตรวจและประวัติ`);
        return { versions: uses.length, cells: removed };
      });
    },

    destroySignature(id) {
      return transaction(() => {
        const signature = this.getSignature(id);
        if (!signature.archived) throw conflict('ต้องลบลายเซ็นก่อนจึงจะลบถาวรได้');
        // ตรวจทุกเวอร์ชัน รวมใบในถังขยะ เพื่อให้ export และกู้คืนใบเดิมได้
        const used = db.prepare(`
          SELECT 1 FROM versions v, json_each(v.cells) cell
          WHERE cell.value = ? LIMIT 1
        `).get(`sig:${id}`);
        if (used) throw conflict('ลบถาวรไม่ได้ ลายเซ็นนี้ยังใช้ในใบตรวจหรือประวัติเวอร์ชันเดิม');
        db.prepare('DELETE FROM signatures WHERE id = ?').run(id);
      });
    },

    listUsers: () => db.prepare('SELECT id, name FROM users ORDER BY name, id').all(),

    countUsers: () => db.prepare('SELECT COUNT(*) AS total FROM users').get().total,

    /** คืน null ถ้าชื่อถูกใช้แล้ว */
    createUser({ name, key, hash, salt }) {
      const { changes, lastInsertRowid } = db
        .prepare(
          'INSERT OR IGNORE INTO users (name, name_key, password_hash, salt, created_at) VALUES (?, ?, ?, ?, ?)',
        )
        .run(name, key, hash, salt, now());
      return changes ? { id: Number(lastInsertRowid), name } : null;
    },

    findUser(key) {
      const row = db.prepare('SELECT * FROM users WHERE name_key = ?').get(key);
      return row ? { id: row.id, name: row.name, hash: row.password_hash, salt: row.salt } : null;
    },

    createSession({ tokenHash, userId, expiresAt }) {
      db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now());
      db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(
        tokenHash,
        userId,
        expiresAt,
      );
    },

    findSessionUser(tokenHash, at) {
      const row = db
        .prepare(
          'SELECT u.id, u.name FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?',
        )
        .get(tokenHash, at);
      return row ? { id: row.id, name: row.name } : null;
    },

    /** ต่ออายุเฉพาะเมื่ออายุที่เหลือหายไปเกิน minGapMs (กันเขียนฐานข้อมูลทุกครั้งที่เปิดหน้าเว็บ) */
    extendSession(tokenHash, expiresAt, minGapMs = 0) {
      const threshold = new Date(Date.parse(expiresAt) - minGapMs).toISOString();
      db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ? AND expires_at < ?').run(expiresAt, tokenHash, threshold);
    },

    deleteSession(tokenHash) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    },

    /** จำนวนแถวที่ถูกแก้ทั้งหมดตั้งแต่เปิดฐานข้อมูล ใช้ตรวจว่าคำขอนี้เปลี่ยนข้อมูลหรือไม่ */
    changes: () => Number(db.prepare('SELECT total_changes() AS n').get().n),

    /** ข้อมูลทุกตารางพร้อมชนิดคอลัมน์ ใช้บันทึกลง Google Sheet (BLOB เป็น Uint8Array) */
    dumpTables() {
      return Object.fromEntries(TABLES.map((table) => {
        const columns = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => ({ name: c.name, type: c.type.toUpperCase(), notNull: c.notnull === 1, pk: c.pk }));
        const order = columns.filter((c) => c.pk).sort((a, b) => a.pk - b.pk).map((c) => c.name).join(', ');
        const rows = db.prepare(`SELECT * FROM ${table} ORDER BY ${order || 'rowid'}`).all().map((row) => ({ ...row }));
        return [table, { columns, rows }];
      }));
    },

    /** แทนที่ข้อมูลทั้งหมดด้วยข้อมูลจาก dumpTables (โหลดคืนจาก Google Sheet) */
    replaceAll(data) {
      return transaction(() => {
        // audit log ลบได้เฉพาะแถวที่เก่ากว่า audit_purge_before จึงเปิดช่วงนี้ชั่วคราวเฉพาะตอนโหลดคืน
        db.prepare("INSERT INTO app_meta (key, value) VALUES ('audit_purge_before', '9999') ON CONFLICT(key) DO UPDATE SET value = '9999'").run();
        for (const table of [...TABLES].reverse()) db.exec(`DELETE FROM ${table}`);
        for (const table of TABLES) {
          const { columns, rows } = data[table] ?? { columns: [], rows: [] };
          if (!rows.length) continue;
          const insert = db.prepare(`INSERT INTO ${table} (${columns.map((c) => c.name).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`);
          for (const row of rows) insert.run(...columns.map((c) => row[c.name] ?? null));
        }
        db.prepare("INSERT OR IGNORE INTO app_meta (key, value) VALUES ('audit_started_at', ?)").run(now());
      });
    },

    close: () => db.close(),
  };
}
