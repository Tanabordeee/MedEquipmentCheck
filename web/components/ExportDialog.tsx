'use client';

import {
  Check,
  Download,
  LoaderCircle,
  PenOff,
  RectangleHorizontal,
  RectangleVertical,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { download } from '@/lib/api';
import type { SignatureMode } from '@/lib/types';
import { Dialog, DialogActions, DialogBody } from './Overlay';
import { useApp } from './Providers';
import { Button } from './ui';

export type ExportScope = {
  id: string;
  label: string;
  icon: LucideIcon;
  /** จำนวนใบ หรือรายละเอียดสั้น ๆ ใต้ชื่อ */
  detail?: string;
  /** สิ่งที่ผู้ใช้ควรรู้ก่อนดาวน์โหลด */
  notice?: string;
  disabled?: boolean;
  /** คืน URL ดาวน์โหลด (อาจบันทึกงานค้างก่อน) คืน null เพื่อยกเลิก */
  url: (mode: SignatureMode) => string | Promise<string | null>;
};

const MODES: { value: SignatureMode; label: string; icon: LucideIcon; hint: string }[] = [
  { value: 'fit', label: 'พอดีช่อง', icon: RectangleHorizontal, hint: 'ตารางเหมือนต้นฉบับ ย่อลายเซ็นให้พอดีช่อง' },
  { value: 'tall', label: 'แนวตั้ง', icon: RectangleVertical, hint: 'หมุนลายเซ็นให้อ่านง่าย แถวผู้ตรวจสูงขึ้น' },
  { value: 'none', label: 'ไม่เซ็น', icon: PenOff, hint: 'เว้นช่องไว้เซ็นด้วยมือ' },
];

function Tile({
  name,
  checked,
  disabled,
  onChange,
  icon: Icon,
  label,
  detail,
}: {
  name: string;
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
  icon: LucideIcon;
  label: string;
  detail?: string;
}) {
  return (
    <label
      className={`press relative flex min-h-30 flex-col items-center justify-center gap-2.5 rounded-3xl border-2 px-2 py-4 text-center has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent ${
        checked ? 'border-accent bg-accent-soft' : 'border-transparent bg-fill'
      } ${disabled ? 'cursor-not-allowed opacity-40' : 'cursor-pointer'}`}
    >
      <input
        type="radio"
        name={name}
        className="sr-only"
        checked={checked}
        disabled={disabled}
        onChange={onChange}
      />
      {checked && (
        <span className="absolute top-2.5 right-2.5 grid size-5 place-items-center rounded-full bg-accent text-on-ink">
          <Check className="size-3" strokeWidth={4} aria-hidden />
        </span>
      )}
      <Icon className={`size-7 ${checked ? 'text-accent' : 'text-ink'}`} strokeWidth={1.6} aria-hidden />
      <span className="text-[13px] leading-tight font-semibold">
        {label}
        {detail && <span className="mt-0.5 block text-xs font-medium text-muted">{detail}</span>}
      </span>
    </label>
  );
}

export function ExportDialog({
  open,
  onClose,
  scopes,
}: {
  open: boolean;
  onClose: () => void;
  scopes: ExportScope[];
}) {
  const { toast, fail } = useApp();
  const [scopeId, setScopeId] = useState('');
  const [mode, setMode] = useState<SignatureMode>('fit');
  const [busy, setBusy] = useState(false);
  const scope = scopes.find((s) => s.id === scopeId && !s.disabled) ?? scopes.find((s) => !s.disabled);
  const hint = MODES.find((m) => m.value === mode)?.hint;

  useEffect(() => {
    if (open) setScopeId('');
  }, [open]);

  const run = async () => {
    if (!scope) return;
    setBusy(true);
    try {
      const url = await scope.url(mode);
      if (!url) return;
      await download(url);
      toast('ดาวน์โหลดแล้ว');
      onClose();
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} title="Export Excel" subtitle={scope?.label} icon={Download} wide>
      <DialogBody>
       <div className="space-y-7">
        {scopes.length > 1 && (
          <fieldset>
            <legend className="mb-3 px-1 text-[13px] font-medium text-muted">ไฟล์</legend>
            <div className="grid grid-cols-3 gap-3">
              {scopes.map((s) => (
                <Tile
                  key={s.id}
                  name="scope"
                  checked={s.id === scope?.id}
                  disabled={s.disabled}
                  onChange={() => setScopeId(s.id)}
                  icon={s.icon}
                  label={s.label}
                  detail={s.detail}
                />
              ))}
            </div>
          </fieldset>
        )}
        <fieldset>
          <legend className="mb-3 px-1 text-[13px] font-medium text-muted">ลายเซ็น</legend>
          <div className="grid grid-cols-3 gap-3">
            {MODES.map((m) => (
              <Tile
                key={m.value}
                name="signature"
                checked={mode === m.value}
                onChange={() => setMode(m.value)}
                icon={m.icon}
                label={m.label}
              />
            ))}
          </div>
          <p className="mt-3 text-center text-[13px] font-medium text-muted" aria-live="polite">
            {hint}
          </p>
        </fieldset>
        {scope?.notice && (
          <p className="flex items-center justify-center gap-2 text-[13px] font-medium text-warn">
            <TriangleAlert className="size-4 shrink-0" aria-hidden />
            {scope.notice}
          </p>
        )}
       </div>
      </DialogBody>
      <DialogActions>
        <Button onClick={onClose}>ยกเลิก</Button>
        <Button variant="primary" disabled={busy || !scope} onClick={() => void run()}>
          {busy ? (
            <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
          ) : (
            <Download className="size-4" aria-hidden />
          )}
          {busy ? 'กำลังสร้าง' : 'ดาวน์โหลด'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
