import { randomUUID } from 'node:crypto';
import type { Context } from './context.ts';
import type { Order, OrderLine } from '../../domain/src/types.ts';
import { DomainError, notFound } from '../../domain/src/errors.ts';
import { parseOrder } from '../../domain/src/validation.ts';
import { available } from '../../domain/src/inventory.ts';
import { assertOrderTransition } from '../../domain/src/lifecycle.ts';
import { audit, idempotent, publish } from './context.ts';
import { getWarehouse, getProduct } from './catalog.ts';
import { getStock, reserveStock, finalizeStock } from './inventory.ts';

export function getOrder(ctx: Context, id: string) {
  const order = ctx.db.one<Order>('SELECT * FROM orders WHERE tenant_id=? AND id=?',ctx.actor.tenantId,id) ?? notFound('Order');
  const lines = ctx.db.all<OrderLine>('SELECT order_id,sku,quantity,unit_price_cents FROM order_lines WHERE tenant_id=? AND order_id=? ORDER BY sku',ctx.actor.tenantId,id);
  return {...order,lines,total_cents:lines.reduce((sum,line)=>sum+line.quantity*line.unit_price_cents,0)};
}
export function listOrders(ctx: Context, options: {status?: string; limit?:number; offset?:number} = {}) {
  return ctx.db.all(`SELECT o.*,COALESCE(SUM(l.quantity*l.unit_price_cents),0) total_cents
    FROM orders o LEFT JOIN order_lines l ON o.tenant_id=l.tenant_id AND o.id=l.order_id
    WHERE o.tenant_id=? AND (? IS NULL OR o.status=?)
    GROUP BY o.id ORDER BY o.created_at DESC,o.id LIMIT ? OFFSET ?`,
    ctx.actor.tenantId,options.status??null,options.status??null,options.limit??50,options.offset??0);
}
export function createOrder(ctx: Context, raw: unknown, key?: string) {
  const input = parseOrder(raw);
  return idempotent(ctx,'orders.create',key,input,() => {
    getWarehouse(ctx,input.warehouseId);
    if (ctx.db.one('SELECT id FROM orders WHERE tenant_id=? AND external_ref=?',ctx.actor.tenantId,input.externalRef)) {
      throw new DomainError('DUPLICATE_REFERENCE','Order reference already exists',409);
    }
    const id = randomUUID();
    const now = ctx.now().toISOString();
    ctx.db.run('INSERT INTO orders VALUES (?,?,?,?,?,?,?,?)',id,ctx.actor.tenantId,input.externalRef,input.customer,input.warehouseId,'PENDING',now,now);
    for (const line of input.lines) {
      const product = getProduct(ctx,line.sku);
      ctx.db.run('INSERT INTO order_lines VALUES (?,?,?,?,?)',ctx.actor.tenantId,id,line.sku,line.quantity,product.unit_price_cents);
    }
    audit(ctx,'order.created',id,{externalRef:input.externalRef,lineCount:input.lines.length});
    publish(ctx,'order.created',id,{externalRef:input.externalRef});
    return getOrder(ctx,id);
  });
}
export function allocateOrder(ctx: Context, id: string, key?: string) {
  return idempotent(ctx,'orders.allocate',key,{id},() => {
    const order = getOrder(ctx,id);
    assertOrderTransition(order.status,'ALLOCATED');
    const shortages = order.lines.flatMap(line => {
      const free = available(getStock(ctx,order.warehouse_id,line.sku));
      return free < line.quantity
        ? [{sku:line.sku,requested:line.quantity,available:free}] : [];
    });
    if (shortages.length) {
      throw new DomainError('INSUFFICIENT_STOCK',
        'Insufficient stock for ' + shortages[0].sku,409,
        {...shortages[0],shortages});
    }
    for (const line of order.lines) {
      reserveStock(ctx,order.warehouse_id,line.sku,line.quantity);
      ctx.db.run('INSERT INTO reservations VALUES (?,?,?,?,?,?)',ctx.actor.tenantId,id,order.warehouse_id,line.sku,line.quantity,'ACTIVE');
    }
    ctx.db.run("UPDATE orders SET status='ALLOCATED',updated_at=? WHERE tenant_id=? AND id=?",ctx.now().toISOString(),ctx.actor.tenantId,id);
    const details = {warehouse:order.warehouse_id,
      externalRef:order.external_ref,
      lineCount:order.lines.length,
      totalUnits:order.lines.reduce((sum,line)=>sum+line.quantity,0)};
    audit(ctx,'order.allocated',id,details);
    publish(ctx,'order.allocated',id,details);
    return getOrder(ctx,id);
  });
}
export function cancelOrder(ctx: Context, id: string, key?: string) {
  return idempotent(ctx,'orders.cancel',key,{id},() => {
    const order = getOrder(ctx,id);
    assertOrderTransition(order.status,'CANCELLED');
    if (ctx.db.one('SELECT id FROM shipments WHERE tenant_id=? AND order_id=?',ctx.actor.tenantId,id)) {
      throw new DomainError('SHIPMENT_EXISTS','Order cancellation is blocked once a shipment exists',409);
    }
    for (const r of ctx.db.all("SELECT * FROM reservations WHERE tenant_id=? AND order_id=? AND status='ACTIVE'",ctx.actor.tenantId,id)) {
      finalizeStock(ctx,r.warehouse_id,r.sku,r.quantity,false);
    }
    ctx.db.run("UPDATE reservations SET status='RELEASED' WHERE tenant_id=? AND order_id=? AND status='ACTIVE'",ctx.actor.tenantId,id);
    ctx.db.run("UPDATE orders SET status='CANCELLED',updated_at=? WHERE tenant_id=? AND id=?",ctx.now().toISOString(),ctx.actor.tenantId,id);
    audit(ctx,'order.cancelled',id,{});
    publish(ctx,'order.cancelled',id,{});
    return getOrder(ctx,id);
  });
}
