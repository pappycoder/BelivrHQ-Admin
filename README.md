# BelivrHQ Admin

Local-first dashboard for the platform owner and invited dashboard administrators. Uses the existing web project's BelivrHQ logo, wordmark and favicon. Church-user accounts and dashboard administrator accounts remain separate.

## Hosted dashboard

- Production: https://admin.belivrhq.com
- Staging: https://staging-admin.belivrhq.com

Use the existing dashboard account and MFA. Both deployments share the same encrypted owner account store; staging exposes staging only, while production permits staging/live according to administrator grants. Database transfers still require the private local worker to be running. Hosting uses the existing Vercel Hobby team and existing Supabase projects.

## Start on this computer

Use Node 22. From this directory:

```bash
npm ci
npm run admin:init
npm run dev
```

Open **http://127.0.0.1:3002**. Initial private configuration has already been prepared on this computer; rerunning initialization preserves it.

1. Open `.ops/bootstrap-token` in your local editor. Keep its contents out of chat, screenshots and source control.
2. On the setup screen, enter that token, your name, email and a unique password of at least 16 characters.
3. Scan the authenticator QR code. Save the recovery codes in your password manager, then enter a current authenticator code to activate the first owner.
4. Sign in. Staging is selected initially. No ordinary church account becomes a dashboard administrator automatically.

An unclaimed setup token expires after 24 hours. Stop the app, then run `npm run admin:bootstrap:renew` to replace it. This refuses renewal once any administrator exists. Use a saved recovery code if your authenticator is unavailable; the dashboard does not have a password-reset back door.

The local launcher binds loopback only and starts the transfer worker. Keep it running while using the dashboard. `npm run build` followed by `npm start` runs a local production build instead. Stop with Ctrl+C.

## Where to find things

| Navigation         | Available controls                                                                                                                                 |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Overview           | Database/storage size, estimated rows, index sizes, connections, cache hit ratio, transaction counters, table distribution and observation history |
| Database explorer  | Catalog, SQL-backed filters, column sorting, page selection, confirmed reads, create/edit/delete eligible business records, optimistic concurrency |
| Table analytics    | Index use/size, planner null/distinct estimates, last-30-day creation counts when supported                                                        |
| Administrators     | Owner-issued dashboard invitations, roles, environment grants, profile changes, disable/re-enable and invitation revocation                        |
| Audit trail        | Signed administrative action history, filters, sorting and exports                                                                                 |
| Database transfers | Fixed Live → Staging workflow, local runner heartbeat, phases, verification outcomes and job history                                               |
| My account         | Profile/password updates, fresh MFA, revoke other sessions, encrypted control backup                                                               |

Every record read, mutation and export requires an exact confirmation phrase. Overview/catalog statistics are available after sign-in. Live record edits additionally require an owner to unlock that session for five minutes. Switching environments requires confirmation and clears the displayed records. Global administrator/audit/job state stays global and is labelled accordingly.

Data grids provide filtering, column sorting and selection. Database filters apply to server queries; grid column filters refine the loaded slice. Record exports use the confirmed database filters, start from the first matching row and stop at 10,000 rows; the export states its limits. PDF and XLSX also cover metrics, analytics and control tables. Exported files contain sensitive business information: store/share them privately.

## Deliberate boundaries

Provider-managed schemas expose metrics only. Security, private notes, audit, integration and provider-controlled financial tables are protected against generic CRUD; sensitive columns and nested secret fields are redacted. Immutable IDs, privileges and billing fields cannot be changed through the generic editor. Use the application's dedicated workflows for those operations.

Row totals are planner estimates; PostgreSQL counters have a reset window. Historical charts begin when this dashboard observes a database. Optional minute refresh runs while the overview is open. CPU/RAM, billing dashboards, distributed traces and external email/SMS alerts are not configured. Database triggers and outbound integrations can still have effects: review them before changing application records or refreshing staging.

Application data in live/staging is preserved. The approved account handoff uses a separate private encrypted control schema in existing staging. Deployment checks did not create test application users, send real invitations or refresh application data. The separate Admin Vercel project is linked to this repository on the existing Hobby team; no paid service was added.

## Operations and deployment

- [Daily operations, transfer and recovery](docs/OPERATIONS.md)
- [Create application superusers with emailed approval](docs/APPLICATION-SUPERUSERS.md)
- [Security model and limits](docs/SECURITY.md)
- [Environment files and deployment](docs/DEPLOYMENT.md)
- [GitHub configuration](docs/GITHUB-SETUP.md)
- [Local-to-production account continuity](docs/ACCOUNT-CONTINUITY.md)
- [Implementation scope](docs/IMPLEMENTATION-PLAN.md)

Local validation:

```bash
npm run typecheck
npm run lint
npm test
npm run env:test
npm run release:test
npm run test:e2e
npm run build
npm run security:audit
```

PostgreSQL integration tests require a **disposable local** database whose name ends in `_test`, supplied as `ADMIN_TEST_DATABASE_URL`. `node test/run-postgres.cjs` creates and removes one using PostgreSQL 17 tools. Browser tests use isolated synthetic identities and data, with no hosted database connections.
