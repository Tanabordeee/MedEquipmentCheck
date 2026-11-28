'use client';
import { Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/api';
import { ICON_OPTIONS } from '@/lib/form-icons';
import { Dialog, DialogBody } from './Overlay';
import { Dropdown } from './Dropdown';
import { useApp } from './Providers';
import { Button, Field, inputClass } from './ui';
export function CreateFormDialog({open,onClose}:{open:boolean;onClose:()=>void}) {
  const {refreshForms,fail}=useApp(); const router=useRouter();
  const [name,setName]=useState(''); const [icon,setIcon]=useState('clipboard'); const [busy,setBusy]=useState(false);
  return <Dialog open={open} onClose={onClose} title="เพิ่มแท็บแบบฟอร์ม" icon={Plus}>
    <form onSubmit={async(event)=>{event.preventDefault();setBusy(true);try{const form=await api.createForm({name,short:name.slice(0,40),icon});await refreshForms();onClose();router.push(`/forms/${form.id}?default=1`);}catch(error){fail(error);}finally{setBusy(false);}}}>
      <DialogBody><div className="space-y-5"><Field label="ชื่อแท็บ"><input className={inputClass} required maxLength={80} value={name} onChange={event=>setName(event.target.value)} placeholder="เช่น เครื่องช่วยหายใจ" /></Field>
      <Field label="ไอคอน" group><Dropdown label="ไอคอนแท็บ" value={icon} onChange={setIcon} options={ICON_OPTIONS}/></Field>
      <p className="text-sm text-muted">ขั้นต่อไป: สร้างรายการและตกแต่งตาราง แล้วบันทึกเป็น default ของแท็บนี้ก่อนใช้งาน</p>
      <Button type="submit" variant="primary" className="w-full" disabled={busy||!name.trim()}>{busy?'กำลังเพิ่ม':'เพิ่มแท็บและสร้าง default'}</Button></div></DialogBody>
    </form>
  </Dialog>;
}
