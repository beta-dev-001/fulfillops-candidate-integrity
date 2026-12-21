import {randomUUID} from 'node:crypto';
import type {Context} from './context.ts';
import {audit,idempotent,publish} from './context.ts';
import {notFound,requireCondition} from '../../domain/src/errors.ts';
import {integer,nonEmpty,record,sku} from '../../domain/src/validation.ts';
import {getOrder} from './orders.ts';

type ReturnLine = {sku:string;quantity:number;disposition:'RESTOCK'|'DAMAGED'};
type ReturnRequest = {
  id:string;tenant_id:string;order_id:string;external_ref:string;
  status:'AUTHORIZED'|'RECEIVED';created_at:string;received_at:string|null;
};

export function getReturn(ctx:Context,id:string) {
  const item=ctx.db.one<ReturnRequest>(
    'SELECT * FROM customer_returns WHERE tenant_id=? AND id=?',
    ctx.actor.tenantId,id)??notFound('Return');
  const lines=ctx.db.all<ReturnLine>(
    'SELECT sku,quantity,disposition FROM return_lines WHERE tenant_id=? AND return_id=? ORDER BY sku',
    ctx.actor.tenantId,id);
  return {...item,lines};
}

function parseLines(raw:unknown):ReturnLine[] {
  requireCondition(Array.isArray(raw)&&raw.length>0&&raw.length<=50,
    'INVALID_INPUT','Provide 1–50 return lines');
  const lines=raw.map(value=>{
    const line=record(value);
    requireCondition(line.disposition==='RESTOCK'||line.disposition==='DAMAGED',
      'INVALID_INPUT','Choose RESTOCK or DAMAGED');
    return {sku:sku(line.sku),quantity:integer(line.quantity,'quantity',1,10000),
      disposition:line.disposition as ReturnLine['disposition']};
  });
  requireCondition(new Set(lines.map(line=>line.sku)).size===lines.length,
    'DUPLICATE_LINE','Each SKU must appear once');
  return lines.sort((a,b)=>a.sku.localeCompare(b.sku));
}

export function authorizeReturn(ctx:Context,raw:unknown,key?:string) {
  const input=record(raw);
  const orderId=nonEmpty(input.orderId,'orderId');
  const externalRef=nonEmpty(input.externalRef,'externalRef',80);
  const lines=parseLines(input.lines);
  requireCondition(key,'INVALID_KEY','A return requires an idempotency key');
  return idempotent(ctx,'returns.authorize',key,{orderId,externalRef,lines},()=>{
    const order=getOrder(ctx,orderId);
    requireCondition(order.status==='SHIPPED','INVALID_ORDER_STATE','Order must be shipped',409);
    requireCondition(!ctx.db.one('SELECT id FROM customer_returns WHERE tenant_id=? AND external_ref=?',
      ctx.actor.tenantId,externalRef),'DUPLICATE_REFERENCE','Return reference already exists',409);
    for(const line of lines) {
      const shipped=order.lines.find(item=>item.sku===line.sku);
      requireCondition(shipped,'UNEXPECTED_SKU','SKU not on shipped order',409);
      requireCondition(line.quantity<=shipped.quantity,'OVER_RETURN','Return exceeds shipped quantity',409);
    }
    const id=randomUUID();
    ctx.db.run('INSERT INTO customer_returns VALUES (?,?,?,?,?,?,NULL)',
      id,ctx.actor.tenantId,orderId,externalRef,'AUTHORIZED',ctx.now().toISOString());
    for(const line of lines) ctx.db.run('INSERT INTO return_lines VALUES (?,?,?,?,?)',
      ctx.actor.tenantId,id,line.sku,line.quantity,line.disposition);
    audit(ctx,'return.authorized',id,{orderId,externalRef,lines});
    publish(ctx,'return.authorized',id,{orderId,externalRef});
    return getReturn(ctx,id);
  });
}

// Already-received units of either disposition count against the shipment.
function receivedQuantity(ctx:Context,orderId:string,sku:string):number {
  return ctx.db.one(`SELECT COALESCE(SUM(l.quantity),0) n FROM return_lines l
    JOIN customer_returns r ON r.tenant_id=l.tenant_id AND r.id=l.return_id
    WHERE r.tenant_id=? AND r.order_id=? AND r.status='RECEIVED' AND l.sku=?`,
    ctx.actor.tenantId,orderId,sku).n;
}

function creditReturnStock(ctx:Context,warehouse:string,line:ReturnLine):void {
  const updated=ctx.db.run(
    'UPDATE inventory SET on_hand=on_hand+?,version=version+1 WHERE tenant_id=? AND warehouse_id=? AND sku=?',
    line.quantity,ctx.actor.tenantId,warehouse,line.sku);
  requireCondition(updated.changes===1,'STOCK_INVARIANT','Return inventory row missing',409);
}

export function receiveReturn(ctx:Context,id:string,key?:string) {
  requireCondition(key,'INVALID_KEY','A receipt requires an idempotency key');
  return idempotent(ctx,'returns.receive',key,{id},()=>{
    const receipt=getReturn(ctx,id);
    requireCondition(receipt.status==='AUTHORIZED',
      'INVALID_RETURN_STATE','Return is not authorized',409);
    const order=getOrder(ctx,receipt.order_id);
    const tenant=ctx.actor.tenantId;
    const shipment=ctx.db.one(
      'SELECT status FROM shipments WHERE tenant_id=? AND order_id=?',
      tenant,order.id);
    requireCondition(shipment?.status==='DELIVERED',
      'INVALID_SHIPMENT_STATE','Shipment must be delivered',409);
    let restocked=0, damaged=0;
    for(const line of receipt.lines) {
      const shipped=order.lines.find(x=>x.sku===line.sku);
      const received=receivedQuantity(ctx,order.id,line.sku);
      const total=received+line.quantity;
      requireCondition(shipped && total<=shipped.quantity,
        'OVER_RETURN','Return exceeds shipped quantity',409);
      if(line.disposition==='RESTOCK') {
        creditReturnStock(ctx,order.warehouse_id,line);
        restocked+=line.quantity;
      } else {
        damaged+=line.quantity;
      }
    }
    ctx.db.run("UPDATE customer_returns SET status='RECEIVED',received_at=? WHERE tenant_id=? AND id=?",
      ctx.now().toISOString(),ctx.actor.tenantId,id);
    const details={orderId:order.id,lines:receipt.lines,restocked,damaged};
    audit(ctx,'return.received',id,details);
    publish(ctx,'return.received',id,details);
    return getReturn(ctx,id);
  });
}
