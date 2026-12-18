import {openDatabase} from '../../storage/src/database.ts';
import {context} from '../src/context.ts';
import {allocateOrder} from '../src/orders.ts';
const db=openDatabase(process.argv[2]);
try{
  const ctx=context(db,{tenantId:'northstar',actorId:'race-test',role:'operator'});
  allocateOrder(ctx,process.argv[3]);
  console.log('ALLOCATED');
}catch(error){
  console.log((error as any).code??String(error));
  process.exitCode=(error as any).code==='INSUFFICIENT_STOCK'?2:1;
}finally{db.close();}
