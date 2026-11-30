// บน Vercel: ส่งทุกคำขอ /api/* ต่อให้ Express (api-core) ที่รันอยู่ใน instance เดียวกัน ข้อมูลเก็บใน Google Sheet
// ตอนใช้ในเครื่อง (start.bat) ไม่ผ่านไฟล์นี้ เพราะ next.config.mjs ส่งต่อ /api ไปที่ API ภายนอกแทน
import http from 'node:http';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
// ไม่ได้ใช้ในไฟล์นี้ แต่ทำให้ตัวติดตามไฟล์ของ Vercel เอา dependency ของ api-core ไปด้วย
import 'express';
import 'fflate';
import 'qrcode';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type Entry = { startServer: () => Promise<{ port: number }> };
let entry: Promise<Entry> | null = null;

function loadEntry(): Promise<Entry> {
  entry ??= (async () => {
    const found = [process.cwd(), path.join(process.cwd(), 'web')]
      .map((base) => path.join(base, 'api-core', 'src', 'vercel-entry.js'))
      .find((file) => existsSync(file));
    if (!found) throw new Error('ไม่พบ api-core (ต้องรัน npm run build ที่โฟลเดอร์ web เพื่อคัดลอก API)');
    return (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ pathToFileURL(found).href)) as Entry;
  })().catch((error) => { entry = null; throw error; });
  return entry;
}

const DROP = /^(?:host|connection|content-length|authorization|forwarded|x-forwarded-.*|x-real-ip|x-vercel-.*|x-share-.*|cf-.*|transfer-encoding|keep-alive|upgrade)$/i;

async function forward(request: Request): Promise<Response> {
  let port: number;
  try { ({ port } = await (await loadEntry()).startServer()); }
  catch (error) { return Response.json({ error: `เริ่มระบบหลังบ้านไม่สำเร็จ: ${(error as Error).message}` }, { status: 503 }); }

  const url = new URL(request.url);
  const secure = (request.headers.get('x-forwarded-proto') ?? url.protocol.replace(':', '')) === 'https';
  const headers: Record<string, string> = {};
  request.headers.forEach((value, key) => { if (!DROP.test(key)) headers[key] = value; });
  headers.host = `localhost:${port}`;
  // Express รับเฉพาะคำขอจากหน้าเว็บเดียวกัน: origin ของเว็บนี้ถูกแปลงเป็น localhost ส่วน origin อื่นส่งต่อไปตามเดิมให้ถูกปฏิเสธ
  const origin = request.headers.get('origin');
  if (origin && origin === url.origin) headers.origin = `http://localhost:${port}`;
  // IP ผู้เข้าชมสำหรับจำกัดจำนวนครั้งที่ลองเข้าสู่ระบบ (Vercel เป็นผู้ตั้งค่า header นี้)
  headers['x-share-visitor'] = (request.headers.get('x-forwarded-for') ?? request.headers.get('x-real-ip') ?? 'unknown').split(',')[0].trim();
  const body = ['GET', 'HEAD'].includes(request.method) ? undefined : Buffer.from(await request.arrayBuffer());
  if (body) headers['content-length'] = String(body.length);

  const upstream = await new Promise<http.IncomingMessage>((resolve, reject) => {
    const call = http.request({ host: '127.0.0.1', port, method: request.method, path: url.pathname + url.search, headers }, resolve);
    call.on('error', reject);
    call.end(body);
  }).catch((error: Error) => error);
  if (upstream instanceof Error) return Response.json({ error: `หลังบ้านไม่ตอบสนอง: ${upstream.message}` }, { status: 502 });

  const out = new Headers();
  for (const [key, value] of Object.entries(upstream.headers)) {
    if (/^(?:connection|transfer-encoding|keep-alive)$/i.test(key) || value === undefined) continue;
    if (key.toLowerCase() === 'set-cookie') {
      for (const cookie of value as string[]) out.append('set-cookie', secure && !/;\s*Secure/i.test(cookie) ? `${cookie}; Secure` : cookie);
    } else out.set(key, Array.isArray(value) ? value.join(', ') : value);
  }
  out.set('x-robots-tag', 'noindex, nofollow');
  const status = upstream.statusCode ?? 502;
  const empty = status === 204 || status === 304 || request.method === 'HEAD';
  return new Response(empty ? null : (Readable.toWeb(upstream) as ReadableStream), { status, headers: out });
}

export { forward as GET, forward as POST, forward as PUT, forward as PATCH, forward as DELETE, forward as HEAD };
