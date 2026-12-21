import {setup} from './helpers.ts';
import {allocateOrder} from '../src/orders.ts';
import {createShipment,advanceShipment} from '../src/shipments.ts';
import {authorizeReturn} from '../src/returns.ts';
import {getStock} from '../src/inventory.ts';

export const mixed=[{sku:'BX-120',quantity:2,disposition:'RESTOCK'},
  {sku:'TP-480',quantity:1,disposition:'DAMAGED'}];

export function returnedOrder(t?:any,delivered=true) {
  const f=setup();
  if(t)t.after(()=>f.db.close());
  const o=f.order('RETURN-ORDER');
  allocateOrder(f.ctx,o.id);
  const shipment=createShipment(f.ctx,o.id,'Sandbox carrier');
  advanceShipment(f.ctx,shipment.id,'PACKED',null);
  advanceShipment(f.ctx,shipment.id,'DISPATCHED','TRACK-001');
  if(delivered)advanceShipment(f.ctx,shipment.id,'DELIVERED',null);
  let seq=0;
  const authorize=(lines:unknown=mixed)=>{
    const ref='RMA-'+ ++seq;
    return authorizeReturn(f.ctx,{orderId:o.id,externalRef:ref,lines},ref);
  };
  const stock=(sku='BX-120')=>getStock(f.ctx,'NS-EAST',sku);
  return {...f,o,shipment,authorize,stock};
}
