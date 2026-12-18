import type { Context } from './context.ts';
export function overview(ctx: Context) {
  const tenant=ctx.actor.tenantId;
  const statuses=ctx.db.all('SELECT status,count(*) count FROM orders WHERE tenant_id=? GROUP BY status',tenant);
  const inventory=ctx.db.one('SELECT COALESCE(sum(on_hand),0) on_hand,COALESCE(sum(reserved),0) reserved,COALESCE(sum(on_hand-reserved),0) available FROM inventory WHERE tenant_id=?',tenant);
  const jobs=ctx.db.all('SELECT status,count(*) count FROM outbox WHERE tenant_id=? GROUP BY status',tenant);
  const attention=ctx.db.all('SELECT warehouse_id,sku,on_hand-reserved available FROM inventory WHERE tenant_id=? ORDER BY available,sku LIMIT 5',tenant);
  return {orders:Object.fromEntries(statuses.map(x=>[x.status,x.count])),inventory,jobs:Object.fromEntries(jobs.map(x=>[x.status,x.count])),attention};
}
export function auditTrail(ctx: Context, limit=50) {
  return ctx.db.all('SELECT * FROM audit_log WHERE tenant_id=? ORDER BY id DESC LIMIT ?',ctx.actor.tenantId,limit).map(x=>({...x,details:JSON.parse(x.details)}));
}
export function listActivity(ctx: Context) {
  return ctx.db.all('SELECT * FROM activity WHERE tenant_id=? ORDER BY created_at DESC,id LIMIT 100',ctx.actor.tenantId);
}
export function listJobs(ctx: Context) {
  return ctx.db.all('SELECT id,topic,aggregate_id,status,attempts,max_attempts,last_error,available_at,created_at FROM outbox WHERE tenant_id=? ORDER BY created_at DESC,id LIMIT 100',ctx.actor.tenantId);
}
