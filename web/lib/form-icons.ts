import {
  Activity,
  BriefcaseMedical,
  ClipboardList,
  Cylinder,
  Flashlight,
  Gauge,
  HeartPlus,
  HeartPulse,
  Waves,
  Wind,
  Zap,
  type LucideIcon,
} from 'lucide-react';

/** ไอคอนประจำแบบฟอร์ม (ตาม id ใน forms.json) */
export const ICONS: Record<string, LucideIcon> = {
  clipboard: ClipboardList, medical: BriefcaseMedical,
  f01: Flashlight, // Laryngoscope
  f02: HeartPulse, // LifePak
  f03: Zap, // Defibrillator Philips
  f04: BriefcaseMedical, // เครื่องมือหอผู้ป่วย
  f05: Activity, // EKG
  f06: Waves, // Ultrasound
  f07: Gauge, // O₂ Sat
  f09: Wind, // Suction
  f10: HeartPlus, // Auto CPR
  f11: Cylinder, // ถัง O₂
};

export const formIcon = (id: string): LucideIcon => ICONS[id] ?? ClipboardList;

export const ICON_OPTIONS = [
  {value:'clipboard',label:'คลิปบอร์ด',icon:ClipboardList}, {value:'medical',label:'กระเป๋าแพทย์',icon:BriefcaseMedical},
  {value:'f01',label:'ไฟฉาย',icon:Flashlight}, {value:'f02',label:'หัวใจ',icon:HeartPulse},
  {value:'f03',label:'สายฟ้า',icon:Zap}, {value:'f05',label:'คลื่นหัวใจ',icon:Activity},
  {value:'f06',label:'คลื่นเสียง',icon:Waves}, {value:'f07',label:'มาตรวัด',icon:Gauge},
  {value:'f09',label:'ลม',icon:Wind}, {value:'f10',label:'หัวใจช่วยชีวิต',icon:HeartPlus}, {value:'f11',label:'ถัง',icon:Cylinder},
];
