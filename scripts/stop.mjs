// หยุดโปรแกรมที่ทำงานเบื้องหลัง (ถูกเรียกจาก stop.bat / stop.command)
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const runtime = path.join(root, '.runtime');
const pidFile = path.join(runtime, 'app.pid');
const stateFile = process.env.CONNECTION_STATE_PATH || path.join(runtime, 'connection.json');
const windows = process.platform === 'win32';
const say = (message) => console.log(`\n  ${message}`);
const run = (command, args) => new Promise((resolve) => {
  execFile(command, args, { windowsHide: true, timeout: 10000 }, (error, stdout) => resolve({ error, stdout: String(stdout ?? '') }));
});
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; } };
// กัน PID ที่ถูกระบบนำไปใช้กับโปรแกรมอื่นหลังโปรแกรมเราดับไปแล้ว
async function isOurs(pid) {
  if (windows) return /node\.exe/i.test((await run('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'])).stdout);
  return /start\.mjs/.test((await run('ps', ['-p', String(pid), '-o', 'command='])).stdout);
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let pid = NaN;
try { pid = Number(readFileSync(pidFile, 'utf8').trim()); } catch {}
if (!Number.isInteger(pid) || pid <= 0 || !alive(pid) || !(await isOurs(pid))) {
  rmSync(pidFile, { force: true });
  say('ไม่พบโปรแกรมที่ทำงานเบื้องหลังอยู่ (อาจปิดไปแล้ว หรือเปิดไว้ในหน้าต่างอื่นซึ่งปิดได้ด้วย Ctrl + C)');
} else {
  if (windows) await run('taskkill', ['/PID', String(pid), '/T', '/F']);
  else {
    try { process.kill(-pid, 'SIGTERM'); } catch { try { process.kill(pid, 'SIGTERM'); } catch {} }
    for (let i = 0; i < 20 && alive(pid); i++) await sleep(250);
    if (alive(pid)) { try { process.kill(-pid, 'SIGKILL'); } catch { try { process.kill(pid, 'SIGKILL'); } catch {} } }
  }
  for (let i = 0; i < 20 && alive(pid); i++) await sleep(250);
  rmSync(pidFile, { force: true });
  try {
    mkdirSync(runtime, { recursive: true });
    writeFileSync(stateFile, JSON.stringify({ app: 'med-equipment-check', status: 'stopped', publicUrl: null, updatedAt: new Date().toISOString() }));
  } catch {}
  say(alive(pid) ? 'สั่งหยุดแล้วแต่โปรแกรมยังไม่ปิด ลองรัน stop.bat อีกครั้ง' : 'หยุดโปรแกรมเรียบร้อยแล้ว');
}
