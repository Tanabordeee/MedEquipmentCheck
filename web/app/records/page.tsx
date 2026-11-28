'use client';

import {
  ArrowRight,
  BadgeCheck,
  CalendarCheck,
  CalendarDays,
  Calendar,
  CircleCheck,
  CircleDashed,
  Clock,
  Download,
  File,
  Files,
  FolderOpen,
  FunnelX,
  History,
  Layers,
  LayoutGrid,
  ListFilter,
  Pencil,
  PenLine,
  RotateCcw,
  Search,
  SearchX,
  SquareCheck,
  StickyNote,
  Trash2,
  TriangleAlert,
  Users,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { Dropdown } from '@/components/Dropdown';
import { ExportDialog, type ExportScope } from '@/components/ExportDialog';
import { useApp } from '@/components/Providers';
import { RecordDialog } from '@/components/RecordDialog';
import { SelectionBar, SelectionButton } from '@/components/SelectionBar';
import { StatBadges } from '@/components/StatBadges';
import { VersionsSheet } from '@/components/editor/VersionsSheet';
import { Badge, Button, EmptyState, IconButton, Segmented, Spinner, inputClass } from '@/components/ui';
import { api, exportUrl } from '@/lib/api';
import { clearDraft, getDraft } from '@/lib/drafts';
import { formIcon } from '@/lib/form-icons';
import { THAI_MONTHS, formatDateTime, periodName, today, yearOptions } from '@/lib/thai';
import type { Account, RecordSummary } from '@/lib/types';

const FILTERS = ['q', 'formId', 'month', 'year', 'status', 'userId'] as const;

const STATUS = [
  { value: 'empty', label: 'ยังว่าง', icon: CircleDashed },
  { value: 'filled', label: 'มีการตรวจแล้ว', icon: CalendarCheck },
  { value: 'issues', label: 'มีรายการผิดปกติ', icon: TriangleAlert },
  { value: 'unsigned', label: 'ยังเซ็นไม่ครบ', icon: PenLine },
  { value: 'complete', label: 'ตรวจและเซ็นครบ', icon: BadgeCheck },
];

const editorLink = (r: RecordSummary, version?: number) =>
  `/forms/${r.formId}?m=${r.month}&y=${r.year}&r=${r.id}${version ? `&v=${version}` : ''}`;

function Records() {
  const { forms, toast, fail, confirm } = useApp();
  const router = useRouter();
  const params = useSearchParams();
  const trash = params.get('deleted') === '1';
  const filters = Object.fromEntries(FILTERS.map((k) => [k, params.get(k) ?? ''])) as Record<
    (typeof FILTERS)[number],
    string
  >;
  const queryKey = params.toString();

  const [users, setUsers] = useState<Account[]>([]);
  const [records, setRecords] = useState<RecordSummary[] | null>(null);
  const [search, setSearch] = useState(filters.q);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [reload, setReload] = useState(0);
  const [editing, setEditing] = useState<RecordSummary | null>(null);
  const [historyOf, setHistoryOf] = useState<RecordSummary | null>(null);
  const [scopes, setScopes] = useState<ExportScope[] | null>(null);
  const [working, setWorking] = useState(false);

  const setParam = useCallback(
    (key: string, value: string) => {
      const next = new URLSearchParams(window.location.search);
      if (key === 'userId') next.delete('signatureId');
      if (value) next.set(key, value);
      else next.delete(key);
      router.replace(`/records${next.size ? `?${next}` : ''}`, { scroll: false });
    },
    [router],
  );

  useEffect(() => {
    if (params.has('signatureId')) setParam('signatureId', '');
  }, [params, setParam]);

  useEffect(() => {
    let cancelled = false;
    api.users().then((list) => !cancelled && setUsers(list)).catch(fail);
    return () => { cancelled = true; };
  }, [fail]);

  useEffect(() => {
    if (search === filters.q) return;
    const timer = setTimeout(() => setParam('q', search), 200);
    return () => clearTimeout(timer);
  }, [search, filters.q, setParam]);

  useEffect(() => {
    let cancelled = false;
    api
      .records(Object.fromEntries(new URLSearchParams(queryKey)))
      .then((list) => {
        if (cancelled) return;
        setRecords(list);
        setPicked((old) => new Set(list.filter((r) => old.has(r.id)).map((r) => r.id)));
      })
      .catch(fail);
    return () => {
      cancelled = true;
    };
  }, [queryKey, reload, fail]);

  const refresh = () => setReload((n) => n + 1);
  const formOf = (id: string) => forms.find((f) => f.id === id);
  const filtering = FILTERS.some((k) => filters[k]);

  const exportOne = (r: RecordSummary, version?: number) =>
    setScopes([
      {
        id: 'one',
        label: version ? `เวอร์ชัน ${version}` : 'ใบนี้',
        icon: version ? History : File,
        notice: !version && getDraft(r.id) ? 'ไฟล์ไม่รวมการแก้ไขที่ยังไม่บันทึก' : undefined,
        url: (mode) => exportUrl.record(r.id, mode, version),
      },
    ]);

  const exportMany = () => {
    const list = records ?? [];
    setScopes([
      {
        id: 'picked',
        label: 'ที่เลือก',
        icon: SquareCheck,
        detail: `${picked.size} ใบ`,
        disabled: !picked.size,
        url: (mode) => exportUrl.many({ ids: [...picked].join(',') }, mode),
      },
      {
        id: 'filtered',
        label: 'ที่กรอง',
        icon: ListFilter,
        detail: filtering ? `${list.length} ใบ` : 'ยังไม่กรอง',
        disabled: !filtering || !list.length,
        url: (mode) => exportUrl.many(filters, mode),
      },
      {
        id: 'all',
        label: 'ทั้งหมด',
        icon: Layers,
        detail: 'ทุกเดือน',
        url: (mode) => exportUrl.many({}, mode),
      },
    ]);
  };

  const remove = async (r: RecordSummary) => {
    try {
      await api.trashRecord(r.id);
      refresh();
      toast('ย้ายลงถังขยะแล้ว', {
        action: { label: 'เลิกทำ', run: () => void api.untrashRecord(r.id).then(refresh, fail) },
      });
    } catch (error) {
      fail(error);
    }
  };

  const untrash = async (r: RecordSummary) => {
    try {
      await api.untrashRecord(r.id);
      refresh();
      toast('กู้คืนแล้ว');
    } catch (error) {
      fail(error);
    }
  };

  const destroy = async (r: RecordSummary) => {
    const ok = await confirm({
      title: 'ลบถาวร?',
      message: `${formOf(r.formId)?.short} ${periodName(r)} และทุกเวอร์ชันจะหายไป กู้คืนไม่ได้`,
      confirm: 'ลบถาวร',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.destroyRecord(r.id);
      clearDraft(r.id);
      refresh();
      toast('ลบถาวรแล้ว');
    } catch (error) {
      fail(error);
    }
  };

  const allPicked = !!records?.length && records.every((r) => picked.has(r.id));

  /* ---------- จัดการหลายใบ ---------- */

  const chosen = () => (records ?? []).filter((r) => picked.has(r.id));

  /** ทำทีละใบ ใบที่ไม่สำเร็จไม่ทำให้ใบอื่นหยุด และยังถูกเลือกค้างไว้ คืนใบที่สำเร็จ */
  const each = async (list: RecordSummary[], work: (r: RecordSummary) => Promise<unknown>) => {
    setWorking(true);
    const done: RecordSummary[] = [];
    const failed: number[] = [];
    let problem: unknown;
    for (const r of list) {
      try {
        await work(r);
        done.push(r);
      } catch (error) {
        failed.push(r.id);
        problem ??= error;
      }
    }
    setWorking(false);
    setPicked(new Set(failed));
    refresh();
    if (problem) fail(problem);
    return done;
  };

  const removePicked = async () => {
    const done = await each(chosen(), (r) => api.trashRecord(r.id));
    if (!done.length) return;
    toast(`ย้ายลงถังขยะ ${done.length} ใบ`, {
      action: { label: 'เลิกทำ', run: () => void each(done, (r) => api.untrashRecord(r.id)) },
    });
  };

  const untrashPicked = async () => {
    const done = await each(chosen(), (r) => api.untrashRecord(r.id));
    if (done.length) toast(`กู้คืน ${done.length} ใบ`);
  };

  const destroyPicked = async () => {
    const list = chosen();
    const ok = await confirm({
      title: `ลบถาวร ${list.length} ใบ?`,
      message: 'ใบที่เลือกและทุกเวอร์ชันจะหายไป กู้คืนไม่ได้',
      confirm: 'ลบถาวร',
      danger: true,
    });
    if (!ok) return;
    const done = await each(list, async (r) => {
      await api.destroyRecord(r.id);
      clearDraft(r.id);
    });
    if (done.length) toast(`ลบถาวรแล้ว ${done.length} ใบ`);
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-5">
        <h1 className="text-[34px] leading-snug font-bold">แฟ้มบันทึก</h1>
        <div className="flex flex-wrap items-center gap-3">
          <Segmented
            label="มุมมอง"
            value={trash ? 'trash' : 'live'}
            onChange={(v) => {
              setPicked(new Set());
              setRecords(null);
              setParam('deleted', v === 'trash' ? '1' : '');
            }}
            options={[
              { value: 'live', label: 'ทั้งหมด', icon: Files },
              { value: 'trash', label: 'ถังขยะ', icon: Trash2 },
            ]}
          />
          {!trash && (
            <>
              <IconButton label="Export หลายไฟล์" className="bg-fill hover:!bg-fill-strong" onClick={exportMany}>
                <Download className="size-5" aria-hidden />
              </IconButton>
            </>
          )}
        </div>
      </div>

      <div role="search" className="space-y-3">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-5 size-5 -translate-y-1/2 text-muted" aria-hidden />
          <input
            type="search"
            aria-label="ค้นหา"
            className={`${inputClass} !min-h-14 !rounded-full !border-transparent !bg-fill !pl-14`}
            placeholder="ค้นหา"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:items-center">
          <Dropdown
            variant="pill"
            label="แบบฟอร์ม"
            active={!!filters.formId}
            className="sm:w-56"
            value={filters.formId}
            onChange={(v) => setParam('formId', v)}
            options={[
              { value: '', label: 'ทุกแบบฟอร์ม', icon: LayoutGrid },
              ...forms.map((f) => ({ value: f.id, label: f.short, detail: f.area, icon: formIcon(f.icon ?? f.id) })),
            ]}
          />
          <Dropdown
            variant="pill"
            label="เดือน"
            active={!!filters.month}
            className="sm:w-44"
            icon={Calendar}
            value={filters.month}
            onChange={(v) => setParam('month', v)}
            options={[
              { value: '', label: 'ทุกเดือน' },
              ...THAI_MONTHS.map((name, i) => ({ value: String(i + 1), label: name })),
            ]}
          />
          <Dropdown
            variant="pill"
            label="ปี"
            active={!!filters.year}
            className="sm:w-36"
            icon={CalendarDays}
            value={filters.year}
            onChange={(v) => setParam('year', v)}
            options={[
              { value: '', label: 'ทุกปี' },
              ...yearOptions(Number(filters.year) || today().year).map((y) => ({
                value: String(y),
                label: String(y),
              })),
            ]}
          />
          <Dropdown
            variant="pill"
            label="สถานะ"
            active={!!filters.status}
            className="sm:w-56"
            value={filters.status}
            onChange={(v) => setParam('status', v)}
            options={[{ value: '', label: 'ทุกสถานะ', icon: CircleCheck }, ...STATUS]}
          />
          <Dropdown
            variant="pill"
            label="ผู้ตรวจสอบ"
            active={!!filters.userId}
            className="sm:w-60"
            value={filters.userId}
            onChange={(v) => setParam('userId', v)}
            options={[
              { value: '', label: 'ผู้ตรวจสอบทุกคน', icon: Users },
              ...users.map((user) => ({ value: String(user.id), label: user.name, icon: Users })),
            ]}
          />
          {filtering && (
            <IconButton
              label="ล้างตัวกรอง"
              className="text-accent hover:!bg-accent-soft"
              onClick={() => {
                setSearch('');
                router.replace(trash ? '/records?deleted=1' : '/records', { scroll: false });
              }}
            >
              <FunnelX className="size-5 text-accent" aria-hidden />
            </IconButton>
          )}
        </div>
      </div>

      {!records && <Spinner />}

      {records?.length === 0 && (
        <EmptyState
          icon={filtering ? SearchX : trash ? Trash2 : FolderOpen}
          title={filtering ? 'ไม่พบใบตรวจ' : trash ? 'ถังขยะว่าง' : 'ยังไม่มีใบตรวจ'}
        >
          {!trash && !filtering && (
            <Link href="/" className="press rounded-full bg-ink px-6 py-3 font-semibold text-on-ink">เลือกแบบฟอร์มตรวจ</Link>
          )}
        </EmptyState>
      )}

      {!!records?.length && (
        <div className="space-y-3">
          <div className="flex min-h-11 items-center gap-3 px-5 sm:px-6">
            <label className="flex min-h-11 cursor-pointer items-center gap-5 text-[15px] font-semibold">
              <input
                type="checkbox"
                className="size-5 accent-(--accent)"
                checked={allPicked}
                ref={(box) => {
                  if (box) box.indeterminate = !allPicked && picked.size > 0;
                }}
                onChange={() => setPicked(allPicked ? new Set() : new Set(records.map((r) => r.id)))}
              />
              เลือกทั้งหมด
            </label>
            <span className="ml-auto tabular-nums">
              <Badge icon={Files}>{records.length} ใบ</Badge>
            </span>
          </div>
          <ul className="space-y-3">
            <AnimatePresence initial={false}>
              {records.map((r) => {
                const form = formOf(r.formId);
                const FormIcon = formIcon(formOf(r.formId)?.icon ?? r.formId);
                return (
                  <motion.li
                    key={r.id}
                    layout="position"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className={`flex flex-wrap items-center gap-x-5 gap-y-4 rounded-[28px] border px-5 py-5 sm:px-6 ${
                      picked.has(r.id) ? 'border-accent bg-accent-soft' : 'border-line'
                    }`}
                  >
                    <input
                      type="checkbox"
                      aria-label={`เลือก ${form?.short} ${periodName(r)} ${r.label}`}
                      className="size-5 cursor-pointer accent-(--accent)"
                      checked={picked.has(r.id)}
                      onChange={() =>
                        setPicked((old) => {
                          const next = new Set(old);
                          if (!next.delete(r.id)) next.add(r.id);
                          return next;
                        })
                      }
                    />
                    <span className="grid size-14 shrink-0 place-items-center rounded-full bg-fill">
                      <FormIcon className="size-6" strokeWidth={1.7} aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1 basis-40 space-y-1">
                      <p className="flex flex-wrap items-center gap-2 text-base font-bold">
                        {form?.name}
                        {r.label && <Badge tone="accent">{r.label}</Badge>}
                      </p>
                      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-muted">
                        <span className="flex items-center gap-1.5">
                          <Calendar className="size-3.5" aria-hidden />
                          {periodName(r)}
                        </span>
                        <span className="flex items-center gap-1.5">
                          <History className="size-3.5" aria-label="เวอร์ชัน" />
                          {r.version}
                        </span>
                        <span className="flex items-center gap-1.5">
                          {r.deletedAt ? (
                            <Trash2 className="size-3.5" aria-label="ลบเมื่อ" />
                          ) : (
                            <Clock className="size-3.5" aria-label="บันทึกเมื่อ" />
                          )}
                          {formatDateTime(r.deletedAt ?? r.savedAt)}
                        </span>
                      </p>
                      {r.note && (
                        <p className="flex items-center gap-1.5 text-[13px] text-muted">
                          <StickyNote className="size-3.5 shrink-0" aria-label="หมายเหตุ" />
                          <span className="line-clamp-1">{r.note}</span>
                        </p>
                      )}
                    </div>
                    <StatBadges stats={r.stats} />
                    <div className="ml-auto flex items-center gap-1">
                      {trash ? (
                        <>
                          <IconButton label="กู้คืน" className="bg-fill" onClick={() => void untrash(r)}>
                            <RotateCcw className="size-5" aria-hidden />
                          </IconButton>
                          <IconButton
                            label="ลบถาวร"
                            tipSide="end"
                            className="!text-bad hover:!bg-bad/10"
                            onClick={() => void destroy(r)}
                          >
                            <Trash2 className="size-5" aria-hidden />
                          </IconButton>
                        </>
                      ) : (
                        <>
                          <IconButton label="ประวัติ" onClick={() => setHistoryOf(r)}>
                            <History className="size-5" aria-hidden />
                          </IconButton>
                          <IconButton label="Export" onClick={() => exportOne(r)}>
                            <Download className="size-5" aria-hidden />
                          </IconButton>
                          <IconButton label="แก้ไขข้อมูล" onClick={() => setEditing(r)}>
                            <Pencil className="size-5" aria-hidden />
                          </IconButton>
                          <IconButton label="ลบ" className="!text-bad hover:!bg-bad/10" onClick={() => void remove(r)}>
                            <Trash2 className="size-5" aria-hidden />
                          </IconButton>
                          <Link
                            href={editorLink(r)}
                            aria-label="เปิด"
                            data-tip="เปิด"
                            data-tip-side="end"
                            className="press ml-2 grid size-12 place-items-center rounded-full bg-ink text-on-ink hover:bg-ink-2"
                          >
                            <ArrowRight className="size-5" aria-hidden />
                          </Link>
                        </>
                      )}
                    </div>
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ul>
        </div>
      )}

      <SelectionBar count={picked.size} onClear={() => setPicked(new Set())}>
        {trash ? (
          <>
            <SelectionButton tone="light" disabled={working} onClick={() => void untrashPicked()}>
              <RotateCcw className="size-4.5" aria-hidden /> กู้คืน
            </SelectionButton>
            <SelectionButton tone="danger" disabled={working} onClick={() => void destroyPicked()}>
              <Trash2 className="size-4.5" aria-hidden /> ลบถาวร
            </SelectionButton>
          </>
        ) : (
          <>
            <SelectionButton disabled={working} onClick={exportMany}>
              <Download className="size-4.5" aria-hidden /> Export
            </SelectionButton>
            <SelectionButton tone="danger" disabled={working} onClick={() => void removePicked()}>
              <Trash2 className="size-4.5" aria-hidden /> ลบ
            </SelectionButton>
          </>
        )}
      </SelectionBar>

      <RecordDialog
        open={!!editing}
        onClose={() => setEditing(null)}
        record={editing}
        defaults={editing ?? { formId: forms.find(form => !form.hidden)!.id, ...today() }}
        onDone={refresh}
      />
      <VersionsSheet
        open={!!historyOf}
        onClose={() => setHistoryOf(null)}
        record={historyOf}
        onView={(v) => router.push(editorLink(historyOf!, v === historyOf!.version ? undefined : v))}
        onRestore={async (version) => {
          const r = historyOf!;
          if (getDraft(r.id)) {
            const ok = await confirm({
              title: `กู้คืนเวอร์ชัน ${version}?`,
              message: 'การแก้ไขที่ยังไม่บันทึกจะหายไป',
              confirm: 'กู้คืน',
              danger: true,
              icon: RotateCcw,
            });
            if (!ok) return;
          }
          try {
            const restored = await api.restoreVersion(r.id, version);
            clearDraft(r.id);
            setHistoryOf(restored);
            refresh();
            toast(`กู้คืนเป็นเวอร์ชัน ${restored.version} แล้ว`);
          } catch (error) {
            fail(error);
          }
        }}
        onExport={(v) => {
          const r = historyOf!;
          setHistoryOf(null);
          exportOne(r, v);
        }}
      />
      <ExportDialog open={!!scopes} onClose={() => setScopes(null)} scopes={scopes ?? []} />
    </div>
  );
}

export default function Page() {
  return (
    <Suspense>
      <Records />
    </Suspense>
  );
}
