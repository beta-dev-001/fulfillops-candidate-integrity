import assert from 'node:assert/strict';
import { available,assertReserve } from '../packages/domain/src/inventory.ts';
const stock={tenant_id:'northstar',warehouse_id:'NS-EAST',sku:'BX-120',
  on_hand:15,reserved:4,version:1};
const actual=available(stock);
console.log('physical=15 reserved=4 expected=11 actual='+actual);
assert.equal(actual,11,'Availability must exclude reserved stock');
assert.doesNotThrow(()=>assertReserve(stock,11));
assert.throws(()=>assertReserve(stock,12),{code:'INSUFFICIENT_STOCK'});
console.log('PASS: net availability and reservation boundary');
