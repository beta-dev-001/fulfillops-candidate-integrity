import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {openDatabase} from '../../storage/src/database.ts';
import {seedCatalog} from '../../storage/src/seed.ts';
import {context} from '../src/context.ts';
import {createOrder,getOrder} from '../src/orders.ts';
import {getStock} from '../src/inventory.ts';

const helper=fileURLToPath(new URL('./reserve-child.ts',import.meta.url));
function allocateChild(path:string,id:string){
  return new Promise<{code:number|null;output:string}>((resolve,reject)=>{
    const child=spawn(process.execPath,[helper,path,id]);
    let output='';
    child.stdout.on('data',chunk=>output+=chunk.toString());
    child.stderr.on('data',chunk=>output+=chunk.toString());
    child.on('error',reject);
    child.on('close',code=>resolve({code,output}));
  });
}
test('two independent processes cannot reserve more units than physically available',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'fulfillops-race-'));
  const path=join(dir,'race.sqlite'),db=openDatabase(path);
  t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
  seedCatalog(db);
  const ctx=context(db,{tenantId:'northstar',actorId:'race-test',role:'operator'});
  db.run("UPDATE inventory SET on_hand=5 WHERE tenant_id='northstar' AND warehouse_id='NS-EAST' AND sku='BX-120'");
  const mk=(externalRef:string)=>createOrder(ctx,{externalRef,customer:'Race test',warehouseId:'NS-EAST',lines:[{sku:'BX-120',quantity:4}]});
  const first=mk('RACE-1'),second=mk('RACE-2');
  const results=await Promise.all([allocateChild(path,first.id),allocateChild(path,second.id)]);
  assert.deepEqual(results.map(r=>r.code).sort(),[0,2],JSON.stringify(results));
  assert.ok(results.some(r=>r.output.includes('INSUFFICIENT_STOCK')));
  assert.equal(getStock(ctx,'NS-EAST','BX-120').reserved,4);
  assert.deepEqual([getOrder(ctx,first.id).status,getOrder(ctx,second.id).status].sort(),['ALLOCATED','PENDING']);
});
