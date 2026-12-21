import {test} from 'node:test';
import assert from 'node:assert/strict';
import {returnedOrder,mixed} from './returns-fixture.ts';
import {getReturn,receiveReturn,authorizeReturn} from '../src/returns.ts';
import {getOrder,allocateOrder} from '../src/orders.ts';
import {advanceShipment} from '../src/shipments.ts';

test('authorization creates no inventory movement',t=>{
  const f=returnedOrder(t);
  const before=f.stock();
  const r=f.authorize();
  assert.equal(r.status,'AUTHORIZED');
  assert.deepEqual(f.stock(),before);
  assert.throws(()=>f.authorize([{sku:'BX-120',quantity:4,disposition:'RESTOCK'}]),{code:'OVER_RETURN'});
  assert.throws(()=>f.authorize([{sku:'ZZ-99',quantity:1,disposition:'RESTOCK'}]),{code:'UNEXPECTED_SKU'});
  assert.throws(()=>f.authorize([{sku:'BX-120',quantity:1,disposition:'SCRAP'}]),{code:'INVALID_INPUT'});
  assert.throws(()=>f.authorize([mixed[0],mixed[0]]),{code:'DUPLICATE_LINE'});
});
test('mixed receipt restocks sellable goods but not damaged goods',t=>{
  const f=returnedOrder(t);
  allocateOrder(f.ctx,f.order('OTHER-ACTIVE',[{sku:'BX-120',quantity:1}]).id);
  const a=f.stock(), b=f.stock('TP-480');
  const r=f.authorize();
  const done=receiveReturn(f.ctx,r.id,'receive-mixed');
  assert.equal(done.status,'RECEIVED');
  assert.equal(f.stock().on_hand,a.on_hand+2);
  assert.equal(f.stock().reserved,a.reserved);
  assert.equal(f.stock().version,a.version+1);
  assert.deepEqual(f.stock('TP-480'),b);
  assert.equal(getOrder(f.ctx,f.o.id).status,'SHIPPED');
});
test('receipt requires actual delivery before any stock movement',t=>{
  const f=returnedOrder(t,false);
  const r=f.authorize(), before=f.stock();
  assert.throws(()=>receiveReturn(f.ctx,r.id,'receive-before-delivery'),{code:'INVALID_SHIPMENT_STATE'});
  assert.equal(getReturn(f.ctx,r.id).status,'AUTHORIZED');
  assert.deepEqual(f.stock(),before);
  advanceShipment(f.ctx,f.shipment.id,'DELIVERED',null);
  assert.equal(receiveReturn(f.ctx,r.id,'receive-before-delivery').status,'RECEIVED');
});
test('cumulative returns count both damaged and restocked units',t=>{
  const f=returnedOrder(t);
  const a=f.authorize([{sku:'BX-120',quantity:2,disposition:'DAMAGED'}]);
  receiveReturn(f.ctx,a.id,'first');
  const b=f.authorize([{sku:'BX-120',quantity:2,disposition:'RESTOCK'}]);
  const before=f.stock();
  assert.throws(()=>receiveReturn(f.ctx,b.id,'second'),{code:'OVER_RETURN'});
  assert.deepEqual(f.stock(),before);
  assert.equal(getReturn(f.ctx,b.id).status,'AUTHORIZED');
});
test('receipt replay is idempotent and different key cannot receive twice',t=>{
  const f=returnedOrder(t);
  const r=f.authorize([mixed[0]]);
  const first=receiveReturn(f.ctx,r.id,'same');
  const before=f.stock();
  assert.deepEqual(receiveReturn(f.ctx,r.id,'same'),first);
  assert.throws(()=>receiveReturn(f.ctx,r.id,'different'),{code:'INVALID_RETURN_STATE'});
  assert.deepEqual(f.stock(),before);
  assert.equal(f.db.one("SELECT count(*) n FROM audit_log WHERE action='return.received'").n,1);
  assert.equal(f.db.one("SELECT count(*) n FROM outbox WHERE topic='return.received'").n,1);
});
test('receipt denies another tenant viewer and missing key',t=>{
  const f=returnedOrder(t);
  const r=f.authorize();
  assert.throws(()=>getReturn(f.other,r.id),{code:'NOT_FOUND'});
  assert.throws(()=>receiveReturn(f.other,r.id,'foreign'),{code:'NOT_FOUND'});
  assert.throws(()=>receiveReturn(f.viewer,r.id,'viewer'),{code:'FORBIDDEN'});
  assert.throws(()=>receiveReturn(f.ctx,r.id),{code:'INVALID_KEY'});
});
test('second credit failure rolls back first credit and receipt effects',t=>{
  const f=returnedOrder(t);
  const r=f.authorize([mixed[0],{...mixed[1],disposition:'RESTOCK'}]);
  const first=f.stock(),second=f.stock('TP-480');
  f.db.raw.exec(`CREATE TRIGGER reject_second_credit BEFORE UPDATE OF on_hand ON inventory
    WHEN NEW.sku='TP-480' AND NEW.on_hand>OLD.on_hand
    BEGIN SELECT RAISE(ABORT,'simulated credit failure'); END`);
  assert.throws(()=>receiveReturn(f.ctx,r.id,'rollback'),/simulated credit failure/);
  assert.deepEqual(f.stock(),first);assert.deepEqual(f.stock('TP-480'),second);
  assert.equal(getReturn(f.ctx,r.id).status,'AUTHORIZED');
  assert.equal(f.db.one("SELECT count(*) n FROM audit_log WHERE action='return.received'").n,0);
  assert.equal(f.db.one("SELECT count(*) n FROM outbox WHERE topic='return.received'").n,0);
  assert.equal(f.db.one("SELECT count(*) n FROM idempotency WHERE scope='returns.receive'").n,0);
});
test('receipt audit and outbox contain matching disposition totals',t=>{
  const f=returnedOrder(t),r=f.authorize();
  receiveReturn(f.ctx,r.id,'metrics');
  const a=JSON.parse(f.db.one("SELECT details FROM audit_log WHERE action='return.received'").details);
  const e=JSON.parse(f.db.one("SELECT payload FROM outbox WHERE topic='return.received'").payload);
  assert.deepEqual(a,e);
  assert.equal(a.restocked,2);
  assert.equal(a.damaged,1);
  assert.equal(a.orderId,f.o.id);
  assert.deepEqual(a.lines,mixed);
});
test('separate partial receipts can together reach the exact shipped quantity',t=>{
  const f=returnedOrder(t);
  const before=f.stock();
  const a=f.authorize([{sku:'BX-120',quantity:2,disposition:'RESTOCK'}]);
  const b=f.authorize([{sku:'BX-120',quantity:1,disposition:'RESTOCK'}]);
  receiveReturn(f.ctx,a.id,'a');receiveReturn(f.ctx,b.id,'b');
  assert.equal(f.stock().on_hand,before.on_hand+3);
  assert.equal(f.stock().version,before.version+2);
});
test('over-return on later line rolls back earlier valid credit',t=>{
  const f=returnedOrder(t);
  const prior=f.authorize([{sku:'TP-480',quantity:2,disposition:'DAMAGED'}]);
  receiveReturn(f.ctx,prior.id,'prior');
  const r=f.authorize(),before=f.stock(),other=f.stock('TP-480');
  assert.throws(()=>receiveReturn(f.ctx,r.id,'over'),{code:'OVER_RETURN'});
  assert.deepEqual(f.stock(),before);
  assert.deepEqual(f.stock('TP-480'),other);
  assert.equal(getReturn(f.ctx,r.id).status,'AUTHORIZED');
});
