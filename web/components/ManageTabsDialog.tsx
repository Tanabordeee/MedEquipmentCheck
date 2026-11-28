'use client';

import { RotateCcw, Settings2, Trash2 } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/api';
import { formIcon } from '@/lib/form-icons';
import { useDraftForms } from '@/lib/drafts';
import type { Form } from '@/lib/types';
import { Dialog, DialogBody } from './Overlay';
import { useApp } from './Providers';
import { Button } from './ui';

export function ManageTabsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { forms, refreshForms, confirm, toast, fail } = useApp();
  const drafts = useDraftForms().split(',');
  const router = useRouter();
  const pathname = usePathname();
  const [busy, setBusy] = useState<string | null>(null);
  const visible = forms.filter(form => !form.hidden);

  async function change(form: Form) {
    if (!form.hidden && !await confirm({
      title: `ลบแท็บ ${form.short}?`,
      message: `แท็บนี้จะออกจากแถบเมนูของทุกคน ใบตรวจและ default เดิมยังเก็บไว้ เปิดจากแฟ้มบันทึกได้ และกู้คืนแท็บได้ที่หน้านี้${drafts.includes(form.id) ? ' · มีงานที่ยังไม่บันทึกในแท็บนี้ กรุณาบันทึกก่อนลบหากต้องการเก็บการแก้ไข' : ''}`,
      confirm: 'ลบแท็บ', danger: true, icon: Trash2,
    })) return;
    setBusy(form.id);
    try {
      if (form.hidden) await api.restoreForm(form.id);
      else await api.deleteForm(form.id);
      await refreshForms();
      if (!form.hidden && pathname === `/forms/${form.id}`) {
        router.replace(`/forms/${visible.find(item => item.id !== form.id)!.id}`);
      }
      toast(form.hidden ? 'กู้คืนแท็บแล้ว' : 'ลบแท็บแล้ว ใบตรวจเดิมยังอยู่ในแฟ้มบันทึก');
    } catch (error) { fail(error); }
    finally { setBusy(null); }
  }

  return <Dialog open={open} onClose={onClose} title="จัดการแท็บ" icon={Settings2}>
    <DialogBody>
      <p className="mb-5 text-sm text-ink-2">ลบแท็บที่ไม่ใช้จากเมนูได้ โดยยังเก็บใบตรวจเก่าและ default ไว้ ต้องเหลืออย่างน้อย 1 แท็บ</p>
      <div className="space-y-3">
        {[...visible, ...forms.filter(form => form.hidden)].map(form => {
          const Icon = formIcon(form.icon ?? form.id);
          return <div key={form.id} className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-3">
            <Icon className="size-6 shrink-0 text-accent" aria-hidden />
            <div className="min-w-0 flex-1"><p className="font-semibold break-words">{form.short}</p><p className="text-xs text-ink-2">{form.hidden ? 'ลบจากเมนูแล้ว' : 'แสดงในเมนู'}</p></div>
            <Button small variant={form.hidden ? 'plain' : 'danger'} aria-label={`${form.hidden ? 'กู้คืนแท็บ' : 'ลบแท็บ'} ${form.short}`} disabled={busy !== null || (!form.hidden && visible.length <= 1)} onClick={() => void change(form)}>
              {form.hidden ? <RotateCcw className="size-4" aria-hidden /> : <Trash2 className="size-4" aria-hidden />}{busy === form.id ? 'กำลังทำงาน' : form.hidden ? 'กู้คืน' : 'ลบแท็บ'}
            </Button>
          </div>;
        })}
      </div>
    </DialogBody>
  </Dialog>;
}
