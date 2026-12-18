# FUL-101B — Warehouse transfer HTTP API and receipt retrieval

Dependency: FUL-101A was completed in this baseline. The internal transfer
service atomically moves inventory and saves the exact historical receipt
to audit and outbox. The transfer API routes are not implemented yet.

## Required endpoint contract

- POST /api/inventory/transfers: authenticated operator only, application/json,
  mandatory Idempotency-Key, call the existing transfer service. Return 201
  with the complete receipt, including unchanged 201 + same receipt on replay.
  Authorization must occur before reading the body. Do not duplicate business
  validation or transaction logic in the HTTP layer.
- GET /api/inventory/transfers/:id: tenant-scoped receipt from the saved audit
  details (stock.transferred only). Operator and viewer can read. Unknown and
  cross-tenant IDs return the same NOT_FOUND response.
- GET /api/inventory/transfers?limit=50&offset=0: list saved receipts newest
  first, filtered by tenant and action, using validated existing pageParams.
  Never recalculate historical snapshots from today's inventory.
- Existing error mapping, content type enforcement, payload limits and auth
  remain in use. All lookups must use parameterized SQL.

Use the local demo tokens and tests only. The worker projection/UI for this
event are a separate future ticket.
