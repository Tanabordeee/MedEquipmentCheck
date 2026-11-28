import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const marker = '# med-equipment-check:audit-retention';
const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";
const node = existsSync('/opt/homebrew/bin/node') ? '/opt/homebrew/bin/node' : process.execPath;
const job = `0 3 1 */2 * ${quote(node)} ${quote(path.join(root, 'scripts/audit-retention.mjs'))} >> ${quote(path.join(root, '.runtime/audit-retention.log'))} 2>&1`;
const previous = spawnSync('crontab', ['-l'], { encoding: 'utf8' });
if (previous.error) throw previous.error;
if (previous.status && !/no crontab/i.test(previous.stderr)) throw new Error('อ่าน crontab เดิมไม่ได้: ' + previous.stderr.trim());
const lines = (previous.stdout || '').split('\n');
const kept = [];
for (let i = 0; i < lines.length; i++) {
  if (lines[i] === marker) { if (lines[i+1]?.includes('scripts/audit-retention.mjs')) i++; continue; }
  kept.push(lines[i]);
}
const content = kept.join('\n').trimEnd() + `\n${marker}\n${job}\n`;
mkdirSync(path.join(root, '.runtime'), { recursive: true });
const candidate = path.join(root, '.runtime/audit-retention.cron');
writeFileSync(candidate, content, { mode: 0o600 });
if (process.argv.includes('--install')) {
  const result = spawnSync('crontab', [candidate], { encoding: 'utf8' });
  if (result.error || result.status) throw new Error(result.error?.message || result.stderr.trim());
  const verify = spawnSync('crontab', ['-l'], { encoding: 'utf8' });
  if (verify.status || !verify.stdout.includes(`${marker}\n${job}`)) throw new Error('ตรวจสอบ cron ที่ติดตั้งไม่สำเร็จ');
}
console.log(JSON.stringify({ installed: process.argv.includes('--install'), schedule: '03:00 วันที่ 1 ทุก 2 เดือน (ม.ค. มี.ค. พ.ค. ก.ค. ก.ย. พ.ย.)', job, preservesOtherJobs: true }));
