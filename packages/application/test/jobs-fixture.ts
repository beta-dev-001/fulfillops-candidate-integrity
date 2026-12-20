import { setup } from './helpers.ts';
import { publish } from '../src/context.ts';
import type { Job, JobStatus } from '../../domain/src/types.ts';

// Construct the persisted shape of an exhausted job without importing worker internals.
export function jobFixture(t: any, status: JobStatus = 'DEAD', closeOnEnd=true) {
  const f=setup();
  if(closeOnEnd)t.after(()=>f.db.close());
  const id=publish(f.ctx,'stock.adjusted','NS-EAST:BX-120',{delta:1});
  f.db.run(`UPDATE outbox SET status=?,attempts=max_attempts,
    last_error='Temporary projection failure',available_at=?,
    lease_token=NULL,lease_until=NULL WHERE id=?`,
    status,'2026-12-02T10:00:00.000Z',id);
  if(status!=='DEAD')f.db.run('UPDATE outbox SET attempts=1 WHERE id=?',id);
  if(status==='RUNNING')f.db.run(
    'UPDATE outbox SET lease_token=?,lease_until=? WHERE id=?',
    'active-lease','2026-12-01T10:00:30.000Z',id);
  const state=()=>f.db.one<Job>('SELECT * FROM outbox WHERE id=?',id)!;
  const audits=()=>f.db.all("SELECT * FROM audit_log WHERE action='job.requeued' AND aggregate_id=?",id);
  const keys=()=>f.db.one("SELECT count(*) n FROM idempotency WHERE scope='job.requeue'").n;
  return {...f,id,state,audits,keys};
}
