import type { Context } from './context.ts';
import type { Job } from '../../domain/src/types.ts';
import { audit, idempotent, requireOperator } from './context.ts';
import { notFound, requireCondition } from '../../domain/src/errors.ts';
import { nonEmpty, record } from '../../domain/src/validation.ts';

export function requeueDeadJob(ctx: Context, id: string,
  raw: unknown, key?: string) {
  requireOperator(ctx);
  const reason = nonEmpty(record(raw).reason, 'reason', 200);
  requireCondition(key, 'INVALID_KEY', 'Requeue requires an idempotency key');
  return idempotent(ctx, 'job.requeue', key, {id,reason}, () => {
    const job = ctx.db.one<Job>(
      'SELECT * FROM outbox WHERE tenant_id=? AND id=?',
      ctx.actor.tenantId,id) ?? notFound('Job');
    requireCondition(job.status === 'DEAD',
      'JOB_NOT_DEAD', 'Only dead jobs may be requeued', 409);
    const now = ctx.now().toISOString();
    ctx.db.run(`UPDATE outbox SET status='PENDING',
      attempts=0, available_at=?, updated_at=?,
      lease_token=NULL, lease_until=NULL, last_error=NULL
      WHERE tenant_id=? AND id=? AND status='DEAD'`,
      now,now,ctx.actor.tenantId,id);
    const receipt = {id,status:'PENDING',attempts:0,
      previousAttempts:job.attempts};
    audit(ctx,'job.requeued',id,{
      reason,previousAttempts:job.attempts,
      lastError:job.last_error
    });
    return receipt;
  });
}
