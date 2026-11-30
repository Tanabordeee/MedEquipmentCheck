const apiPort = process.env.API_PORT || 4310;
// บน Vercel (หรือ SERVERLESS_API=1 เพื่อทดสอบ) API อยู่ใน app/api/[...path]/route.ts ข้อมูลเก็บใน Google Sheet
const serverless = Boolean(process.env.VERCEL) || process.env.SERVERLESS_API === '1';

/** @type {import('next').NextConfig} */
const config = {
  poweredByHeader: false,
  devIndicators: false,
  // ชุดที่แชร์ให้คนอื่นลอง (scripts/share.mjs) สร้างแยกโฟลเดอร์ ไม่ปนกับที่ใช้จริง
  distDir: process.env.NEXT_DIST_DIR || '.next',
  // ให้หน้าเว็บเรียก /api บนพอร์ตเดียวกัน แล้วส่งต่อไปหลังบ้าน Express
  async rewrites() {
    return serverless ? [] : [{ source: '/api/:path*', destination: `http://127.0.0.1:${apiPort}/api/:path*` }];
  },
  serverExternalPackages: ['express', 'fflate', 'qrcode'],
  outputFileTracingIncludes: { '/api/[...path]': ['./api-core/**/*'] },
};

export default config;
