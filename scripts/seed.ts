import { openDatabase } from '../packages/storage/src/database.ts';
import { seedCatalog } from '../packages/storage/src/seed.ts';
import { context } from '../packages/application/src/context.ts';
import { createOrder,allocateOrder,cancelOrder } from '../packages/application/src/orders.ts';
import { createPurchaseOrder,receivePurchaseOrder,cancelPurchaseOrder } from '../packages/application/src/receiving.ts';
import { createShipment,advanceShipment } from '../packages/application/src/shipments.ts';

const db=openDatabase();
const companies=['Cedar Ridge Manufacturing','Atlas Service Partners','Pinecrest Electrical','Summit Facilities','Bluewater Logistics','Oakline Industrial','Meridian Components','Ironvale Services'];
const skus=['BX-120','TP-480','LB-250','GL-100','VS-030','SG-200','CT-016','MC-040','HS-015','WT-210','PL-600','ST-080'];
const carriers=['ParcelLine','Regional Freight','Swift Ground'];
try {
  seedCatalog(db);
  let added=0;
  for(const [tenant,warehouseIds,count] of [['northstar',['NS-EAST','NS-WEST'],24],['harbor',['HB-MAIN'],12]] as const) {
    for(let i=0;i<count;i++) {
      const externalRef=(tenant==='northstar'?'NS':'HB')+'-2026-'+String(1001+i);
      if(db.one('SELECT id FROM orders WHERE tenant_id=? AND external_ref=?',tenant,externalRef))continue;
      const ctx=context(db,{tenantId:tenant,actorId:'seed-operator',role:'operator'},()=>new Date(Date.UTC(2026,11,1+i%14,9+i%8,15)));
      const order=createOrder(ctx,{externalRef,customer:companies[i%companies.length],warehouseId:warehouseIds[i%warehouseIds.length],
        lines:[{sku:skus[i%skus.length],quantity:1+i%4},{sku:skus[(i+5)%skus.length],quantity:1+i%3}]});
      const phase=i%6;
      if(phase===5)cancelOrder(ctx,order.id);
      if(phase>=1&&phase<=4) {
        allocateOrder(ctx,order.id);
        if(phase>=2) {
          const shipment=createShipment(ctx,order.id,carriers[i%carriers.length]);
          if(phase>=3) {
            advanceShipment(ctx,shipment.id,'PACKED',null);
            advanceShipment(ctx,shipment.id,'DISPATCHED','TRK-'+externalRef);
            if(phase===4)advanceShipment(ctx,shipment.id,'DELIVERED',null);
          }
        }
      }
      added++;
    }
  }
  let inbound=0;
  for(const [tenant,warehouse] of [['northstar','NS-EAST'],['northstar','NS-WEST'],['harbor','HB-MAIN']]) {
    for(let i=0;i<4;i++){
      const externalRef='PO-'+warehouse+'-'+String(201+i);
      if(db.one('SELECT id FROM purchase_orders WHERE tenant_id=? AND external_ref=?',tenant,externalRef))continue;
      const ctx=context(db,{tenantId:tenant,actorId:'seed-operator',role:'operator'},()=>new Date(Date.UTC(2026,11,5+i,10)));
      const lines=[{sku:skus[i],quantity:10+i},{sku:skus[i+4],quantity:5}];
      const p=createPurchaseOrder(ctx,{externalRef,supplier:['Apex Packaging','Crest Supply','Valley Wholesale','Metro Safety'][i],warehouseId:warehouse,lines});
      if(i===1)receivePurchaseOrder(ctx,p.id,{deliveryRef:'DEL-'+externalRef,lines:[{sku:lines[0].sku,quantity:4}]});
      if(i===2)receivePurchaseOrder(ctx,p.id,{deliveryRef:'DEL-'+externalRef,lines});
      if(i===3)cancelPurchaseOrder(ctx,p.id);
      inbound++;
    }
  }
  console.log(JSON.stringify({seededOrders:added,totalOrders:db.one('SELECT count(*) n FROM orders').n,seededPurchaseOrders:inbound,totalPurchaseOrders:db.one('SELECT count(*) n FROM purchase_orders').n,inventoryRows:db.one('SELECT count(*) n FROM inventory').n}));
} finally { db.close(); }
