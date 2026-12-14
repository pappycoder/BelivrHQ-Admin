# Account usage and subscriptions

Open **Account usage**, search by church name or exact ID, then **Load accounts**. Every read uses the existing one-use administrative confirmation and selected-environment authorization. Results are 25 church accounts per page with exact matched totals. Table column filters apply only to the loaded page.

**View account** opens all current feature usage and subscription payment history for that church. Counters and limits use backend-owned database functions and deployed policy definitions, including enterprise overrides, staff invitation reservations, retained archived records and held upload storage. Storage units use decimal MB/GB, matching Web. Monthly usage is read directly from the ledger using the backend's clamped calendar-month anchor calculation; Admin never invokes the anchor-writing monthly helper.

Subscription details include current/scheduled plans and cycles, access expiry, automatic-renewal state, retained trial dates, latest cancellation and verification-refund state. Payment history is newest first, 25 records per page, with creation/verification dates, original plan/cycle/intent, whole-currency-unit amounts, currency, provider/application status and target access expiry. Pending/failed attempts are visible and never presented as paid access. All dates use UTC. This is recorded billing history, not an invented audit of historical plan edits; historical usage snapshots are not stored.

Queries select explicit safe fields and never retrieve card credentials, token ciphertext/hashes, checkout URLs, billing email or lifecycle blobs. Reads are bounded by existing database timeouts and read-only repeatable-read transactions. Environment changes discard report state. There is no polling, worker, new migration or financial action.

Local verification uses isolated synthetic control state and disposable PostgreSQL, never hosted account data or Flutterwave calls. The SQL test contract is a test fixture; schema and function migrations remain backend-owned.
