CREATE TABLE purchase_orders (
  id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, warehouse_id TEXT NOT NULL,
  external_ref TEXT NOT NULL, supplier TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('OPEN','PARTIAL','RECEIVED','CANCELLED')),
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  UNIQUE(tenant_id,external_ref), UNIQUE(tenant_id,id),
  FOREIGN KEY(tenant_id,warehouse_id) REFERENCES warehouses(tenant_id,id)
);
CREATE TABLE purchase_order_lines (
  tenant_id TEXT NOT NULL, purchase_order_id TEXT NOT NULL, sku TEXT NOT NULL,
  ordered INTEGER NOT NULL CHECK(ordered>0), received INTEGER NOT NULL DEFAULT 0 CHECK(received>=0 AND received<=ordered),
  PRIMARY KEY(purchase_order_id,sku),
  FOREIGN KEY(tenant_id,purchase_order_id) REFERENCES purchase_orders(tenant_id,id),
  FOREIGN KEY(tenant_id,sku) REFERENCES products(tenant_id,sku)
);
CREATE TABLE receipts (
  id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, purchase_order_id TEXT NOT NULL,
  delivery_ref TEXT NOT NULL, received_at TEXT NOT NULL,
  UNIQUE(tenant_id,delivery_ref), UNIQUE(tenant_id,id),
  FOREIGN KEY(tenant_id,purchase_order_id) REFERENCES purchase_orders(tenant_id,id)
);
CREATE TABLE receipt_lines (
  tenant_id TEXT NOT NULL, receipt_id TEXT NOT NULL, sku TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK(quantity>0),
  PRIMARY KEY(receipt_id,sku),
  FOREIGN KEY(tenant_id,receipt_id) REFERENCES receipts(tenant_id,id),
  FOREIGN KEY(tenant_id,sku) REFERENCES products(tenant_id,sku)
);
CREATE INDEX purchase_orders_tenant_status ON purchase_orders(tenant_id,status,created_at);
CREATE INDEX receipts_purchase_order ON receipts(tenant_id,purchase_order_id);
