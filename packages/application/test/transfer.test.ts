import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.ts';
import { adjustInventory, getStock, transferStock } from '../src/inventory.ts';
import { allocateOrder } from '../src/orders.ts';

const input = {
  fromWarehouseId:'NS-EAST',toWarehouseId:'NS-WEST',
  sku:'BX-120',quantity:5,reason:'Balance warehouse stock'
};
test('transfer preserves total stock, reservations, and versions',t=>{
  const {db,ctx,order}=setup();t.after(()=>db.close());
  allocateOrder(ctx,order().id);
  const before=getStock(ctx,'NS-EAST',input.sku);
  const dest=getStock(ctx,'NS-WEST',input.sku);
  const result=transferStock(ctx,input,'transfer-1');
  const after=getStock(ctx,'NS-EAST',input.sku);
  const next=getStock(ctx,'NS-WEST',input.sku);
  assert.equal(after.on_hand,before.on_hand-5);
  assert.equal(next.on_hand,dest.on_hand+5);
  assert.equal(after.reserved,before.reserved);
  assert.equal(next.reserved,dest.reserved);
  assert.equal(after.version,before.version+1);
  assert.equal(next.version,dest.version+1);
  assert.equal(after.on_hand+next.on_hand,before.on_hand+dest.on_hand);
  assert.equal(db.one("SELECT count(*) n FROM audit_log WHERE action='stock.transferred' AND aggregate_id=?",result.id).n,1);
});
test('retry returns same transfer and does not debit again',t=>{
  const {db,ctx}=setup();t.after(()=>db.close());
  const first=transferStock(ctx,input,'retry');
  const original=getStock(ctx,'NS-EAST',input.sku);
  assert.deepEqual(transferStock(ctx,input,'retry'),first);
  assert.deepEqual(getStock(ctx,'NS-EAST',input.sku),original);
  assert.equal(db.one("SELECT count(*) n FROM outbox WHERE topic='stock.transferred'").n,1);
  assert.throws(()=>transferStock(ctx,{...input,quantity:6},'retry'),{code:'IDEMPOTENCY_CONFLICT'});
});
test('reserved stock cannot be transferred',t=>{
  const {db,ctx,order}=setup();t.after(()=>db.close());
  allocateOrder(ctx,order().id);
  const source=getStock(ctx,'NS-EAST',input.sku);
  assert.throws(()=>transferStock(ctx,{...input,quantity:source.on_hand},'reserved'),{code:'INSUFFICIENT_STOCK'});
  assert.deepEqual(getStock(ctx,'NS-EAST',input.sku),source);
});
test('rejects same warehouse, missing key and nonpositive quantity',t=>{
  const {db,ctx}=setup();t.after(()=>db.close());
  assert.throws(()=>transferStock(ctx,{...input,toWarehouseId:'NS-EAST'},'same'),{code:'SAME_WAREHOUSE'});
  assert.throws(()=>transferStock(ctx,input),{code:'INVALID_KEY'});
  assert.throws(()=>transferStock(ctx,{...input,quantity:0},'zero'),{code:'INVALID_INPUT'});
});
test('rejects cross-tenant destination and viewer write',t=>{
  const {db,ctx,other,viewer}=setup();t.after(()=>db.close());
  assert.throws(()=>transferStock(ctx,{...input,toWarehouseId:'HB-MAIN'},'foreign'),{code:'NOT_FOUND'});
  assert.throws(()=>transferStock(other,input,'foreign'),{code:'NOT_FOUND'});
  assert.throws(()=>transferStock(viewer,input,'viewer'),{code:'FORBIDDEN'});
});
test('credit failure rolls back the debit and every side effect',t=>{
  const {db,ctx}=setup();t.after(()=>db.close());
  const source=getStock(ctx,'NS-EAST',input.sku);
  const dest=getStock(ctx,'NS-WEST',input.sku);
  db.raw.exec(`CREATE TRIGGER reject_credit BEFORE UPDATE ON inventory
    WHEN NEW.warehouse_id='NS-WEST' AND NEW.on_hand>OLD.on_hand
    BEGIN SELECT RAISE(ABORT,'destination unavailable'); END;`);
  assert.throws(()=>transferStock(ctx,input,'rollback'),/destination unavailable/);
  assert.deepEqual(getStock(ctx,'NS-EAST',input.sku),source);
  assert.deepEqual(getStock(ctx,'NS-WEST',input.sku),dest);
  for(const table of ['audit_log','outbox','idempotency']){
    assert.equal(db.one('SELECT count(*) n FROM '+table).n,0);
  }
  db.raw.exec('DROP TRIGGER reject_credit');
  assert.doesNotThrow(()=>transferStock(ctx,input,'rollback'));
});

test('malformed idempotency key leaves both warehouses unchanged',t=>{
  const {db,ctx}=setup();t.after(()=>db.close());
  const source=getStock(ctx,'NS-EAST',input.sku);
  const dest=getStock(ctx,'NS-WEST',input.sku);
  assert.throws(()=>transferStock(ctx,input,'invalid key'),{code:'INVALID_KEY'});
  assert.deepEqual(getStock(ctx,'NS-EAST',input.sku),source);
  assert.deepEqual(getStock(ctx,'NS-WEST',input.sku),dest);
  assert.equal(db.one('SELECT count(*) n FROM idempotency').n,0);
});
test('changed request with same key leaves stock and outbox unchanged',t=>{
  const {db,ctx}=setup();t.after(()=>db.close());
  transferStock(ctx,input,'conflict');
  const source=getStock(ctx,'NS-EAST',input.sku);
  const dest=getStock(ctx,'NS-WEST',input.sku);
  assert.throws(()=>transferStock(ctx,{...input,quantity:6},'conflict'),{code:'IDEMPOTENCY_CONFLICT'});
  assert.deepEqual(getStock(ctx,'NS-EAST',input.sku),source);
  assert.deepEqual(getStock(ctx,'NS-WEST',input.sku),dest);
  assert.equal(db.one("SELECT count(*) n FROM outbox WHERE topic='stock.transferred'").n,1);
});
test('retry remains valid after all transferable stock has moved',t=>{
  const {db,ctx}=setup();t.after(()=>db.close());
  const stock=getStock(ctx,'NS-EAST',input.sku);
  const move={...input,quantity:stock.on_hand-stock.reserved};
  const result=transferStock(ctx,move,'all-available');
  assert.deepEqual(transferStock(ctx,move,'all-available'),result);
  assert.equal(getStock(ctx,'NS-EAST',input.sku).on_hand,stock.reserved);
});


test('receipt captures before and after stock, availability and versions',t=>{
  const {db,ctx,order}=setup();t.after(()=>db.close());
  allocateOrder(ctx,order().id);
  const snapshot=(stock)=>({
    onHand:stock.on_hand,reserved:stock.reserved,
    available:stock.on_hand-stock.reserved,version:stock.version
  });
  const source=snapshot(getStock(ctx,input.fromWarehouseId,input.sku));
  const destination=snapshot(getStock(ctx,input.toWarehouseId,input.sku));
  const receipt=transferStock(ctx,input,'receipt');
  assert.deepEqual(receipt.source,{
    before:source,
    after:{...source,onHand:source.onHand-5,available:source.available-5,version:source.version+1}
  });
  assert.deepEqual(receipt.destination,{
    before:destination,
    after:{...destination,onHand:destination.onHand+5,available:destination.available+5,version:destination.version+1}
  });
});
test('receipt snapshots are persisted in the audit log and outbox',t=>{
  const {db,ctx}=setup();t.after(()=>db.close());
  const receipt=transferStock(ctx,input,'receipt-events');
  assert.equal(receipt.source.after.onHand,25);
  assert.equal(receipt.destination.after.onHand,52);
  const entry=db.one("SELECT details FROM audit_log WHERE action='stock.transferred' AND aggregate_id=?",receipt.id);
  const event=db.one("SELECT payload FROM outbox WHERE topic='stock.transferred' AND aggregate_id=?",receipt.id);
  assert.deepEqual(JSON.parse(entry.details),receipt);
  assert.deepEqual(JSON.parse(event.payload),receipt);
});
test('receipt replay preserves historical snapshots after later adjustments',t=>{
  const {db,ctx}=setup();t.after(()=>db.close());
  const receipt=transferStock(ctx,input,'historical');
  assert.equal(receipt.source.after.onHand,25);
  adjustInventory(ctx,input.fromWarehouseId,input.sku,4,'Later count correction','adjust-later');
  assert.equal(getStock(ctx,input.fromWarehouseId,input.sku).on_hand,29);
  assert.deepEqual(transferStock(ctx,input,'historical'),receipt);
  assert.equal(getStock(ctx,input.fromWarehouseId,input.sku).on_hand,29);
  assert.equal(db.one("SELECT count(*) n FROM outbox WHERE topic='stock.transferred'").n,1);
});
