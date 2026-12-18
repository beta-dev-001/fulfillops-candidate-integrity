import { randomUUID } from 'node:crypto';
import type { Context } from './context.ts';
import type { Shipment, ShipmentStatus } from '../../domain/src/types.ts';
import { DomainError, notFound, requireCondition } from '../../domain/src/errors.ts';
import { assertOrderTransition, assertShipmentTransition } from '../../domain/src/lifecycle.ts';
import { nonEmpty } from '../../domain/src/validation.ts';
import { audit,idempotent,publish } from './context.ts';
import { getOrder } from './orders.ts';
import { finalizeStock } from './inventory.ts';

export function getShipment(ctx: Context,id: string): Shipment {
  return ctx.db.one<Shipment>('SELECT * FROM shipments WHERE tenant_id=? AND id=?',ctx.actor.tenantId,id) ?? notFound('Shipment');
}
export function listShipments(ctx: Context) {
  return ctx.db.all(`SELECT s.*,o.external_ref,o.customer,o.warehouse_id FROM shipments s
    JOIN orders o ON s.tenant_id=o.tenant_id AND s.order_id=o.id WHERE s.tenant_id=? ORDER BY s.created_at DESC,s.id`,ctx.actor.tenantId);
}
export function createShipment(ctx: Context,orderId: string,carrier: unknown,key?: string) {
  const label = nonEmpty(carrier,'carrier',80);
  return idempotent(ctx,'shipments.create',key,{orderId,label},() => {
    const order=getOrder(ctx,orderId);
    requireCondition(order.status==='ALLOCATED','INVALID_ORDER_STATE','Order must be allocated',409);
    if(ctx.db.one('SELECT id FROM shipments WHERE tenant_id=? AND order_id=?',ctx.actor.tenantId,orderId)) throw new DomainError('SHIPMENT_EXISTS','Order already has a shipment',409);
    const id=randomUUID(), now=ctx.now().toISOString();
    ctx.db.run('INSERT INTO shipments VALUES (?,?,?,?,?,?,?,?)',id,ctx.actor.tenantId,orderId,label,null,'QUEUED',now,now);
    audit(ctx,'shipment.created',id,{orderId,carrier:label});
    publish(ctx,'shipment.created',id,{orderId,carrier:label});
    return getShipment(ctx,id);
  });
}
export function advanceShipment(ctx: Context,id: string,target: ShipmentStatus,tracking: unknown,key?: string) {
  requireCondition(['PACKED','DISPATCHED','DELIVERED'].includes(target),'INVALID_INPUT','Invalid shipment target');
  const trackingRef=target==='DISPATCHED'?nonEmpty(tracking,'trackingRef',80):null;
  return idempotent(ctx,'shipments.advance',key,{id,target,trackingRef},() => {
    const shipment=getShipment(ctx,id);
    assertShipmentTransition(shipment.status,target);
    if(target==='DISPATCHED') {
      const order=getOrder(ctx,shipment.order_id);
      assertOrderTransition(order.status,'SHIPPED');
      const reservations=ctx.db.all("SELECT * FROM reservations WHERE tenant_id=? AND order_id=? AND status='ACTIVE'",ctx.actor.tenantId,order.id);
      requireCondition(reservations.length===order.lines.length,'STOCK_INVARIANT','Active reservations missing',409);
      for(const r of reservations) finalizeStock(ctx,r.warehouse_id,r.sku,r.quantity,true);
      ctx.db.run("UPDATE reservations SET status='CONSUMED' WHERE tenant_id=? AND order_id=? AND status='ACTIVE'",ctx.actor.tenantId,order.id);
      ctx.db.run("UPDATE orders SET status='SHIPPED',updated_at=? WHERE tenant_id=? AND id=?",ctx.now().toISOString(),ctx.actor.tenantId,order.id);
      audit(ctx,'order.shipped',order.id,{shipmentId:id});
    }
    ctx.db.run('UPDATE shipments SET status=?,tracking_ref=COALESCE(?,tracking_ref),updated_at=? WHERE tenant_id=? AND id=?',target,trackingRef,ctx.now().toISOString(),ctx.actor.tenantId,id);
    audit(ctx,'shipment.'+target.toLowerCase(),id,{trackingRef});
    publish(ctx,'shipment.'+target.toLowerCase(),id,{orderId:shipment.order_id,trackingRef});
    return getShipment(ctx,id);
  });
}
