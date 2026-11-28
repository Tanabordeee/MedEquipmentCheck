import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync, renameSync, mkdtempSync, rmSync, copyFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
export function publicUrlFromLog(log) {
  return /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com(?=$|[\s|"'<>])/.exec(log)?.[0] ?? null;
}
export function createGate({ webPort, request = http.request }) {
  return http.createServer((req, res) => {
    if (!req.url?.startsWith('/')) { res.writeHead(400); return res.end(); }
    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch { res.writeHead(400); return res.end(); }
    // QR/status is for the host computer; visitors use the public website and login.
    if (/^\/(?:api\/connection|connect)(?:\/|$)/i.test(pathname)) { res.writeHead(404); return res.end('Not found'); }
    const headers = Object.fromEntries(Object.entries(req.headers).filter(([key]) => !/^(authorization|forwarded|x-forwarded-.*|x-share-.*|cf-.*)$/.test(key)));
    headers['x-share-visitor'] = String(req.headers['cf-connecting-ip'] ?? req.socket.remoteAddress);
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

export function superviseTunnel({ root, webPort, gatePort = 3299, env = process.env, statePath = path.join(root, '.runtime', 'connection.json'), say = console.log }) {
  let child, server, stopped = false, heartbeat, timer, retry;
  let state = { app: 'med-equipment-check', pid: process.pid, webPort, gatePort, localUrl: `http://localhost:${webPort}`, status: 'connecting', publicUrl: null, message: 'กำลังเตรียม Cloudflare Tunnel' };
  const update = patch => {
    state = { ...state, ...patch, updatedAt: new Date().toISOString() };
    mkdirSync(path.dirname(statePath), { recursive: true });
    const temp = `${statePath}.${process.pid}.tmp`; writeFileSync(temp, JSON.stringify(state)); renameSync(temp, statePath);
  };
  update({}); heartbeat = setInterval(() => update({}), 10000); heartbeat.unref();
  const stop = () => { stopped = true; clearInterval(heartbeat); clearTimeout(timer); clearTimeout(retry); child?.kill(); server?.close(); update({ status: 'stopped', publicUrl: null, message: 'ปิดการเชื่อมต่อแล้ว' }); };
  const run = async () => {
    if (stopped) return;
    update({ status: 'connecting', publicUrl: null, message: 'กำลังเชื่อมต่อ Cloudflare' });
    try {
      const binary = await ensureCloudflared({ root, env, say });
      if (stopped) return;
      if (!server) {
        server = createGate({webPort});
        await new Promise((resolve,reject) => { server.once('error',reject); server.listen(gatePort,'127.0.0.1',resolve); });
      }
      let log = '', published = false, restarting = false;
      child = spawn(binary, ['tunnel','--no-autoupdate','--protocol','http2','--url',`http://127.0.0.1:${gatePort}`], {cwd:root,env,stdio:['ignore','pipe','pipe']});
      const restart = reason => {
        if (stopped || restarting) return;
        restarting = true; clearTimeout(timer); child?.kill();
        update({status:'error',publicUrl:null,message:reason});say(`${reason} จะเชื่อมต่อใหม่อัตโนมัติ`);
        retry = setTimeout(run,10000);
      };
      const receive = data => {
        log = (log + data).slice(-16000);
        const url = publicUrlFromLog(log);
        // Wait for a registered connection, not only the allocated hostname.
        if (url && !published && /Registered tunnel connection|Connection .* registered/i.test(log)) {
          published = true; clearTimeout(timer);
          update({status:'connected',publicUrl:url,message:'พร้อมเชื่อมต่อมือถือ',connectedAt:new Date().toISOString()});say(`ลิงก์เข้าใช้งาน: ${url}`);
        }
      };
      child.stdout.on('data',receive);child.stderr.on('data',receive);
      child.once('error', error => restart(`เปิด Cloudflare ไม่สำเร็จ: ${error.message}`));
      child.once('exit', () => restart('Cloudflare หลุดการเชื่อมต่อ'));
      timer = setTimeout(() => restart(`Cloudflare ยังเชื่อมต่อไม่ได้ ${log.slice(-400)}`),90000);
    } catch(error) {
      if (stopped) return;
      update({status:'error',publicUrl:null,message:error.message});say(error.message);
      server?.close();server=null;retry=setTimeout(run,15000);
    }
  };
  void run(); return {stop};
}
