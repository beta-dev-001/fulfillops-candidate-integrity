import {test} from 'node:test';
import assert from 'node:assert/strict';
import {returnedOrder,mixed} from '../../../packages/application/test/returns-fixture.ts';
import {receiveReturn} from '../../../packages/application/src/returns.ts';
import {drain} from '../src/queue.ts';

test('return receipt projects once without another stock movement',t=>{
  const f=returnedOrder(t);
  const r=f.authorize([mixed[0]]);
  receiveReturn(f.ctx,r.id,'project');
  const after=f.stock();
  assert.equal(drain(f.db,100,f.now).failed,0);
  assert.equal(f.db.one("SELECT status FROM outbox WHERE topic='return.received'").status,'DONE');
  assert.equal(f.db.one("SELECT count(*) n FROM activity WHERE topic='return.received'").n,1);
  assert.equal(drain(f.db,100,f.now).processed,0);
  assert.deepEqual(f.stock(),after);
});
