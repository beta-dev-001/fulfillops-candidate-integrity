import { randomUUID } from 'node:crypto';
import type { Database } from '../../../packages/storage/src/database.ts';
import type { Job } from '../../../packages/domain/src/types.ts';
import { nextAttemptAt } from '../../../packages/domain/src/retry.ts';

export function claimJob(db: Database, now = new Date(), leaseMs = 30000): Job | undefined {
  return db.transaction(() => {
    const time=now.toISOString();
    db.run("UPDATE outbox SET status='DEAD',lease_token=NULL,lease_until=NULL,last_error='Lease expired after final attempt',updated_at=? WHERE status='RUNNING' AND lease_until<=? AND attempts>=max_attempts",time,time);
    const job=db.one<Job>(`SELECT * FROM outbox WHERE attempts<max_attempts AND
      ((status='PENDING' AND available_at<=?) OR (status='RUNNING' AND lease_until<=?))
      ORDER BY available_at,created_at,id LIMIT 1`,time,time);
    if(!job) return undefined;
    const token=randomUUID();
    db.run("UPDATE outbox SET status='RUNNING',attempts=attempts+1,lease_until=?,lease_token=?,updated_at=? WHERE id=?",
      new Date(now.getTime()+leaseMs).toISOString(),token,time,job.id);
    return db.one<Job>('SELECT * FROM outbox WHERE id=?',job.id);
  });
}
function ownsLease(db: Database,job: Job,now: Date): boolean {
  return Boolean(db.one("SELECT id FROM outbox WHERE id=? AND status='RUNNING' AND lease_token=? AND lease_until>?",job.id,job.lease_token,now.toISOString()));
}
const summaries: Record<string,string> = {
  'order.created':'Order received',
  'order.allocated':'Stock reserved for fulfillment',
  'order.cancelled':'Order cancelled and reservations released',
  'shipment.created':'Shipment added to packing queue',
  'shipment.packed':'Shipment packed',
  'shipment.dispatched':'Shipment dispatched and inventory consumed',
  'shipment.delivered':'Shipment delivered',
  'stock.adjusted':'Warehouse stock adjusted',
  'stock.transferred':'Stock transferred between warehouses',
  'purchase.created':'Purchase order opened',
  'purchase.received':'Inbound stock received',
  'purchase.cancelled':'Unreceived purchase order cancelled',
  'return.authorized':'Customer return authorized',
  'return.received':'Customer return received'
};
export function processJob(db: Database,job: Job,now = new Date()): boolean {
  return db.transaction(() => {
    if(!ownsLease(db,job,now)) return false;
    const summary=summaries[job.topic];
    if(!summary) throw new Error('Unsupported event topic: '+job.topic);
    // This projection and the queue acknowledgement share one transaction.
    db.run('INSERT OR IGNORE INTO activity VALUES (?,?,?,?,?,?,?)',randomUUID(),job.tenant_id,job.id,job.topic,job.aggregate_id,summary,now.toISOString());
    db.run("UPDATE outbox SET status='DONE',lease_until=NULL,lease_token=NULL,last_error=NULL,updated_at=? WHERE id=?",now.toISOString(),job.id);
    return true;
  });
}
export function failJob(db: Database,job: Job,error: unknown,now = new Date()): boolean {
  return db.transaction(() => {
    if(!ownsLease(db,job,now)) return false;
    const dead=job.attempts>=job.max_attempts;
    const message=error instanceof Error?error.message:String(error);
    const diagnostic=message.replace(/\s+/g,' ').trim().slice(0,300)
      || 'Unknown worker error';
    db.run('UPDATE outbox SET status=?,available_at=?,lease_until=NULL,lease_token=NULL,last_error=?,updated_at=? WHERE id=?',
      dead?'DEAD':'PENDING',dead?now.toISOString():nextAttemptAt(job.attempts,now),diagnostic,now.toISOString(),job.id);
    return true;
  });
}
export function drain(db: Database, max=100, clock=()=>new Date()) {
  let processed=0,failed=0;
  for(let i=0;i<max;i++) {
    const job=claimJob(db,clock());
    if(!job) break;
    try { if(processJob(db,job,clock())) processed++; }
    catch(error) { if(failJob(db,job,error,clock())) failed++; }
  }
  return {processed,failed};
}
