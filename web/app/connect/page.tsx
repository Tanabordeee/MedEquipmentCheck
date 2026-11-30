'use client';
import { Check, Copy, Download, ExternalLink, LoaderCircle, QrCode } from 'lucide-react';
import Link from 'next/link';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui';

// QR ของลิงก์เว็บที่เปิดอยู่ตอนนี้ (สร้างในเบราว์เซอร์ ไม่ต้องเรียกหลังบ้าน)
export default function ConnectPage() {
  const [url, setUrl] = useState('');
  const [qr, setQr] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const origin = window.location.origin;
    setUrl(origin);
    QRCode.toDataURL(origin, { margin: 4, errorCorrectionLevel: 'M', width: 1024, color: { dark: '#111111', light: '#ffffff' } })
      .then(setQr)
      .catch(() => setError('สร้าง QR code ไม่สำเร็จ'));
  }, []);

  return <div className="mx-auto max-w-4xl space-y-6">
    <div><h1 className="flex items-center gap-3 text-[28px] font-bold sm:text-[34px]"><QrCode className="size-8" aria-hidden/> เชื่อมต่อมือถือ</h1><p className="mt-2 text-sm text-muted">สแกน QR เพื่อเปิดใบตรวจจากมือถือ แล้วเข้าสู่ระบบด้วยบัญชีของคุณ</p></div>
    <div className="grid gap-6 rounded-[32px] border border-line bg-surface p-5 sm:p-8 md:grid-cols-[300px_minmax(0,1fr)]">
      <div className="flex flex-col items-center gap-4">
        <div className="grid aspect-square w-full max-w-[300px] place-items-center overflow-hidden rounded-3xl border border-line bg-white p-4">
          {qr ? <img src={qr} alt="QR code เข้าเว็บไซต์ใบตรวจ" className="h-full w-full object-contain"/> : <LoaderCircle className="size-9 animate-spin text-muted" aria-hidden/>}
        </div>
        {qr && <a className="press flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-ink px-5 text-sm font-semibold text-on-ink" href={qr} download="medical-equipment-qr.png"><Download className="size-4"/> ดาวน์โหลด QR code (PNG)</a>}
      </div>
      <div className="min-w-0 space-y-5">
        <p className="text-sm font-semibold">ลิงก์เว็บไซต์</p>
        <p className="rounded-2xl bg-fill p-4 text-sm break-all">{url || '…'}</p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={async () => { try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { setError('คัดลอกไม่สำเร็จ กดค้างที่ลิงก์ด้านบนเพื่อคัดลอก'); } }}>{copied ? <Check className="size-4"/> : <Copy className="size-4"/>}{copied ? 'คัดลอกแล้ว' : 'คัดลอกลิงก์'}</Button>
          <a href={url} target="_blank" rel="noreferrer" className="press flex min-h-12 items-center gap-2 rounded-full border border-line px-5 text-sm font-semibold"><ExternalLink className="size-4"/> เปิดเว็บไซต์</a>
        </div>
        {error && <p role="alert" className="rounded-2xl bg-bad/10 p-3 text-sm text-bad">{error}</p>}
        <div className="space-y-2 rounded-2xl bg-fill p-4 text-sm text-muted"><p>1. ใช้กล้องมือถือสแกน QR code</p><p>2. สมัครหรือเข้าสู่ระบบ แล้วเลือกใบตรวจ</p><p>3. กดช่องเพื่อทำเครื่องหมาย และกดบันทึก</p></div>
        <Link href="/forms/f01" className="inline-flex min-h-12 items-center rounded-full bg-accent-soft px-5 text-sm font-semibold text-accent">เข้าใบตรวจ →</Link>
      </div>
    </div>
  </div>;
}
