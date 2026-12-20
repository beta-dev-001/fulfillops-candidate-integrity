import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup} from '../../../packages/application/test/helpers.ts';
import {transferStock,getStock} from '../../../packages/application/src/inventory.ts';
import {publish} from '../../../packages/application/src/context.ts';
import {requeueDeadJob} from '../../../packages/application/src/jobs.ts';
import {claimJob,processJob,failJob,drain} from '../src/queue.ts';

const transfer={fromWarehouseId:'NS-EAST',toWarehouseId:'NS-WEST',
  sku:'BX-120',quantity:5,reason:'Warehouse replenishment'};

test('stock transfer events project into activity',t=>{
  const {db,ctx,now}=setup();t.after(()=>db.close());
  const receipt=transferStock(ctx,transfer,'transfer');
  assert.deepEqual(drain(db,10,now),{processed:1,failed:0});
  const activity=db.one('SELECT * FROM activity WHERE aggregate_id=?',receipt.id);
  assert.equal(activity.topic,'stock.transferred');
  assert.equal(activity.summary,'Stock transferred between warehouses');
  assert.equal(db.one('SELECT status FROM outbox').status,'DONE');
});
test('recovered transfer rotates lease and projects exactly once',t=>{
  const {db,ctx,now}=setup();t.after(()=>db.close());
  transferStock(ctx,transfer,'transfer');
  const before=getStock(ctx,'NS-EAST','BX-120');
  db.run('UPDATE outbox SET max_attempts=1');
  const old=claimJob(db,now())!;
  assert.equal(failJob(db,old,Error('Temporary projector outage'),now()),true);
  assert.equal(db.one('SELECT status FROM outbox').status,'DEAD');
  const receipt=requeueDeadJob(ctx,old.id,{reason:'Projector restored'},'retry');
  const next=claimJob(db,now())!;
  assert.equal(next.id,old.id);
  assert.equal(next.attempts,1);
  assert.notEqual(next.lease_token,old.lease_token);
  assert.equal(processJob(db,old,now()),false);
  assert.equal(failJob(db,old,Error('Stale worker'),now()),false);
  assert.equal(processJob(db,next,now()),true);
  assert.deepEqual(requeueDeadJob(ctx,old.id,{reason:'Projector restored'},'retry'),receipt);
  assert.equal(db.one('SELECT status FROM outbox').status,'DONE');
  assert.equal(db.one('SELECT count(*) n FROM activity WHERE event_id=?',old.id).n,1);
  assert.equal(db.one('SELECT count(*) n FROM outbox').n,1);
  assert.deepEqual(getStock(ctx,'NS-EAST','BX-120'),before);
  assert.deepEqual(drain(db,10,now),{processed:0,failed:0});
});
test('unknown topics still fail after recovery rather than silently completing',t=>{
  const {db,ctx,now}=setup();t.after(()=>db.close());
  const id=publish(ctx,'unknown.topic','legacy',{});
  db.run('UPDATE outbox SET max_attempts=1 WHERE id=?',id);
  assert.equal(drain(db,1,now).failed,1);
  requeueDeadJob(ctx,id,{reason:'Retry after investigation'},'retry');
  assert.equal(drain(db,1,now).failed,1);
  assert.equal(db.one('SELECT status FROM outbox WHERE id=?',id).status,'DEAD');
  assert.equal(db.one('SELECT count(*) n FROM activity').n,0);
});
