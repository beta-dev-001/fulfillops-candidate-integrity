# Architecture and decisions

## Component boundaries

```text
Browser dashboard
        | same-origin JSON HTTP
        v
apps/api -> packages/application -> packages/domain
                    |                    |
                    v                    | pure rules
             packages/storage            |
                    |                    |
           SQLite WAL database <---------+
                    ^
                    |
           apps/worker (outbox leases and projections)
```

The API does not directly invoke the worker. Business changes, audit records and outbox events commit in one SQLite transaction. The worker reads the committed event stream and projects an activity entry. A failed projection is retried with exponential delay; abandoned leases are reclaimable.

## Key decisions

- **Single-host SQLite over hosted PostgreSQL:** reproducible offline setup and low installation overhead. Explicit write transactions, foreign keys and uniqueness are retained; horizontal scaling and distributed locking are not modeled.
- **Native Node TypeScript:** source uses native Node execution and no transpiler. This removes installation overhead but does not enforce compile-time types. Runtime validation and tests are mandatory. The syntax check is not a type check.
- **Transactional outbox:** atomically capture events with state changes instead of dispatching before commit. Worker ownership uses a unique lease token; an expired worker cannot acknowledge a reclaimed job.
- **Idempotency scope:** tenant + operation + key. A canonical parsed request is hashed, and a repeated matching request gets the persisted result; different payloads produce HTTP 409. Retention and canonicalization beyond parsed inputs are future work.
- **Explicit stock:** on-hand counts physical units and reserved counts commitments. Available stock is derived, never stored separately.
- **Tenant scope:** all business queries and mutations are filtered by authenticated tenant; database composite keys reinforce the boundary. Demo tokens are not suitable for deployment.
- **No real integrations:** carrier names and tracking references are simulated. Activity events are local projections, not actual emails/webhooks.

## State machines

Orders: PENDING -> ALLOCATED -> SHIPPED; PENDING or ALLOCATED may become CANCELLED when no shipment exists. SHIPPED and CANCELLED are terminal.

Shipments: QUEUED -> PACKED -> DISPATCHED -> DELIVERED. No direct shortcut or reverse transition. A shipment can only be created for an allocated order. Shipment cancellation is reserved for future compensation work.

Purchase orders: OPEN -> PARTIAL -> RECEIVED, or OPEN -> RECEIVED; only OPEN can cancel. Each receipt is transactional, cannot exceed outstanding quantities, and increases on-hand without touching reservations. Delivery references are unique per tenant.

Outbox: PENDING -> RUNNING -> DONE, or RUNNING -> PENDING with delay -> RUNNING. Exhausted jobs become DEAD. Lease recovery also marks final abandoned attempts DEAD.

## Data model

| Entity | Cardinality and invariant |
|---|---|
| Tenant | Owns warehouses, products, orders, jobs and audit |
| Product | Unique SKU per tenant; integer unit-price cents |
| Inventory | One row per tenant / warehouse / SKU; 0 <= reserved <= on-hand |
| Order | Unique external reference per tenant |
| Order line | One per order / SKU with immutable captured price |
| Reservation | One per order / SKU, ACTIVE / RELEASED / CONSUMED |
| Shipment | At most one per order |
| Purchase order | Tenant-scoped supplier order with expected and received quantities |
| Receipt | Tenant-unique delivery reference, line quantities |
| Idempotency | Tenant + operation + key, stored fingerprint and response |
| Outbox | Event identity, lease, attempts and next availability |
| Activity | Unique event identity; replay-safe projection |
| Audit | Actor, action, aggregate and details |

## Verification strategy

Pure domain tests cover transition rules and validation; application tests exercise atomic writes and rollback; storage tests enforce constraints; HTTP tests exercise real TCP requests; worker tests cover lease recovery and dead letters. The concurrency test spawns two independent Node processes that compete for the same physical stock. The smoke test seeds a temporary persistent database, serves dashboard assets, completes a shipment through HTTP, then launches the worker as a distinct process.
