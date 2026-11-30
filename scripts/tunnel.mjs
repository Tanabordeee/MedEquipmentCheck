import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync, renameSync, mkdtempSync, rmSync, copyFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createLogger, createProxyForwarder, detectProxy, stripAnsi } from './netutil.mjs';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
export function publicUrlFromLog(log) {
  return /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com(?=$|[\s|"'<>])/.exec(log)?.[0] ?? null;
}
// visitorHeader: ชื่อ header ที่ผู้ให้บริการ tunnel ตั้งค่า IP ผู้เข้าชมให้ (ไม่ระบุ = ใช้ IP ที่ต่อเข้ามาตรง ๆ)
export function createGate({ webPort, request = http.request, visitorHeader = () => 'cf-connecting-ip' }) {
  return http.createServer((req, res) => {
    if (!req.url?.startsWith('/')) { res.writeHead(400); return res.end(); }
    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch { res.writeHead(400); return res.end(); }
    // QR/status is for the host computer; visitors use the public website and login.
    if (/^\/(?:api\/connection|connect)(?:\/|$)/i.test(pathname)) { res.writeHead(404); return res.end('Not found'); }
    const headers = Object.fromEntries(Object.entries(req.headers).filter(([key]) => !/^(authorization|forwarded|x-forwarded-.*|x-share-.*|cf-.*)$/.test(key)));
    const trusted = typeof visitorHeader === 'function' ? visitorHeader() : visitorHeader;
    headers['x-share-visitor'] = String((trusted && req.headers[trusted]?.toString().split(',').pop().trim()) || req.socket.remoteAddress);
    if (headers.origin === `https://${req.headers.host}`) headers.origin = `http://localhost:${webPort}`;
    headers.host = `localhost:${webPort}`;
    const upstream = request({ host: '127.0.0.1', port: webPort, method: req.method, path: req.url, headers }, reply => {
      const sent = { ...reply.headers, 'x-robots-tag': 'noindex, nofollow' };
      if (sent['set-cookie']) sent['set-cookie'] = sent['set-cookie'].map(value => /;\s*Secure(?:;|$)/i.test(value) ? value : `${value}; Secure`);
      res.writeHead(reply.statusCode, sent); reply.pipe(res);
    });
    upstream.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end('Website temporarily unavailable'); });
    req.pipe(upstream);
  });
}

export async function ensureCloudflared({ root, env = process.env, fetcher = fetch, platform = process.platform, arch = process.arch, say = console.log }) {
  if (env.CLOUDFLARED_PATH) {
    if (!existsSync(env.CLOUDFLARED_PATH)) throw new Error('ไม่พบไฟล์ CLOUDFLARED_PATH ที่กำหนด');
    return env.CLOUDFLARED_PATH;
  }
  const executable = path.join(root, '.runtime', 'bin', `cloudflared-${platform}-${arch}${platform === 'win32' ? '.exe' : ''}`);
  if (existsSync(executable)) return executable;
  const cpu = arch === 'x64' ? 'amd64' : arch === 'arm64' ? 'arm64' : null;
  const name = platform === 'darwin' ? `cloudflared-darwin-${cpu}.tgz`
    : platform === 'linux' ? `cloudflared-linux-${cpu}`
    : platform === 'win32' ? 'cloudflared-windows-amd64.exe' : null;
  if (!cpu || !name) throw new Error(`ยังไม่รองรับ Cloudflare บน ${platform}/${arch}`);
  say('กำลังดาวน์โหลด Cloudflare Tunnel จากแหล่งทางการ (ครั้งแรกเท่านั้น)');
  const metadata = await fetcher('https://api.github.com/repos/cloudflare/cloudflared/releases/latest', { headers: { 'User-Agent': 'med-equipment-check', Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(30000) });
  if (!metadata.ok) throw new Error(`ดาวน์โหลดข้อมูล Cloudflare ไม่สำเร็จ (${metadata.status})`);
  const release = await metadata.json(); const asset = release.assets?.find(item => item.name === name);
  if (!asset || !asset.browser_download_url?.startsWith('https://github.com/cloudflare/cloudflared/releases/download/')) throw new Error(`ไม่พบ Cloudflare สำหรับ ${name}`);
  const expected = asset.digest?.replace(/^sha256:/, '') || new RegExp(`${name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}:?\\s+([a-f0-9]{64})`, 'i').exec(release.body ?? '')?.[1];
  if (!/^[a-f0-9]{64}$/i.test(expected ?? '')) throw new Error('ไม่พบค่า SHA256 สำหรับตรวจสอบ Cloudflare จึงยังไม่ติดตั้งไฟล์');
  const response = await fetcher(asset.browser_download_url, { signal: AbortSignal.timeout(180000) });
  if (!response.ok) throw new Error(`ดาวน์โหลด Cloudflare ไม่สำเร็จ (${response.status})`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (createHash('sha256').update(bytes).digest('hex') !== expected.toLowerCase()) throw new Error('ไฟล์ Cloudflare ตรวจสอบ SHA256 ไม่ผ่าน');
  mkdirSync(path.dirname(executable), { recursive: true });
  const staging = mkdtempSync(path.join(path.dirname(executable), 'cloudflared-download-'));
  try {
    const downloaded = path.join(staging, name); writeFileSync(downloaded, bytes);
    if (platform === 'darwin') {
      await new Promise((resolve, reject) => { const child = spawn('tar', ['-xzf', downloaded, '-C', staging]); child.once('error', reject); child.once('exit', code => code === 0 ? resolve() : reject(new Error('แตกไฟล์ Cloudflare ไม่สำเร็จ'))); });
      copyFileSync(path.join(staging, 'cloudflared'), path.join(staging, 'ready'));
    } else copyFileSync(downloaded, path.join(staging, 'ready'));
    chmodSync(path.join(staging, 'ready'), 0o755); renameSync(path.join(staging, 'ready'), executable);
    writeFileSync(`${executable}.json`, JSON.stringify({ version: release.tag_name, sha256: expected, installedAt: new Date().toISOString() }));
  } finally { rmSync(staging, { recursive: true, force: true }); }
  return executable;
}


// ---------- ผู้ให้บริการ tunnel ----------
// ทุกตัวต่อ "ออก" จากเครื่องนี้ ไม่ต้องเปิดพอร์ตขาเข้า ต่างกันที่พอร์ตขาออกที่ใช้:
//   cloudflare     TCP/UDP 7844   (เสถียรสุด ลิงก์ไม่หมดอายุ)
//   pinggy         TCP 443 (SSH)  (ผ่านไฟร์วอลล์ที่เปิดแค่ 443 ได้ ลิงก์หมดอายุทุก 60 นาที)
//   localhost.run  TCP 22  (SSH)
const URL_END = '(?=$|[\\s|"\'<>,])';
export const PROVIDERS = {
  cloudflare: { label: 'Cloudflare', kind: 'cloudflared', protocol: 'auto', establishMs: 60000, visitorHeader: 'cf-connecting-ip' },
  'cloudflare-http2': { label: 'Cloudflare (HTTP/2)', kind: 'cloudflared', protocol: 'http2', establishMs: 60000, visitorHeader: 'cf-connecting-ip' },
  pinggy: {
    label: 'Pinggy', kind: 'ssh', host: 'free.pinggy.io', port: 443, user: null, establishMs: 40000,
    forward: gate => `-R0:127.0.0.1:${gate}`,
    urlPattern: new RegExp(`https://[a-z0-9-]+(?:\\.[a-z0-9-]+)*\\.(?:pinggy-free\\.link|pinggy\\.net|pinggy\\.link)${URL_END}`),
    note: 'ลิงก์หมดอายุทุก 60 นาที จะเปลี่ยนลิงก์ใหม่เอง ต้องสแกน QR ใหม่', visitorHeader: null,
  },
  'localhost.run': {
    label: 'localhost.run', kind: 'ssh', host: 'localhost.run', port: 22, user: 'nokey', establishMs: 40000,
    forward: gate => `-R80:127.0.0.1:${gate}`,
    urlPattern: new RegExp(`https://(?:[a-z0-9-]+\\.)+lhr\\.life${URL_END}`),
    note: 'ลิงก์อาจเปลี่ยนเป็นระยะ ให้ใช้ QR ล่าสุดจากหน้านี้', visitorHeader: null,
  },
};
export const DEFAULT_ORDER = ['cloudflare', 'pinggy', 'localhost.run'];

export function sshBinary({ platform = process.platform, env = process.env, exists = existsSync } = {}) {
  if (platform === 'win32') {
    const builtin = path.join(env.SystemRoot || 'C:\\Windows', 'System32', 'OpenSSH', 'ssh.exe');
    if (exists(builtin)) return builtin;
  }
  return 'ssh';
}
export function sshArguments(def, { gatePort, host = def.host, port = def.port, platform = process.platform }) {
  return ['-T', '-o', 'StrictHostKeyChecking=no', '-o', `UserKnownHostsFile=${platform === 'win32' ? 'NUL' : '/dev/null'}`,
    '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', '-o', 'ServerAliveInterval=20', '-o', 'ServerAliveCountMax=3',
    '-o', 'ExitOnForwardFailure=yes', '-o', 'LogLevel=ERROR', '-p', String(port), def.forward(gatePort), def.user ? `${def.user}@${host}` : host];
}

const readJson = file => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return {}; } };

export function providerOrder({ env = process.env, lastGood = null } = {}) {
  const wanted = (env.TUNNEL_PROVIDERS ?? '').split(',').map(item => item.trim()).filter(id => PROVIDERS[id]);
  const order = wanted.length ? wanted : DEFAULT_ORDER;
  return lastGood && order.includes(lastGood) ? [lastGood, ...order.filter(id => id !== lastGood)] : order;
}

export function superviseTunnel({ root, webPort, gatePort = 3299, env = process.env, statePath = path.join(root, '.runtime', 'connection.json'), logPath = path.join(root, '.runtime', 'net-log.txt'), say = console.log, retryMs = 30000 }) {
  let current, server, stopped = false, heartbeat, wake, activeVisitor = 'cf-connecting-ip';
  const log = createLogger(logPath);
  const preferPath = path.join(root, '.runtime', 'tunnel-prefer.json');
  let state = { app: 'med-equipment-check', pid: process.pid, webPort, gatePort, localUrl: `http://localhost:${webPort}`, status: 'connecting', publicUrl: null, message: 'กำลังเตรียมการเชื่อมต่อ' };
  const update = patch => {
    state = { ...state, ...patch, updatedAt: new Date().toISOString() };
    mkdirSync(path.dirname(statePath), { recursive: true });
    const temp = `${statePath}.${process.pid}.tmp`; writeFileSync(temp, JSON.stringify(state)); renameSync(temp, statePath);
  };
  const wait = ms => new Promise(resolve => { wake = () => { clearTimeout(timer); resolve(); }; const timer = setTimeout(resolve, ms); });
  update({}); heartbeat = setInterval(() => update({}), 10000); heartbeat.unref();
  log('start', `pid=${process.pid} platform=${process.platform}/${process.arch} node=${process.versions.node} order=${providerOrder({ env }).join(',')}`);
  const stop = () => {
    stopped = true; clearInterval(heartbeat); wake?.(); current?.kill(); server?.close();
    log('stop', 'ปิดโปรแกรม'); update({ status: 'stopped', publicUrl: null, provider: null, message: 'ปิดการเชื่อมต่อแล้ว' });
  };

  // เปิดโปรเซส tunnel แล้วรอจนได้ลิงก์ (ok) หรือหมดเวลา/โปรเซสจบ (ไม่ ok)
  const launch = ({ id, command, args, establishMs, ready, extraCleanup = () => {} }) => new Promise(resolve => {
    const tag = id; let buffer = '', settled = false;
    log(tag, `เปิด: ${path.basename(command)} ${args.join(' ')}`);
    const child = spawn(command, args, { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const started = Date.now();
    const exited = new Promise(done => {
      child.once('error', error => done({ error }));
      child.once('exit', (code, signal) => done({ code, signal }));
    });
    const kill = () => { try { child.kill(); } catch {} extraCleanup(); };
    const settle = result => { if (settled) return; settled = true; clearTimeout(timer); resolve({ ...result, kill, exited, tail: () => stripAnsi(buffer).slice(-500).trim() }); };
    const timer = setTimeout(() => { kill(); settle({ ok: false, reason: `หมดเวลา ${establishMs / 1000} วินาที ยังไม่ได้ลิงก์` }); }, establishMs);
    const receive = data => {
      const text = stripAnsi(data); buffer = (buffer + text).slice(-16000);
      log(tag, text.split(/\r?\n|\r/).filter(line => !/^\s*(?:RB: \d+, SB: \d+|[ ]*)/.test(line) || /\S/.test(line.replace(/(?:RB: \d+, SB: \d+, TC: \d+, AC: \d+\s*)+/g, ''))).map(line => line.replace(/(?:RB: \d+, SB: \d+, TC: \d+, AC: \d+\s*)+/g, '')).join('\n'));
      if (!settled) { const url = ready(buffer); if (url) { log(tag, `เชื่อมต่อสำเร็จใน ${Date.now() - started} ms: ${url}`); settle({ ok: true, url }); } }
    };
    child.stdout.on('data', receive); child.stderr.on('data', receive);
    exited.then(info => {
      const reason = info.error ? `เปิดโปรแกรมไม่สำเร็จ: ${info.error.message}` : `โปรแกรมหยุดทำงาน (รหัส ${info.code ?? info.signal})`;
      log(tag, reason); extraCleanup();
      settle({ ok: false, reason: `${reason} ${stripAnsi(buffer).slice(-200).trim()}`.trim() });
    });
  });

  const start = async (id, via, proxy) => {
    const def = PROVIDERS[id];
    if (def.kind === 'cloudflared') {
      let binary;
      try { binary = await ensureCloudflared({ root, env, say }); } catch (error) { log(id, `เตรียม cloudflared ไม่สำเร็จ: ${error.message}`); return { ok: false, reason: error.message }; }
      const protocol = (id === 'cloudflare' && env.CLOUDFLARED_PROTOCOL) || def.protocol;
      return launch({
        id, command: binary, establishMs: def.establishMs,
        args: ['tunnel', '--no-autoupdate', '--protocol', protocol, '--url', `http://127.0.0.1:${gatePort}`],
        // รอจนลงทะเบียนการเชื่อมต่อแล้ว ไม่ใช่แค่ได้ชื่อโดเมน
        ready: text => /Registered tunnel connection|Connection .* registered/i.test(text) ? publicUrlFromLog(text) : null,
      });
    }
    const ssh = sshBinary({ env });
    let forwarder = null, host = def.host, port = def.port;
    if (via === 'proxy') {
      try { forwarder = await createProxyForwarder({ proxy, host: def.host, port: def.port, onError: error => log(id, `ผ่าน proxy ไม่สำเร็จ: ${error.message}`) }); }
      catch (error) { return { ok: false, reason: `เปิดตัวส่งต่อผ่าน proxy ไม่ได้: ${error.message}` }; }
      host = '127.0.0.1'; port = forwarder.port;
    }
    return launch({
      id, command: ssh, establishMs: def.establishMs, args: sshArguments(def, { gatePort, host, port }),
      ready: text => def.urlPattern.exec(text)?.[0] ?? null, extraCleanup: () => forwarder?.close(),
    });
  };

  const cycle = async proxy => {
    const tried = [];
    for (const id of providerOrder({ env, lastGood: readJson(preferPath).provider })) {
      const def = PROVIDERS[id];
      // ถ้าเครื่องใช้ proxy ให้ลองผ่าน proxy ก่อน (เครือข่ายแบบนี้มักห้ามออกตรง ๆ) cloudflared ใช้ proxy ไม่ได้
      const routes = def.kind === 'ssh' && proxy ? ['proxy', 'direct'] : ['direct'];
      for (const via of routes) {
        if (stopped) return { outcome: 'stopped', tried };
        const label = `${def.label}${via === 'proxy' ? ' ผ่าน proxy' : ''}`;
        update({ status: 'connecting', publicUrl: null, provider: id, message: `กำลังเชื่อมต่อผ่าน ${label}`, tried });
        say(`กำลังลองเชื่อมต่อผ่าน ${label}`); log('attempt', `${id} via=${via}`);
        const result = await start(id, via, proxy?.url);
        if (stopped) { result.kill?.(); return { outcome: 'stopped', tried }; }
        if (!result.ok) { tried.push({ provider: id, via, reason: String(result.reason).slice(0, 300) }); log('attempt', `${id} via=${via} ไม่สำเร็จ: ${result.reason}`); continue; }
        current = result; activeVisitor = def.visitorHeader;
        try { mkdirSync(path.dirname(preferPath), { recursive: true }); writeFileSync(preferPath, JSON.stringify({ provider: id, at: new Date().toISOString() })); } catch {}
        update({ status: 'connected', publicUrl: result.url, provider: id, providerLabel: def.label, expiryNote: def.note ?? null, message: 'พร้อมเชื่อมต่อมือถือ', connectedAt: new Date().toISOString(), tried: [] });
        say(`ลิงก์เข้าใช้งาน (${label}): ${result.url}`);
        const info = await result.exited; current = null;
        log(id, `หลุดการเชื่อมต่อ ${JSON.stringify(info.error ? { error: info.error.message } : info)} หลังจบ: ${result.tail()}`);
        update({ status: 'error', publicUrl: null, message: `${def.label} หลุดการเชื่อมต่อ กำลังต่อใหม่` });
        return { outcome: 'dropped', tried: [] };
      }
    }
    return { outcome: 'failed', tried };
  };

  const diagnoseOnce = async () => {
    try {
      const { runNetcheck } = await import('./netcheck.mjs');
      await runNetcheck({ log, quiet: true, proxy: await detectProxy({ env }) });
      log('netcheck', 'ผลตรวจเครือข่ายอัตโนมัติอยู่ด้านบน (ดูไฟล์ netcheck.txt ได้จาก netcheck.bat)');
    } catch (error) { log('netcheck', `ตรวจเครือข่ายอัตโนมัติไม่สำเร็จ: ${error.message}`); }
  };

  const main = async () => {
    try {
      server = createGate({ webPort, visitorHeader: () => activeVisitor });
      await new Promise((resolve, reject) => { server.once('error', reject); server.listen(gatePort, '127.0.0.1', resolve); });
    } catch (error) {
      log('gate', `เปิดด่านที่พอร์ต ${gatePort} ไม่ได้: ${error.message}`); update({ status: 'error', message: error.message }); say(error.message); return;
    }
    const proxy = await detectProxy({ env });
    log('proxy', proxy.url ? `ใช้ proxy ${proxy.url.replace(/\/\/[^@/]*@/, '//***@')} (${proxy.source})` : `ไม่พบ proxy${proxy.pac ? ` แต่มี PAC: ${proxy.pac} (ตั้ง TUNNEL_PROXY เองถ้าจำเป็น)` : ''}`);
    let failures = 0;
    while (!stopped) {
      const { outcome, tried } = await cycle(proxy.url ? proxy : null);
      if (stopped) break;
      if (outcome === 'failed') {
        failures++;
        const summary = tried.map(item => `${PROVIDERS[item.provider].label}${item.via === 'proxy' ? ' (proxy)' : ''}: ${item.reason}`).join(' | ');
        update({ status: 'error', publicUrl: null, provider: null, tried, message: 'ต่ออินเทอร์เน็ตออกนอกไม่ได้ทุกช่องทาง กำลังลองใหม่ ดูรายละเอียดในไฟล์ .runtime\\net-log.txt หรือรัน netcheck.bat' });
        say(`ต่อออกนอกไม่ได้ทุกช่องทาง: ${summary}`); log('cycle', `ล้มเหลวทุกช่องทาง (รอบที่ ${failures}): ${summary}`);
        if (failures === 1) void diagnoseOnce();
        await wait(retryMs);
      } else { failures = 0; await wait(3000); }
    }
  };
  void main();
  return { stop };
}
