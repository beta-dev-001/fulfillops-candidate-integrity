CREATE TABLE tenants (id TEXT PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE warehouses (
  tenant_id TEXT NOT NULL REFERENCES tenants(id), id TEXT NOT NULL, name TEXT NOT NULL,
  city TEXT NOT NULL, PRIMARY KEY (tenant_id,id)
);
CREATE TABLE products (
  tenant_id TEXT NOT NULL REFERENCES tenants(id), sku TEXT NOT NULL, name TEXT NOT NULL,
  category TEXT NOT NULL, unit_price_cents INTEGER NOT NULL CHECK(unit_price_cents >= 0),
  PRIMARY KEY (tenant_id,sku)
);
CREATE TABLE inventory (
  tenant_id TEXT NOT NULL, warehouse_id TEXT NOT NULL, sku TEXT NOT NULL,
  on_hand INTEGER NOT NULL CHECK(on_hand >= 0), reserved INTEGER NOT NULL DEFAULT 0 CHECK(reserved >= 0 AND reserved <= on_hand),
  version INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY(tenant_id,warehouse_id,sku),
  FOREIGN KEY(tenant_id,warehouse_id) REFERENCES warehouses(tenant_id,id),
  FOREIGN KEY(tenant_id,sku) REFERENCES products(tenant_id,sku)
);
CREATE TABLE orders (
  id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, external_ref TEXT NOT NULL, customer TEXT NOT NULL,
  warehouse_id TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('PENDING','ALLOCATED','SHIPPED','CANCELLED')),
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(tenant_id,external_ref), UNIQUE(tenant_id,id),
  FOREIGN KEY(tenant_id,warehouse_id) REFERENCES warehouses(tenant_id,id)
);
CREATE TABLE order_lines (
  tenant_id TEXT NOT NULL, order_id TEXT NOT NULL, sku TEXT NOT NULL, quantity INTEGER NOT NULL CHECK(quantity > 0),
  unit_price_cents INTEGER NOT NULL CHECK(unit_price_cents >= 0), PRIMARY KEY(order_id,sku),
  FOREIGN KEY(tenant_id,order_id) REFERENCES orders(tenant_id,id),
  FOREIGN KEY(tenant_id,sku) REFERENCES products(tenant_id,sku)
);
CREATE TABLE reservations (
  tenant_id TEXT NOT NULL, order_id TEXT NOT NULL, warehouse_id TEXT NOT NULL, sku TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK(quantity > 0), status TEXT NOT NULL CHECK(status IN ('ACTIVE','RELEASED','CONSUMED')),
  PRIMARY KEY(order_id,sku), FOREIGN KEY(tenant_id,order_id) REFERENCES orders(tenant_id,id),
  FOREIGN KEY(tenant_id,warehouse_id,sku) REFERENCES inventory(tenant_id,warehouse_id,sku)
);
CREATE TABLE shipments (
  id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, order_id TEXT NOT NULL UNIQUE,
  carrier TEXT NOT NULL, tracking_ref TEXT, status TEXT NOT NULL CHECK(status IN ('QUEUED','PACKED','DISPATCHED','DELIVERED')),
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  FOREIGN KEY(tenant_id,order_id) REFERENCES orders(tenant_id,id)
);
CREATE INDEX orders_tenant_status ON orders(tenant_id,status,created_at);
CREATE INDEX shipments_tenant_status ON shipments(tenant_id,status,created_at);
