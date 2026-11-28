import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { createAuth } from './auth.js';
import { loadForms } from './forms.js';
import { openStore } from './store.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dataDir = process.env.DATA_DIR || path.join(root, 'data');
const port = Number(process.env.API_PORT || 4310);

const store = openStore(path.join(dataDir, 'app.db'));
const forms = loadForms(path.join(root, 'server', 'templates'), { store });

const auth = createAuth({ store });
// ตรวจงานที่พลาดตอนปิดเครื่อง และตรวจซ้ำทุกชั่วโมง (cron ภายนอกรันทุก 2 เดือน)
store.runAuditRetention();
const retentionTimer = setInterval(() => { try { store.runAuditRetention(); } catch (error) { console.error('ล้าง audit log ไม่สำเร็จ:', error.message); } }, 3600000);
retentionTimer.unref();

const server = createApp({ store, forms, auth }).listen(port, '127.0.0.1', (error) => {
  if (error) {
    console.error(`เปิดพอร์ต ${port} ไม่ได้: ${error.message}`);
    process.exit(1);
  }
  console.log(`API พร้อมใช้งานที่ http://127.0.0.1:${port} (ข้อมูลอยู่ใน ${dataDir})`);
});

function shutdown() {
  clearInterval(retentionTimer);
  server.close();
  store.close();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
