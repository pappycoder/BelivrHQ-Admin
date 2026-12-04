# BelivrHQ-Admin implementation

## Accepted scope

Dashboard administrator access only; no ordinary church-user invitations. Local first, with deployment configuration ready and no paid infrastructure. Existing live/staging records are preserved during implementation. No hosted writes or database transfers are part of building/testing this dashboard.

1. Separate repository, pinned environment configuration and private bootstrap. Create first owner in UI, mandatory MFA, encrypted persistent local state, single-use owner invitations, recovery codes, account details, session revocation and role/environment grants.
2. Shared authenticated shell and explicit database switch. Database/table size and row estimates, indexes, connections, cache ratios, activity counters, bounded performance metrics and timestamped local history. Label estimates, unavailable provider metrics and observation windows honestly; no invented analytics or paid monitoring.
3. Catalog-driven public business-table browser: per-column filters/sorting, row selection, bounded pagination, typed field editors, optimistic row-version checks and transactional bulk actions. Server confirmation gates for reads, writes and exports; live writes require temporary MFA-backed unlock. Sensitive/provider-managed datasets receive protected access policies.
4. PDF/XLSX exports use the same authorized filters, redaction and confirmed environment snapshot; include source/time/limits and neutralize spreadsheet formulas. Export chart/metric summaries as well as tables and audit/job lists.
5. Live-to-staging transfer panel enqueues a fixed, owner-authorized operation for the existing local copy engine. Enforce backups, exact pins, cost policy, fresh MFA, maintenance attestation, locking and receipt verification. Worker stays on the existing computer; cloud request handlers never run long database-copy jobs.
6. Mirror sibling CI/release and shared/preview/production environment workflow; use this project's own gated deployment identity. Prepare optional encrypted Postgres control-state migration in a separate schema on an existing project for future serverless hosting, but do not apply it. No paid service or new Supabase project.
7. Validate security boundaries with synthetic data, local PostgreSQL where useful, export parsers, production build and browser tests; demonstrate the local UI without creating real accounts or mutating hosted records.
