export const THAI_MONTHS = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
];

export type Period = { month: number; year: number };

export const periodName = ({ month, year }: Period) => `${THAI_MONTHS[month - 1]} ${year}`;

export const today = () => {
  const now = new Date();
  return { day: now.getDate(), month: now.getMonth() + 1, year: now.getFullYear() + 543 };
};

export const daysInMonth = ({ month, year }: Period) =>
  new Date(year - 543, month, 0).getDate();

export const isWeekend = ({ month, year }: Period, day: number) =>
  new Date(year - 543, month - 1, day).getDay() % 6 === 0;

const WEEKDAYS = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];

export const weekdayShort = ({ month, year }: Period, day: number) =>
  WEEKDAYS[new Date(year - 543, month - 1, day).getDay()];

export const shiftPeriod = ({ month, year }: Period, delta: number): Period => {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
};

export const yearOptions = (selected: number) => {
  const now = today().year;
  const from = Math.min(selected, now - 5);
  const to = Math.max(selected, now + 2);
  return Array.from({ length: to - from + 1 }, (_, i) => to - i);
};

const pad = (n: number) => String(n).padStart(2, '0');

/** วันที่และเวลาแบบเต็ม ไม่ใช้ตัวย่อ */
export const formatDateTime = (iso: string) => {
  const d = new Date(iso);
  return `${d.getDate()} ${THAI_MONTHS[d.getMonth()]} ${d.getFullYear() + 543} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
