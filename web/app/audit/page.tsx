'use client';

import { ArrowRight, ChevronDown, History, RefreshCw, Search, Users, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Dropdown } from '@/components/Dropdown';
import { useApp } from '@/components/Providers';
import { Button, EmptyState, Spinner, inputClass } from '@/components/ui';
import { api } from '@/lib/api';
import { periodName } from '@/lib/thai';
import type { Account, AuditChange, AuditEntry, AuditPage } from '@/lib/types';

const time = (iso: string) => new Intl.DateTimeFormat('th-TH', {
  dateStyle: 'medium', timeStyle: 'medium', timeZone: 'Asia/Bangkok',
}).format(new Date(iso));
const initial = { q: '', userId: '', action: '', from: '', to: '' };

function Changes({ changes }: { changes: AuditChange[] }) {
  return (
    <ul className="max-h-96 space-y-3 overflow-y-auto rounded-2xl bg-fill p-4">
      {changes.map((change, index) => (
        <li key={`${change.key ?? change.label}-${index}`} className="space-y-2 border-b border-line pb-3 last:border-0 last:pb-0">
          <p className="text-sm font-semibold break-words">{change.label}</p>
          <div className="grid gap-2 text-sm sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-center">
            <p className="min-w-0 rounded-xl bg-surface px-3 py-2 break-words whitespace-pre-wrap"><span className="mr-2 text-xs text-muted">ก่อน</span>{change.beforeText || 'ว่าง'}</p>
            <ArrowRight className="hidden size-4 text-muted sm:block" aria-hidden />
            <p className="min-w-0 rounded-xl bg-accent-soft px-3 py-2 break-words whitespace-pre-wrap"><span className="mr-2 text-xs text-muted">หลัง</span>{change.afterText || 'ว่าง'}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

function Entry({ entry, label }: { entry: AuditEntry; label: string }) {
  const details = entry.details;
  const record = details.record;
  const changed = (details.changes?.length ?? details.affectedVersions?.reduce((total, version) => total + version.changes.length, 0) ?? 0) + (details.omittedChanges ?? 0);
  const targetKey = details.changes?.find((change) => change.key && /^\d+!(?:[A-Z]+\d+|x\d+\.\d+\.\d+)$/.test(change.key))?.key;
  const url = record && entry.available ? `/forms/${record.formId}?${new URLSearchParams({
    m: String(record.month), y: String(record.year), r: String(record.id),
    v: String(details.exportedVersion ?? record.version), ...(targetKey ? { highlight: targetKey, source: 'audit' } : {}),
  })}` : null;
  return (
    <li className="rounded-[28px] border border-line bg-surface p-5 sm:p-6">
      <div className="grid gap-4 sm:grid-cols-[190px_minmax(0,1fr)]">
        <div className="space-y-1">
          <p className="font-bold break-words">{entry.actorName}</p>
          <p className="text-xs text-muted"><time dateTime={entry.createdAt}>{time(entry.createdAt)}</time></p>
        </div>
        <div className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full px-3 py-1 text-xs font-semibold ${/delete|clear_uses|failed/.test(entry.action) ? 'bg-bad/10 text-bad' : 'bg-accent-soft text-accent'}`}>{label}</span>
            {changed > 0 && <span className="text-xs text-muted">เปลี่ยน {changed} ช่อง/รายการ</span>}
          </div>
          <p className="font-semibold break-words">{entry.entityName}</p>
          {record && <p className="text-sm text-muted">ใบตรวจ #{record.id} · {periodName(record)} · เวอร์ชัน {details.exportedVersion ?? record.version}{details.previousVersion && ` (จากเวอร์ชัน ${details.previousVersion})`}</p>}
          {details.signatureName && <p className="text-sm text-muted">ลายเซ็นของ {details.signatureName}</p>}
          {details.restoredFromVersion && <p className="text-sm">กู้คืนข้อมูลจากเวอร์ชัน {details.restoredFromVersion}</p>}
          {details.recordIds && <p className="text-sm text-muted">ใบตรวจ {details.recordIds.map((id) => `#${id}`).join(', ')}</p>}
          <div className="flex flex-wrap items-center gap-3">
            {url && <Link href={url} className="text-sm font-semibold text-accent hover:underline">เปิดใบตรวจ{targetKey ? 'และไฮไลต์ช่อง' : ''} →</Link>}
            {!entry.available && <span className="text-xs text-muted">รายการต้นทางถูกลบถาวรแล้ว ประวัตินี้ยังคงอยู่</span>}
          </div>
          <details className="group rounded-2xl border border-line">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-4 text-sm font-semibold">
              ดูรายละเอียด <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            <div className="space-y-3 border-t border-line p-4">
              {details.changes && details.changes.length > 0 && <Changes changes={details.changes} />}
              {!!details.omittedChanges && <p className="text-sm text-muted">แสดง {details.changes?.length ?? 0} จาก {(details.changes?.length ?? 0) + details.omittedChanges} รายการ ที่เหลือไม่ถูกเก็บเพราะข้อมูลใหญ่เกินที่ Google Sheet เก็บได้</p>}
              {details.affectedVersions?.map((version) => <div key={version.version} className="space-y-2"><p className="text-sm font-semibold">เอาลายเซ็นออกจากเวอร์ชัน {version.version}</p><Changes changes={version.changes} /></div>)}
              {details.signature && <p className="text-sm">ลายเซ็น #{details.signature.id} · {details.signature.name} · {details.signature.width} × {details.signature.height} พิกเซล · {details.signature.archived ? 'ลบแล้ว' : 'ใช้งานอยู่'}</p>}
              {details.signatureMode && <p className="text-sm">รูปแบบส่งออก: {({none: 'ไม่มีลายเซ็น', fit: 'ลายเซ็นพอดีช่อง', tall: 'ลายเซ็นแนวตั้ง'})[details.signatureMode]}</p>}
              {details.deleted !== undefined && <p className="text-sm">ล้างอัตโนมัติ {details.deleted} รายการ · เก่ากว่า {details.cutoff ? time(details.cutoff) : '2 เดือน'}</p>}
              {details.reason && <p className="text-sm">{details.reason}</p>}
              {details.comment && <p className="text-sm whitespace-pre-wrap">บันทึกช่วยจำ: {details.comment}</p>}
              {record?.note && <p className="text-sm whitespace-pre-wrap">หมายเหตุใบตรวจ: {record.note}</p>}
              {details.request && <p className="text-xs text-muted break-all">คำขอ: {details.request.method} {details.request.path}</p>}
              <p className="text-xs text-muted">รายการประวัติ #{entry.id}</p>
            </div>
          </details>
        </div>
      </div>
    </li>
  );
}

export default function AuditLog() {
  const { fail } = useApp();
  const [filters, setFilters] = useState(initial);
  const [users, setUsers] = useState<Account[]>([]);
  const [page, setPage] = useState<AuditPage | null>(null);
  const [actions, setActions] = useState<AuditPage['actions']>([]);
  const [loading, setLoading] = useState(true);
  const [moreLoading, setMoreLoading] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const query = JSON.stringify(filters);
  const requestKey = `${query}:${reload}`;
  const activeQuery = useRef(requestKey);
  activeQuery.current = requestKey;

  useEffect(() => { let cancelled = false; api.users().then((list) => !cancelled && setUsers(list)).catch(fail); return () => { cancelled = true; }; }, [fail]);
  useEffect(() => {
    let cancelled = false;
    setLoading(true); setError(''); setPage(null);
    const timer = setTimeout(() => {
      api.audit({ ...JSON.parse(query), limit: 30 }).then((result) => {
        if (cancelled) return;
        setPage(result); setActions(result.actions); setLoading(false);
      }).catch((error: Error) => { if (!cancelled) { setError(error.message); setLoading(false); } });
    }, 200);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [query, reload]);

  const more = async () => {
    if (!page?.nextCursor || moreLoading) return;
    const snapshot = requestKey;
    setMoreLoading(true);
    try {
      const result = await api.audit({ ...filters, before: page.nextCursor, limit: 30 });
      if (activeQuery.current === snapshot) setPage((previous) => previous ? { ...result, items: [...previous.items, ...result.items.filter((item) => !previous.items.some((old) => old.id === item.id))] } : previous);
    } catch (error) { fail(error); } finally { setMoreLoading(false); }
  };
  const update = (key: keyof typeof initial, value: string) => setFilters((previous) => ({ ...previous, [key]: value }));
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div><h1 className="text-[28px] font-bold sm:text-[34px]">ประวัติการใช้งาน</h1><p className="mt-2 text-sm text-muted">ใครทำอะไร ที่ไหน และเปลี่ยนอะไรบ้าง · เวลาไทย (UTC+7)</p></div>
        <Button onClick={() => setReload((value) => value + 1)} disabled={loading}><RefreshCw className="size-4" aria-hidden /> รีเฟรช</Button>
      </div>
      <div role="search" className="space-y-3 rounded-3xl bg-fill p-4 sm:p-5">
        <div className="relative"><Search className="absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted" aria-hidden /><input className={`${inputClass} !pl-12`} aria-label="ค้นหาประวัติ" placeholder="ค้นหาชื่อผู้ใช้ ใบตรวจ ลายเซ็น หรือข้อมูลที่เปลี่ยน" value={filters.q} onChange={(event) => update('q', event.target.value)} /></div>
        <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Dropdown label="ผู้ทำรายการ" value={filters.userId} onChange={(value) => update('userId', value)} options={[{value: '', label: 'ผู้ใช้ทุกคน', icon: Users}, ...users.map((user) => ({value: String(user.id), label: user.name, icon: Users}))]} />
          <Dropdown label="ประเภทกิจกรรม" value={filters.action} onChange={(value) => update('action', value)} options={[{value: '', label: 'ทุกกิจกรรม', icon: History}, ...actions]} />
          <label className="space-y-1 text-xs font-semibold text-muted"><span className="pl-2">ตั้งแต่วันที่</span><input type="date" aria-label="ตั้งแต่วันที่" className={inputClass} value={filters.from} onChange={(event) => update('from', event.target.value)} /></label>
          <label className="space-y-1 text-xs font-semibold text-muted"><span className="pl-2">ถึงวันที่</span><input type="date" aria-label="ถึงวันที่" className={inputClass} value={filters.to} onChange={(event) => update('to', event.target.value)} /></label>
        </div>
        {Object.values(filters).some(Boolean) && <Button onClick={() => setFilters(initial)}><X className="size-4" aria-hidden /> ล้างตัวกรอง</Button>}
      </div>
      {loading ? <Spinner label="กำลังโหลดประวัติ" /> : error ? <div role="alert" className="space-y-3 rounded-3xl bg-bad/10 p-5 text-bad"><p>{error}</p><Button onClick={() => setReload((value) => value + 1)}>ลองใหม่</Button></div> : page && <>
        <div className="flex flex-wrap items-center justify-between gap-3 px-1 text-sm"><p className="font-semibold">{page.total.toLocaleString('th-TH')} รายการ</p><p className="text-xs text-muted">เริ่มบันทึก {time(page.startedAt)} · ล้างรายการที่เก่ากว่า 2 เดือนอัตโนมัติทุก 2 เดือน</p></div>
        {!page.items.length ? <EmptyState icon={History} title="ไม่พบประวัติการใช้งาน" /> : <ol className="space-y-3">{page.items.map((entry) => <Entry key={entry.id} entry={entry} label={actions.find((action) => action.value === entry.action)?.label ?? entry.action} />)}</ol>}
        {page.nextCursor && <div className="flex justify-center"><Button disabled={moreLoading} onClick={() => void more()}>{moreLoading ? 'กำลังโหลด' : 'ดูเพิ่มเติม'}</Button></div>}
      </>}
    </div>
  );
}
