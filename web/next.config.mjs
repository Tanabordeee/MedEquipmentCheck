const apiPort = process.env.API_PORT || 4310;

/** @type {import('next').NextConfig} */
const config = {
  poweredByHeader: false,
  devIndicators: false,
  // ชุดที่แชร์ให้คนอื่นลอง (scripts/share.mjs) สร้างแยกโฟลเดอร์ ไม่ปนกับที่ใช้จริง
  distDir: process.env.NEXT_DIST_DIR || '.next',
  // ให้หน้าเว็บเรียก /api บนพอร์ตเดียวกัน แล้วส่งต่อไปหลังบ้าน Express
  async rewrites() {
    return [{ source: '/api/:path*', destination: `http://127.0.0.1:${apiPort}/api/:path*` }];
  },
};

export default config;
