import { randomUUID, createHash } from 'node:crypto';
import { DomainError, requireCondition } from '../../domain/src/errors.ts';
import type { Actor } from '../../domain/src/types.ts';
import type { Database } from '../../storage/src/database.ts';

export type Context = { db: Database; actor: Actor; now: () => Date };
export function context(db: Database, actor: Actor, now = () => new Date()): Context {
  return { db, actor, now };
}
export function requireOperator(ctx: Context): void {
  requireCondition(ctx.actor.role === 'operator', 'FORBIDDEN', 'Operator access required', 403);
}
export function audit(ctx: Context, action: string, aggregateId: string, details: unknown): void {
  ctx.db.run('INSERT INTO audit_log(tenant_id,actor_id,action,aggregate_id,details,created_at) VALUES (?,?,?,?,?,?)',
    ctx.actor.tenantId,ctx.actor.actorId,action,aggregateId,JSON.stringify(details),ctx.now().toISOString());
}
export function publish(ctx: Context, topic: string, aggregateId: string, payload: unknown): string {
  const id = randomUUID();
  const now = ctx.now().toISOString();
  ctx.db.run('INSERT INTO outbox(id,tenant_id,topic,aggregate_id,payload,status,available_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)',
    id,ctx.actor.tenantId,topic,aggregateId,JSON.stringify(payload),'PENDING',now,now,now);
  return id;
}
export function idempotent<T>(ctx: Context, scope: string, key: string | undefined, input: unknown, fn: () => T): T {
  requireOperator(ctx);
  if (key !== undefined) requireCondition(/^[A-Za-z0-9._:-]{1,100}$/.test(key), 'INVALID_KEY','Invalid idempotency key');
  return ctx.db.transaction(() => {
    const fingerprint = createHash('sha256').update(JSON.stringify(input)).digest('hex');
    if (key !== undefined) {
      const prior = ctx.db.one('SELECT fingerprint,response FROM idempotency WHERE tenant_id=? AND scope=? AND key=?',ctx.actor.tenantId,scope,key);
      if (prior) {
        if (prior.fingerprint !== fingerprint) throw new DomainError('IDEMPOTENCY_CONFLICT','Key already used with different input',409);
        return JSON.parse(prior.response) as T;
      }
    }
    const result = fn();
    if (key !== undefined) ctx.db.run('INSERT INTO idempotency VALUES (?,?,?,?,?,?)',ctx.actor.tenantId,scope,key,fingerprint,JSON.stringify(result),ctx.now().toISOString());
    return result;
  });
}
