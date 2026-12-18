# FUL-101A — Repair stock transfer consistency and preserve auditable receipts

Status: ready for investigation. Internal application service; not exposed through HTTP yet.

The first draft of the warehouse transfer service is in `packages/application/src/inventory.ts`.
The prepared regression suite in `packages/application/test/transfer.test.ts` covers transfer conservation,
reservations, tenant boundaries, operator access, retry behavior, incompatible replay, invalid keys,
rollback if destination credit fails, and historical transfer receipts. Some scenarios are currently failing.

## Acceptance criteria

- A transfer may debit only unreserved stock; insufficient quantity produces INSUFFICIENT_STOCK.
- Both inventory updates, audit, outbox and idempotency record commit atomically.
- Identical retries return the prior response without applying any new changes.
- A conflicting or malformed key cannot alter inventory.
- The same warehouse, invalid quantity, inaccessible destination and viewer are rejected.
- Each returned transfer receipt includes source and destination snapshots, both before and after the transfer.
- Each snapshot exposes onHand, reserved, available (onHand minus reserved), and version.
- The audit details and outbox payload retain the same complete receipt.
- A retry after subsequent inventory adjustments returns the original historical receipt, not a new snapshot.
- Existing functionality remains unchanged.

Use only the local seeded SQLite test databases. Do not deploy or expose the draft as an API.
The work on HTTP integration and worker support is outside this ticket.
