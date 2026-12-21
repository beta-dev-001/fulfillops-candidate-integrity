import type { IncomingMessage,ServerResponse } from 'node:http';
import type { Database } from '../../../packages/storage/src/database.ts';
import { authenticate } from './auth.ts';
import { json,readJson } from './http.ts';
import { context,requireOperator } from '../../../packages/application/src/context.ts';
import { listPurchaseOrders,getPurchaseOrder,createPurchaseOrder,receivePurchaseOrder,cancelPurchaseOrder } from '../../../packages/application/src/receiving.ts';
import { listWarehouses,listProducts } from '../../../packages/application/src/catalog.ts';
import { listInventory,adjustInventory,transferStock,getTransfer,listTransfers } from '../../../packages/application/src/inventory.ts';
import { listOrders,getOrder,createOrder,allocateOrder,cancelOrder } from '../../../packages/application/src/orders.ts';
import { listShipments,getShipment,createShipment,advanceShipment } from '../../../packages/application/src/shipments.ts';
import { authorizeReturn,getReturn,receiveReturn } from '../../../packages/application/src/returns.ts';
import { requeueDeadJob } from '../../../packages/application/src/jobs.ts';
import { overview,auditTrail,listActivity,listJobs } from '../../../packages/application/src/reporting.ts';
import { pageParams,record,nonEmpty,sku } from '../../../packages/domain/src/validation.ts';
import { DomainError,notFound,requireCondition } from '../../../packages/domain/src/errors.ts';
import type { ShipmentStatus } from '../../../packages/domain/src/types.ts';

export async function routeApi(db: Database,req: IncomingMessage,res: ServerResponse,url: URL) {
  const method=req.method;
  const p=url.pathname.split('/').filter(Boolean).map(segment=>{
    try { return decodeURIComponent(segment); } catch { throw new DomainError('INVALID_PATH','Malformed URL encoding'); }
  });
  if(p[1]==='health'&&p.length===2&&method==='GET') return json(res,200,{status:'ok',database:db.one('SELECT 1 AS ready')?.ready===1});
  const actor=authenticate(req.headers.authorization);
  const ctx=context(db,actor);
  const key=req.headers['idempotency-key'];
  requireCondition(key===undefined||typeof key==='string','INVALID_KEY','Expected a single idempotency key');
  if(p[1]==='inventory'&&p[2]==='transfers') {
    if(method==='GET'&&p.length===3) {
      const {limit,offset}=pageParams(url.searchParams);
      return json(res,200,listTransfers(ctx,limit,offset));
    }
    if(method==='GET'&&p.length===4) {
      return json(res,200,getTransfer(ctx,p[3]));
    }
    if(method==='POST'&&p.length===3) {
      requireOperator(ctx);
      const body=await readJson(req);
      return json(res,201,transferStock(ctx,body,key));
    }
  }
  if(method==='GET'&&p.length===2) {
    switch(p[1]) {
      case 'me': return json(res,200,actor);
      case 'overview': return json(res,200,overview(ctx));
      case 'warehouses': return json(res,200,listWarehouses(ctx));
      case 'products': return json(res,200,listProducts(ctx));
      case 'inventory': return json(res,200,listInventory(ctx,url.searchParams.get('warehouse')??undefined));
      case 'orders': {
        const status=url.searchParams.get('status')??undefined;
        if(status) requireCondition(['PENDING','ALLOCATED','SHIPPED','CANCELLED'].includes(status),'INVALID_INPUT','Unknown order status');
        return json(res,200,listOrders(ctx,{...pageParams(url.searchParams),status}));
      }
      case 'receiving': return json(res,200,listPurchaseOrders(ctx));
      case 'shipments': return json(res,200,listShipments(ctx));
      case 'audit': return json(res,200,auditTrail(ctx,pageParams(url.searchParams).limit));
      case 'activity': return json(res,200,listActivity(ctx));
      case 'jobs': return json(res,200,listJobs(ctx));
    }
  }
  if(method==='GET'&&p.length===3) {
    if(p[1]==='orders') return json(res,200,getOrder(ctx,p[2]));
    if(p[1]==='shipments') return json(res,200,getShipment(ctx,p[2]));
    if(p[1]==='receiving') return json(res,200,getPurchaseOrder(ctx,p[2]));
    if(p[1]==='returns') return json(res,200,getReturn(ctx,p[2]));
  }
  if(method==='POST') {
    if(p[1]==='returns'&&p.length===2) return json(res,201,authorizeReturn(ctx,await readJson(req),key));
    if(p[1]==='returns'&&p.length===4&&p[3]==='receive')
      return json(res,200,receiveReturn(ctx,p[2],key));
    if(p[1]==='jobs'&&p.length===4&&p[3]==='requeue') {
      requireOperator(ctx);
      return json(res,200,requeueDeadJob(ctx,p[2],await readJson(req),key));
    }
    if(p[1]==='receiving'&&p.length===2) return json(res,201,createPurchaseOrder(ctx,await readJson(req),key));
    if(p[1]==='receiving'&&p.length===4) {
      if(p[3]==='receive') return json(res,200,receivePurchaseOrder(ctx,p[2],await readJson(req),key));
      if(p[3]==='cancel') return json(res,200,cancelPurchaseOrder(ctx,p[2],key));
    }
    if(p[1]==='orders'&&p.length===2) return json(res,201,createOrder(ctx,await readJson(req),key));
    if(p[1]==='orders'&&p.length===4) {
      if(p[3]==='allocate') return json(res,200,allocateOrder(ctx,p[2],key));
      if(p[3]==='cancel') return json(res,200,cancelOrder(ctx,p[2],key));
    }
    if(p[1]==='shipments'&&p.length===2) {
      const body=record(await readJson(req));
      return json(res,201,createShipment(ctx,nonEmpty(body.orderId,'orderId'),body.carrier,key));
    }
    if(p[1]==='shipments'&&p.length===4&&p[3]==='advance') {
      const body=record(await readJson(req));
      return json(res,200,advanceShipment(ctx,p[2],body.status as ShipmentStatus,body.trackingRef,key));
    }
    if(p[1]==='inventory'&&p.length===3&&p[2]==='adjust') {
      const body=record(await readJson(req));
      return json(res,200,adjustInventory(ctx,nonEmpty(body.warehouseId,'warehouseId'),sku(body.sku),body.delta,body.reason,key));
    }
  }
  return notFound('Endpoint');
}
