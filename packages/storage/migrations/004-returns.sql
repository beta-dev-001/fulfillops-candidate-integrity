CREATE TABLE customer_returns (
  id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, order_id TEXT NOT NULL,
  external_ref TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('AUTHORIZED','RECEIVED')),
  created_at TEXT NOT NULL, received_at TEXT,
  UNIQUE(tenant_id,id), UNIQUE(tenant_id,external_ref),
  FOREIGN KEY(tenant_id,order_id) REFERENCES orders(tenant_id,id),
  CHECK((status='AUTHORIZED' AND received_at IS NULL) OR
        (status='RECEIVED' AND received_at IS NOT NULL))
);
CREATE TABLE return_lines (
  tenant_id TEXT NOT NULL, return_id TEXT NOT NULL, sku TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK(quantity>0),
  disposition TEXT NOT NULL CHECK(disposition IN ('RESTOCK','DAMAGED')),
  PRIMARY KEY(return_id,sku),
  FOREIGN KEY(tenant_id,return_id) REFERENCES customer_returns(tenant_id,id),
  FOREIGN KEY(tenant_id,sku) REFERENCES products(tenant_id,sku)
);
CREATE INDEX returns_order_status ON customer_returns(tenant_id,order_id,status);
