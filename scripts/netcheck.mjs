// ตรวจว่าเครือข่ายนี้ออกอินเทอร์เน็ตทางไหนได้บ้าง เพื่อเลือก tunnel ที่เหมาะ
// ใช้เอง: netcheck.bat (หรือ node scripts/netcheck.mjs) · ถูกเรียกอัตโนมัติเมื่อ tunnel ต่อไม่ได้ทุกช่องทาง
import { execFile } from 'node:child_process';
import dns from 'node:dns/promises';
import { mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import { fileURLToPath } from 'node:url';
import { createLogger, detectProxy, probeTcp } from './netutil.mjs';
import { sshBinary } from './tunnel.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const timeoutAfter = (promise, ms, fallback) => Promise.race([promise, new Promise(resolve => setTimeout(() => resolve(fallback), ms))]);

const tlsCheck = (host) => new Promise(resolve => {
  const socket = tls.connect({ host, port: 443, servername: host, rejectUnauthorized: false, timeout: 8000 }, () => {
    const cert = socket.getPeerCertificate();
    const issuer = [cert.issuer?.O, cert.issuer?.CN].filter(Boolean).join(' / ') || 'ไม่ทราบ';
    resolve({ ok: true, authorized: socket.authorized, error: socket.authorizationError ?? null, issuer, protocol: socket.getProtocol() });
    socket.destroy();
  });
  socket.once('timeout', () => { socket.destroy(); resolve({ ok: false, error: 'timeout' }); });
  socket.once('error', error => resolve({ ok: false, error: error.code ?? error.message }));
});

const sshVersion = () => new Promise(resolve => {
  execFile(sshBinary(), ['-V'], { timeout: 6000, windowsHide: true }, (error, stdout, stderr) => resolve(error && !stderr ? null : `${stderr}${stdout}`.trim().split('\n')[0]));
});

const SSH_BANNER = /^SSH-/;

export async function runNetcheck({ log = () => {}, quiet = false, proxy = null } = {}) {
  const lines = [];
  const out = (text = '') => { lines.push(text); log('netcheck', text); if (!quiet) console.log(text); };
  const mark = ok => (ok ? '[ ผ่าน ]' : '[ ไม่ผ่าน ]');
  proxy ??= await detectProxy();
  out(`เวลา ${new Date().toISOString()}  ระบบ ${os.type()} ${os.release()} ${os.arch()}  Node ${process.versions.node}`);
  const iface = Object.values(os.networkInterfaces()).flat().filter(item => item && item.family === 'IPv4' && !item.internal).map(item => item.address);
  out(`IP ของเครื่องนี้: ${iface.join(', ') || 'ไม่พบ'}`);
  out(proxy.url ? `พบ HTTP proxy: ${proxy.url.replace(/\/\/[^@/]*@/, '//***@')} (${proxy.source})` : `ไม่พบ HTTP proxy${proxy.pac ? ` (แต่ตั้งสคริปต์ PAC ไว้ที่ ${proxy.pac} ถ้าเครือข่ายบังคับใช้ proxy ให้ตั้งค่า TUNNEL_PROXY=http://host:port)` : ''}`);
  const sshV = await sshVersion();
  out(`${mark(!!sshV)} โปรแกรม ssh ของเครื่อง: ${sshV ?? 'ไม่พบ (ทางเลือก Pinggy และ localhost.run ใช้ไม่ได้ ต้องเปิดฟีเจอร์ OpenSSH Client ของ Windows)'}`);
  out('');

  const names = ['api.trycloudflare.com', 'region1.v2.argotunnel.com', 'free.pinggy.io', 'localhost.run', 'github.com'];
  const dnsResults = await Promise.all(names.map(async name => {
    try { return [name, (await timeoutAfter(dns.lookup(name), 6000, null))?.address ?? null]; } catch { return [name, null]; }
  }));
  out('--- DNS (แปลงชื่อเว็บเป็น IP) ---');
  for (const [name, address] of dnsResults) out(`${mark(!!address)} ${name} -> ${address ?? 'แปลงชื่อไม่ได้'}`);
  out('');

  const direct = {
    cf7844a: probeTcp({ host: 'region1.v2.argotunnel.com', port: 7844 }),
    cf7844b: probeTcp({ host: 'region2.v2.argotunnel.com', port: 7844 }),
    cf443: probeTcp({ host: 'api.trycloudflare.com', port: 443 }),
    pinggy: probeTcp({ host: 'free.pinggy.io', port: 443, readBanner: true }),
    lhr22: probeTcp({ host: 'localhost.run', port: 22, readBanner: true }),
    lhr443: probeTcp({ host: 'localhost.run', port: 443, readBanner: true }),
    github: probeTcp({ host: 'github.com', port: 443 }),
  };
  const viaProxy = proxy.url ? {
    pinggy: probeTcp({ host: 'free.pinggy.io', port: 443, readBanner: true, proxy: proxy.url }),
    lhr22: probeTcp({ host: 'localhost.run', port: 22, readBanner: true, proxy: proxy.url }),
    github: probeTcp({ host: 'github.com', port: 443, proxy: proxy.url }),
  } : {};
  const settle = async group => Object.fromEntries(await Promise.all(Object.entries(group).map(async ([key, value]) => [key, await value])));
  const [d, p, cert] = await Promise.all([settle(direct), settle(viaProxy), tlsCheck('api.trycloudflare.com')]);
  const describe = result => result.ok ? `ต่อได้ใน ${result.ms} ms${result.banner !== null ? (result.banner ? `  ตอบกลับ: ${result.banner}` : '  แต่ไม่มีข้อมูลตอบกลับ') : ''}` : `ต่อไม่ได้ (${result.error})`;
  out('--- ต่อออกตรง ๆ (ไม่ผ่าน proxy) ---');
  out(`${mark(d.cf7844a.ok || d.cf7844b.ok)} Cloudflare Tunnel  TCP 7844  region1: ${describe(d.cf7844a)} | region2: ${describe(d.cf7844b)}`);
  out(`${mark(d.cf443.ok)} Cloudflare  TCP 443 (เว็บ api.trycloudflare.com): ${describe(d.cf443)}`);
  out(`${mark(d.pinggy.ok && SSH_BANNER.test(d.pinggy.banner ?? ''))} Pinggy  SSH ผ่านพอร์ต 443 (free.pinggy.io): ${describe(d.pinggy)}`);
  out(`${mark(d.lhr22.ok && SSH_BANNER.test(d.lhr22.banner ?? ''))} localhost.run  SSH ผ่านพอร์ต 22: ${describe(d.lhr22)}`);
  out(`${mark(d.github.ok)} github.com  TCP 443 (ใช้ดาวน์โหลดโปรแกรม): ${describe(d.github)}`);
  if (proxy.url) {
    out('');
    out('--- ต่อผ่าน HTTP proxy ของเครือข่าย (CONNECT) ---');
    out(`${mark(p.pinggy.ok && SSH_BANNER.test(p.pinggy.banner ?? ''))} Pinggy ผ่าน proxy: ${describe(p.pinggy)}`);
    out(`${mark(p.lhr22.ok && SSH_BANNER.test(p.lhr22.banner ?? ''))} localhost.run (พอร์ต 22) ผ่าน proxy: ${describe(p.lhr22)}`);
    out(`${mark(p.github.ok)} github.com ผ่าน proxy: ${describe(p.github)}`);
  }
  out('');
  out('--- ตรวจใบรับรอง HTTPS (SSL inspection) ---');
  if (!cert.ok) out(`${mark(false)} api.trycloudflare.com: ต่อ TLS ไม่ได้ (${cert.error})`);
  else {
    out(`${mark(cert.authorized)} ผู้ออกใบรับรอง: ${cert.issuer} (${cert.protocol})`);
    if (!cert.authorized) out(`      Node ไม่เชื่อถือใบรับรองนี้: ${cert.error} — ถ้าผู้ออกไม่ใช่ Google/Cloudflare/DigiCert/Let's Encrypt แปลว่าเครือข่ายแกน HTTPS ของคุณ cloudflared จะต่อไม่ติด`);
  }
  out('');

  const sshOk = !!sshV;
  const options = [];
  if (d.cf7844a.ok || d.cf7844b.ok) options.push('Cloudflare (ลิงก์ไม่หมดอายุ เสถียรสุด) — พอร์ต 7844 ออกได้');
  if (sshOk && d.pinggy.ok && SSH_BANNER.test(d.pinggy.banner ?? '')) options.push('Pinggy ต่อตรง (ใช้พอร์ต 443 ลิงก์เปลี่ยนทุก 60 นาที)');
  if (sshOk && proxy.url && p.pinggy?.ok && SSH_BANNER.test(p.pinggy.banner ?? '')) options.push('Pinggy ผ่าน proxy (โปรแกรมจะใช้ proxy ให้เอง)');
  if (sshOk && d.lhr22.ok && SSH_BANNER.test(d.lhr22.banner ?? '')) options.push('localhost.run ต่อตรง (พอร์ต 22)');
  if (sshOk && proxy.url && p.lhr22?.ok && SSH_BANNER.test(p.lhr22.banner ?? '')) options.push('localhost.run ผ่าน proxy');
  out('=== สรุป ===');
  if (options.length) { out('ทางที่น่าจะใช้ได้:'); options.forEach(item => out(`  - ${item}`)); out('เปิด start.bat ตามปกติ โปรแกรมจะลองทีละทางและจำทางที่สำเร็จไว้เอง'); }
  else {
    out('ยังไม่พบทางออกนอกเครือข่าย แนวทางถัดไป:');
    if (!sshOk) out('  - เปิดใช้ OpenSSH Client: Settings > Apps > Optional features (หรือแจ้ง IT) แล้วรันตรวจใหม่');
    out('  - เปลี่ยนเครื่องนี้ไปใช้อินเทอร์เน็ตมือถือชั่วคราว (hotspot/USB tethering) แล้วรัน netcheck.bat ใหม่ ถ้าผ่านแปลว่าปัญหาอยู่ที่ไฟร์วอลล์ของโรงพยาบาล');
    out('  - ขอ IT เปิดขาออก: free.pinggy.io พอร์ต 443 (ข้อเดียว) หรือ region1/region2.v2.argotunnel.com พอร์ต 7844');
  }
  out('หมายเหตุ: Cloudflare แบบ QUIC ใช้ UDP 7844 ซึ่งตรวจจากที่นี่ไม่ได้ ให้ดูผลจริงใน net-log.txt');
  return { lines, options };
}

// เรียกตรง ๆ จากบรรทัดคำสั่ง
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const runtime = path.join(root, '.runtime');
  mkdirSync(runtime, { recursive: true });
  console.log('\n  ===== ตรวจเครือข่ายสำหรับเชื่อมมือถือ (ใช้เวลาประมาณครึ่งนาที) =====\n');
  const log = createLogger(path.join(runtime, 'net-log.txt'));
  const { lines } = await runNetcheck({ log });
  writeFileSync(path.join(runtime, 'netcheck.txt'), `${lines.join('\r\n')}\r\n`, 'utf8');
  console.log(`\n  บันทึกผลไว้ที่ ${path.join(runtime, 'netcheck.txt')}`);
}
