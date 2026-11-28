// ติดตั้งส่วนที่ขาด สร้างหน้าเว็บ แล้วเปิดโปรแกรม (ถูกเรียกจาก start.command / start.bat)
import { superviseTunnel } from './tunnel.mjs';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP_ID = 'med-equipment-check';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const runtime = path.join(root, '.runtime');
const statePath = path.join(runtime, 'state.json');
const API_PORT = Number(process.env.API_PORT || 4310);
const WEB_PORT = Number(process.env.WEB_PORT || 3210); // กำหนดไว้ใน web/package.json และใช้ในสคริปต์นี้
const URL_APP = `http://localhost:${WEB_PORT}`;
const GATE_PORT = Number(process.env.GATE_PORT || 3299);
const stateFile = process.env.CONNECTION_STATE_PATH || path.join(runtime, 'connection.json');
const withTunnel = process.env.NO_TUNNEL !== '1';
const windows = process.platform === 'win32';

const env = { ...process.env, API_PORT: String(API_PORT), NEXT_TELEMETRY_DISABLED: '1' };
// ให้คำสั่งลูกใช้ Node ตัวเดียวกับที่รันสคริปต์นี้
// (บน Windows ชื่อตัวแปรอาจเป็น Path หรือ PATH ต้องแก้ตัวเดิม ไม่สร้างซ้ำ)
const pathKey = Object.keys(env).find((key) => key.toUpperCase() === 'PATH') ?? 'PATH';
env[pathKey] = path.dirname(process.execPath) + path.delimiter + (env[pathKey] ?? '');

const say = (message) => console.log(`\n  ${message}`);

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: root, env, stdio: 'inherit', ...options });
    child.on('error', reject);
    child.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`คำสั่งจบด้วยรหัส ${code}`)),
    );
  });
}

function runNpm(args) {
  const dir = path.dirname(process.execPath);
  const cli = [
    path.join(dir, 'node_modules', 'npm', 'bin', 'npm-cli.js'), // Windows
    path.join(dir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'), // macOS / Linux
  ].find(existsSync);
  if (cli) return run(process.execPath, [cli, ...args]);
  return windows ? run('npm.cmd', args, { shell: true }) : run('npm', args);
}

/** ลายนิ้วมือของไฟล์ ใช้ตัดสินว่าต้องติดตั้ง/สร้างใหม่หรือไม่ */
function fingerprint(paths, extra = '') {
  const hash = createHash('sha256').update(extra);
  const visit = (target) => {
    const full = path.join(root, target);
    if (!existsSync(full)) return;
    if (statSync(full).isDirectory()) {
      for (const name of readdirSync(full).sort()) visit(path.join(target, name));
    } else {
      hash.update(target).update(readFileSync(full));
    }
  };
  paths.forEach(visit);
  return hash.digest('hex');
}

const readState = () => {
  try {
    return JSON.parse(readFileSync(statePath, 'utf8'));
  } catch {
    return {};
  }
};
const writeState = (changes) => {
  mkdirSync(runtime, { recursive: true });
  writeFileSync(statePath, JSON.stringify({ ...readState(), ...changes }, null, 2));
};

async function responds(url, check = () => true) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
    return response.ok && (await check(response));
  } catch {
    return false;
  }
}
const apiUp = () =>
  responds(`http://127.0.0.1:${API_PORT}/api/health`, async (r) => (await r.json()).app === APP_ID);
const webUp = () => responds(`http://127.0.0.1:${WEB_PORT}/signatures`);

const portFree = (port) =>
  new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => server.close(() => resolve(true)));
    server.listen(port, '127.0.0.1');
  });

function openBrowser() {
  const target = `${URL_APP}/connect`;
  if (process.env.NO_OPEN) return;
  const [command, args] = windows
    ? ['cmd', ['/c', 'start', '', target]]
    : [process.platform === 'darwin' ? 'open' : 'xdg-open', [target]];
  const child = spawn(command, args, { stdio: 'ignore', detached: true });
  child.on('error', () => say(`เปิดเบราว์เซอร์ไปที่ ${target} ด้วยตัวเอง`));
  child.unref();
}

async function install() {
  const wanted = fingerprint(
    ['package-lock.json', 'package.json', 'server/package.json', 'web/package.json'],
    `${process.platform}-${process.arch}-${process.versions.node.split('.')[0]}`,
  );
  if (readState().install === wanted && existsSync(path.join(root, 'node_modules', 'next')) && existsSync(path.join(root, 'node_modules', 'qrcode'))) return;
  say('กำลังติดตั้งส่วนประกอบของโปรแกรม (ครั้งแรกต้องต่ออินเทอร์เน็ต อาจใช้เวลาสักครู่)');
  writeState({ install: null, build: null });
  await runNpm(['ci', '--no-audit', '--no-fund']);
  writeState({ install: wanted });
}

async function build() {
  const wanted = fingerprint(
    [
      'web/app',
      'web/components',
      'web/lib',
      'web/proxy.ts',
      'web/next.config.mjs',
      'web/postcss.config.mjs',
      'package-lock.json',
    ],
    `${API_PORT}-${process.versions.node}`,
  );
  if (readState().build === wanted && existsSync(path.join(root, 'web', '.next', 'BUILD_ID'))) return;
  say('กำลังเตรียมหน้าเว็บ (ทำเฉพาะครั้งแรกหรือหลังอัปเดต)');
  writeState({ build: null });
  await runNpm(['run', 'build', '--workspace', 'web']);
  writeState({ build: wanted });
}

function findNextCli() {
  const cli = path.join('node_modules', 'next', 'dist', 'bin', 'next');
  const found = [path.join(root, cli), path.join(root, 'web', cli)].find(existsSync);
  if (!found) throw new Error('ไม่พบ Next.js ลองลบโฟลเดอร์ node_modules แล้วเปิดใหม่');
  return found;
}

const serviceChildren = [];
let stopping = false, tunnel;
const stop = (code = 0) => {
  if (stopping) return;
  stopping = true; tunnel?.stop();
  for (const child of serviceChildren) child.kill();
  if (!tunnel) {
    mkdirSync(runtime,{recursive:true});
    writeFileSync(stateFile, JSON.stringify({app:APP_ID,status:'stopped',publicUrl:null,localUrl:URL_APP,updatedAt:new Date().toISOString()}));
  }
  setTimeout(() => process.exit(code), 800);
};
for (const signal of ['SIGINT','SIGTERM','SIGHUP']) process.on(signal,() => stop(0));
const connect = () => {
  if (!withTunnel) {
    mkdirSync(path.dirname(stateFile),{recursive:true});
    writeFileSync(stateFile,JSON.stringify({app:APP_ID,status:'local',publicUrl:null,localUrl:URL_APP,updatedAt:new Date().toISOString()}));
    return;
  }
  tunnel = superviseTunnel({root,webPort:WEB_PORT,gatePort:GATE_PORT,env,statePath:stateFile,say});
};

async function main() {
  console.log('\n  ===== ใบตรวจเครื่องมือแพทย์ · คลิกเดียวพร้อมใช้งาน =====');
  if (process.argv.includes('--prepare-only')) { await install(); await build(); return; }
  if ((await apiUp()) && (await webUp())) {
    let state = {}; try { state = JSON.parse(readFileSync(stateFile,'utf8')); } catch {}
    const live = Date.now() - Date.parse(state.updatedAt ?? '') < 45000;
    if (live && ['connected','connecting','error'].includes(state.status)) {
      say(`โปรแกรมเปิดอยู่แล้ว: ${URL_APP}/connect`); openBrowser(); return;
    }
    say('เว็บเปิดอยู่แล้ว กำลังเตรียมการเชื่อมต่อมือถือ'); connect(); openBrowser(); return;
  }
  for (const port of [API_PORT,WEB_PORT,...(withTunnel ? [GATE_PORT] : [])]) {
    if (!(await portFree(port))) throw new Error(`พอร์ต ${port} ถูกใช้งานอยู่ ปิดโปรแกรมหน้าต่างเดิมก่อนเปิดอีกครั้ง`);
  }
  await install(); await build();
  say('กำลังเปิดโปรแกรม…');
  serviceChildren.push(
    spawn(process.execPath,['--disable-warning=ExperimentalWarning',path.join(root,'server/src/index.js')],{cwd:root,env,stdio:'inherit'}),
    spawn(process.execPath,[findNextCli(),'start','-p',String(WEB_PORT),'-H','127.0.0.1'],{cwd:path.join(root,'web'),env,stdio:'inherit'}),
  );
  for (const child of serviceChildren) {
    child.once('error',error=>{say(error.message);stop(1);});
    child.once('exit',()=>{if(!stopping){say('ส่วนหนึ่งของโปรแกรมหยุดทำงาน กำลังปิดทั้งหมด');stop(1);}});
  }
  for (let i=0;i<120&&!stopping;i++) {
    if ((await apiUp()) && (await webUp())) {
      say(`พร้อมใช้งาน: ${URL_APP}`);
      connect();openBrowser();
      say(`หน้า QR code: ${URL_APP}/connect`);
      say('คงหน้าต่างนี้ไว้ระหว่างใช้งาน · ปิดทั้งหมดด้วย Ctrl + C');
      return;
    }
    await new Promise(resolve=>setTimeout(resolve,500));
  }
  if (!stopping) throw new Error('โปรแกรมยังไม่พร้อมภายในเวลาที่กำหนด');
}

main().catch((error) => {
  console.error(`\n  เกิดข้อผิดพลาด: ${error.message}\n`);
  stop(1);
});
