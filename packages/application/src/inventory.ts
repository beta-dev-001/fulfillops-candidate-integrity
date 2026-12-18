import type { Context } from './context.ts';
import type { Stock } from '../../domain/src/types.ts';
import { assertAdjustment, assertReserve } from '../../domain/src/inventory.ts';
import { notFound, requireCondition } from '../../domain/src/errors.ts';
import { audit, idempotent, publish } from './context.ts';
import { integer, nonEmpty } from '../../domain/src/validation.ts';

export function getStock(ctx: Context, warehouse: string, sku: string): Stock {
  return ctx.db.one<Stock>('SELECT * FROM inventory WHERE tenant_id=? AND warehouse_id=? AND sku=?',ctx.actor.tenantId,warehouse,sku) ?? notFound('Inventory record');
}
export function listInventory(ctx: Context, warehouse?: string) {
  return ctx.db.all(`SELECT i.*,p.name,p.category,w.name warehouse_name,i.on_hand-i.reserved available
    FROM inventory i JOIN products p ON p.tenant_id=i.tenant_id AND p.sku=i.sku
    JOIN warehouses w ON w.tenant_id=i.tenant_id AND w.id=i.warehouse_id
    WHERE i.tenant_id=? AND (? IS NULL OR i.warehouse_id=?) ORDER BY i.warehouse_id,i.sku`,ctx.actor.tenantId,warehouse??null,warehouse??null);
}
export function adjustInventory(ctx: Context, warehouse: string, sku: string, delta: unknown, reason: unknown, key?: string) {
  const change = integer(delta,'delta',-100000,100000);
  const note = nonEmpty(reason,'reason',200);
  return idempotent(ctx,'stock.adjust',key,{warehouse,sku,change,note},() => {
    const stock = getStock(ctx,warehouse,sku);
    assertAdjustment(stock,change);
    ctx.db.run('UPDATE inventory SET on_hand=on_hand+?,version=version+1 WHERE tenant_id=? AND warehouse_id=? AND sku=?',change,ctx.actor.tenantId,warehouse,sku);
    audit(ctx,'stock.adjusted',warehouse+':'+sku,{delta:change,reason:note});
    publish(ctx,'stock.adjusted',warehouse+':'+sku,{sku,warehouse,delta:change});
    return getStock(ctx,warehouse,sku);
  });
}
// These internal operations run only inside an existing application transaction.
export function reserveStock(ctx: Context, warehouse: string, sku: string, quantity: number): void {
  assertReserve(getStock(ctx,warehouse,sku),quantity);
  ctx.db.run('UPDATE inventory SET reserved=reserved+?,version=version+1 WHERE tenant_id=? AND warehouse_id=? AND sku=?',quantity,ctx.actor.tenantId,warehouse,sku);
}
export function finalizeStock(ctx: Context, warehouse: string, sku: string, quantity: number, consume: boolean): void {
  const stock = getStock(ctx,warehouse,sku);
  requireCondition(stock.reserved >= quantity,'STOCK_INVARIANT','Reservation does not match inventory',409);
  ctx.db.run('UPDATE inventory SET reserved=reserved-?,on_hand=on_hand-?,version=version+1 WHERE tenant_id=? AND warehouse_id=? AND sku=?',
    quantity,consume?quantity:0,ctx.actor.tenantId,warehouse,sku);
}
