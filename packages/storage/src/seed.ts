import { readFileSync } from 'node:fs';
import type { Database } from './database.ts';
const catalog = JSON.parse(readFileSync(new URL('../../../fixtures/catalog.json',import.meta.url),'utf8'));
export function seedCatalog(db: Database): void {
  db.transaction(() => {
    for (const tenant of catalog.tenants) {
      db.run('INSERT OR IGNORE INTO tenants VALUES (?,?)',tenant.id,tenant.name);
      for (const product of catalog.products) {
        db.run('INSERT OR IGNORE INTO products VALUES (?,?,?,?,?)',tenant.id,product.sku,product.name,product.category,product.price);
      }
    }
    for (const [index,warehouse] of catalog.warehouses.entries()) {
      db.run('INSERT OR IGNORE INTO warehouses VALUES (?,?,?,?)',warehouse.tenant,warehouse.id,warehouse.name,warehouse.city);
      for (const [p,product] of catalog.products.entries()) {
        const stock = 30 + ((index * 17 + p * 13) % 100);
        db.run('INSERT OR IGNORE INTO inventory(tenant_id,warehouse_id,sku,on_hand) VALUES (?,?,?,?)',warehouse.tenant,warehouse.id,product.sku,stock);
      }
    }
  });
}
