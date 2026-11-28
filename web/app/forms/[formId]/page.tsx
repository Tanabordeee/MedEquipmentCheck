'use client';

import { FilePlus2, FileQuestion, MapPin, Plus, Settings2, Sparkles } from 'lucide-react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { CareMascot } from '@/components/CareMascot';
import { PeriodPicker } from '@/components/PeriodPicker';
import { useApp } from '@/components/Providers';
import { DefaultEditor } from '@/components/editor/DefaultEditor';
import { RecordWorkspace } from '@/components/editor/RecordWorkspace';
import { Button, EmptyState, Segmented, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { periodName, today } from '@/lib/thai';
import type { Form, RecordSummary } from '@/lib/types';

const between = (value: string | null, min: number, max: number) => {
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};

function Editor({ form }: { form: Form }) {
  const { fail, toast } = useApp();
  const [defaultEditing, setDefaultEditing] = useState(false);
  const router = useRouter();
  const params = useSearchParams();
  const now = today();
  const month = between(params.get('m'), 1, 12) ?? now.month;
  const year = between(params.get('y'), 2400, 2800) ?? now.year;
  const wanted = between(params.get('r'), 1, Number.MAX_SAFE_INTEGER);
  const viewVersion = between(params.get('v'), 1, Number.MAX_SAFE_INTEGER);
  const highlightKey = params.get('highlight');
  const auditHighlight = params.get('source') === 'audit';
  const highlightedSignatureId = between(params.get('signature'), 1, Number.MAX_SAFE_INTEGER);

  const [list, setList] = useState<{ key: string; records: RecordSummary[] } | null>(null);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const editingDefault = defaultEditing || params.get('default') === '1' || form.defaultConfigured === false;
  const key = `${month}-${year}`;

  useEffect(() => {
    if (editingDefault) return;
    let cancelled = false;
    api
      .records({ formId: form.id, month, year })
      .then(async (records) => {
        if (!records.length && !wanted && !form.hidden) {
          const record = await api.ensureRecord(form.id, { month, year });
          records = [record];
        }
        if (wanted && viewVersion && !records.some((record) => record.id === wanted)) {
          const target = await api.record(wanted);
          if (target.formId === form.id && target.month === month && target.year === year) records = [...records, target];
        }
        if (!cancelled) setList({ key: `${month}-${year}`, records });
      })
      .catch(fail);
    return () => {
      cancelled = true;
    };
  }, [form.id, month, year, wanted, viewVersion, reload, fail, editingDefault, form.hidden]);

  const go = useCallback(
    (next: { m: number; y: number; r?: number | null; v?: number | null }) => {
      const query = new URLSearchParams({ m: String(next.m), y: String(next.y) });
      if (next.r) query.set('r', String(next.r));
      if (next.v) query.set('v', String(next.v));
      if (next.r === wanted && highlightKey) {
        query.set('highlight', highlightKey);
        if (auditHighlight) query.set('source', 'audit');
        if (highlightedSignatureId) query.set('signature', String(highlightedSignatureId));
      }
      router.replace(`/forms/${form.id}?${query}`, { scroll: false });
    },
    [router, form.id, wanted, highlightKey, highlightedSignatureId, auditHighlight],
  );

  const records = list?.key === key ? list.records : null;
  const selected = records?.find((r) => r.id === wanted) ?? records?.[0];

  const quickCreate = async () => {
    setBusy(true);
    try {
      const record = await api.createRecord({ formId: form.id, month, year, label: '', note: '' });
      toast('สร้างใบตรวจแล้ว');
      setReload((n) => n + 1);
      go({ m: month, y: year, r: record.id });
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  };

  const closeDefault = () => {
    setDefaultEditing(false);
    setReload(value => value + 1);
    const next = new URLSearchParams(params.toString()); next.delete('default');
    router.replace(`/forms/${form.id}?${next}`, {scroll:false});
  };
  if (editingDefault) return <DefaultEditor form={form} onDone={closeDefault} onCancel={closeDefault}/>;

  return (
    <div className="space-y-6">
      <div className="form-hero flex flex-wrap items-center justify-between gap-6">
        <div className="hero-copy min-w-0 space-y-2">
          <h1 className="text-[28px] leading-snug font-bold text-balance break-words sm:text-[34px]">
            {form.name.startsWith('ตรวจสอบ ') ? <>ตรวจสอบ <span className="text-accent">{form.name.slice('ตรวจสอบ '.length)}</span></> : <span className="text-accent">{form.name}</span>}
            <Sparkles className="hero-sparkle inline-block size-6 text-amber-500 sm:size-7" strokeWidth={1.8} aria-hidden />
          </h1>
          <p className="flex items-center gap-2 text-sm font-medium text-muted">
            <MapPin className="size-4 shrink-0" aria-hidden />
            {form.area}
          </p>
        </div>
        <div className="hero-actions flex w-full flex-col items-stretch gap-2 sm:w-auto sm:flex-row sm:items-center sm:gap-3">
          <CareMascot />
          <Button className="mobile-hidden self-start" onClick={() => setDefaultEditing(true)}><Settings2 className="size-4" aria-hidden /> แก้ไข default</Button>
          <PeriodPicker value={{ month, year }} onChange={(p) => go({ m: p.month, y: p.year })} />

        </div>
      </div>

      {records && records.length > 1 && (
        <Segmented
          label="ใบตรวจของเดือนนี้"
          value={selected!.id}
          onChange={(id) => go({ m: month, y: year, r: id })}
          options={records.map((r) => ({ value: r.id, label: r.label || 'ใบหลัก' }))}
        />
      )}

      {!records && <Spinner />}

      {records?.length === 0 && (
        <EmptyState icon={FilePlus2} title={`ยังไม่มีใบตรวจ ${periodName({ month, year })}`}>
          <div className="flex items-center gap-3">
            <Button variant="primary" className="min-h-12 px-7" disabled={busy} onClick={() => void quickCreate()}>
              <Plus className="size-4" aria-hidden /> สร้างใบตรวจ
            </Button>

          </div>
        </EmptyState>
      )}

      {selected && (
        <RecordWorkspace
          key={selected.id}
          form={form}
          recordId={selected.id}
          highlightKey={highlightKey}
          auditHighlight={auditHighlight}
          highlightedSignatureId={highlightedSignatureId}
          viewVersion={wanted === selected.id ? viewVersion : null}
          onViewVersion={(v) => go({ m: month, y: year, r: selected.id, v })}
          onChanged={(moved) => {
            setReload((n) => n + 1);
            if (moved) go({ m: moved.month, y: moved.year, r: moved.id });
          }}
        />
      )}


    </div>
  );
}

function FormPage() {
  const router = useRouter();
  const params = useSearchParams();
  const { formId } = useParams<{ formId: string }>();
  useEffect(() => {
    if (formId !== 'f04') return;
    const period = new URLSearchParams();
    for (const key of ['m','y']) { const value = params.get(key); if (value) period.set(key,value); }
    router.replace(`/forms/f01?${period}`);
  }, [formId, params, router]);
  const { forms } = useApp();
  const form = forms.find((f) => f.id === formId);
  if (!form && formId === 'f04') return <Spinner />;
  if (form?.hidden && !params.get('r') && params.get('default') !== '1') return <EmptyState icon={FileQuestion} title="แท็บนี้ถูกลบแล้ว"><p className="text-sm text-ink">เปิดใบตรวจเดิมได้จากแฟ้มบันทึก หรือกู้คืนจากจัดการแท็บ</p><Button onClick={() => router.push(`/forms/${forms.find(item => !item.hidden)?.id ?? 'f01'}`)}>ไปยังแท็บที่ใช้งาน</Button></EmptyState>;
  if (!form) return <EmptyState icon={FileQuestion} title="ไม่พบแบบฟอร์มนี้" />;
  return <Editor key={form.id} form={form} />;
}

export default function Page() {
  return (
    <Suspense>
      <FormPage />
    </Suspense>
  );
}
