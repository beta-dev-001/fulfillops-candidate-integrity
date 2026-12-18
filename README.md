# FulfillOps

FulfillOps is an original local warehouse order-management and fulfillment workbench for fictional businesses. It demonstrates actual order creation, stock reservation, shipment processing, inbound purchase receiving, event projection, and tenant isolation through a browser dashboard and HTTP API.

## Quick start (Windows, macOS, Linux)

Require **Node.js 24 or later and Git**. No database server, Docker, cloud credentials, or external npm packages are required. Commands run in PowerShell, Git Bash, or a VS Code terminal from the repository root.

```sh
node -v
npm -v
npm ci
npm run verify
npm run dev
```

Open **http://127.0.0.1:4173/** in a browser. The development launcher seeds the database, starts the API, and runs the background worker. Press Ctrl+C in the terminal to stop both.

The workspace contains two demo tenants; change the workspace selector at the top of the dashboard. Northstar also has a read-only mode. All identities, customers, products, and orders are fictional.

If PowerShell blocks the npm script shim, use `npm.cmd` instead of `npm`. If Node installed through fnm is missing, initialize fnm in your shell first. In PowerShell:
```powershell
fnm env --use-on-cd --shell powershell | Out-String | Invoke-Expression
node -v
npm.cmd -v
```

## Services

| Workspace | Purpose |
|---|---|
| `apps/api` | Local authenticated HTTP API and static dashboard delivery |
| `apps/worker` | Durable outbox processing, leases, retry/backoff and activity projection |
| `apps/dashboard` | Browser operations console: orders, inventory, receiving, shipments, activity |
| `packages/domain` | Domain types, validation, state transitions and stock invariants |
| `packages/storage` | SQLite migrations, connection adapter, seed catalog |
| `packages/application` | Transactional use cases, tenant scoping, idempotency and reporting |

## Day-to-day commands

| Command | Outcome |
|---|---|
| `npm run seed` | Populate fictional data without duplicating existing order references |
| `npm start` | Start API and UI only |
| `npm run worker` | Start background worker in a second terminal |
| `npm run worker:once` | Process up to one batch of eligible events and exit |
| `npm test` | Execute every test suite |
| `npm run test:domain` | Run pure domain tests |
| `npm run test:api` | Run HTTP integration tests |
| `npm run test:worker` | Run worker tests |
| `npm run check` | Syntax check source and tests (not full TypeScript type checking) |
| `npm run smoke` | Run isolated persistent-database and separate-worker end-to-end smoke test |
| `npm run verify` | Run syntax checks, test suites and smoke test |

## Try the complete workflow

1. Open **Orders**, create a unique reference and add one or two SKUs.
2. Allocate the order; inspect the reserved and available quantities in **Inventory**.
3. Create its shipment and mark it packed.
4. Dispatch with a tracking reference; reserved units are consumed from physical stock.
5. Mark it delivered. The order stays shipped while shipment status becomes delivered.
6. Open **Activity & jobs**, then Refresh to see the background projection and audit trail.
7. Try an allocated order with no shipment: cancelling releases the reservation. Cancellation after shipment creation is intentionally blocked in this baseline.
8. Open **Receiving** to create a purchase order and receive its outstanding quantities; inventory increases only when a receipt is posted.
9. Switch to Harbor Industrial to see its separately scoped records. Switch to the Northstar read-only workspace to see writes disabled and rejected at the API.

## Local data

The default database is `data/fulfillops.sqlite` (ignored by Git). For a fresh seed, stop both services and move the whole `data` directory to a backup location, then run `npm run dev` again. To isolate another task, choose a different `FULFILLOPS_DB` environment variable or use a fresh clone. Do not upload a local database as a source-code deliverable.

The baseline is not a production service: demo bearer tokens are public, SQLite is single-host, native TypeScript execution strips types without type checking, and the UI uses ordinary browser JavaScript. Bindings are loopback-only. No real carrier, customer data, or external credentials are included.

## Further reading

- [Architecture and domain invariants](docs/architecture.md)
- [HTTP API contracts](docs/api.md)
- [Operations and troubleshooting](docs/operations.md)
- [Engineering roadmap](docs/roadmap.md)
- [Baseline validation](docs/validation.md)
