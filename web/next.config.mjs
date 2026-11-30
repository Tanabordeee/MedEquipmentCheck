/** @type {import('next').NextConfig} */
const config = {
  poweredByHeader: false,
  devIndicators: false,
  // API (Express) อยู่ใน api-core และถูกเรียกผ่าน app/api/[...path]/route.ts ข้อมูลเก็บใน Google Sheet
  serverExternalPackages: ['express', 'fflate'],
  outputFileTracingIncludes: { '/api/[...path]': ['./api-core/**/*'] },
};

export default config;
