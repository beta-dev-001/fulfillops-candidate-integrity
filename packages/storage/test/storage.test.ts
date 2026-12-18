import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/database.ts';
import { seedCatalog } from '../src/seed.ts';
test('runs migrations and seeds both tenants', () => {
  const db = openDatabase(':memory:');
  try {
    seedCatalog(db); seedCatalog(db);
    assert.equal(db.one('SELECT count(*) n FROM tenants').n,2);
    assert.equal(db.one('SELECT count(*) n FROM inventory').n,36);
    assert.equal(db.one('SELECT count(*) n FROM schema_migrations').n,2);
  } finally { db.close(); }
});
test('transactions roll back all writes', () => {
  const db = openDatabase(':memory:');
  try {
    assert.throws(() => db.transaction(() => { db.run('INSERT INTO tenants VALUES (?,?)','x','X'); throw Error('rollback'); }));
    assert.equal(db.one('SELECT * FROM tenants WHERE id=?','x'),undefined);
  } finally { db.close(); }
});
test('database constraints prevent overselling', () => {
  const db = openDatabase(':memory:');
  try {
    seedCatalog(db);
    assert.throws(() => db.run('UPDATE inventory SET reserved=on_hand+1'));
    assert.throws(() => db.run('UPDATE inventory SET on_hand=-1'));
  } finally { db.close(); }
});
test('foreign keys prevent cross-tenant inventory', () => {
  const db = openDatabase(':memory:');
  try {
    seedCatalog(db);
    assert.throws(() => db.run('INSERT INTO inventory(tenant_id,warehouse_id,sku,on_hand) VALUES (?,?,?,?)','harbor','NS-EAST','BX-120',1));
  } finally { db.close(); }
});
