import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';
import {allocateOrder,getOrder} from '../src/orders.ts';
import {getStock} from '../src/inventory.ts';

test('reports every shortage in stable SKU order and preserves legacy details',t=>{
  const {db,ctx,order}=setup();t.after(()=>db.close());
  const o=order('SHORT',[{sku:'TP-480',quantity:1000},{sku:'BX-120',quantity:1000}]);
  const before=['BX-120','TP-480'].map(sku=>getStock(ctx,'NS-EAST',sku));
  assert.throws(()=>allocateOrder(ctx,o.id),error=>{
    const e=error as any;
    const expected=before.map(s=>({sku:s.sku,requested:1000,available:s.on_hand-s.reserved}));
    assert.equal(e.code,'INSUFFICIENT_STOCK');
    assert.equal(e.status,409);
    assert.deepEqual(e.details,{...expected[0],shortages:expected});
    return true;
  });
  assert.deepEqual(['BX-120','TP-480'].map(sku=>getStock(ctx,'NS-EAST',sku)),before);
  assert.equal(getOrder(ctx,o.id).status,'PENDING');
  assert.equal(db.one('SELECT count(*) n FROM reservations').n,0);
  assert.equal(db.one("SELECT count(*) n FROM audit_log WHERE action='order.allocated'").n,0);
  assert.equal(db.one("SELECT count(*) n FROM outbox WHERE topic='order.allocated'").n,0);
});
test('reports only unavailable lines and performs no partial allocation',t=>{
  const {db,ctx,order}=setup();t.after(()=>db.close());
  const o=order('PARTIAL',[{sku:'BX-120',quantity:1},{sku:'TP-480',quantity:1000}]);
  assert.throws(()=>allocateOrder(ctx,o.id),e=>{
    assert.equal((e as any).details.shortages.length,1);
    assert.equal((e as any).details.shortages[0].sku,'TP-480');
    return true;
  });
  assert.equal(getStock(ctx,'NS-EAST','BX-120').reserved,0);
});
test('successful allocation publishes matching audit and event metrics',t=>{
  const {db,ctx,order}=setup();t.after(()=>db.close());
  const o=order('METRICS');
  allocateOrder(ctx,o.id);
  const a=JSON.parse(db.one("SELECT details FROM audit_log WHERE action='order.allocated'").details);
  const e=JSON.parse(db.one("SELECT payload FROM outbox WHERE topic='order.allocated'").payload);
  assert.deepEqual(a,e);
  assert.equal(a.warehouse,'NS-EAST');
  assert.equal(a.lineCount,2);
  assert.equal(a.totalUnits,5);
});
test('replaying allocation does not duplicate enriched event or audit',t=>{
  const {db,ctx,order}=setup();t.after(()=>db.close());
  const o=order('REPLAY');
  const result=allocateOrder(ctx,o.id,'allocation-key');
  assert.deepEqual(allocateOrder(ctx,o.id,'allocation-key'),result);
  assert.equal(getStock(ctx,'NS-EAST','BX-120').reserved,3);
  assert.equal(db.one("SELECT count(*) n FROM audit_log WHERE action='order.allocated'").n,1);
  assert.equal(db.one("SELECT count(*) n FROM outbox WHERE topic='order.allocated'").n,1);
});
