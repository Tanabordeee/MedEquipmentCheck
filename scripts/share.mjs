// ใช้ตัวเปิดเดียวกับ start: ติดตั้งทุกอย่าง เปิดเว็บ และ Cloudflare อัตโนมัติ
if (process.env.SHARE_API_PORT) process.env.API_PORT = process.env.SHARE_API_PORT;
if (process.env.SHARE_WEB_PORT) process.env.WEB_PORT = process.env.SHARE_WEB_PORT;
if (process.env.SHARE_GATE_PORT) process.env.GATE_PORT = process.env.SHARE_GATE_PORT;
if (process.env.SHARE_DATA_DIR) process.env.DATA_DIR = process.env.SHARE_DATA_DIR;
if (process.env.SHARE_LOCAL_ONLY === '1') process.env.NO_TUNNEL = '1';
await import('./start.mjs');
