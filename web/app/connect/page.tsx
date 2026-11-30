'use client';
import { Check, Copy, Download, ExternalLink, LoaderCircle, QrCode, RefreshCw, Wifi } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import type { ConnectionStatus } from '@/lib/types';
import { Button } from '@/components/ui';
export default function ConnectPage() {
  const [info,setInfo]=useState<ConnectionStatus|null>(null),[error,setError]=useState(''),[copied,setCopied]=useState(false);
  const load=async()=>{try{setInfo(await api.connection());setError('');}catch(error){setError((error as Error).message);}};
  useEffect(()=>{let alive=true;const check=async()=>{try{const next=await api.connection();if(alive){setInfo(next);setError('');}}catch(error){if(alive)setError((error as Error).message);}};void check();const timer=setInterval(check,2500);return()=>{alive=false;clearInterval(timer);};},[]);
  const ready=!!info?.publicUrl;
  return <div className="mx-auto max-w-4xl space-y-6">
    <div><h1 className="flex items-center gap-3 text-[28px] font-bold sm:text-[34px]"><QrCode className="size-8" aria-hidden/> เชื่อมต่อมือถือ</h1><p className="mt-2 text-sm text-muted">สแกน QR เพื่อเปิดใบตรวจจากมือถือ แล้วเข้าสู่ระบบด้วยบัญชีของคุณ</p></div>
    <div className="grid gap-6 rounded-[32px] border border-line bg-surface p-5 sm:p-8 md:grid-cols-[300px_minmax(0,1fr)]">
      <div className="flex flex-col items-center gap-4">
        <div className="grid aspect-square w-full max-w-[300px] place-items-center overflow-hidden rounded-3xl border border-line bg-white p-4">
          {ready ? <img src={`/api/connection/qr.svg?url=${encodeURIComponent(info!.publicUrl!)}`} alt="QR code เข้าเว็บไซต์ใบตรวจ" className="h-full w-full object-contain"/> : <div className="space-y-3 p-4 text-center text-muted"><LoaderCircle className="mx-auto size-9 animate-spin"/><p className="text-sm">{info?.status==='stopped'?'รอเปิดการเชื่อมต่อ':'กำลังเตรียมลิงก์และ QR code'}</p></div>}
        </div>
        {ready&&<a className="press flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-ink px-5 text-sm font-semibold text-on-ink" href="/api/connection/qr.png" download="medical-equipment-qr.png"><Download className="size-4"/> ดาวน์โหลด QR code (PNG)</a>}
      </div>
      <div className="min-w-0 space-y-5">
        <div className={`flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold ${ready?'bg-ok/10 text-ok':'bg-fill text-muted'}`}><Wifi className="size-4"/>{ready?'พร้อมให้มือถือเข้าใช้งาน':info?.status==='error'?'กำลังลองเชื่อมต่อใหม่':'กำลังเปิดการเชื่อมต่อ'}</div>
        {ready?<><p className="text-sm font-semibold">ลิงก์เว็บไซต์</p><p className="rounded-2xl bg-fill p-4 text-sm break-all">{info!.publicUrl}</p><div className="flex flex-wrap gap-2"><Button onClick={async()=>{try{await navigator.clipboard.writeText(info!.publicUrl!);setCopied(true);setTimeout(()=>setCopied(false),2500);}catch{setError('คัดลอกไม่สำเร็จ กดค้างที่ลิงก์ด้านบนเพื่อคัดลอก');}}}>{copied?<Check className="size-4"/>:<Copy className="size-4"/>}{copied?'คัดลอกแล้ว':'คัดลอกลิงก์'}</Button><a href={info!.publicUrl!} target="_blank" rel="noreferrer" className="press flex min-h-12 items-center gap-2 rounded-full border border-line px-5 text-sm font-semibold"><ExternalLink className="size-4"/> เปิดเว็บไซต์</a></div></>:<><p className="text-sm text-muted break-words">{info?.message??'รอสักครู่ โปรแกรมกำลังเริ่มทำงาน'}</p><Button onClick={()=>void load()}><RefreshCw className="size-4"/> ตรวจอีกครั้ง</Button></>}
        {error&&<p role="alert" className="rounded-2xl bg-bad/10 p-3 text-sm text-bad">{error}</p>}
        <div className="space-y-2 rounded-2xl bg-fill p-4 text-sm text-muted"><p>1. ใช้กล้องมือถือสแกน QR code</p><p>2. สมัครหรือเข้าสู่ระบบ แล้วเลือกใบตรวจ</p><p>3. กดช่องเพื่อทำเครื่องหมาย และกดบันทึก</p></div>
        <p className="text-xs text-muted">{ready&&info?.provider?`เชื่อมผ่าน ${info.provider} `:''}{ready&&info?.note?`${info.note} `:'ลิงก์เปลี่ยนเมื่อเปิด Tunnel ใหม่ '}คงหน้าต่างโปรแกรมและเครื่องนี้ไว้ระหว่างใช้งาน</p>
        <Link href="/forms/f01" className="inline-flex min-h-12 items-center rounded-full bg-accent-soft px-5 text-sm font-semibold text-accent">เข้าใบตรวจบนเครื่องนี้ →</Link>
      </div>
    </div>
  </div>;
}
