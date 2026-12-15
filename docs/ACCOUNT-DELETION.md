# Account deletion

The owner-only Account deletion view previews church/Auth cleanup and paginated record identifiers. Every read and mutation retains the existing fresh-MFA, typed, one-use, environment/session/payload-bound confirmation. Live writes also require the current live unlock. Generic table deletion of churches/profiles is disabled.

Install the backend `20261214230000_account_deletion_cascades` migration first. Missing migration or Storage configuration produces an actionable error. Use the existing service key for the selected environment; the server fixes its Supabase project host and takes bucket/keys exclusively from the approved database inventory.

Church deletion removes owned records/files and exclusive Auth identities, including cleanup when Auth rows were already deleted. Auth-user deletion keeps the church, directory member and shared history, clearing nullable actor references. Shared file ownership, cross-account references and pending billing attempts require resolution before starting. Signed upload links must expire before removal.

Starting permanently freezes the selected account and disables church renewal mandates. Proceed through explicitly confirmed batches: at most 100 file keys in one bucket, up to 1,000 database rows, then finalization. Storage API success is verified with a fresh database inventory. Partial failures remain resumable. Reopen the target or Resume a deletion after closing the browser; no background worker or cron runs.

A minimal backend tombstone and independent Admin audit remain; full identity/member snapshots are cleared at completion. Generic financial/security table protections remain in place. Do not use a generic SQL root delete for large accounts; the Admin flow bounds cleanup per request.

Local validation uses synthetic browser responses and real PostgreSQL with provider schema fixtures. Set `ACCOUNT_DELETION_TEST_DATABASE_URL` to the prepared disposable backend test database to run `test/security/account-deletion-postgres.test.ts`. No live provider calls occur: the contract test simulates file deletion using synthetic object metadata. The backend preparation/regression scripts and complete ownership semantics are documented in its `docs/ACCOUNT-DELETION.md`. No hosted migration/deletion is performed by these source changes.
