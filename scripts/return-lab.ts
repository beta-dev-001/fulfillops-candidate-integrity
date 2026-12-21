import assert from 'node:assert/strict';
import {returnedOrder,mixed} from '../packages/application/test/returns-fixture.ts';
import {receiveReturn,getReturn} from '../packages/application/src/returns.ts';
import {drain} from '../apps/worker/src/queue.ts';
const f=returnedOrder();
const verify=process.argv.includes('verify');
try {
  const stock=()=>({sellable:f.stock().on_hand,damagedSku:f.stock('TP-480').on_hand});
  const r=f.authorize();
  const before=stock();
  console.log('Before receipt',before);
  const result=receiveReturn(f.ctx,r.id,'lab-receive');
  const after=stock();
  console.log('After receipt',after,'status',result.status);
  const replay=receiveReturn(f.ctx,r.id,'lab-receive');
  console.log('Replay stock',stock());
  const excess=f.authorize([{sku:'BX-120',quantity:2,disposition:'RESTOCK'}]);
  let rejection='NONE';
  try {receiveReturn(f.ctx,excess.id,'lab-excess');}
  catch(error){rejection=(error as any).code;}
  console.log('Excess receipt',rejection,getReturn(f.ctx,excess.id).status);
  const worker=drain(f.db,100,f.now);
  console.log('Worker',worker);
  const event=f.db.one("SELECT status,payload FROM outbox WHERE topic='return.received' AND aggregate_id=?",r.id);
  console.log('Return event',event);
  if(verify) {
    assert.deepEqual(after,{sellable:before.sellable+2,damagedSku:before.damagedSku});
    assert.deepEqual(replay,result);
    assert.equal(rejection,'OVER_RETURN');
    assert.deepEqual(stock(),after);
    assert.equal(worker.failed,0);
    assert.equal(event.status,'DONE');
    const payload=JSON.parse(event.payload);
    assert.equal(payload.restocked,2);assert.equal(payload.damaged,1);
    console.log('PASS: disposition, cumulative limit, replay and worker projection.');
  }
} finally {f.db.close();}
