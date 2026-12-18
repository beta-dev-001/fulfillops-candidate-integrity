# Baseline validation

The master was exercised using Node.js v24.24.0, npm 11.21.3 and Git 2.56.1 in the build environment.

- Offline npm workspace installation: successful.
- Source syntax check: successful.
- Automated tests: 89 passing, zero failures.
- Separate-process concurrent stock reservation: passing.
- Persistent smoke test: passing. It seeded 36 orders and 12 purchase orders across two tenants, served the dashboard HTML/JS/CSS via HTTP, completed a real order allocation and shipment through the API, checked stock conservation and inbound receipts, and ran the worker in independent Node processes until all pending events were processed.
- The included GitHub workflow has not been executed on GitHub.
- The dashboard HTTP assets and utility logic were tested. Interactive browser behavior and Windows execution have not been independently verified in the build environment.

Re-run npm run verify on the target machine before starting work. This validation describes the delivered starter, not any contributor recording.
