import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {jobFixture} from '../../../packages/application/test/jobs-fixture.ts';
import {buildServer} from '../src/server.ts';

async function setup(t:any,status:'DEAD'|'DONE'='DEAD') {
  const f=jobFixture(t,status,false);
  const server=buildServer(f.db);
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const url='http://127.0.0.1:'+(server.address() as any).port;
  t.after(async()=>{await new Promise<void>(r=>server.close(()=>r()));f.db.close();});
  async function call(token='northstar-demo',key:string|undefined='retry',
    body:unknown={reason:'Projector restored'}) {
    const headers:Record<string,string>={authorization:'Bearer '+token,
      'content-type':'application/json'};
    if(key!==undefined)headers['idempotency-key']=key;
    const res=await fetch(url+'/api/jobs/'+f.id+'/requeue',{
      method:'POST',headers,body:JSON.stringify(body)
    });
    return {status:res.status,data:await res.json()};
  }
  return {...f,call};
}
test('requeue API returns 200 receipt and replays without duplication',async t=>{
  const {call,state,audits}=await setup(t);
  const first=await call();
  assert.equal(first.status,200);
  assert.equal(first.data.status,'PENDING');
  assert.deepEqual(await call(),first);
  assert.equal(state().attempts,0);
  assert.equal(audits().length,1);
});
test('requeue API enforces authentication, role and tenant isolation',async t=>{
  const {call,state}=await setup(t);
  assert.equal((await call('invalid')).status,401);
  assert.equal((await call('northstar-viewer')).status,403);
  assert.equal((await call('harbor-demo')).status,404);
  assert.equal(state().status,'DEAD');
});
test('requeue API rejects malformed reason or key without side effects',async t=>{
  const {call,state}=await setup(t);
  assert.equal((await call('northstar-demo','retry',{reason:''})).status,400);
  assert.equal((await call('northstar-demo','bad key')).status,400);
  assert.equal(state().status,'DEAD');
});
test('requeue API rejects completed jobs',async t=>{
  const {call,state}=await setup(t,'DONE');
  assert.equal((await call()).status,409);
  assert.equal(state().status,'DONE');
});
