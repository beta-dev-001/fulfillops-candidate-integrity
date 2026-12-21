import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {returnedOrder} from '../../../packages/application/test/returns-fixture.ts';
import {buildServer} from '../src/server.ts';

async function fixture(t:any) {
  const f=returnedOrder(t);
  const r=f.authorize();
  const server=buildServer(f.db);
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>new Promise<void>(resolve=>server.close(()=>resolve())));
  const url='http://127.0.0.1:'+(server.address() as any).port;
  const call=async(path:string,method='GET',token='northstar-demo',key?:string)=>{
    const headers:Record<string,string>={authorization:'Bearer '+token};
    if(key!==undefined)headers['idempotency-key']=key;
    const res=await fetch(url+path,{method,headers});
    return {status:res.status,data:await res.json()};
  };
  return {...f,r,call,path:'/api/returns/'+r.id};
}
test('viewer can read return and other tenant cannot',async t=>{
  const f=await fixture(t);
  assert.equal((await f.call(f.path,'GET','northstar-viewer')).status,200);
  assert.equal((await f.call(f.path,'GET','harbor-demo')).status,404);
});
test('receive route credits once and original response replays',async t=>{
  const f=await fixture(t),before=f.stock();
  const first=await f.call(f.path+'/receive','POST','northstar-demo','receive-api');
  assert.equal(first.status,200);
  assert.equal(first.data.status,'RECEIVED');
  assert.deepEqual(await f.call(f.path+'/receive','POST','northstar-demo','receive-api'),first);
  assert.equal(f.stock().on_hand,before.on_hand+2);
});
test('receive route protects tenant operator role and idempotency key',async t=>{
  const f=await fixture(t);
  assert.equal((await f.call(f.path+'/receive','POST','northstar-viewer','v')).status,403);
  assert.equal((await f.call(f.path+'/receive','POST','harbor-demo','h')).status,404);
  assert.equal((await f.call(f.path+'/receive','POST')).status,400);
  assert.equal((await f.call(f.path)).data.status,'AUTHORIZED');
});
