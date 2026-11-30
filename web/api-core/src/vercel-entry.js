/**
 * จุดเริ่มของ API เมื่อรันบน Vercel (serverless): ข้อมูลอยู่ใน Google Sheet
 * เปิด Express บนพอร์ตภายในเครื่อง 1 ตัวต่อ instance แล้วให้ web/app/api/[...path]/route.ts ส่งคำขอต่อมาที่นี่
 *
 * ตัวแปรสภาพแวดล้อมที่ต้องตั้งบน Vercel
 *   GOOGLE_SHEET_ID       รหัสของ Google Sheet (ส่วนกลางใน URL)
 *   GOOGLE_CLIENT_EMAIL   อีเมลของ service account (แชร์ Sheet ให้อีเมลนี้เป็น Editor)
 *   GOOGLE_PRIVATE_KEY    private key ของ service account (ทั้งก้อนรวม BEGIN/END)
 *   REGISTRATION_CODE     รหัสเชิญสำหรับสมัครบัญชี (แนะนำมาก เพราะเว็บเปิดสู่อินเทอร์เน็ต)
 */
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { createAuth } from './auth.js';
import { loadForms } from './forms.js';
import { createSheetsClient } from './sheets-client.js';
import { createSheetsPersistence, sheetsMiddleware } from './sheets-sync.js';
import { openStore } from './store.js';

const templates = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'templates');
let starting = null;

export function startServer(env = process.env) {
  starting ??= (async () => {
    const store = openStore(':memory:');
    const client = createSheetsClient({ spreadsheetId: env.GOOGLE_SHEET_ID, clientEmail: env.GOOGLE_CLIENT_EMAIL, privateKey: env.GOOGLE_PRIVATE_KEY, apiBase: env.GOOGLE_API_BASE || undefined, tokenUrl: env.GOOGLE_TOKEN_URL || undefined });
    const persistence = createSheetsPersistence({ store, client, ttlMs: Number(env.SHEET_REFRESH_MS ?? 5000), log: (message) => console.log(`[sheet] ${message}`) });
    await persistence.init();
    // งานล้าง audit log ที่ครบรอบ (ทุก 2 เดือน) ทำตอน instance เริ่มทำงาน เพราะบน Vercel ไม่มีตัวจับเวลาค้างอยู่
    try { store.runAuditRetention(); await persistence.commit({ strict: false }); } catch (error) { console.error('ล้าง audit log ไม่สำเร็จ:', error.message); }
    const forms = loadForms(templates, { store });
    const app = createApp({ store, forms, auth: createAuth({ store }), middleware: [sheetsMiddleware(persistence)] });
    const server = http.createServer(app);
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    return { port: server.address().port };
  })().catch((error) => { starting = null; throw error; });
  return starting;
}
