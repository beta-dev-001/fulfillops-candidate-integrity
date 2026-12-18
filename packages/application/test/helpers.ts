import { openDatabase } from '../../storage/src/database.ts';
import { seedCatalog } from '../../storage/src/seed.ts';
import { context } from '../src/context.ts';
import { createOrder } from '../src/orders.ts';
export function setup() {
  const db=openDatabase(':memory:');
  seedCatalog(db);
  const now=()=>new Date('2026-12-01T10:00:00Z');
  const ctx=context(db,{tenantId:'northstar',actorId:'test-operator',role:'operator'},now);
  const other=context(db,{tenantId:'harbor',actorId:'test-operator',role:'operator'},now);
  const viewer=context(db,{tenantId:'northstar',actorId:'test-viewer',role:'viewer'},now);
  const order=(ref='TEST-01',lines=[{sku:'BX-120',quantity:3},{sku:'TP-480',quantity:2}])=>createOrder(ctx,{externalRef:ref,customer:'Test business',warehouseId:'NS-EAST',lines});
  return {db,ctx,other,viewer,now,order};
}
