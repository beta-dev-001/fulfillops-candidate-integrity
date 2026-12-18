import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.ts';
import { createOrder,getOrder,listOrders,allocateOrder,cancelOrder } from '../src/orders.ts';
import { getStock,adjustInventory,listInventory } from '../src/inventory.ts';
import { createShipment,advanceShipment,getShipment,listShipments } from '../src/shipments.ts';
import { overview,auditTrail,listJobs } from '../src/reporting.ts';

test('creates order with captured prices and audit', t=> {
  const {db,ctx,order}=setup(); t.after(()=>db.close());
  const o=order();
  assert.equal(o.status,'PENDING'); assert.equal(o.total_cents,2180);
  assert.equal(auditTrail(ctx)[0].action,'order.created');
  assert.equal(listJobs(ctx)[0].topic,'order.created');
});
test('replays idempotent request and rejects payload mismatch', t=>{
  const {db,ctx}=setup(); t.after(()=>db.close());
  const input={externalRef:'ID-1',customer:'Example',warehouseId:'NS-EAST',lines:[{sku:'BX-120',quantity:1}]};
  assert.deepEqual(createOrder(ctx,input,'req-1'),createOrder(ctx,input,'req-1'));
  assert.throws(()=>createOrder(ctx,{...input,customer:'Different'},'req-1'),{code:'IDEMPOTENCY_CONFLICT'});
  assert.equal(listOrders(ctx).length,1);
  assert.equal(auditTrail(ctx).length,1);
});
test('duplicate external reference without key is rejected',t=>{
  const {db,order}=setup();t.after(()=>db.close());order();
  assert.throws(()=>order(),{code:'DUPLICATE_REFERENCE'});
});
test('viewer cannot create or modify stock',t=>{
  const {db,viewer}=setup();t.after(()=>db.close());
  assert.throws(()=>createOrder(viewer,{externalRef:'R',customer:'C',warehouseId:'NS-EAST',lines:[{sku:'BX-120',quantity:1}]}),{code:'FORBIDDEN'});
  assert.throws(()=>adjustInventory(viewer,'NS-EAST','BX-120',1,'test'),{code:'FORBIDDEN'});
});
test('tenant cannot read or mutate another tenant order',t=>{
  const {db,other,order}=setup();t.after(()=>db.close());const o=order();
  assert.throws(()=>getOrder(other,o.id),{code:'NOT_FOUND'});
  assert.throws(()=>allocateOrder(other,o.id),{code:'NOT_FOUND'});
  assert.equal(listOrders(other).length,0);
});
test('cross-tenant warehouse rejected',t=>{
  const {db,other}=setup();t.after(()=>db.close());
  assert.throws(()=>createOrder(other,{externalRef:'R',customer:'C',warehouseId:'NS-EAST',lines:[{sku:'BX-120',quantity:1}]}),{code:'NOT_FOUND'});
});
test('unknown product rolls back order and events',t=>{
  const {db,ctx,order}=setup();t.after(()=>db.close());
  assert.throws(()=>order('R',[{sku:'UNKNOWN',quantity:1}]),{code:'NOT_FOUND'});
  assert.equal(listOrders(ctx).length,0);assert.equal(listJobs(ctx).length,0);
});
test('allocate updates reserved, not on-hand',t=>{
  const {db,ctx,order}=setup();t.after(()=>db.close());
  const before=getStock(ctx,'NS-EAST','BX-120');const o=allocateOrder(ctx,order().id);
  const after=getStock(ctx,'NS-EAST','BX-120');
  assert.equal(o.status,'ALLOCATED');assert.equal(after.reserved,before.reserved+3);
  assert.equal(after.on_hand,before.on_hand);
});
test('insufficient second line rolls back first reservation',t=>{
  const {db,ctx,order}=setup();t.after(()=>db.close());
  const o=order('R',[{sku:'BX-120',quantity:1},{sku:'TP-480',quantity:1000}]);
  assert.throws(()=>allocateOrder(ctx,o.id),{code:'INSUFFICIENT_STOCK'});
  assert.equal(getStock(ctx,'NS-EAST','BX-120').reserved,0);
  assert.equal(getOrder(ctx,o.id).status,'PENDING');
  assert.equal(db.one('SELECT count(*) n FROM reservations').n,0);
});
test('allocation retries do not double-reserve',t=>{
  const {db,ctx,order}=setup();t.after(()=>db.close());const o=order();
  allocateOrder(ctx,o.id,'alloc');allocateOrder(ctx,o.id,'alloc');
  assert.equal(getStock(ctx,'NS-EAST','BX-120').reserved,3);
  assert.throws(()=>allocateOrder(ctx,o.id),{code:'INVALID_ORDER_STATE'});
});
test('cancel allocated order releases stock',t=>{
  const {db,ctx,order}=setup();t.after(()=>db.close());const o=order();
  allocateOrder(ctx,o.id);cancelOrder(ctx,o.id);
  assert.equal(getOrder(ctx,o.id).status,'CANCELLED');
  assert.equal(getStock(ctx,'NS-EAST','BX-120').reserved,0);
  assert.equal(db.one('SELECT status FROM reservations WHERE order_id=?',o.id).status,'RELEASED');
});
test('cancel pending order needs no stock',t=>{
  const {db,ctx,order}=setup();t.after(()=>db.close());
  assert.equal(cancelOrder(ctx,order().id).status,'CANCELLED');
});
test('stock adjustments preserve active reservations',t=>{
  const {db,ctx,order}=setup();t.after(()=>db.close());allocateOrder(ctx,order().id);
  assert.throws(()=>adjustInventory(ctx,'NS-EAST','BX-120',-30,'Damage'),{code:'RESERVED_STOCK'});
  assert.equal(adjustInventory(ctx,'NS-EAST','BX-120',10,'Receipt').on_hand,40);
});
test('inventory list is tenant and warehouse scoped',t=>{
  const {db,ctx,other}=setup();t.after(()=>db.close());
  assert.equal(listInventory(ctx).length,24);assert.equal(listInventory(other).length,12);
  assert.equal(listInventory(ctx,'NS-EAST').length,12);
});
test('shipment requires allocated order',t=>{
  const {db,ctx,order}=setup();t.after(()=>db.close());
  assert.throws(()=>createShipment(ctx,order().id,'Parcel'),{code:'INVALID_ORDER_STATE'});
});
test('shipment dispatch consumes stock exactly once and retains tracking',t=>{
  const {db,ctx,order}=setup();t.after(()=>db.close());const o=order();
  allocateOrder(ctx,o.id);const s=createShipment(ctx,o.id,'Parcel');
  assert.throws(()=>advanceShipment(ctx,s.id,'DISPATCHED','T1'),{code:'INVALID_SHIPMENT_STATE'});
  advanceShipment(ctx,s.id,'PACKED',null);
  advanceShipment(ctx,s.id,'DISPATCHED','T1','dispatch');
  advanceShipment(ctx,s.id,'DISPATCHED','T1','dispatch');
  assert.equal(getStock(ctx,'NS-EAST','BX-120').on_hand,27);
  assert.equal(getStock(ctx,'NS-EAST','BX-120').reserved,0);
  assert.equal(getOrder(ctx,o.id).status,'SHIPPED');
  assert.equal(advanceShipment(ctx,s.id,'DELIVERED',null).tracking_ref,'T1');
  assert.throws(()=>cancelOrder(ctx,o.id),{code:'INVALID_ORDER_STATE'});
});
test('pre-dispatch shipment blocks order cancellation',t=>{
  const {db,ctx,order}=setup();t.after(()=>db.close());const o=order();
  allocateOrder(ctx,o.id);createShipment(ctx,o.id,'Parcel');
  assert.throws(()=>cancelOrder(ctx,o.id),{code:'SHIPMENT_EXISTS'});
  assert.equal(getStock(ctx,'NS-EAST','BX-120').reserved,3);
});
test('shipment lookup is tenant scoped',t=>{
  const {db,ctx,other,order}=setup();t.after(()=>db.close());const o=order();
  allocateOrder(ctx,o.id);const s=createShipment(ctx,o.id,'Parcel');
  assert.throws(()=>getShipment(other,s.id),{code:'NOT_FOUND'});assert.equal(listShipments(other).length,0);
});
test('report aggregates tenant counts and stock',t=>{
  const {db,ctx,other,order}=setup();t.after(()=>db.close());allocateOrder(ctx,order().id);
  assert.equal(overview(ctx).orders.ALLOCATED,1);assert.equal(overview(ctx).inventory.reserved,5);
  assert.equal(overview(other).inventory.reserved,0);assert.equal(overview(ctx).jobs.PENDING,2);
});
