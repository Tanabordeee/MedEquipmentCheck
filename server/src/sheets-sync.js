/**
 * เก็บข้อมูลถาวรใน Google Sheet
 *
 * แอปทำงานกับ SQLite ในหน่วยความจำ (store.js ไม่ต้องแก้ตรรกะ) แล้วซิงก์กับ Sheet ดังนี้
 *  - 1 ตาราง = 1 แท็บ แถวแรกเป็นชื่อคอลัมน์ ค่าที่ยาวเกิน 50,000 ตัวอักษร (ลายเซ็น, ค่าช่องในใบตรวจ) แบ่งเก็บหลายช่องต่อเนื่องกัน
 *  - แท็บ _meta ช่อง A2 เป็นเลข revision ทุกครั้งที่มีผู้บันทึก เลขนี้เปลี่ยน
 *  - ก่อนทำงานทุกคำขอ: ถ้า revision ใน Sheet ต่างจากที่โหลดไว้ โหลดข้อมูลใหม่ทั้งหมด (เช็คอย่างมากทุก ttlMs สำหรับคำขอแบบอ่านอย่างเดียว)
 *  - ก่อนตอบคำขอที่เปลี่ยนข้อมูล: เขียนเฉพาะแถวที่เปลี่ยนลง Sheet แล้วจึงตอบ ถ้าเขียนไม่สำเร็จจะโหลดคืนจาก Sheet และตอบ error
 *  - Sheet คือข้อมูลจริง หน่วยความจำของแต่ละ instance เป็นแค่ที่พักชั่วคราว
 */
import { createHash, randomBytes } from 'node:crypto';
import { TABLES } from './store.js';

export const CHUNK = 45000; // Google Sheet จำกัด 50,000 ตัวอักษรต่อช่อง
// จำนวนช่องสูงสุดที่ค่ายาว ๆ ของแต่ละคอลัมน์แบ่งเก็บได้
export const WIDE = {
  signatures: { png: 8, png_vertical: 8 },
  versions: { cells: 6 },
  form_definitions: { definition: 6 },
  form_defaults: { cells: 6 },
  audit_logs: { details: 2 },
};
const META = '_meta';
const SEP = '\u0001';
const MAX_COLUMNS = 'AZ';

export class SyncConflict extends Error {}

export const columnName = (index) => {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
};
const quote = (title) => `'${title}'`;
const hashOf = (cells) => createHash('sha1').update(JSON.stringify(cells)).digest('hex');

/** โครงแถวใน Sheet ของตาราง: คอลัมน์ธรรมดา 1 ช่อง คอลัมน์ยาวหลายช่อง */
function layoutOf(table, columns) {
  return columns.map((column) => ({ ...column, slots: WIDE[table]?.[column.name] ?? 1 }));
}
const headerOf = (layout) => layout.flatMap((column) => Array.from({ length: column.slots }, (_, i) => (i ? `${column.name}#${i + 1}` : column.name)));

function encodeRow(table, layout, row) {
  const cells = [];
  for (const column of layout) {
    let value = row[column.name];
    if (value === null || value === undefined) value = '';
    else if (value instanceof Uint8Array) value = Buffer.from(value).toString('base64');
    if (column.slots === 1) { cells.push(value); continue; }
    const text = String(value);
    if (text.length > column.slots * CHUNK) {
      const error = new Error(`ข้อมูลในคอลัมน์ ${table}.${column.name} ใหญ่เกินที่ Google Sheet เก็บได้ (${text.length} ตัวอักษร)`);
      error.status = 413; throw error;
    }
    for (let i = 0; i < column.slots; i++) cells.push(text.slice(i * CHUNK, (i + 1) * CHUNK));
  }
  while (cells.length && cells.at(-1) === '') cells.pop();
  return cells;
}

function decodeRow(layout, cells) {
  const row = {};
  let at = 0;
  for (const column of layout) {
    const parts = cells.slice(at, at + column.slots); at += column.slots;
    let value = column.slots === 1 ? parts[0] : parts.map((part) => part ?? '').join('');
    const blank = value === undefined || value === null || value === '';
    if (blank) { row[column.name] = column.notNull ? (column.type === 'INTEGER' ? 0 : column.type === 'BLOB' ? Buffer.alloc(0) : '') : null; continue; }
    if (column.type === 'INTEGER') row[column.name] = Number(value);
    else if (column.type === 'BLOB') row[column.name] = Buffer.from(String(value), 'base64');
    else row[column.name] = String(value);
  }
  return row;
}

const keyOf = (columns, row) => {
  const keys = columns.filter((column) => column.pk).sort((a, b) => a.pk - b.pk);
  return keys.map((column) => (row[column.name] instanceof Uint8Array ? Buffer.from(row[column.name]).toString('base64') : String(row[column.name]))).join(SEP);
};

export function createSheetsPersistence({ store, client, ttlMs = 5000, now = Date.now, log = () => {} }) {
  const schema = Object.fromEntries(Object.entries(store.dumpTables()).map(([table, { columns }]) => [table, layoutOf(table, columns)]));
  const synced = Object.fromEntries(TABLES.map((table) => [table, { rows: new Map(), next: 2 }]));
  let revision = null, baseline = 0, lastCheck = 0, queue = Promise.resolve();
  const exclusive = (work) => { const run = queue.then(work, work); queue = run.catch(() => {}); return run; };

  const readRevision = async () => (await client.batchGet([`${quote(META)}!A2`]))[0]?.[0]?.[0] ?? '';

  async function ensureTabs() {
    const existing = new Set(await client.titles());
    const missing = [...TABLES, META].filter((title) => !existing.has(title));
    if (!missing.length) return false;
    await client.addTabs(missing);
    const data = missing.map((title) => (title === META
      ? { range: `${quote(META)}!A1:B2`, values: [['revision', 'saved_at'], ['', '']] }
      : { range: `${quote(title)}!A1`, values: [headerOf(schema[title])] }));
    await client.batchUpdate(data);
    log(`สร้างแท็บใหม่ใน Google Sheet: ${missing.join(', ')}`);
    return true;
  }

  async function loadNow() {
    const [meta, ...tabs] = await client.batchGet([`${quote(META)}!A2`, ...TABLES.map((table) => `${quote(table)}!A:${MAX_COLUMNS}`)]);
    const data = {}; const next = {};
    TABLES.forEach((table, index) => {
      const layout = schema[table]; const rows = []; next[table] = new Map(); let end = 2;
      (tabs[index] ?? []).slice(1).forEach((cells, offset) => {
        if (!cells.length || cells.every((cell) => cell === '' || cell === null)) return;
        const row = decodeRow(layout, cells); const line = offset + 2;
        const key = keyOf(layout, row);
        if (next[table].has(key)) throw new Error(`ข้อมูลซ้ำในแท็บ ${table} แถว ${line} (คีย์เดียวกับแถว ${next[table].get(key).row}) ตรวจแท็บนั้นใน Google Sheet`);
        rows.push(row); next[table].set(key, { hash: hashOf(encodeRow(table, layout, row)), row: line }); end = line + 1;
      });
      data[table] = { columns: layout, rows };
      synced[table].rows = next[table]; synced[table].next = end;
    });
    store.replaceAll(data);
    revision = meta[0]?.[0] ?? '';
    baseline = store.changes(); lastCheck = now();
    log(`โหลดข้อมูลจาก Google Sheet (revision ${revision || 'ว่าง'})`);
  }

  /** เปรียบเทียบข้อมูลในหน่วยความจำกับที่ซิงก์ไว้ แล้วคืนคำสั่งเขียนที่ต้องทำ */
  function plan() {
    const dump = store.dumpTables(); const data = []; const commit = [];
    for (const table of TABLES) {
      const layout = schema[table]; const state = synced[table];
      const current = new Map();
      for (const row of dump[table].rows) { const cells = encodeRow(table, layout, row); current.set(keyOf(layout, row), { cells, hash: hashOf(cells) }); }
      const removed = [...state.rows.keys()].some((key) => !current.has(key));
      const width = headerOf(layout).length;
      if (removed) {
        // มีแถวถูกลบ: เขียนทั้งตารางต่อเนื่องจากแถว 2 แล้วเขียนค่าว่างทับแถวเดิมที่เกิน (ทั้งหมดอยู่ในคำขอเดียว)
        const rows = [...current.values()].map((item) => item.cells);
        const blanks = Math.max(0, state.next - 2 - rows.length);
        const values = [...rows, ...Array.from({ length: blanks }, () => Array(width).fill(''))];
        if (values.length) data.push({ range: `${quote(table)}!A2`, values });
        commit.push(() => { state.rows = new Map([...current.keys()].map((key, i) => [key, { hash: current.get(key).hash, row: i + 2 }])); state.next = rows.length + 2; });
        continue;
      }
      const updates = []; let appendAt = state.next; const appended = [];
      for (const [key, item] of current) {
        const known = state.rows.get(key);
        if (!known) { appended.push({ key, item, row: appendAt++ }); continue; }
        if (known.hash !== item.hash) updates.push({ key, item, row: known.row });
      }
      for (const update of updates) data.push({ range: `${quote(table)}!A${update.row}`, values: [update.item.cells] });
      if (appended.length) data.push({ range: `${quote(table)}!A${appended[0].row}`, values: appended.map((entry) => entry.item.cells) });
      if (updates.length || appended.length) {
        commit.push(() => {
          for (const { key, item, row } of [...updates, ...appended]) state.rows.set(key, { hash: item.hash, row });
          state.next = appendAt;
        });
      }
    }
    return { data, commit };
  }

  async function flush() {
    const at = store.changes();
    const { data, commit } = plan();
    if (!data.length) { baseline = at; return false; }
    const next = `${now().toString(36)}-${randomBytes(4).toString('hex')}`;
    data.push({ range: `${quote(META)}!A2:B2`, values: [[next, new Date(now()).toISOString()]] });
    await client.batchUpdate(data);
    commit.forEach((apply) => apply());
    revision = next; baseline = at; lastCheck = now();
    log(`บันทึกลง Google Sheet ${data.length - 1} ช่วง (revision ${next})`);
    return true;
  }

  return {
    /** เตรียมแท็บ โหลดข้อมูล และเขียนค่าเริ่มต้นถ้า Sheet ยังว่าง */
    init: () => exclusive(async () => { await ensureTabs(); await loadNow(); await flush(); }),

    /** ก่อนอ่าน/แก้ข้อมูล: ถ้า Sheet ใหม่กว่าให้โหลด (force = ข้าม ttl สำหรับคำขอที่จะเขียน) */
    refresh: ({ force = false } = {}) => exclusive(async () => {
      if (!force && now() - lastCheck < ttlMs) return;
      // มีการแก้ที่ยังไม่ได้บันทึกจากคำขออื่นในเครื่องนี้ ห้ามโหลดทับ ให้ขั้นบันทึกตรวจชนกันเอง
      if (store.changes() !== baseline) return;
      const remote = await readRevision();
      lastCheck = now();
      if (remote !== revision) await loadNow();
    }),

    /** หลังจัดการคำขอ: ถ้าข้อมูลเปลี่ยนให้เขียนลง Sheet (strict = ถ้ามีคนบันทึกชนกันให้ error) */
    commit: ({ strict = true } = {}) => exclusive(async () => {
      if (store.changes() === baseline) return;
      const remote = await readRevision();
      if (remote !== revision) {
        await loadNow();
        if (strict) throw new SyncConflict('มีคนอื่นบันทึกข้อมูลพร้อมกัน ระบบโหลดข้อมูลล่าสุดแล้ว กรุณาลองบันทึกอีกครั้ง');
        return; // คำขอแบบอ่านที่พลอยแก้ข้อมูลเล็กน้อย (เช่นต่ออายุ session) ทิ้งได้
      }
      await flush();
    }),

    /** ทิ้งการเปลี่ยนแปลงในเครื่องแล้วโหลดจาก Sheet ใหม่ (ใช้เมื่อเขียนไม่สำเร็จ) */
    reload: () => exclusive(loadNow),
  };
}

/** Express middleware: ซิงก์ก่อนอ่านและบันทึกก่อนตอบ */
export function sheetsMiddleware(persistence) {
  const fail = (res, end, status, message) => {
    res.removeHeader('Set-Cookie'); res.removeHeader('Content-Disposition'); res.removeHeader('Content-Length'); res.removeHeader('ETag');
    res.statusCode = status; res.setHeader('Content-Type', 'application/json; charset=utf-8');
    end(JSON.stringify({ error: message }));
  };
  return (req, res, next) => {
    if (req.method === 'OPTIONS' || /^\/api\/health$/i.test(req.path)) return next();
    const strict = !['GET', 'HEAD'].includes(req.method);
    persistence.refresh({ force: strict }).then(() => {
      const end = res.end.bind(res); let finished = false;
      res.end = (...args) => {
        if (finished) return end(...args);
        finished = true;
        persistence.commit({ strict }).then(() => end(...args), async (error) => {
          if (!(error instanceof SyncConflict)) await persistence.reload().catch(() => {});
          fail(res, end, error instanceof SyncConflict ? 409 : error.status === 413 ? 413 : 503,
            error instanceof SyncConflict || error.status === 413 ? error.message : `บันทึกลง Google Sheet ไม่สำเร็จ ข้อมูลที่เพิ่งกดยังไม่ถูกเก็บ ลองใหม่อีกครั้ง (${error.message})`);
        });
        return res;
      };
      next();
    }, (error) => res.status(503).json({ error: `อ่านข้อมูลจาก Google Sheet ไม่สำเร็จ ลองใหม่อีกครั้ง (${error.message})` }));
  };
}
