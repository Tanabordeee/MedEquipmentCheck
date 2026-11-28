'use client';

import { Check, Eraser, Feather, ImagePlus, LoaderCircle, Pencil, RotateCcw, Signature as SignatureIcon, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { Sheet } from '@/components/Overlay';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState, type DragEvent, type FormEvent } from 'react';
import { useApp } from '@/components/Providers';
import { Button, EmptyState, Field, IconButton, Segmented, inputClass } from '@/components/ui';
import { api, signatureImage } from '@/lib/api';
import { processSignature, type ProcessedSignature } from '@/lib/signature-image';
import { formatDateTime, periodName } from '@/lib/thai';
import type { Signature, SignatureUse } from '@/lib/types';

function Uploader() {
  const { toast, fail, refreshSignatures, user } = useApp();
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState(user?.name ?? '');
  const [removeBackground, setRemove] = useState(true);
  const [strength, setStrength] = useState(0.35);
  const [preview, setPreview] = useState<ProcessedSignature | null>(null);
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setPreview(null);
    setError('');
    if (!file) return;
    let cancelled = false;
    processSignature(file, { removeBackground, strength })
      .then((result) => !cancelled && setPreview(result))
      .catch((e: Error) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [file, removeBackground, strength]);

  const pick = (next?: File | null) => {
    if (!next) return;
    if (!next.type.startsWith('image/')) return toast('เลือกได้เฉพาะไฟล์รูปภาพ', { tone: 'bad' });
    setFile(next);
  };

  const drop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    pick(event.dataTransfer.files[0]);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!preview) return;
    setBusy(true);
    try {
      await api.addSignature({ name, ...preview });
      await refreshSignatures();
      toast(`เก็บลายเซ็นของ ${name.trim()} แล้ว`);
      setFile(null);
      setName(user?.name ?? '');
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-6 rounded-[32px] border border-line p-6 sm:p-7">
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
        className={`press flex min-h-52 cursor-pointer flex-col items-center justify-center gap-4 rounded-3xl border-2 border-dashed p-5 text-center focus-within:border-accent ${
          over ? 'border-accent bg-accent-soft' : 'border-transparent bg-fill'
        }`}
      >
        <input
          type="file"
          accept="image/*"
          className="sr-only"
          onChange={(e) => {
            pick(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        {preview ? (
          // พื้นลายตารางให้เห็นว่าส่วนไหนโปร่งใส
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={preview.image}
            alt="ตัวอย่างลายเซ็น"
            className="max-h-36 max-w-full rounded-xl bg-surface bg-[conic-gradient(var(--well-2)_25%,var(--paper)_0_50%,var(--well-2)_0_75%,var(--paper)_0)] bg-[length:16px_16px]"
          />
        ) : (
          <>
            <span className="grid size-18 place-items-center rounded-full bg-surface shadow-card">
              {file && !error ? (
                <LoaderCircle className="size-7 animate-spin motion-reduce:animate-none" aria-hidden />
              ) : (
                <ImagePlus className="size-7" strokeWidth={1.7} aria-hidden />
              )}
            </span>
            <span className="font-semibold">{file && !error ? 'กำลังประมวลผล' : 'เลือกรูปลายเซ็น'}</span>
          </>
        )}
      </label>
      {error && <p className="px-1 text-sm font-medium text-bad">{error}</p>}

      <div className="space-y-4 rounded-3xl bg-fill px-5 py-4">
        <label className="flex min-h-9 cursor-pointer items-center gap-3 text-sm font-semibold">
          <Eraser className="size-5" aria-hidden />
          <span className="flex-1">ลบพื้นหลัง</span>
          {/* สวิตช์ */}
          <input
            type="checkbox"
            role="switch"
            className="relative h-8 w-13 shrink-0 cursor-pointer appearance-none rounded-full bg-fill-strong after:absolute after:top-1 after:left-1 after:size-6 after:rounded-full after:bg-surface after:shadow-card after:transition-transform checked:bg-accent checked:after:translate-x-5 motion-reduce:after:transition-none"
            checked={removeBackground}
            onChange={(e) => setRemove(e.target.checked)}
          />
        </label>
        {removeBackground && (
          <label className="flex items-center gap-3">
            <Feather className="size-5 shrink-0 text-muted" aria-hidden />
            <span className="sr-only">ความแรงของการลบพื้นหลัง</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={strength}
              onChange={(e) => setStrength(Number(e.target.value))}
              className="h-9 w-full cursor-pointer accent-(--ink)"
            />
            <Eraser className="size-5 shrink-0" strokeWidth={2.6} aria-hidden />
          </label>
        )}
      </div>

      <Field label="ชื่อเจ้าของลายเซ็น">
        <input
          className={inputClass}
          required
          maxLength={60}
          placeholder="ชื่อ นามสกุล"
          readOnly={!!user}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <Button type="submit" variant="primary" className="min-h-13 w-full" disabled={!preview || !name.trim() || busy}>
        <Check className="size-4.5" aria-hidden />
        เก็บลายเซ็น
      </Button>
    </form>
  );
}

function Card({ signature }: { signature: Signature }) {
  const { toast, fail, refreshSignatures, confirm } = useApp();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [uses, setUses] = useState<SignatureUse[] | null>(null);
  const [removing, setRemoving] = useState<number | null>(null);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('cleanup') === String(signature.id)) {
      api.signatureUses(signature.id).then(setUses).catch(fail);
    }
  }, [signature.id, fail]);
  const [name, setName] = useState(signature.name);

  const update = async (changes: { name?: string; archived?: boolean }) => {
    try {
      await api.updateSignature(signature.id, changes);
      await refreshSignatures();
      return true;
    } catch (error) {
      fail(error);
      return false;
    }
  };

  const archive = async () => {
    if (!(await update({ archived: true }))) return;
    toast('ลบลายเซ็นแล้ว ใบเดิมยังแสดงอยู่', {
      action: { label: 'เลิกทำ', run: () => void update({ archived: false }) },
    });
  };

  const destroy = async () => {
    if (deleting) return;
    try {
      const locations = await api.signatureUses(signature.id);
      if (locations.length) return setUses(locations);
    } catch (error) { return fail(error); }
    const ok = await confirm({
      title: 'ลบลายเซ็นถาวร?',
      message: `ลายเซ็นของ ${signature.name} จะถูกลบและกู้คืนไม่ได้`,
      confirm: 'ลบถาวร',
      danger: true,
    });
    if (!ok) return;
    setDeleting(true);
    try {
      await api.destroySignature(signature.id);
      await refreshSignatures();
      toast('ลบลายเซ็นถาวรแล้ว');
    } catch (error) {
      fail(error);
      setUses(await api.signatureUses(signature.id).catch(() => []));
    } finally {
      setDeleting(false);
    }
  };

  const removeUses = async (use: SignatureUse) => {
    if (removing !== null) return;
    if (!(await confirm({
      title: 'เอาลายเซ็นออกจากใบนี้และประวัติ?',
      message: `${use.formName} ${periodName(use)}${use.label ? ` · ${use.label}` : ''}: เอาเฉพาะลายเซ็นนี้ออกจากทุกเวอร์ชัน รวมเวอร์ชันเก่าและใบในถังขยะ ช่องเหล่านั้นจะว่างและการส่งออกย้อนหลังจะไม่มีลายเซ็นนี้ กู้คืนลายเซ็นที่เอาออกด้วยปุ่มประวัติไม่ได้`,
      confirm: 'เอาลายเซ็นออก', danger: true,
    }))) return;
    setRemoving(use.recordId);
    try {
      await api.removeSignatureUses(signature.id, use.recordId);
      setUses(await api.signatureUses(signature.id));
      toast('เอาลายเซ็นออกจากใบตรวจและประวัติของใบนี้แล้ว');
    } catch (error) { fail(error); }
    finally { setRemoving(null); }
  };

  return (
    <motion.li
      layout
      initial={{ opacity: 0, scale: 0.94 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.94 }}
      className="rounded-[32px] border border-line p-4"
    >
      <div className="relative h-36 overflow-hidden rounded-3xl bg-fill">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={signatureImage(signature.id)}
          alt={`ลายเซ็นของ ${signature.name}`}
          className="absolute inset-0 h-full w-full p-5 object-contain mix-blend-multiply"
        />
      </div>
      <div className="mt-4 flex items-center gap-1 px-2 pb-1">
        {editing ? (
          <form
            className="flex flex-1 gap-1"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await update({ name })) setEditing(false);
            }}
          >
            <input
              autoFocus
              required
              aria-label="ชื่อเจ้าของลายเซ็น"
              maxLength={60}
              className={inputClass}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && setEditing(false)}
            />
            <IconButton label="บันทึกชื่อ" tipSide="end" type="submit">
              <Check className="size-4.5" />
            </IconButton>
          </form>
        ) : (
          <>
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{signature.name}</p>
              <p className="truncate text-xs text-muted">{formatDateTime(signature.createdAt)}</p>
            </div>
            {signature.archived ? (
              <>
                <IconButton label="นำกลับมา" disabled={deleting} onClick={() => void update({ archived: false })}>
                  <RotateCcw className="size-4.5" aria-hidden />
                </IconButton>

              </>
            ) : (
              <>
                <IconButton
                  label="แก้ชื่อ"
                  onClick={() => {
                    setName(signature.name);
                    setEditing(true);
                  }}
                >
                  <Pencil className="size-4.5" />
                </IconButton>
                <IconButton label="ลบ" tipSide="end" className="!text-bad hover:!bg-bad/10" onClick={() => void archive()}>
                  <Trash2 className="size-4.5" />
                </IconButton>
              </>
            )}
          </>
        )}
      </div>
      {signature.archived && (
        <div className="mt-3 border-t border-line pt-3">
          <Button variant="danger" className="w-full" disabled={deleting} onClick={() => void destroy()}>
            {deleting ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <Trash2 className="size-4" aria-hidden />}
            {deleting ? 'กำลังลบ' : 'ลบถาวร'}
          </Button>
        </div>
      )}
      <Sheet open={uses !== null} onClose={() => setUses(null)} title="ตำแหน่งที่ใช้ลายเซ็น" icon={SignatureIcon}>
        <div className="space-y-5">
          <p className="text-sm text-muted">{uses?.length ? 'เอาลายเซ็นออกจากตำแหน่งต่อไปนี้ก่อน จึงจะลบถาวรได้ กดชื่อช่องเพื่อเปิดใบตรวจและดูตำแหน่งที่ไฮไลต์' : 'ไม่มีใบตรวจหรือประวัติที่ใช้ลายเซ็นนี้แล้ว ลบถาวรได้เลย'}</p>
          {uses?.map((use) => (
            <section key={use.recordId} className="space-y-4 rounded-3xl border border-line p-4">
              <div>
                <p className="font-bold">{use.formName}</p>
                <p className="text-sm text-muted">{periodName(use)} {use.label && `· ${use.label}`} {use.deletedAt && '· อยู่ในถังขยะ'}</p>
              </div>
              {use.versions.map((version) => (
                <div key={version.version} className="space-y-2">
                  <p className="text-sm font-semibold">เวอร์ชัน {version.version} · {version.version === use.latestVersion ? 'ปัจจุบัน' : 'ประวัติเดิม'}</p>
                  {version.locations.map((location) => (
                    <Link key={location.key}
                      href={`/forms/${use.formId}?${new URLSearchParams({m: String(use.month), y: String(use.year), r: String(use.recordId), ...(version.version !== use.latestVersion || use.deletedAt ? {v: String(version.version)} : {}), highlight: location.key, signature: String(signature.id)})}`}
                      className="block rounded-2xl bg-accent-soft px-4 py-3 text-sm font-medium text-accent hover:underline">
                      {location.label} → เปิดตำแหน่งนี้
                    </Link>
                  ))}
                </div>
              ))}
              <p className="text-xs text-muted">เอาออกเฉพาะใบปัจจุบันยังไม่พอ หากยังมีลายเซ็นในประวัติเดิม</p>
              <Button variant="danger" className="w-full" disabled={removing !== null} onClick={() => void removeUses(use)}>
                {removing === use.recordId ? 'กำลังเอาออก' : 'เอาลายเซ็นออกจากใบนี้และประวัติ'}
              </Button>
            </section>
          ))}
          {uses?.length === 0 && <Button variant="danger" className="w-full" disabled={deleting} onClick={() => void destroy()}>ลบลายเซ็นถาวร</Button>}
        </div>
      </Sheet>
    </motion.li>
  );
}

export default function Page() {
  const { signatures: allSignatures, user } = useApp();
  const signatures = allSignatures.filter((signature) => signature.ownerId === user?.id);
  const [view, setView] = useState<'active' | 'archived'>('active');
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has('cleanup')) setView('archived');
  }, []);
  const archived = signatures.filter((s) => s.archived).length;
  const shown = signatures.filter((s) => view === 'archived' ? s.archived : !s.archived);
  const showUploader = adding || signatures.length === 0;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[34px] leading-snug font-bold">ลายเซ็นของฉัน</h1>
          <p className="mt-2 text-sm text-muted">จัดการลายเซ็นที่สร้างไว้ หรือลบถาวรจากรายการที่ลบแล้ว</p>
        </div>
        <Button variant="primary" onClick={() => setAdding((value) => !value)}>
          <ImagePlus className="size-4" aria-hidden /> {adding ? 'ปิดการเพิ่มลายเซ็น' : 'เพิ่มลายเซ็น'}
        </Button>
      </div>
      <Segmented
        label="รายการลายเซ็น"
        value={view}
        onChange={setView}
        options={[
          { value: 'active', label: `ใช้งานอยู่ ${signatures.length - archived}` },
          { value: 'archived', label: `ที่ลบแล้ว ${archived}` },
        ]}
      />
      <div className={showUploader ? 'grid items-start gap-8 lg:grid-cols-[400px_minmax(0,1fr)]' : ''}>
        {showUploader && <Uploader />}
        <div>
          {!shown.length && <EmptyState icon={SignatureIcon} title={view === 'archived' ? 'ไม่มีลายเซ็นที่ลบแล้ว' : 'ยังไม่มีลายเซ็นที่ใช้งานอยู่'} />}
          <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            <AnimatePresence initial={false}>
              {shown.map((s) => (
                <Card key={s.id} signature={s} />
              ))}
            </AnimatePresence>
          </ul>
        </div>
      </div>
    </div>
  );
}
