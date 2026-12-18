import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from '../../../packages/application/test/helpers.ts';
import { claimJob, processJob, failJob, drain } from '../src/queue.ts';
import { publish } from '../../../packages/application/src/context.ts';
import { listActivity } from '../../../packages/application/src/reporting.ts';
test('drain projects pending event and acknowledges it',t=>{
  const {db,ctx,now,order}=setup();t.after(()=>db.close());order();
  assert.deepEqual(drain(db,100,now),{processed:1,failed:0});
  assert.equal(listActivity(ctx)[0].topic,'order.created');
  assert.deepEqual(drain(db,100,now),{processed:0,failed:0});
});
test('a leased job cannot be claimed twice',t=>{
  const {db,now,order}=setup();t.after(()=>db.close());order();
  assert.ok(claimJob(db,now()));
  assert.equal(claimJob(db,now()),undefined);
});
test('expired worker lease can be recovered; old token rejected',t=>{
  const {db,now,order}=setup();t.after(()=>db.close());order();
  const old=claimJob(db,now(),1000)!;
  const later=new Date(now().getTime()+2000);
  const next=claimJob(db,later)!;
  assert.equal(next.id,old.id);assert.equal(next.attempts,2);
  assert.notEqual(next.lease_token,old.lease_token);
  assert.equal(processJob(db,old,later),false);
  assert.equal(processJob(db,next,later),true);
});
test('failed jobs back off before retrying',t=>{
  const {db,now,order}=setup();t.after(()=>db.close());order();
  const job=claimJob(db,now())!;
  assert.ok(failJob(db,job,Error('temporary'),now()));
  assert.equal(claimJob(db,now()),undefined);
  assert.equal(claimJob(db,new Date(now().getTime()+1000))!.attempts,2);
});
test('unknown topic fails and reaches dead letter after retries',t=>{
  const {db,ctx,now}=setup();t.after(()=>db.close());const id=publish(ctx,'unknown.topic','R',{});
  db.run('UPDATE outbox SET max_attempts=2 WHERE id=?',id);
  assert.equal(drain(db,100,now).failed,1);
  assert.equal(drain(db,100,()=>new Date(now().getTime()+1000)).failed,1);
  assert.equal(db.one('SELECT status FROM outbox WHERE id=?',id).status,'DEAD');
});
test('final abandoned lease reaches dead state',t=>{
  const {db,now,order}=setup();t.after(()=>db.close());order();
  db.run('UPDATE outbox SET max_attempts=1');
  claimJob(db,now(),10);
  assert.equal(claimJob(db,new Date(now().getTime()+11)),undefined);
  assert.equal(db.one('SELECT status FROM outbox').status,'DEAD');
});
test('activity projection keeps tenant separation',t=>{
  const {db,ctx,other,now,order}=setup();t.after(()=>db.close());order();
  drain(db,100,now);
  assert.equal(listActivity(ctx).length,1);assert.equal(listActivity(other).length,0);
});
