import type { Context } from './context.ts';
import { notFound } from '../../domain/src/errors.ts';
export function listWarehouses(ctx: Context) {
  return ctx.db.all('SELECT id,name,city FROM warehouses WHERE tenant_id=? ORDER BY id',ctx.actor.tenantId);
}
export function listProducts(ctx: Context) {
  return ctx.db.all('SELECT sku,name,category,unit_price_cents FROM products WHERE tenant_id=? ORDER BY sku',ctx.actor.tenantId);
}
export function getProduct(ctx: Context, sku: string) {
  return ctx.db.one('SELECT * FROM products WHERE tenant_id=? AND sku=?',ctx.actor.tenantId,sku) ?? notFound('Product');
}
export function getWarehouse(ctx: Context, id: string) {
  return ctx.db.one('SELECT * FROM warehouses WHERE tenant_id=? AND id=?',ctx.actor.tenantId,id) ?? notFound('Warehouse');
}
