import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {once} from 'node:events';
import {spawnSync} from 'node:child_process';
import {openDatabase} from '../packages/storage/src/database.ts';
import {buildServer} from '../apps/api/src/server.ts';

const dir=mkdtempSync(join(tmpdir(),'fulfillops-smoke-'));
const path=join(dir,'smoke.sqlite');
const env={...process.env,FULFILLOPS_DB:path};
let db:ReturnType<typeof openDatabase>|undefined;
let server:ReturnType<typeof buildServer>|undefined;
try {
  const seed=spawnSync(process.execPath,['scripts/seed.ts'],{env,encoding:'utf8'});
  assert.equal(seed.status,0,seed.stderr);console.log(seed.stdout.trim());
  db=openDatabase(path);server=buildServer(db);
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const base='http://127.0.0.1:'+(server.address() as any).port;
  async function call(route:string,method='GET',body?:unknown){
    const response=await fetch(base+'/api/'+route,{method,headers:{authorization:'Bearer northstar-demo','content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
    const data=await response.json();assert.ok(response.ok,JSON.stringify(data));return data;
  }
  assert.equal((await fetch(base+'/')).status,200);
  for(const asset of ['app.js','client.js','style.css'])assert.equal((await fetch(base+'/'+asset)).status,200);
  const initial=await call('inventory?warehouse=NS-EAST');
  const stock=initial.find((x:any)=>x.sku==='BX-120');
  const order=await call('orders','POST',{externalRef:'SMOKE-ORDER',customer:'Smoke Test',warehouseId:'NS-EAST',lines:[{sku:'BX-120',quantity:2}]});
  await call('orders/'+order.id+'/allocate','POST');
  const ship=await call('shipments','POST',{orderId:order.id,carrier:'ParcelLine'});
  await call('shipments/'+ship.id+'/advance','POST',{status:'PACKED'});
  await call('shipments/'+ship.id+'/advance','POST',{status:'DISPATCHED',trackingRef:'SMOKE-T1'});
  assert.equal((await call('orders/'+order.id)).status,'SHIPPED');
  const end=(await call('inventory?warehouse=NS-EAST')).find((x:any)=>x.sku==='BX-120');
  assert.equal(end.on_hand,stock.on_hand-2);assert.equal(end.reserved,stock.reserved);
  const po=await call('receiving','POST',{externalRef:'SMOKE-PO',supplier:'Smoke supplier',warehouseId:'NS-EAST',lines:[{sku:'BX-120',quantity:5}]});
  const received=await call('receiving/'+po.id+'/receive','POST',{deliveryRef:'SMOKE-DELIVERY',lines:[{sku:'BX-120',quantity:5}]});
  assert.equal(received.status,'RECEIVED');
  assert.equal((await call('inventory?warehouse=NS-EAST')).find((x:any)=>x.sku==='BX-120').on_hand,end.on_hand+5);
  const worker=spawnSync(process.execPath,['apps/worker/src/main.ts','--once'],{env,encoding:'utf8'});
  assert.equal(worker.status,0,worker.stderr);
  // The seed plus smoke workflow may create more than one polling batch.
  const second=spawnSync(process.execPath,['apps/worker/src/main.ts','--once'],{env,encoding:'utf8'});
  assert.equal(second.status,0,second.stderr);
  assert.ok((await call('activity')).some((x:any)=>x.aggregate_id===ship.id&&x.topic==='shipment.dispatched'));
  assert.equal(db.one("SELECT count(*) n FROM outbox WHERE status!='DONE'").n,0);
  console.log('PASS: seeded persistent database, HTTP assets, create/allocate/ship workflow, inventory conservation, inbound receiving, and separate worker projection.');
} finally {
  if(server)await new Promise<void>(r=>server!.close(()=>r()));
  db?.close();rmSync(dir,{recursive:true,force:true});
}
