import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { openDatabase } from '../../../packages/storage/src/database.ts';
import { seedCatalog } from '../../../packages/storage/src/seed.ts';
import { buildServer } from '../src/server.ts';
import { context } from '../../../packages/application/src/context.ts';
import { transferStock,adjustInventory,getStock } from '../../../packages/application/src/inventory.ts';

const path='/api/inventory/transfers';
const input={fromWarehouseId:'NS-EAST',toWarehouseId:'NS-WEST',
  sku:'BX-120',quantity:5,reason:'Balance warehouse stock'};

async function setup(t: any) {
  const db=openDatabase(':memory:');
  seedCatalog(db);
  const ctx=context(db,{tenantId:'northstar',actorId:'test-operator',role:'operator'});
  const server=buildServer(db);
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const url='http://127.0.0.1:'+(server.address() as any).port;
  t.after(async()=>{await new Promise<void>(r=>server.close(()=>r()));db.close();});
  async function call(route:string,method='GET',body?:unknown,token='northstar-demo',key?:string) {
    const headers:Record<string,string>={authorization:'Bearer '+token};
    if(body!==undefined)headers['content-type']='application/json';
    if(key!==undefined)headers['idempotency-key']=key;
    const res=await fetch(url+route,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
    return {status:res.status,data:await res.json()};
  }
  const create=(body:unknown=input,key='api-transfer',token='northstar-demo')=>call(path,'POST',body,token,key);
  const stock=()=>getStock(ctx,input.fromWarehouseId,input.sku);
  const seed=(key='seed-transfer',quantity=5)=>transferStock(ctx,{...input,quantity},key);
  return {db,ctx,url,call,create,stock,seed};
}

test('transfer routes reject unauthenticated requests',async t=>{
  const {call}=await setup(t);
  assert.equal((await call(path,'POST',input,'invalid','a')).status,401);
  assert.equal((await call(path,'GET',undefined,'invalid')).status,401);
});
test('create transfer via API returns complete receipt and changes both warehouses',async t=>{
  const {create,call}=await setup(t);
  const created=await create();
  assert.equal(created.status,201);
  assert.equal(created.data.source.before.onHand,30);
  assert.equal(created.data.source.after.onHand,25);
  assert.equal(created.data.destination.before.onHand,47);
  assert.equal(created.data.destination.after.onHand,52);
  assert.equal((await call('/api/inventory?warehouse=NS-EAST')).data.find((x:any)=>x.sku==='BX-120').on_hand,25);
  assert.equal((await call('/api/inventory?warehouse=NS-WEST')).data.find((x:any)=>x.sku==='BX-120').on_hand,52);
});
test('transfer API replay returns same 201 receipt and rejects changed requests',async t=>{
  const {create,stock,db}=await setup(t);
  const first=await create();assert.equal(first.status,201);
  assert.deepEqual(await create(),first);
  const conflict=await create({...input,quantity:6});
  assert.equal(conflict.status,409);assert.equal(conflict.data.error.code,'IDEMPOTENCY_CONFLICT');
  assert.equal(stock().on_hand,25);
  assert.equal(db.one("SELECT count(*) n FROM audit_log WHERE action='stock.transferred'").n,1);
  assert.equal(db.one("SELECT count(*) n FROM outbox WHERE topic='stock.transferred'").n,1);
});
test('viewer transfer is forbidden before body parsing',async t=>{
  const {create,url,stock}=await setup(t);
  const denied=await create(input,'viewer','northstar-viewer');
  assert.equal(denied.status,403);assert.equal(denied.data.error.code,'FORBIDDEN');
  const invalid=await fetch(url+path,{method:'POST',
    headers:{authorization:'Bearer northstar-viewer','content-type':'application/json','idempotency-key':'viewer'},body:'{'});
  assert.equal(invalid.status,403);assert.equal(stock().on_hand,30);
});
test('transfer API requires a valid idempotency key without mutating stock',async t=>{
  const {call,create,stock}=await setup(t);
  for(const result of [await call(path,'POST',input),await create(input,'bad key'),await create(input,'')]){
    assert.equal(result.status,400);assert.equal(result.data.error.code,'INVALID_KEY');
  }
  assert.equal(stock().on_hand,30);
});
test('transfer API rejects invalid input and same warehouse',async t=>{
  const {create,stock}=await setup(t);
  const zero=await create({...input,quantity:0});
  assert.equal(zero.status,400);assert.equal(zero.data.error.code,'INVALID_INPUT');
  const same=await create({...input,toWarehouseId:'NS-EAST'});
  assert.equal(same.status,400);assert.equal(same.data.error.code,'SAME_WAREHOUSE');
  assert.equal(stock().on_hand,30);
});
test('transfer API rejects cross-tenant destination and insufficient stock',async t=>{
  const {create,stock}=await setup(t);
  const foreign=await create({...input,toWarehouseId:'HB-MAIN'});
  assert.equal(foreign.status,404);assert.equal(foreign.data.error.code,'NOT_FOUND');
  const exceeds=await create({...input,quantity:31});
  assert.equal(exceeds.status,409);assert.equal(exceeds.data.error.code,'INSUFFICIENT_STOCK');
  assert.equal(stock().on_hand,30);
});
test('transfer API handles malformed JSON and incorrect content type',async t=>{
  const {url,stock}=await setup(t);
  const headers={authorization:'Bearer northstar-demo','content-type':'application/json','idempotency-key':'invalid-json'};
  assert.equal((await fetch(url+path,{method:'POST',headers,body:'{'})).status,400);
  assert.equal((await fetch(url+path,{method:'POST',headers:{...headers,'content-type':'text/plain'},body:'x'})).status,415);
  assert.equal(stock().on_hand,30);
});
test('read historical receipt after stock changes with viewer permission',async t=>{
  const {call,seed,ctx,stock}=await setup(t);
  const prior=seed();
  adjustInventory(ctx,'NS-EAST','BX-120',4,'Cycle count','later');
  assert.equal(stock().on_hand,29);
  const actual=await call(path+'/'+prior.id,'GET',undefined,'northstar-viewer');
  assert.equal(actual.status,200);assert.deepEqual(actual.data,prior);
  assert.equal(actual.data.source.after.onHand,25);
});
test('receipt detail is tenant-scoped and returns safe not-found',async t=>{
  const {call,seed}=await setup(t);
  const prior=seed();
  assert.equal((await call(path+'/'+prior.id)).status,200);
  const foreign=await call(path+'/'+prior.id,'GET',undefined,'harbor-demo');
  const missing=await call(path+'/unknown-id');
  assert.equal(foreign.status,404);assert.equal(missing.status,404);
  assert.deepEqual(foreign.data,missing.data);
  assert.equal(foreign.data.error.code,'NOT_FOUND');
});
test('list transfer receipts newest first with pagination and tenant scope',async t=>{
  const {call,seed}=await setup(t);
  const earlier=seed('first',2);
  const later=seed('second',3);
  const list=await call(path,'GET',undefined,'northstar-viewer');
  assert.equal(list.status,200);assert.deepEqual(list.data,[later,earlier]);
  assert.deepEqual((await call(path+'?limit=1&offset=1')).data,[earlier]);
  assert.deepEqual((await call(path+'?limit=1&offset=2')).data,[]);
  assert.deepEqual((await call(path,'GET',undefined,'harbor-demo')).data,[]);
});
test('transfer listing rejects invalid pagination',async t=>{
  const {call}=await setup(t);
  for(const query of ['?limit=0','?limit=101','?offset=-1','?limit=nope']){
    const result=await call(path+query);
    assert.equal(result.status,400);assert.equal(result.data.error.code,'INVALID_INPUT');
  }
});
test('transfer listing excludes unrelated inventory audit records',async t=>{
  const {call,seed,ctx}=await setup(t);
  const receipt=seed();
  adjustInventory(ctx,'NS-EAST','BX-120',1,'Cycle count','adjust');
  assert.deepEqual((await call(path)).data,[receipt]);
  const nonTransfer=await call(path+'/NS-EAST%3ABX-120');
  assert.equal(nonTransfer.status,404);
});
