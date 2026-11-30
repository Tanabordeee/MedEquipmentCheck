import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { createConnection } from '../src/connection.js';
import { createApp } from '../src/app.js';
import { createAuth } from '../src/auth.js';
import { loadForms } from '../src/forms.js';
import { openStore } from '../src/store.js';
import { createGate, ensureCloudflared, publicUrlFromLog, providerOrder, sshArguments, PROVIDERS } from '../../scripts/tunnel.mjs';
import { createProxyForwarder, parseProxyServer, detectProxy } from '../../scripts/netutil.mjs';
import net from 'node:net';
const temp=mkdtempSync(path.join(os.tmpdir(),'med-connection-'));
const file=path.join(temp,'connection.json');
const now=Date.parse('2026-11-28T07:00:00Z');
const connection=createConnection({statePath:file,now:()=>now});
after(()=>rmSync(temp,{recursive:true,force:true}));
const write=state=>writeFileSync(file,JSON.stringify({app:'med-equipment-check',status:'connected',publicUrl:'https://medical-check-test.trycloudflare.com',localUrl:'http://localhost:3210',updatedAt:new Date(now).toISOString(),...state}));

describe('Host connection and QR',()=>{
 const store=openStore(':memory:');let server,base;
 before(async()=>{const templates=path.join(path.dirname(fileURLToPath(import.meta.url)),'..','templates');server=createApp({store,forms:loadForms(templates,{store}),auth:createAuth({store}),connection}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));base=`http://127.0.0.1:${server.address().port}/api`;});
 after(()=>{server.close();store.close();});
 test('หน้าเชื่อมต่อบนเครื่องเปิดได้ก่อน login แต่ข้อมูลใบตรวจยังต้อง login',async()=>{write({});const status=await fetch(base+'/connection');assert.equal(status.status,200);assert.equal((await status.json()).publicUrl,'https://medical-check-test.trycloudflare.com');assert.equal((await fetch(base+'/records')).status,401);});
 test('QR SVG และ PNG encode ลิงก์เดียวกัน และดาวน์โหลด PNG ได้',async()=>{write({});const svg=await fetch(base+'/connection/qr.svg');assert.equal(svg.status,200);assert.match(svg.headers.get('content-type'),/image\/svg/);assert.match(await svg.text(),/<svg/);const png=await fetch(base+'/connection/qr.png');assert.match(png.headers.get('content-disposition'),/attachment/);const bytes=Buffer.from(await png.arrayBuffer());assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(bytes.readUInt32BE(16),1024);assert.deepEqual(bytes,await QRCode.toBuffer('https://medical-check-test.trycloudflare.com',{margin:4,errorCorrectionLevel:'M',width:1024,color:{dark:'#111111',light:'#ffffff'},type:'png'}));});
 test('ลิงก์หมดอายุ/หลุด/ไม่ใช่ Cloudflare จะไม่แจก QR เก่า',async()=>{for(const state of [{updatedAt:new Date(now-60000).toISOString()},{status:'error'},{publicUrl:'javascript:alert(1)'},{publicUrl:'https://x.trycloudflare.com.evil.test'}]){write(state);assert.equal(connection.status().publicUrl,null);assert.equal((await fetch(base+'/connection/qr.png')).status,409);}write({});});
 test('LAN mode เปิด QR จากลิงก์ IP วง LAN เท่านั้น',async()=>{
  for(const state of [{status:'local',publicUrl:'http://192.168.1.50:3210'},{status:'local',publicUrl:'http://10.20.30.40:3210'},{status:'local',publicUrl:'http://172.16.5.5:3210'},{status:'local',publicUrl:'http://172.32.5.5:3210'},{status:'local',publicUrl:'javascript:alert(1)'},{status:'local',publicUrl:'http://evil.test:3210'},{status:'connected',publicUrl:'http://192.168.1.50:3210'}]){
    write(state);
    const expect=/^http:\/\/(?:10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+):\d+$/.test(state.publicUrl)&&state.status==='local'?state.publicUrl:null;
    assert.equal(connection.status().publicUrl,expect,state.publicUrl);
    assert.equal((await fetch(base+'/connection/qr.png')).status,expect?200:409,state.publicUrl);
  }
  write({});
 });
});

test('Cloudflare gate กันหน้า QR ภายใน แปลง origin และไม่รับ visitor header ปลอม',async()=>{
 let captured;const upstream=http.createServer((req,res)=>{captured=req.headers;res.setHeader('set-cookie','test=value; HttpOnly');res.end('OK');});
 await new Promise(r=>upstream.listen(0,'127.0.0.1',r));const gate=createGate({webPort:upstream.address().port});await new Promise(r=>gate.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${gate.address().port}`;
 try{
  for(const route of ['/connect','/api/connection','/API/connection/qr.png','/api/%63onnection'])assert.equal((await fetch(base+route)).status,404,route);
  const response=await new Promise((resolve,reject)=>{
    const req=http.get(base+'/api/records',{headers:{Host:'test.trycloudflare.com',Origin:'https://test.trycloudflare.com','x-share-visitor':'spoof','x-forwarded-host':'evil','cf-connecting-ip':'203.0.113.7'}},res=>{let body='';res.on('data',chunk=>body+=chunk);res.on('end',()=>resolve({body,headers:res.headers}));});req.on('error',reject);
  });
  assert.equal(response.body,'OK');assert.equal(captured.origin,`http://localhost:${upstream.address().port}`);assert.equal(captured.host,`localhost:${upstream.address().port}`);assert.equal(captured['x-share-visitor'],'203.0.113.7');assert.equal(captured['x-forwarded-host'],undefined);assert.match(response.headers['set-cookie'][0],/Secure/);
 }finally{gate.close();upstream.close();}
});

test('Portable cloudflared ดาวน์โหลดเฉพาะ release ทางการ ตรวจ SHA256 และใช้ cache',async()=>{
 const root=mkdtempSync(path.join(os.tmpdir(),'med-cloudflared-'));const bytes=Buffer.from('verified-binary-fixture'),digest=createHash('sha256').update(bytes).digest('hex');let calls=0;
 const fake=async url=>{calls++;return url.includes('api.github.com')?{ok:true,json:async()=>({tag_name:'test',assets:[{name:'cloudflared-linux-amd64',digest:`sha256:${digest}`,browser_download_url:'https://github.com/cloudflare/cloudflared/releases/download/test/cloudflared-linux-amd64'}]})}:{ok:true,arrayBuffer:async()=>bytes};};
 try{
  const binary=await ensureCloudflared({root,platform:'linux',arch:'x64',env:{},fetcher:fake,say:()=>{}});assert.deepEqual(readFileSync(binary),bytes);assert.equal(calls,2);
  assert.equal(await ensureCloudflared({root,platform:'linux',arch:'x64',env:{},fetcher:()=>{throw Error('cache should avoid download');},say:()=>{}}),binary);
  const badRoot=path.join(root,'bad');const bad=async url=>url.includes('api.github.com')?{ok:true,json:async()=>({assets:[{name:'cloudflared-linux-amd64',digest:'sha256:'+'0'.repeat(64),browser_download_url:'https://github.com/cloudflare/cloudflared/releases/download/test/binary'}]})}:{ok:true,arrayBuffer:async()=>bytes};
  await assert.rejects(ensureCloudflared({root:badRoot,platform:'linux',arch:'x64',env:{},fetcher:bad,say:()=>{}}),/SHA256/);assert.ok(!existsSync(path.join(badRoot,'.runtime/bin/cloudflared-linux-x64')));
 }finally{rmSync(root,{recursive:true,force:true});}
 assert.equal(publicUrlFromLog('https://api.trycloudflare.com allocated https://good-portal.trycloudflare.com |'),'https://good-portal.trycloudflare.com');
 assert.equal(publicUrlFromLog('https://good.trycloudflare.com.evil.test'),null);
});

test('QR รับลิงก์ Pinggy และ localhost.run แต่ไม่รับโดเมนปลอม',()=>{
 for(const [url,ok] of [['https://idppw-49-231-9-211.free.pinggy.net',true],['https://qmttl-49-231-9-211.run.pinggy-free.link',true],['https://49cd5cce37a9cf.app.lhr.life',true],['https://x.pinggy.net.evil.test',false],['http://x.pinggy.net',false],['https://evilpinggy.net',false],['https://lhr.life.evil.test',false]]){
  write({publicUrl:url});assert.equal(connection.status().publicUrl,ok?url:null,url);
 }
 write({publicUrl:'https://a.free.pinggy.net',providerLabel:'Pinggy',expiryNote:'หมดอายุทุก 60 นาที'});
 assert.equal(connection.status().provider,'Pinggy');assert.equal(connection.status().note,'หมดอายุทุก 60 นาที');
 write({});
});

test('ลำดับผู้ให้บริการ tunnel: จำตัวที่สำเร็จ ตั้งลำดับเองได้ และข้ามชื่อที่ไม่รู้จัก',()=>{
 assert.deepEqual(providerOrder({env:{}}),['cloudflare','pinggy','localhost.run']);
 assert.deepEqual(providerOrder({env:{},lastGood:'pinggy'}),['pinggy','cloudflare','localhost.run']);
 assert.deepEqual(providerOrder({env:{TUNNEL_PROVIDERS:'pinggy, nope ,cloudflare'}}),['pinggy','cloudflare']);
 assert.deepEqual(providerOrder({env:{TUNNEL_PROVIDERS:'pinggy'},lastGood:'localhost.run'}),['pinggy']);
 const args=sshArguments(PROVIDERS.pinggy,{gatePort:3299,platform:'win32'});
 assert.ok(args.includes('UserKnownHostsFile=NUL')&&args.includes('-R0:127.0.0.1:3299')&&args.at(-1)==='free.pinggy.io'&&args.includes('443'));
 assert.equal(sshArguments(PROVIDERS['localhost.run'],{gatePort:3299,platform:'linux'}).at(-1),'nokey@localhost.run');
 assert.match('You are not authenticated.\nhttps://abc-1-2-3-4.free.pinggy.net\nhttps://abc.run.pinggy-free.link',PROVIDERS.pinggy.urlPattern);
 assert.equal(PROVIDERS['localhost.run'].urlPattern.exec('x.app.lhr.life tunneled with tls termination, https://x.app.lhr.life\n')?.[0],'https://x.app.lhr.life');
});

test('อ่านค่า proxy จาก env และรูปแบบของ Windows',async()=>{
 assert.equal(parseProxyServer('proxy.hosp:8080'),'http://proxy.hosp:8080');
 assert.equal(parseProxyServer('http=a:80;https=b:8443'),'http://b:8443');
 assert.equal(parseProxyServer(''),null);
 assert.equal((await detectProxy({env:{HTTPS_PROXY:'http://p:3128'},platform:'linux'})).url,'http://p:3128');
 assert.equal((await detectProxy({env:{},platform:'linux'})).url,null);
 const reg=(enable,server)=>async()=>({stdout:`    ProxyEnable    REG_DWORD    ${enable}\r\n    ProxyServer    REG_SZ    ${server}\r\n`});
 assert.equal((await detectProxy({env:{},platform:'win32',exec:reg('0x1','10.0.0.9:8080')})).url,'http://10.0.0.9:8080');
 assert.equal((await detectProxy({env:{},platform:'win32',exec:reg('0x0','10.0.0.9:8080')})).url,null);
});

test('ตัวส่งต่อผ่าน HTTP proxy (CONNECT) ส่งข้อมูลถึงปลายทางและรายงานเมื่อ proxy ปฏิเสธ',async()=>{
 const target=net.createServer(s=>s.write('SSH-2.0-fake\r\n')).listen(0,'127.0.0.1');await new Promise(r=>target.once('listening',r));
 let seen='';const proxy=net.createServer(client=>{client.once('data',data=>{seen=data.toString();const [,host,port]=/CONNECT ([^:]+):(\d+)/.exec(seen);
  if(host==='blocked.test'){client.end('HTTP/1.1 403 Forbidden\r\n\r\n');return;}
  const up=net.connect(target.address().port,'127.0.0.1',()=>{client.write('HTTP/1.1 200 Connection established\r\n\r\n');client.pipe(up);up.pipe(client);});});}).listen(0,'127.0.0.1');await new Promise(r=>proxy.once('listening',r));
 const proxyUrl=`http://127.0.0.1:${proxy.address().port}`;let errors=[];
 try{
  const ok=await createProxyForwarder({proxy:proxyUrl,host:'ssh.test',port:443});
  const banner=await new Promise((resolve,reject)=>{const c=net.connect(ok.port,'127.0.0.1');c.once('data',d=>{resolve(d.toString());c.destroy();});c.once('error',reject);});
  assert.equal(banner,'SSH-2.0-fake\r\n');assert.match(seen,/^CONNECT ssh\.test:443 HTTP\/1\.1/);ok.close();
  const bad=await createProxyForwarder({proxy:proxyUrl,host:'blocked.test',port:443,onError:e=>errors.push(e.message)});
  await new Promise(r=>{const c=net.connect(bad.port,'127.0.0.1');c.once('close',r);c.once('error',r);c.resume();});
  assert.match(errors[0]??'',/403/);bad.close();
 }finally{proxy.close();target.close();}
});
