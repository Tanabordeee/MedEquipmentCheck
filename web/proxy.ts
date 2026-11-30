import { NextResponse, type NextRequest } from 'next/server';

const LOCAL_HOST = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/;
// LAN mode: มือถือในวงเครือข่ายเดียวกันเข้าผ่าน IP ของเครื่องเจ้าบ้าน
const LAN_HOST = /^(?:10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+)(?::\d+)?$/;

// เปิดได้จากเครื่องนี้และมือถือในวง LAN เท่านั้น (กันเว็บภายนอกใช้เทคนิค DNS rebinding อ่านข้อมูล)
export function proxy(request: NextRequest) {
  // บน Vercel เว็บเปิดสู่อินเทอร์เน็ตโดยตั้งใจ ความปลอดภัยอยู่ที่การเข้าสู่ระบบ (และเซิร์ฟเวอร์ไม่ได้อยู่ในเครื่องใคร DNS rebinding จึงไม่เกี่ยว)
  if (process.env.VERCEL || process.env.SERVERLESS_API === '1') return NextResponse.next();
  const host = request.headers.get('host') ?? '';
  if (!LOCAL_HOST.test(host) && !LAN_HOST.test(host)) {
    return new NextResponse('Forbidden', { status: 403 });
  }
  return NextResponse.next();
}
