import { NextResponse, type NextRequest } from 'next/server';

const LOCAL_HOST = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/;

// เปิดได้จากเครื่องนี้เท่านั้น (กันเว็บภายนอกใช้เทคนิค DNS rebinding อ่านข้อมูล)
export function proxy(request: NextRequest) {
  if (!LOCAL_HOST.test(request.headers.get('host') ?? '')) {
    return new NextResponse('Forbidden', { status: 403 });
  }
  return NextResponse.next();
}
