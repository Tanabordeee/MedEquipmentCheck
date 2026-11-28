'use client';

import { FolderOpen, History, ListChecks, Pencil, Plus, Settings2, QrCode, Signature } from 'lucide-react';
import { motion } from 'motion/react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useDraftForms } from '@/lib/drafts';
import { formIcon } from '@/lib/form-icons';
import { useApp } from './Providers';
import { CreateFormDialog } from './CreateFormDialog';
import { ManageTabsDialog } from './ManageTabsDialog';
import { UserMenu } from './UserMenu';

const NAV = [
  { href: '/forms/f01', match: '/forms', label: 'ใบตรวจ', icon: ListChecks },
  { href: '/records', match: '/records', label: 'แฟ้มบันทึก', icon: FolderOpen },
  { href: '/signatures', match: '/signatures', label: 'ลายเซ็น', icon: Signature },
  { href: '/audit', match: '/audit', label: 'ประวัติการใช้งาน', icon: History },
  { href: '/connect', match: '/connect', label: 'เชื่อมต่อมือถือ', icon: QrCode },
];

function FormTabs() {
  const { forms } = useApp();
  const pathname = usePathname();
  const params = useSearchParams();
  const drafts = useDraftForms().split(',');
  const strip = useRef<HTMLDivElement>(null);
  const [adding, setAdding] = useState(false);
  const [managing, setManaging] = useState(false);

  useEffect(() => {
    strip.current
      ?.querySelector('[aria-current="page"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [pathname]);

  // คงเดือน/ปีที่เลือกไว้เมื่อสลับแท็บ
  const period = new URLSearchParams();
  for (const key of ['m', 'y']) {
    const value = params.get(key);
    if (value) period.set(key, value);
  }
  const suffix = period.size ? `?${period}` : '';

  return (
    <nav aria-label="แบบฟอร์ม" className="form-tabs-shell border-b border-line">
      <div className="mx-auto flex max-w-[1520px] items-center justify-between gap-3 px-4 pt-3 sm:px-8">
        <span className="text-xs font-semibold text-ink-2">แบบฟอร์มตรวจ</span>
        <button type="button" onClick={() => setManaging(true)} className="mobile-hidden secondary-button press inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold text-ink"><Settings2 className="size-4" aria-hidden />จัดการแท็บ</button>
      </div>
      <div ref={strip} className="no-scrollbar overflow-x-auto">
        <div className="form-tabs-strip mx-auto flex w-max gap-2 px-4 py-4 sm:gap-2.5 sm:px-8">
          {forms.filter(form => !form.hidden).map((form) => {
            const active = pathname === `/forms/${form.id}`;
            const Icon = formIcon(form.icon ?? form.id);
            return (
              <Link
                key={form.id}
                href={`/forms/${form.id}${suffix}`}
                aria-current={active ? 'page' : undefined}
                title={`${form.no} ${form.name}`}
                className="form-tab press group flex w-24 shrink-0 flex-col items-center gap-2 rounded-3xl py-1"
              >
                <span
                  className={`form-tab-icon relative grid size-13 place-items-center rounded-full ${
                    active ? 'text-accent' : 'text-ink'
                  }`}
                >
                  {active && <motion.span layoutId="form-tab" className="absolute inset-0 rounded-full bg-accent-soft" />}
                  <Icon className="relative size-6" strokeWidth={1.7} aria-hidden />
                  {drafts.includes(form.id) && (
                    <span className="absolute -top-0.5 -right-0.5 grid size-5 place-items-center rounded-full border-2 border-surface bg-accent text-on-ink">
                      <Pencil className="size-2.5" strokeWidth={3} aria-hidden />
                      <span className="sr-only">มีการแก้ไขที่ยังไม่บันทึก</span>
                    </span>
                  )}
                </span>
                <span
                  className={`max-w-full truncate text-xs ${active ? 'font-bold text-ink' : 'font-medium text-muted'}`}
                >
                  {form.short}
                </span>
              </Link>
            );
          })}
          <button type="button" aria-label="เพิ่มแท็บ" onClick={() => setAdding(true)} className="mobile-hidden press flex w-24 shrink-0 flex-col items-center gap-2 rounded-3xl py-1">
            <span className="grid size-13 place-items-center rounded-full border-2 border-dashed border-line"><Plus className="size-6" aria-hidden /></span><span className="text-xs font-semibold">เพิ่มแท็บ</span>
          </button>

        </div>
      </div>
      <ManageTabsDialog open={managing} onClose={() => setManaging(false)} />
      <CreateFormDialog open={adding} onClose={() => setAdding(false)} />
    </nav>
  );
}

export function TopBar() {
  const pathname = usePathname();
  const { forms } = useApp();
  const home = `/forms/${forms.find(form => !form.hidden)?.id ?? 'f01'}`;
  const [hostComputer,setHostComputer] = useState(false);
  useEffect(()=>setHostComputer(['localhost','127.0.0.1','[::1]'].includes(window.location.hostname)),[]);
  return (
    <>
      <header className="app-header material sticky top-0 z-40 border-b border-line">
        <div className="mx-auto flex h-[72px] max-w-[1520px] items-center justify-between gap-2 px-3 sm:gap-4 sm:px-8">
          <Link href={home} aria-label="หน้าแรก" className="press flex items-center gap-3 rounded-xl">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icon.svg" alt="" width={36} height={36} className="size-8 sm:size-9" />
            <span className="hidden text-[17px] font-bold md:block">ใบตรวจเครื่องมือแพทย์</span>
          </Link>
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <nav aria-label="เมนูหลัก" className="main-nav flex gap-1 rounded-full p-1">
              {NAV.map(({ href, match, label, icon: Icon }) => {
                const active = pathname.startsWith(match);
                const mobileHidden = ['/records', '/signatures', '/audit'].includes(match);
                return (
                  <Link
                    key={href}
                    href={match === '/forms' ? home : href}
                    aria-label={label}
                    title={label}
                    aria-current={active ? 'page' : undefined}
                    className={`${mobileHidden ? 'mobile-hidden' : ''} ${match === '/connect' && !hostComputer ? 'sm:hidden' : ''} press relative flex min-h-11 min-w-9 items-center justify-center gap-2 rounded-full px-2 sm:min-w-10 sm:px-4 text-[13px] font-semibold ${
                      active ? 'text-ink' : 'text-muted hover:text-ink'
                    }`}
                  >
                    <Icon className="relative size-4.5" aria-hidden />
                    <span className="relative hidden xl:block">{label}</span>
                  </Link>
                );
              })}
            </nav>
            <UserMenu />
          </div>
        </div>
      </header>
      {pathname.startsWith('/forms') && <FormTabs />}
    </>
  );
}
