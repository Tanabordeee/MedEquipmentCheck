// คัดลอกโค้ด API (server/src + templates) มาไว้ใน web/api-core เพื่อให้ deploy โฟลเดอร์ web บน Vercel ได้ด้วยโปรเจกต์เดียว
// รันอัตโนมัติก่อน npm run build (prebuild) โฟลเดอร์ปลายทางถูกสร้างใหม่ทุกครั้ง ห้ามแก้ไฟล์ในนั้น
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const server = path.resolve(web, '..', 'server');
const target = path.join(web, 'api-core');

if (!existsSync(path.join(server, 'src'))) {
  if (existsSync(path.join(target, 'src'))) { console.log('ไม่พบโฟลเดอร์ ../server ใช้ api-core เดิม'); process.exit(0); }
  console.error('ไม่พบโฟลเดอร์ server ข้าง ๆ web: บน Vercel ให้เปิด "Include source files outside of the Root Directory in the Build Step" ที่ Settings > General');
  process.exit(1);
}
rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });
cpSync(path.join(server, 'src'), path.join(target, 'src'), { recursive: true });
cpSync(path.join(server, 'templates'), path.join(target, 'templates'), { recursive: true });
writeFileSync(path.join(target, 'package.json'), '{ "type": "module" }\n');
console.log('คัดลอก API ไปที่ web/api-core แล้ว');
