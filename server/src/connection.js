import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
// ผู้ให้บริการ tunnel ที่ scripts/tunnel.mjs ใช้: Cloudflare, Pinggy, localhost.run
const PUBLIC_URL = /^https:\/\/(?:[a-z0-9-]+\.)+(?:trycloudflare\.com|pinggy-free\.link|pinggy\.net|pinggy\.link|lhr\.life)$/;
// LAN mode: ลิงก์ที่ start.mjs เขียนเมื่อเปิด WEB_HOST=0.0.0.0 ให้มือถือในวงเครือข่ายเดียวกันเข้า
const LAN_URL = /^http:\/\/(?:10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+):\d+$/;
export function createConnection({ statePath = process.env.CONNECTION_STATE_PATH || path.join(root,'.runtime/connection.json'), now = Date.now } = {}) {
  const status = () => {
    let state = {};
    try { state = JSON.parse(readFileSync(statePath,'utf8')); } catch {}
    const live = Number.isFinite(Date.parse(state.updatedAt)) && now() - Date.parse(state.updatedAt) < 45000;
    const current = live || state.status === 'local';
    const publicUrl = current && (
      (state.status === 'connected' && PUBLIC_URL.test(state.publicUrl ?? ''))
      || (state.status === 'local' && LAN_URL.test(state.publicUrl ?? ''))
    ) ? state.publicUrl : null;
    return { status: current ? state.status ?? 'stopped' : 'stopped', publicUrl,
      localUrl: /^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/.test(state.localUrl ?? '') ? state.localUrl : `http://localhost:${process.env.WEB_PORT || 3210}`,
      message: current ? state.message ?? 'เปิดใช้งานเฉพาะในเครื่อง' : 'ยังไม่เปิดการเชื่อมต่อ เปิดโปรแกรมด้วย start.command หรือ start.bat',
      provider: current && publicUrl && typeof state.providerLabel === 'string' ? state.providerLabel.slice(0, 40) : null,
      note: current && publicUrl && typeof state.expiryNote === 'string' ? state.expiryNote.slice(0, 160) : null,
      updatedAt: state.updatedAt ?? null };
  };
  return {
    status,
    async qr(format = 'svg') {
      const { publicUrl } = status(); if (!publicUrl) return null;
      const options = { margin: 4, errorCorrectionLevel: 'M', width: 1024, color: {dark:'#111111',light:'#ffffff'} };
      return format === 'png' ? QRCode.toBuffer(publicUrl,{...options,type:'png'}) : QRCode.toString(publicUrl,{...options,type:'svg'});
    },
  };
}
