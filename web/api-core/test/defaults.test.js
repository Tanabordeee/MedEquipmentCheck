import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { before, after, describe, test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { createApp } from '../src/app.js';
import { createAuth } from '../src/auth.js';
import { loadForms } from '../src/forms.js';
import { openStore } from '../src/store.js';
import { renderWorkbook } from '../src/workbook.js';
const templates=path.join(path.dirname(fileURLToPath(import.meta.url)),'..','templates');
describe('Default forms and custom tabs',()=>{
 const store=openStore(':memory:');const forms=loadForms(templates,{store});let server,base,cookie;
 const call=async(method,url,body)=>{const r=await fetch(base+url,{method,headers:{...(body?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:cookie}:{})},body:body?JSON.stringify(body):undefined});const text=await r.text();let data;try{data=JSON.parse(text);}catch{data=text;}return {status:r.status,body:data,cookie:r.headers.get('set-cookie')?.split(';')[0]};};
 before(async()=>{server=createApp({store,forms,auth:createAuth({store})}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));base=`http://127.0.0.1:${server.address().port}/api`;cookie=(await call('POST','/auth/register',{name:'ผู้สร้าง default',password:'default-test-pass'})).cookie;});
 after(()=>{server.close();store.close();});
 test('ซ่อน Patient M และเปิดใบรายเดือนจาก default แบบ idempotent',async()=>{
  const list=(await call('GET','/forms')).body;assert.ok(!list.some(f=>f.id==='f04'));assert.equal(list.length,9);
  const first=await call('POST','/forms/f01/records/ensure',{month:1,year:2569});assert.equal(first.status,201);
  const again=await call('POST','/forms/f01/records/ensure',{month:1,year:2569});assert.equal(again.status,200);assert.equal(again.body.id,first.body.id);
  assert.equal((await call('GET','/records?formId=f01&month=1&year=2569')).body.length,1);
 });
 test('แก้ default พร้อมสีและรายการ แล้วใช้กับเดือนใหม่ โดยใบเดิมไม่เปลี่ยน',async()=>{
  const initial=(await call('GET','/forms/f01/default')).body;
  const cells={'0!row.B5':'t:รายการ default ใหม่','0!fill.row.B5':'gray','0!fill.C5':'white','0!fill.label.B5':'white','0!x0.0.label':'t:เพิ่มใน default'};
  const saved=await call('PUT','/forms/f01/default',{...initial,cells,name:'ตรวจ Laryngoscope',short:'Laryngo',icon:'f01',baseRevision:initial.revision});assert.equal(saved.status,200);assert.equal(saved.body.revision,1);
  assert.equal((await call('PUT','/forms/f01/default',{...initial,cells,baseRevision:0})).status,409);
  const next=(await call('POST','/forms/f01/records/ensure',{month:2,year:2569})).body;
  assert.deepEqual((await call('GET',`/records/${next.id}`)).body.cells,cells);
  const old=(await call('GET','/records?formId=f01&month=1&year=2569')).body[0];assert.deepEqual((await call('GET',`/records/${old.id}`)).body.cells,{});
  assert.equal((await call('GET','/forms')).body.find(f=>f.id==='f01').short,'Laryngo');
  const reloaded=loadForms(templates,{store});assert.deepEqual(reloaded.defaults('f01').cells,cells);
  for(const bad of [{'0!fill.ZZ99':'gray'},{'0!fill.B5':'red'},{'99!fill.B5':'white'}])assert.equal((await call('PUT','/forms/f01/default',{...saved.body,cells:bad,baseRevision:1})).status,400);
 });
 test('แท็บใหม่ต้องสร้าง default เองก่อน และ export ได้หลังตั้งค่า',async()=>{
  const form=(await call('POST','/forms',{name:'เครื่องทดสอบใหม่',short:'ทดสอบ',icon:'f05'})).body;
  assert.equal(form.defaultConfigured,false);assert.ok(form.custom);
  assert.equal((await call('POST',`/forms/${form.id}/records/ensure`,{month:3,year:2569})).status,409);
  assert.equal((await call('POST','/records',{formId:form.id,month:3,year:2569})).status,409);
  const initial=(await call('GET',`/forms/${form.id}/default`)).body;
  assert.equal((await call('PUT',`/forms/${form.id}/default`,{...initial,baseRevision:0})).status,400);
  const cells={...initial.cells,'0!row.B5':'t:ตรวจสายไฟ','0!fill.row.B5':'gray'};
  assert.equal((await call('PUT',`/forms/${form.id}/default`,{...initial,cells,baseRevision:0})).status,200);
  const record=(await call('POST',`/forms/${form.id}/records/ensure`,{month:3,year:2569})).body;
  assert.equal((await call('GET',`/records/${record.id}`)).body.cells['0!row.B5'],'t:ตรวจสายไฟ');
  const response=await fetch(`${base}/records/${record.id}/export`,{headers:{Cookie:cookie}});assert.equal(response.status,200);
  const files=unzipSync(new Uint8Array(await response.arrayBuffer()));const xml=strFromU8(files['xl/worksheets/sheet1.xml']);
  assert.match(xml,/เครื่องทดสอบใหม่/);assert.match(xml,/ตรวจสายไฟ/);assert.match(strFromU8(files['xl/styles.xml']),/FFE5E7EB/);
  assert.ok(loadForms(templates,{store}).list().some(f=>f.id===form.id&&f.defaultConfigured));
 });
 test('ลบและกู้คืนแท็บ เก็บ default ใบตรวจและเวอร์ชันเดิม พร้อม audit และกันลบแท็บสุดท้าย',async()=>{
  const form=(await call('POST','/forms',{name:'แท็บลบทดสอบ',icon:'medical'})).body;
  const initial=(await call('GET',`/forms/${form.id}/default`)).body;
  const saved=await call('PUT',`/forms/${form.id}/default`,{...initial,cells:{...initial.cells,'0!row.B5':'t:รายการที่ต้องเก็บ'},baseRevision:0});
  assert.equal(saved.status,200);
  const cells=saved.body.cells;
  const record=(await call('POST',`/forms/${form.id}/records/ensure`,{month:4,year:2569})).body;
  assert.equal((await call('DELETE',`/forms/${form.id}`)).status,204);
  assert.ok((await call('GET','/forms')).body.find(f=>f.id===form.id).hidden);
  assert.ok(loadForms(templates,{store}).get(form.id).hidden);
  assert.equal((await call('POST',`/forms/${form.id}/records/ensure`,{month:5,year:2569})).status,400);
  assert.equal((await call('POST','/records',{formId:form.id,month:5,year:2569})).status,400);
  assert.deepEqual((await call('GET',`/records/${record.id}`)).body.cells,cells);
  assert.equal((await call('GET',`/records/${record.id}/versions`)).body.length,1);
  assert.deepEqual((await call('GET',`/forms/${form.id}/default`)).body.cells,cells);
  assert.equal((await call('POST',`/forms/${form.id}/restore`,{})).status,204);
  assert.equal((await call('GET','/forms')).body.find(f=>f.id===form.id).hidden,false);
  assert.ok(store.listAudit().items.some(item=>item.action==='form.delete'&&item.details.formId===form.id));
  assert.ok(store.listAudit().items.some(item=>item.action==='form.restore'&&item.details.formId===form.id));
  const list=(await call('GET','/forms')).body;
  for(const item of list.slice(1)) assert.equal((await call('DELETE',`/forms/${item.id}`)).status,204);
  assert.equal((await call('DELETE',`/forms/${list[0].id}`)).status,400);
  for(const item of list.slice(1)) await call('POST',`/forms/${item.id}/restore`,{});
  assert.equal((await call('DELETE','/forms/missing')).status,404);
 });
 test('ลบถาวรได้เฉพาะแท็บที่ซ่อน ล้าง default ใบตรวจและเวอร์ชัน และไม่คืนกลับหลังโหลดใหม่',async()=>{
  const custom=(await call('POST','/forms',{name:'แท็บลบถาวร',icon:'medical'})).body;
  for (const id of [custom.id,'f11']) {
   const initial=(await call('GET',`/forms/${id}/default`)).body;
   const sheet=forms.get(id).sheets[0];const row=sheet.blocks[0].rows.find(row=>row.kind!=='signer');
   const labelKey=`${sheet.index}!${row.labelCell??`row.${row.cells[0]}`}`;
   assert.equal((await call('PUT',`/forms/${id}/default`,{...initial,cells:{...initial.cells,[labelKey]:'t:รายการทดสอบ'},baseRevision:initial.revision})).status,200);
   const record=(await call('POST',`/forms/${id}/records/ensure`,{month:6,year:2569})).body;
   assert.ok(record.id);
   assert.equal((await call('DELETE',`/forms/${id}/permanent`)).status,400);
   assert.equal((await call('DELETE',`/forms/${id}`)).status,204);
   assert.equal((await call('DELETE',`/forms/${id}/permanent`)).status,204);
   assert.ok(!(await call('GET','/forms')).body.some(form=>form.id===id));
   const reloaded=loadForms(templates,{store});
   assert.ok(!reloaded.list().some(form=>form.id===id));assert.equal(reloaded.has(id),false);
   assert.equal(store.getFormDefault(id),null);assert.equal(store.getCustomForm(id),null);
   assert.equal((await call('GET',`/records/${record.id}`)).status,404);
   assert.equal((await call('GET',`/records/${record.id}/versions`)).status,404);
   assert.equal((await call('GET',`/forms/${id}/default`)).status,404);
   assert.equal((await call('POST',`/forms/${id}/restore`,{})).status,404);
   assert.ok(store.listAudit().items.some(item=>item.action==='form.destroy'&&item.details.formId===id&&item.details.deletedRecords===1));
  }
 });
 test('แก้ default ของแท็บอื่นที่ซ่อนอยู่ได้ โดยไม่กู้คืนแท็บอัตโนมัติ',async()=>{
  assert.equal((await call('DELETE','/forms/f02')).status,204);
  const initial=(await call('GET','/forms/f02/default')).body;
  assert.equal((await call('PUT','/forms/f02/default',{...initial,name:'ชื่อเมนูใหม่',short:'เมนูใหม่',icon:'medical',baseRevision:initial.revision})).status,200);
  const form=(await call('GET','/forms')).body.find(form=>form.id==='f02');
  assert.equal(form.short,'เมนูใหม่');assert.equal(form.hidden,true);
  assert.equal((await call('POST','/forms/f02/restore',{})).status,204);
 });
 test('สีในแถว ช่อง ชื่อรายการ แถวเพิ่ม และตารางสำเนา ส่งออกได้พร้อม precedence',()=>{
  const cells={'0!B5':'check','0!C5':'cross','0!row.B5':'t:LABEL','0!fill.row.B5':'gray','0!fill.C5':'white','0!fill.label.B5':'white','0!x0.0.label':'t:EXTRA','0!x0.0.0':'t:EXTRACELL','0!fill.x0.0.0':'gray','0!tbl.1':'from:0','0!B1005':'t:CLONE','0!fill.row.B1005':'gray'};
  const clean=forms.validateCells('f01',cells).cells;
  const files=unzipSync(renderWorkbook({template:forms.template('f01'),form:forms.get('f01'),month:1,year:2569,cells:clean}));
  const xml=strFromU8(files['xl/worksheets/sheet1.xml']),styles=strFromU8(files['xl/styles.xml']);
  const xfs=/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)[1].match(/<xf\b[^>]*?\/>|<xf\b[^>]*?>[\s\S]*?<\/xf>/g);
  const fills=/<fills[^>]*>([\s\S]*?)<\/fills>/.exec(styles)[1].match(/<fill\b[^>]*?(?:\/>|>[\s\S]*?<\/fill>)/g);
  const cellTags=[...xml.matchAll(/<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)];
  const color=(tag)=>{assert.ok(tag);const s=Number(/\ss="(\d+)"/.exec(tag[2])?.[1]??0);const fill=Number(/\sfillId="(\d+)"/.exec(xfs[s])?.[1]??0);return fills[fill];};
  assert.match(color(cellTags.find(c=>c[1]==='B5')),/FFE5E7EB/);assert.match(color(cellTags.find(c=>c[1]==='C5')),/FFFFFFFF/);assert.match(color(cellTags.find(c=>c[3]?.includes('LABEL'))),/FFFFFFFF/);
  assert.match(color(cellTags.find(c=>c[3]?.includes('EXTRACELL'))),/FFE5E7EB/);assert.match(color(cellTags.find(c=>c[3]?.includes('CLONE'))),/FFE5E7EB/);
 });
});

test('ล้าง audit เก่ากว่า 2 เดือนตามรอบ cron และยังกันลบ log เอง',()=>{
 let stamp='2026-10-31T16:59:59.000Z';const store=openStore(':memory:',{now:()=>stamp});
 try{
  store.addAudit(null,'export.batch',{entityType:'export',entityName:'old'});
  stamp='2026-10-31T17:00:00.000Z';store.addAudit(null,'export.batch',{entityType:'export',entityName:'boundary'});
  stamp='2026-12-31T20:00:00.000Z';const result=store.runAuditRetention(new Date(stamp));assert.equal(result.deleted,1);
  assert.ok(!store.listAudit().items.some(entry=>entry.entityName==='old'));assert.ok(store.listAudit().items.some(entry=>entry.entityName==='boundary'));
  assert.ok(store.listAudit().items.some(entry=>entry.action==='audit.retention'));
  assert.equal(store.runAuditRetention(new Date('2027-01-31T03:00:00+07:00')).skipped,true);
  stamp='2027-03-01T03:00:00+07:00';assert.equal(store.runAuditRetention(new Date(stamp)).skipped,false);
  assert.ok(!store.listAudit().items.some(entry=>entry.entityName==='boundary'));
 }finally{store.close();}
});
