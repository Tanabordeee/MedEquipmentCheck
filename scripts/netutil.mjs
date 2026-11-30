// เครื่องมือเครือข่ายที่ใช้ร่วมกันระหว่าง tunnel.mjs (ต่อจริง) และ netcheck.mjs (วินิจฉัย)
import { execFile } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';

export const stripAnsi = text => String(text).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');

/** log ลงไฟล์ (เก็บย้อนหลังประมาณ 2 MB: ไฟล์เกิน 1 MB จะย้ายเป็น .old) */
export function createLogger(file) {
  try {
    mkdirSync(path.dirname(file), { recursive: true });
    if (existsSync(file) && statSync(file).size > 1_000_000) renameSync(file, `${file}.old`);
  } catch {}
  return (tag, text) => {
    const lines = stripAnsi(text).split(/\r?\n/).filter(line => line.trim());
    if (!lines.length) return;
    const stamp = new Date().toISOString();
    try { appendFileSync(file, `${lines.map(line => `${stamp} [${tag}] ${line}`).join('\n')}\n`); } catch {}
  };
}

/** "host:port" หรือ "http=host:port;https=host:port" (รูปแบบของ Windows) -> http://host:port */
export function parseProxyServer(value) {
  const text = String(value ?? '').trim();
  if (!text) return null;
  const parts = text.split(';').map(part => part.trim()).filter(Boolean);
  const pick = parts.find(part => /^https=/i.test(part)) ?? parts.find(part => /^http=/i.test(part)) ?? parts.find(part => !part.includes('=')) ?? null;
  if (!pick) return null;
  const hostPort = pick.replace(/^[a-z]+=/i, '').replace(/^[a-z]+:\/\//i, '');
  return /^[^\s/@]+(?::\d+)?$/.test(hostPort.replace(/^[^@]*@/, '')) ? `http://${hostPort}` : null;
}

const registryValue = (output, name) => new RegExp(`^\\s*${name}\\s+REG_\\w+\\s+(.*)$`, 'im').exec(output)?.[1]?.trim() ?? null;

function defaultExec(command, args) {
  return new Promise(resolve => {
    execFile(command, args, { timeout: 8000, windowsHide: true }, (error, stdout, stderr) => resolve({ error, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') }));
  });
}

/**
 * หา HTTP proxy ที่เครื่องใช้อยู่: TUNNEL_PROXY / HTTPS_PROXY ... แล้วค่อยดู Internet Options ของ Windows
 * PAC (AutoConfigURL) อ่านค่าไม่ได้โดยตรง จึงรายงานเฉย ๆ ให้ตั้ง TUNNEL_PROXY เอง
 */
export async function detectProxy({ env = process.env, platform = process.platform, exec = defaultExec } = {}) {
  for (const key of ['TUNNEL_PROXY', 'HTTPS_PROXY', 'https_proxy', 'ALL_PROXY', 'all_proxy', 'HTTP_PROXY', 'http_proxy']) {
    const url = parseProxyServer(env[key]);
    if (url) return { url, source: `env ${key}`, pac: null };
  }
  if (platform !== 'win32') return { url: null, source: null, pac: null };
  const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
  const { stdout } = await exec('reg', ['query', key]);
  const enabled = registryValue(stdout, 'ProxyEnable');
  const server = registryValue(stdout, 'ProxyServer');
  const pac = registryValue(stdout, 'AutoConfigURL');
  const on = enabled && /^(?:0x)?0*1$/i.test(enabled);
  const url = on ? parseProxyServer(server) : null;
  return { url, source: url ? 'Windows Internet Options' : null, pac };
}

/** เปิด CONNECT ผ่าน HTTP proxy ไปยัง host:port แล้วคืน socket ที่พร้อมใช้ (ไบต์ที่เหลือถูก unshift กลับ) */
export function connectViaProxy({ proxy, host, port, timeout = 10000 }) {
  return new Promise((resolve, reject) => {
    const target = new URL(proxy);
    const socket = net.connect({ host: target.hostname, port: Number(target.port) || 80 });
    let received = Buffer.alloc(0);
    const fail = error => { socket.destroy(); reject(error); };
    socket.setTimeout(timeout, () => fail(new Error('proxy ไม่ตอบสนอง (timeout)')));
    socket.once('error', fail);
    socket.once('connect', () => {
      const auth = target.username ? `Proxy-Authorization: Basic ${Buffer.from(`${decodeURIComponent(target.username)}:${decodeURIComponent(target.password)}`).toString('base64')}\r\n` : '';
      socket.write(`CONNECT ${host}:${port} HTTP/1.1\r\nHost: ${host}:${port}\r\n${auth}\r\n`);
    });
    const onData = chunk => {
      received = Buffer.concat([received, chunk]);
      const end = received.indexOf('\r\n\r\n');
      if (end < 0) { if (received.length > 16384) fail(new Error('คำตอบจาก proxy ผิดปกติ')); return; }
      socket.off('data', onData); socket.setTimeout(0);
      const status = /^HTTP\/\d(?:\.\d)? (\d{3})/.exec(received.subarray(0, end).toString('latin1'))?.[1];
      if (status !== '200') return fail(new Error(`proxy ปฏิเสธการเชื่อมต่อ (HTTP ${status ?? 'ไม่ทราบ'})`));
      const rest = received.subarray(end + 4); if (rest.length) socket.unshift(rest);
      socket.off('error', fail); resolve(socket);
    };
    socket.on('data', onData);
  });
}

/** เซิร์ฟเวอร์ TCP ในเครื่อง ส่งต่อทุกการเชื่อมต่อไปยัง host:port ผ่าน HTTP proxy ให้ ssh ใช้ได้โดยไม่ต้องมี ProxyCommand */
export async function createProxyForwarder({ proxy, host, port, onError = () => {} }) {
  const server = net.createServer(client => {
    connectViaProxy({ proxy, host, port }).then(upstream => {
      client.pipe(upstream); upstream.pipe(client);
      const close = () => { client.destroy(); upstream.destroy(); };
      client.once('error', close); upstream.once('error', close); client.once('close', close); upstream.once('close', close);
    }, error => { onError(error); client.destroy(); });
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  return { port: server.address().port, close: () => server.close() };
}

/** ลองต่อ TCP (ตรงหรือผ่าน proxy) แล้วอ่านข้อความแรกที่เซิร์ฟเวอร์ส่งมา (SSH ส่ง "SSH-2.0-..." ก่อนเสมอ) */
export async function probeTcp({ host, port, proxy = null, timeout = 7000, readBanner = false }) {
  const started = Date.now();
  try {
    const socket = proxy
      ? await connectViaProxy({ proxy, host, port, timeout })
      : await new Promise((resolve, reject) => {
        const s = net.connect({ host, port });
        s.setTimeout(timeout, () => { s.destroy(); reject(Object.assign(new Error('timeout'), { code: 'TIMEOUT' })); });
        s.once('error', reject); s.once('connect', () => { s.setTimeout(0); s.off('error', reject); resolve(s); });
      });
    let banner = null;
    if (readBanner) {
      banner = await new Promise(resolve => {
        const timer = setTimeout(() => resolve(''), Math.min(timeout, 5000));
        // บางเซิร์ฟเวอร์ (เช่น Pinggy พอร์ต 443) รอให้ฝั่งเราทักก่อนจึงตอบ จึงส่งบรรทัดเริ่มต้นของ SSH ไปด้วย
        socket.write('SSH-2.0-netcheck\r\n');
        socket.once('data', data => { clearTimeout(timer); resolve(data.toString('latin1').split(/\r?\n/)[0].slice(0, 80)); });
        socket.once('close', () => { clearTimeout(timer); resolve(''); });
        socket.once('error', () => { clearTimeout(timer); resolve(''); });
      });
    }
    socket.destroy();
    return { ok: true, ms: Date.now() - started, banner };
  } catch (error) {
    return { ok: false, ms: Date.now() - started, error: error.code ?? error.message };
  }
}
