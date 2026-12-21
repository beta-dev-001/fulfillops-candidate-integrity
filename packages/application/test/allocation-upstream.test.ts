import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';
import {allocateOrder} from '../src/orders.ts';

test('allocation metadata retains operator-facing order reference',t=>{
  const {db,ctx,order}=setup();t.after(()=>db.close());
  const o=order('UPSTREAM-TRACE');
  allocateOrder(ctx,o.id);
  const a=JSON.parse(db.one("SELECT details FROM audit_log WHERE action='order.allocated'").details);
  const e=JSON.parse(db.one("SELECT payload FROM outbox WHERE topic='order.allocated'").payload);
  assert.equal(a.externalRef,'UPSTREAM-TRACE');
  assert.equal(e.externalRef,'UPSTREAM-TRACE');
  assert.deepEqual(a,e);
});
