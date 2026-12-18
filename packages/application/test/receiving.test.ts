import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.ts';
import { createPurchaseOrder,receivePurchaseOrder,cancelPurchaseOrder,getPurchaseOrder,listPurchaseOrders } from '../src/receiving.ts';
import { getStock } from '../src/inventory.ts';
const purchase={externalRef:'PO-01',supplier:'Demo supplier',warehouseId:'NS-EAST',lines:[{sku:'BX-120',quantity:10},{sku:'TP-480',quantity:5}]};
const receipt={deliveryRef:'RECEIPT-01',lines:[{sku:'BX-120',quantity:3}]};
test('partial receipt increases physical stock but not reserved quantity',t=>{
  const {db,ctx}=setup();t.after(()=>db.close());
  const p=createPurchaseOrder(ctx,purchase);const before=getStock(ctx,'NS-EAST','BX-120');
  const after=receivePurchaseOrder(ctx,p.id,receipt);
  assert.equal(after.status,'PARTIAL');assert.equal(after.lines[0].received,3);
  assert.equal(getStock(ctx,'NS-EAST','BX-120').on_hand,before.on_hand+3);
  assert.equal(getStock(ctx,'NS-EAST','BX-120').reserved,before.reserved);
});
test('final receipt closes purchase order',t=>{
  const {db,ctx}=setup();t.after(()=>db.close());
  const p=createPurchaseOrder(ctx,purchase);
  assert.equal(receivePurchaseOrder(ctx,p.id,{deliveryRef:'FINAL',lines:purchase.lines}).status,'RECEIVED');
});
test('over-receipt rolls back all lines including previously applied line',t=>{
  const {db,ctx}=setup();t.after(()=>db.close());
  const p=createPurchaseOrder(ctx,purchase);
  assert.throws(()=>receivePurchaseOrder(ctx,p.id,{deliveryRef:'BAD',lines:[{sku:'BX-120',quantity:5},{sku:'TP-480',quantity:6}]}),{code:'OVER_RECEIPT'});
  assert.equal(getStock(ctx,'NS-EAST','BX-120').on_hand,30);
  assert.equal(getPurchaseOrder(ctx,p.id).receipts.length,0);
});
test('unexpected SKU rolls back delivery',t=>{
  const {db,ctx}=setup();t.after(()=>db.close());
  const p=createPurchaseOrder(ctx,purchase);
  assert.throws(()=>receivePurchaseOrder(ctx,p.id,{deliveryRef:'BAD',lines:[{sku:'GL-100',quantity:1}]}),{code:'UNEXPECTED_SKU'});
});
test('receipt key prevents duplicate stock application',t=>{
  const {db,ctx}=setup();t.after(()=>db.close());const p=createPurchaseOrder(ctx,purchase);
  assert.deepEqual(receivePurchaseOrder(ctx,p.id,receipt,'key'),receivePurchaseOrder(ctx,p.id,receipt,'key'));
  assert.equal(getStock(ctx,'NS-EAST','BX-120').on_hand,33);
  assert.throws(()=>receivePurchaseOrder(ctx,p.id,receipt),{code:'DUPLICATE_DELIVERY'});
});
test('received purchase cannot accept more deliveries',t=>{
  const {db,ctx}=setup();t.after(()=>db.close());const p=createPurchaseOrder(ctx,purchase);
  receivePurchaseOrder(ctx,p.id,{deliveryRef:'R',lines:purchase.lines});
  assert.throws(()=>receivePurchaseOrder(ctx,p.id,receipt),{code:'INVALID_PURCHASE_STATE'});
});
test('only unreceived purchases can be cancelled',t=>{
  const {db,ctx}=setup();t.after(()=>db.close());const p=createPurchaseOrder(ctx,purchase);
  assert.equal(cancelPurchaseOrder(ctx,p.id).status,'CANCELLED');
  const p2=createPurchaseOrder(ctx,{...purchase,externalRef:'PO-02'});
  receivePurchaseOrder(ctx,p2.id,receipt);
  assert.throws(()=>cancelPurchaseOrder(ctx,p2.id),{code:'INVALID_PURCHASE_STATE'});
});
test('purchase orders and receipts are tenant scoped',t=>{
  const {db,ctx,other}=setup();t.after(()=>db.close());const p=createPurchaseOrder(ctx,purchase);
  assert.equal(listPurchaseOrders(other).length,0);
  assert.throws(()=>getPurchaseOrder(other,p.id),{code:'NOT_FOUND'});
  assert.throws(()=>receivePurchaseOrder(other,p.id,receipt),{code:'NOT_FOUND'});
});
test('purchase creation rejects viewer writes',t=>{
  const {db,viewer}=setup();t.after(()=>db.close());
  assert.throws(()=>createPurchaseOrder(viewer,purchase),{code:'FORBIDDEN'});
});
test('purchase reference duplicate rejected',t=>{
  const {db,ctx}=setup();t.after(()=>db.close());createPurchaseOrder(ctx,purchase);
  assert.throws(()=>createPurchaseOrder(ctx,purchase),{code:'DUPLICATE_REFERENCE'});
});
