'use client';
import { Plus, Save, Undo2, Redo2, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { ICON_OPTIONS } from '@/lib/form-icons';
import { blockRows, extraCount, MAX_EXTRA_ROWS, removeExtraRow, rowKey, rowLabel } from '@/lib/rows';
import { addTable, removeTable, sheetTables } from '@/lib/tables';
import { today } from '@/lib/thai';
import type { Form, FormDefault, Row } from '@/lib/types';
import { Dropdown } from '../Dropdown';
import { useApp } from '../Providers';
import { Button, Field, IconButton, Spinner, inputClass } from '../ui';
import { CheckGrid } from './CheckGrid';
import { TableTitle } from './TableTitle';
import { useAppearance } from './AppearanceTools';
import { useCellHistory, setCell, changedKeys } from './useCellHistory';
import { useCellPainting } from './useCellPainting';

export function DefaultEditor({form,onDone,onCancel}:{form:Form;onDone:()=>void;onCancel:()=>void}) {
  const {refreshForms,fail,toast,confirm}=useApp();
  const {cells,edit,checkpoint,reset,undo,redo,canUndo,canRedo}=useCellHistory();
  const [saved,setSaved]=useState<FormDefault|null>(null); const [name,setName]=useState(form.name);
  const [short,setShort]=useState(form.short); const [icon,setIcon]=useState(form.icon??form.id);
  const [busy,setBusy]=useState(false); const [error,setError]=useState('');
  const appearance=useAppearance(edit,checkpoint);
  useEffect(()=>{let cancelled=false;api.formDefault(form.id).then(value=>{if(cancelled)return;setSaved(value);reset(value.cells);setName(value.name);setShort(value.short);setIcon(value.icon);}).catch(error=>!cancelled&&setError(error.message));return()=>{cancelled=true;};},[form.id,reset]);
  const painting=useCellPainting(target=>{if(!appearance.active)return null;checkpoint();appearance.paint(target,true);return next=>appearance.paint(next,true);});
  const changes=saved?changedKeys(saved.cells,cells):0;
  const close=async()=>{if((changes||name!==saved?.name||short!==saved?.short||icon!==saved?.icon)&&!(await confirm({title:'ออกจากการแก้ default?',message:'การแก้ไข default ที่ยังไม่บันทึกจะไม่ถูกใช้',confirm:'ออกโดยไม่บันทึก'})))return;onCancel();};
  if(error)return <p role="alert" className="text-bad">{error}</p>;
  if(!saved)return <Spinner label="กำลังเปิด default"/>;
  const hasItems=form.sheets.some(sheet=>sheetTables(sheet,cells).live.some(block=>blockRows(block,block.key,extraCount(cells,sheet.index,block.key)).some(row=>row.kind!=='signer'&&rowLabel(cells,sheet.index,row).trim()&&cells[rowKey(sheet.index,row)]!=='deleted')));
  return <div className="space-y-5">
    <div className="rounded-3xl bg-accent-soft p-5"><h2 className="text-xl font-bold">{saved.configured?'แก้ไข default':'สร้าง default ของแท็บใหม่'}</h2><p className="mt-2 text-sm text-muted">แก้ชื่อรายการ เพิ่ม/ลบแถวและตาราง และตกแต่งสี ตัวอย่างแสดงครบ 31 วัน · ใช้กับเดือนที่เปิดใหม่ ใบตรวจเดิมยังคงเดิม</p></div>
    <div className="grid gap-4 sm:grid-cols-3">
      <Field label="ชื่อแบบฟอร์ม"><input className={inputClass} value={name} maxLength={80} onChange={event=>setName(event.target.value)}/></Field>
      <Field label="ชื่อบนแท็บ"><input className={inputClass} value={short} maxLength={40} onChange={event=>setShort(event.target.value)}/></Field>
      <Field label="ไอคอน" group><Dropdown label="ไอคอน default" value={icon} onChange={setIcon} options={ICON_OPTIONS}/></Field>
    </div>
    {appearance.toolbar}
    <div {...painting} onPointerDownCapture={appearance.onCapture} className="space-y-6">
      {form.sheets.map(sheet=><div key={sheet.index} className="space-y-5">
        {form.sheets.length>1&&<h3 className="font-bold">{sheet.name}</h3>}
        {sheetTables(sheet,cells).live.map((block,index)=>{
          const rows=blockRows(block,block.key,extraCount(cells,sheet.index,block.key));
          const onLabel=(sheetIndex:number,row:Row,text:string)=>edit(current=>setCell(current,row.labelCell?`${sheetIndex}!${row.labelCell}`:rowKey(sheetIndex,row),`t:${text}`));
          return <section key={block.key} className="space-y-4 rounded-[32px] border border-line p-4">
            <div className="flex items-center gap-3"><TableTitle title={block.title} readOnly={false} focus={false} onRename={title=>edit(current=>setCell(current,`${sheet.index}!title.${block.key}`,`t:${title}`))}/>
            {sheetTables(sheet,cells).live.length>1&&<IconButton label="ลบตาราง default" className="ml-auto text-bad" onClick={()=>edit(current=>removeTable(current,sheet,block))}><Trash2 className="size-4"/></IconButton>}</div>
            <CheckGrid sheetIndex={sheet.index} blockIndex={index} block={block} rows={rows} cells={cells} period={{month:1,year:today().year}} readOnly={false} signerNames={new Map()} widthKey={`default.${form.id}.${sheet.index}.${block.key}`} focusKey={null}
              onFill={()=>toast('กดช่องหรือชื่อรายการเพื่อเปลี่ยนสี',{tone:'info'})} onLabel={onLabel} onEditStart={checkpoint}
              onAddRow={()=>{const n=extraCount(cells,sheet.index,block.key);if(n<MAX_EXTRA_ROWS)edit(current=>setCell(current,`${sheet.index}!x${block.key}.${n}.label`,'t:รายการใหม่'));}}
              onDeleteRow={(_,__,row)=>edit(current=>row.extra!==undefined?removeExtraRow(current,sheet.index,block.key,row.extra):setCell(current,rowKey(sheet.index,row),'deleted'))}
              onRestoreRows={(_,rows)=>edit(current=>rows.reduce((next,row)=>setCell(next,rowKey(sheet.index,row),null),current))}/>
          </section>;
        })}
        <Button className="mobile-hidden" onClick={()=>edit(current=>addTable(current,sheet)?.cells??current)}><Plus className="size-4"/> เพิ่มตาราง default</Button>
      </div>)}
    </div>
    <div className="sticky bottom-4 z-30 flex flex-wrap items-center justify-end gap-3 rounded-3xl border border-line bg-surface p-4 shadow-float">
      <IconButton label="เลิกทำ default" disabled={!canUndo} onClick={undo}><Undo2 className="size-4"/></IconButton><IconButton label="ทำซ้ำ default" disabled={!canRedo} onClick={redo}><Redo2 className="size-4"/></IconButton>
      <Button disabled={busy} onClick={()=>void close()}>กลับใบตรวจ</Button>
      <Button variant="primary" disabled={busy||!name.trim()||!short.trim()||!hasItems} onClick={async()=>{setBusy(true);try{await api.saveFormDefault(form.id,{cells,name,short,icon,baseRevision:saved.revision});await refreshForms();toast('บันทึก default แล้ว');onDone();}catch(error){fail(error);}finally{setBusy(false);}}}><Save className="size-4"/> {busy?'กำลังบันทึก':'บันทึก default'}</Button>
    </div>
  </div>;
}
