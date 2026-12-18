import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { openDatabase } from '../../../packages/storage/src/database.ts';
import { seedCatalog } from '../../../packages/storage/src/seed.ts';
import { buildServer } from '../src/server.ts';
async function setup(t: any) {
  const db=openDatabase(':memory:');seedCatalog(db);
  const server=buildServer(db);server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(async()=>{await new Promise<void>(r=>server.close(()=>r()));db.close();});
  const url='http://127.0.0.1:'+(server.address() as any).port;
  async function call(path: string,method='GET',body?: unknown,token='northstar-demo',key?: string) {
    const headers: Record<string,string>={authorization:'Bearer '+token};
    if(body!==undefined) headers['content-type']='application/json';
    if(key) headers['idempotency-key']=key;
    const res=await fetch(url+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
    return {status:res.status,data:await res.json()};
  }
  return {call,url};
}
const input={externalRef:'API-1',customer:'Example buyer',warehouseId:'NS-EAST',lines:[{sku:'BX-120',quantity:2}]};
test('health endpoint has no auth requirement',async t=>{
  const {call}=await setup(t);assert.deepEqual(await call('/api/health','GET',undefined,'none'),{status:200,data:{status:'ok',database:true}});
});
test('rejects invalid token',async t=>{
  const {call}=await setup(t);assert.equal((await call('/api/orders','GET',undefined,'none')).status,401);
});
test('lists tenant catalog',async t=>{
  const {call}=await setup(t);assert.equal((await call('/api/products')).data.length,12);
  assert.equal((await call('/api/warehouses','GET',undefined,'harbor-demo')).data[0].id,'HB-MAIN');
});
test('create, allocate, dispatch and deliver via API',async t=>{
  const {call}=await setup(t);
  const created=await call('/api/orders','POST',input);assert.equal(created.status,201);
  const id=created.data.id;assert.equal((await call('/api/orders/'+id+'/allocate','POST')).data.status,'ALLOCATED');
  const s=await call('/api/shipments','POST',{orderId:id,carrier:'Local Parcel'});
  assert.equal(s.status,201);
  const path='/api/shipments/'+s.data.id+'/advance';
  assert.equal((await call(path,'POST',{status:'PACKED'})).status,200);
  assert.equal((await call(path,'POST',{status:'DISPATCHED',trackingRef:'TRACK-1'})).status,200);
  assert.equal((await call(path,'POST',{status:'DELIVERED'})).data.status,'DELIVERED');
  assert.equal((await call('/api/orders/'+id)).data.status,'SHIPPED');
});
test('order endpoint enforces tenant boundaries',async t=>{
  const {call}=await setup(t);const o=await call('/api/orders','POST',input);
  assert.equal((await call('/api/orders/'+o.data.id,'GET',undefined,'harbor-demo')).status,404);
});
test('idempotency key replay returns same order',async t=>{
  const {call}=await setup(t);
  const first=await call('/api/orders','POST',input,'northstar-demo','create-01');
  const second=await call('/api/orders','POST',input,'northstar-demo','create-01');
  assert.deepEqual(first.data,second.data);
});
test('rejects viewer writes',async t=>{
  const {call}=await setup(t);assert.equal((await call('/api/orders','POST',input,'northstar-viewer')).status,403);
});
test('validates malformed input and pagination',async t=>{
  const {call}=await setup(t);assert.equal((await call('/api/orders','POST',{...input,lines:[]})).status,400);
  assert.equal((await call('/api/orders?limit=300')).status,400);
  assert.equal((await call('/api/orders?status=UNKNOWN')).status,400);
});
test('returns safe not-found error',async t=>{
  const {call}=await setup(t);assert.equal((await call('/api/nope')).data.error.code,'NOT_FOUND');
});
test('rejects malformed JSON and incorrect media type',async t=>{
  const {url}=await setup(t);
  const headers={authorization:'Bearer northstar-demo','content-type':'application/json'};
  assert.equal((await fetch(url+'/api/orders',{method:'POST',headers,body:'{'})).status,400);
  assert.equal((await fetch(url+'/api/orders',{method:'POST',headers:{...headers,'content-type':'text/plain'},body:'x'})).status,415);
});
