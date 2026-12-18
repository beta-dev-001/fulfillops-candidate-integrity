import { randomUUID } from 'node:crypto';
import { DomainError, notFound, requireCondition } from '../../domain/src/errors.ts';
import { integer, nonEmpty, record, sku } from '../../domain/src/validation.ts';
import type { Context } from './context.ts';
import { audit, idempotent, publish } from './context.ts';
import { getProduct, getWarehouse } from './catalog.ts';
import { getStock } from './inventory.ts';

type PurchaseOrderStatus = 'OPEN'|'PARTIAL'|'RECEIVED'|'CANCELLED';
type PurchaseLine = { sku:string; ordered:number; received:number };
type PurchaseOrder = {
  id:string; tenant_id:string; warehouse_id:string; external_ref:string; supplier:string;
  status:PurchaseOrderStatus; created_at:string; updated_at:string;
};
function parseLines(raw: unknown): {sku:string;quantity:number}[] {
  requireCondition(Array.isArray(raw)&&raw.length>0&&raw.length<=50,'INVALID_INPUT','Provide 1–50 lines');
  const lines=raw.map(value=>{
    const line=record(value);
    return {sku:sku(line.sku),quantity:integer(line.quantity,'quantity',1,10000)};
  });
  requireCondition(new Set(lines.map(line=>line.sku)).size===lines.length,'DUPLICATE_LINE','Each SKU must appear once');
  return lines;
}
export function getPurchaseOrder(ctx:Context,id:string) {
  const order=ctx.db.one<PurchaseOrder>('SELECT * FROM purchase_orders WHERE tenant_id=? AND id=?',ctx.actor.tenantId,id)??notFound('Purchase order');
  const lines=ctx.db.all<PurchaseLine>('SELECT sku,ordered,received FROM purchase_order_lines WHERE tenant_id=? AND purchase_order_id=? ORDER BY sku',ctx.actor.tenantId,id);
  const receipts=ctx.db.all('SELECT id,delivery_ref,received_at FROM receipts WHERE tenant_id=? AND purchase_order_id=? ORDER BY received_at,id',ctx.actor.tenantId,id);
  return {...order,lines,receipts};
}
export function listPurchaseOrders(ctx:Context) {
  return ctx.db.all(`SELECT p.*,SUM(l.ordered) ordered_units,SUM(l.received) received_units
    FROM purchase_orders p JOIN purchase_order_lines l ON p.tenant_id=l.tenant_id AND p.id=l.purchase_order_id
    WHERE p.tenant_id=? GROUP BY p.id ORDER BY p.created_at DESC,p.id`,ctx.actor.tenantId);
}
export function createPurchaseOrder(ctx:Context,raw:unknown,key?:string) {
  const data=record(raw);
  const externalRef=nonEmpty(data.externalRef,'externalRef',64);
  const supplier=nonEmpty(data.supplier,'supplier',120);
  const warehouseId=nonEmpty(data.warehouseId,'warehouseId',40);
  const lines=parseLines(data.lines);
  return idempotent(ctx,'purchase.create',key,{externalRef,supplier,warehouseId,lines},()=>{
    getWarehouse(ctx,warehouseId);
    if(ctx.db.one('SELECT id FROM purchase_orders WHERE tenant_id=? AND external_ref=?',ctx.actor.tenantId,externalRef))
      throw new DomainError('DUPLICATE_REFERENCE','Purchase reference already exists',409);
    const id=randomUUID(),time=ctx.now().toISOString();
    ctx.db.run('INSERT INTO purchase_orders VALUES (?,?,?,?,?,?,?,?)',id,ctx.actor.tenantId,warehouseId,externalRef,supplier,'OPEN',time,time);
    for(const line of lines){
      getProduct(ctx,line.sku);
      getStock(ctx,warehouseId,line.sku);
      ctx.db.run('INSERT INTO purchase_order_lines(tenant_id,purchase_order_id,sku,ordered) VALUES (?,?,?,?)',ctx.actor.tenantId,id,line.sku,line.quantity);
    }
    audit(ctx,'purchase.created',id,{externalRef,supplier});
    publish(ctx,'purchase.created',id,{externalRef});
    return getPurchaseOrder(ctx,id);
  });
}
export function receivePurchaseOrder(ctx:Context,id:string,raw:unknown,key?:string) {
  const data=record(raw);
  const deliveryRef=nonEmpty(data.deliveryRef,'deliveryRef',80);
  const lines=parseLines(data.lines);
  return idempotent(ctx,'purchase.receive',key,{id,deliveryRef,lines},()=>{
    const order=getPurchaseOrder(ctx,id);
    requireCondition(order.status==='OPEN'||order.status==='PARTIAL','INVALID_PURCHASE_STATE','Purchase order is not receivable',409);
    if(ctx.db.one('SELECT id FROM receipts WHERE tenant_id=? AND delivery_ref=?',ctx.actor.tenantId,deliveryRef))
      throw new DomainError('DUPLICATE_DELIVERY','Delivery reference already received',409);
    const receiptId=randomUUID(),now=ctx.now().toISOString();
    ctx.db.run('INSERT INTO receipts VALUES (?,?,?,?,?)',receiptId,ctx.actor.tenantId,id,deliveryRef,now);
    for(const line of lines){
      const expected=order.lines.find(l=>l.sku===line.sku);
      requireCondition(expected,'UNEXPECTED_SKU','SKU not on purchase order',409);
      requireCondition(line.quantity<=expected.ordered-expected.received,'OVER_RECEIPT','Receipt exceeds outstanding quantity',409);
      ctx.db.run('UPDATE purchase_order_lines SET received=received+? WHERE tenant_id=? AND purchase_order_id=? AND sku=?',line.quantity,ctx.actor.tenantId,id,line.sku);
      ctx.db.run('UPDATE inventory SET on_hand=on_hand+?,version=version+1 WHERE tenant_id=? AND warehouse_id=? AND sku=?',line.quantity,ctx.actor.tenantId,order.warehouse_id,line.sku);
      ctx.db.run('INSERT INTO receipt_lines VALUES (?,?,?,?)',ctx.actor.tenantId,receiptId,line.sku,line.quantity);
    }
    const open=ctx.db.one('SELECT count(*) n FROM purchase_order_lines WHERE tenant_id=? AND purchase_order_id=? AND received<ordered',ctx.actor.tenantId,id).n;
    ctx.db.run('UPDATE purchase_orders SET status=?,updated_at=? WHERE tenant_id=? AND id=?',open?'PARTIAL':'RECEIVED',now,ctx.actor.tenantId,id);
    audit(ctx,'purchase.received',id,{receiptId,deliveryRef,lines});
    publish(ctx,'purchase.received',id,{receiptId,deliveryRef});
    return getPurchaseOrder(ctx,id);
  });
}
export function cancelPurchaseOrder(ctx:Context,id:string,key?:string) {
  return idempotent(ctx,'purchase.cancel',key,{id},()=>{
    const order=getPurchaseOrder(ctx,id);
    requireCondition(order.status==='OPEN','INVALID_PURCHASE_STATE','Only unreceived purchase orders can be cancelled',409);
    ctx.db.run("UPDATE purchase_orders SET status='CANCELLED',updated_at=? WHERE tenant_id=? AND id=?",ctx.now().toISOString(),ctx.actor.tenantId,id);
    audit(ctx,'purchase.cancelled',id,{});
    publish(ctx,'purchase.cancelled',id,{});
    return getPurchaseOrder(ctx,id);
  });
}
