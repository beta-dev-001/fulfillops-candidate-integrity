CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id TEXT NOT NULL REFERENCES tenants(id),
  actor_id TEXT NOT NULL, action TEXT NOT NULL, aggregate_id TEXT NOT NULL, details TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX audit_tenant_time ON audit_log(tenant_id,id DESC);
CREATE TABLE idempotency (
  tenant_id TEXT NOT NULL REFERENCES tenants(id), scope TEXT NOT NULL, key TEXT NOT NULL,
  fingerprint TEXT NOT NULL, response TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY(tenant_id,scope,key)
);
CREATE TABLE outbox (
  id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES tenants(id), topic TEXT NOT NULL, aggregate_id TEXT NOT NULL,
  payload TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('PENDING','RUNNING','DONE','DEAD')),
  attempts INTEGER NOT NULL DEFAULT 0, max_attempts INTEGER NOT NULL DEFAULT 5,
  available_at TEXT NOT NULL, lease_until TEXT, lease_token TEXT, last_error TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX outbox_claim ON outbox(status,available_at,lease_until);
CREATE INDEX outbox_tenant ON outbox(tenant_id,created_at);
CREATE TABLE activity (
  id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES tenants(id), event_id TEXT NOT NULL UNIQUE,
  topic TEXT NOT NULL, aggregate_id TEXT NOT NULL, summary TEXT NOT NULL, created_at TEXT NOT NULL
);
