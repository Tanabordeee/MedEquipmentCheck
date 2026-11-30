/** ข้อผิดพลาดที่ตั้งใจส่งกลับให้หน้าเว็บ พร้อม HTTP status */
export class AppError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const notFound = (what = 'ไม่พบข้อมูล') => new AppError(404, what);
export const badRequest = (message) => new AppError(400, message);
export const conflict = (message, details) => new AppError(409, message, details);
