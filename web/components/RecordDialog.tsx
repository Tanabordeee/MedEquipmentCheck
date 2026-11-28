'use client';

import { FilePlus2, Pencil } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { api, type RecordInput } from '@/lib/api';
import { formIcon } from '@/lib/form-icons';
import { periodName } from '@/lib/thai';
import type { RecordSummary } from '@/lib/types';
import { Dropdown } from './Dropdown';
import { Dialog, DialogActions, DialogBody } from './Overlay';
import { MonthField } from './PeriodPicker';
import { useApp } from './Providers';
import { Button, Field, inputClass } from './ui';

/** สร้างบันทึกใหม่ หรือแก้ข้อมูลของบันทึกเดิม (เมื่อส่ง record มา) */
export function RecordDialog({
  open,
  onClose,
  record,
  defaults,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  record?: RecordSummary | null;
  defaults: Pick<RecordInput, 'formId' | 'month' | 'year'>;
  onDone: (record: RecordSummary) => void;
}) {
  const { forms, fail, toast } = useApp();
  const [input, setInput] = useState<RecordInput>({ ...defaults, label: '', note: '' });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setInput(
      record
        ? {
            formId: record.formId,
            month: record.month,
            year: record.year,
            label: record.label,
            note: record.note,
          }
        : { ...defaults, label: '', note: '' },
    );
    // ตั้งค่าเริ่มต้นเฉพาะตอนเปิดหน้าต่าง
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const set = <K extends keyof RecordInput>(key: K, value: RecordInput[K]) =>
    setInput((current) => ({ ...current, [key]: value }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const { formId: _formId, ...changes } = input;
      const saved = record
        ? await api.updateRecord(record.id, changes)
        : await api.createRecord(input);
      toast(record ? 'แก้ไขแล้ว' : 'สร้างใบตรวจแล้ว');
      onDone(saved);
      onClose();
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={record ? 'แก้ไขใบตรวจ' : 'ใบตรวจใหม่'}
      subtitle={periodName(input)}
      icon={record ? Pencil : FilePlus2}
    >
      <form onSubmit={submit} className="flex min-h-0 flex-col">
        <DialogBody>
          <div className="space-y-5">
            <Field label="แบบฟอร์ม" group>
              <Dropdown
                label="แบบฟอร์ม"
                value={input.formId}
                disabled={!!record}
                onChange={(formId) => set('formId', formId)}
                options={forms.filter(form => !form.hidden || form.id === record?.formId).map((form) => ({
                  value: form.id,
                  label: form.name,
                  detail: form.area,
                  icon: formIcon(form.icon ?? form.id),
                }))}
              />
            </Field>
            <Field label="เดือน" group>
              <MonthField
                value={input}
                onChange={({ month, year }) => setInput((current) => ({ ...current, month, year }))}
                className="min-h-13 rounded-2xl border border-line bg-surface px-4 hover:bg-fill"
              />
            </Field>
            <Field label="ชื่อกำกับ">
              <input
                data-autofocus
                className={inputClass}
                maxLength={60}
                placeholder="เครื่องที่ 2"
                value={input.label}
                onChange={(e) => set('label', e.target.value)}
              />
            </Field>
            <Field label="หมายเหตุ">
              <textarea
                className={`${inputClass} resize-y py-3`}
                rows={3}
                maxLength={500}
                value={input.note}
                onChange={(e) => set('note', e.target.value)}
              />
            </Field>
          </div>
        </DialogBody>
        <DialogActions>
          <Button onClick={onClose}>ยกเลิก</Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {record ? 'บันทึก' : 'สร้าง'}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
