import {existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {openDatabase} from '../packages/storage/src/database.ts';
import {seedCatalog} from '../packages/storage/src/seed.ts';
import {context} from '../packages/application/src/context.ts';
import {transferStock,getStock} from '../packages/application/src/inventory.ts';
import {buildServer} from '../apps/api/src/server.ts';
import {drain} from '../apps/worker/src/queue.ts';
import type {Job} from '../packages/domain/src/types.ts';

const mode=process.argv[2];
const file=resolve('data/ful104-incident.sqlite');
if(!['create','inspect','recover'].includes(mode)) {
  throw Error('Usage: node scripts/dead-letter-lab.ts create|inspect|recover');
}
if(mode==='create' && existsSync(file)) {
  throw Error('Incident already exists. Use inspect or recover; preserve the existing database.');
}
if(mode!=='create' && !existsSync(file)) {
  throw Error('Create the incident database first, before repairing the worker.');
}
const db=openDatabase(file);
const now=new Date('2026-12-01T10:00:00.000Z');
const ctx=context(db,{tenantId:'northstar',actorId:'lab-operator',role:'operator'},()=>now);
const event=()=>db.one<Job>("SELECT * FROM outbox WHERE topic='stock.transferred'")!;
const balances=()=>({east:getStock(ctx,'NS-EAST','BX-120').on_hand,
  west:getStock(ctx,'NS-WEST','BX-120').on_hand});
const show=()=>{
  const job=event();
  assert.ok(job,'Transfer event missing');
  console.log('event',JSON.stringify({id:job.id,topic:job.topic,
    status:job.status,attempts:job.attempts,max_attempts:job.max_attempts,
    last_error:job.last_error}));
  console.log('stock',JSON.stringify(balances()));
  console.log('activity',db.one('SELECT count(*) n FROM activity WHERE event_id=?',job.id).n);
  console.log('audit',JSON.stringify(db.all(
    "SELECT actor_id,action,details FROM audit_log WHERE action='job.requeued' AND aggregate_id=?",
    job.id)));
};
try {
  if(mode==='create') {
    seedCatalog(db);
    transferStock(ctx,{fromWarehouseId:'NS-EAST',toWarehouseId:'NS-WEST',
      sku:'BX-120',quantity:5,reason:'Balance warehouse stock'},'incident-transfer');
    const id=event().id;
    // Lab-only retry budget to reproduce exhaustion quickly.
    db.run('UPDATE outbox SET max_attempts=2 WHERE id=?',id);
    console.log('attempt 1',drain(db,1,()=>now));
    console.log('attempt 2',drain(db,1,()=>new Date(now.getTime()+1000)));
    show();
    assert.equal(event().status,'DEAD','Create before fixing the missing worker topic');
    assert.equal(event().attempts,2);
    console.log('INCIDENT: transfer committed; projection exhausted its retry budget.');
  } else if(mode==='inspect') {
    show();
  } else {
    const before=event();
    const stock=balances();
    assert.ok(['DEAD','DONE'].includes(before.status),'Expected dead event or completed replay');
    const server=buildServer(db);
    server.listen(0,'127.0.0.1');await once(server,'listening');
    try {
      const url='http://127.0.0.1:'+(server.address() as any).port;
      const request=async()=>{
        const response=await fetch(url+'/api/jobs/'+before.id+'/requeue',{
          method:'POST',headers:{authorization:'Bearer northstar-demo',
            'content-type':'application/json','idempotency-key':'recover-transfer-1'},
          body:JSON.stringify({reason:'Transfer projection handler restored'})
        });
        const data=await response.json();
        console.log('POST requeue',response.status,JSON.stringify(data));
        assert.equal(response.status,200);
        return data;
      };
      const first=await request();
      console.log('worker',drain(db,10));
      const replay=await request();
      assert.deepEqual(replay,first);
      const after=event();
      assert.equal(after.id,before.id);
      assert.equal(after.payload,before.payload);
      assert.equal(after.status,'DONE');
      assert.equal(after.attempts,1);
      assert.deepEqual(balances(),stock);
      assert.equal(db.one('SELECT count(*) n FROM activity WHERE event_id=?',before.id).n,1);
      assert.equal(db.one('SELECT count(*) n FROM outbox').n,1);
      assert.equal(db.one("SELECT count(*) n FROM audit_log WHERE action='job.requeued'").n,1);
      show();
      console.log('PASS: same event recovered once, original stock unchanged, audit retained.');
    } finally {
      await new Promise<void>(r=>server.close(()=>r()));
    }
  }
} finally {
  db.close();
}
