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
    requireCondition(false, 'NOT_IMPLEMENTED', 'Requeue not implemented', 501);
    return job;
  });
}
