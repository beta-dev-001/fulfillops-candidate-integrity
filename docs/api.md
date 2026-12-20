# Local HTTP API

Base: `http://127.0.0.1:4173/api`

All routes except GET /health require an Authorization header. These public demo credentials are valid only for this local fictional dataset:

| Token | Tenant | Permission |
|---|---|---|
| northstar-demo | northstar | Operator |
| northstar-viewer | northstar | Read-only |
| harbor-demo | harbor | Operator |

Mutations accept an optional Idempotency-Key header (required for warehouse transfers) (1–100 characters: letters, digits, period, underscore, colon, hyphen). POST JSON requires Content-Type application/json. The API assigns tenant from token; a caller cannot override it in input.

## Read endpoints

| Method / path | Output |
|---|---|
| GET /health | Status and database check |
| GET /me | Tenant, actor, role |
| GET /overview | Status counts, inventory totals, stock watch |
| GET /warehouses | Tenant warehouse catalog |
| GET /products | Tenant product catalog |
| GET /inventory?warehouse=NS-EAST | Inventory and availability (optional filter) |
| GET /inventory/transfers?limit=20&offset=0 | Historical transfer receipts, newest first |
| GET /inventory/transfers/:id | Tenant-scoped historical receipt |
| GET /orders?status=ALLOCATED&limit=20&offset=0 | Orders and captured totals |
| GET /orders/:id | Order and lines |
| GET /receiving | Purchase order register |
| GET /receiving/:id | Purchase order and receipts |
| GET /shipments | Shipment queue |
| GET /shipments/:id | Shipment detail |
| GET /jobs | Latest 100 outbox jobs |
| GET /activity | Latest 100 projected activities |
| GET /audit?limit=50 | Audit records, descending ID |

## Write endpoints

- POST /orders: `{"externalRef":"LOCAL-101","customer":"Demo buyer","warehouseId":"NS-EAST","lines":[{"sku":"BX-120","quantity":2}]}` -> 201.
- POST /orders/:id/allocate: empty body allowed -> 200.
- POST /orders/:id/cancel: empty body allowed -> 200 (only before shipment creation).
- POST /shipments: `{"orderId":"<order-id>","carrier":"ParcelLine"}` -> 201.
- POST /shipments/:id/advance: `{"status":"PACKED"}`, `{"status":"DISPATCHED","trackingRef":"TRK-101"}`, or `{"status":"DELIVERED"}` -> 200.
- POST /inventory/transfers: see [transfer API contract](ful-101b.md); mandatory Idempotency-Key -> 201.
- POST /inventory/adjust: `{"warehouseId":"NS-EAST","sku":"BX-120","delta":5,"reason":"Supplier receipt"}` -> 200.

- POST /receiving: `{"externalRef":"PO-101","supplier":"Apex","warehouseId":"NS-EAST","lines":[{"sku":"BX-120","quantity":15}]}` -> 201.
- POST /receiving/:id/receive: `{"deliveryRef":"DEL-101","lines":[{"sku":"BX-120","quantity":5}]}` -> 200.
- POST /receiving/:id/cancel: empty body allowed -> 200 (only OPEN).

Order status is not caller-writable. Prices come from the product catalog. An allocated order cannot be allocated again, except a matching idempotent replay.

## PowerShell example

```powershell
$base = "http://127.0.0.1:4173/api"
$headers = @{ Authorization = "Bearer northstar-demo" }
Invoke-RestMethod "$base/health"
Invoke-RestMethod "$base/warehouses" -Headers $headers
$orders = Invoke-RestMethod "$base/orders" -Headers $headers
$orders | Select-Object external_ref, status, total_cents
```

## Errors

All domain errors use `{"error":{"code":"...","message":"...","details":...}}`. Details may be absent. 400 invalid input; 401 invalid auth; 403 viewer mutation; 404 absent or cross-tenant resource; 409 conflict/business invariant; 413 oversized payload; 415 wrong JSON content type. Unknown server errors return a generic 500 message.

### Receipt pagination

Start with GET /inventory/transfers?limit=20&offset=0. Advance offset by the
number of returned records. Results are sorted by descending audit record ID;
a receipt belongs to the authenticated tenant, and viewer accounts may read it.

### Recover a dead-letter event

POST /jobs/:id/requeue with a nonempty reason and Idempotency-Key.
Only operators may recover their tenant's dead jobs; replay returns the original receipt.
