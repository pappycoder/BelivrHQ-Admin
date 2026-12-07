# Validation on 2026-12-04

Local validation completed with Node 22 and synthetic test data:

- TypeScript and ESLint pass.
- 30 security/unit tests pass (authentication, MFA/recovery replay, roles, confirmation binding, environment isolation, audit integrity, HTTP protections, SQL/redaction policy, XLSX content).
- 7 PostgreSQL 17 integration tests pass against disposable local databases, including optimistic concurrency and encrypted durable control state.
- 60 release/rollback/audit-policy/PR workflow regressions and 2 environment workflow tests pass.
- 4 transfer-adapter tests pass for source/destination pins and unchanged/recovered/uncertain/success classifications.
- 8 browser tests pass, including desktop/mobile, database switching, record confirmation/bulk editing, private invitations, CSRF rejection, staging-only destination, encrypted backup and actual branded PDF/XLSX downloads.
- Production build passes. Dependency audit reports no blocking or publisher-patched advisories.

Read-only trusted-TLS probes succeeded for both pinned live and staging databases, each reporting 111 catalog tables; overview and per-table analytics queries succeeded. No hosted data/schema writes, actual transfers, actual administrator enrollment or deployments were performed. Backend and web checkouts remain unchanged.

Brand assets match the original web project's SHA-256 values in `config/brand.json`. Browser screenshots are synthetic and retained privately under `.ops/ui-preview`.

Future deployment-specific readiness, Vercel project/organization configuration, durable hosted control state and a real authorized refresh still require separate setup/acceptance. Local tests cannot prove provider billing quotas or external outbound-integration shutdown.

## Application superusers and GitHub setup

The follow-up registration/GitHub work passes 43 security/unit tests, 7 disposable PostgreSQL tests, 68 release/environment/adapter policy tests and all 10 browser scenarios (the existing eight plus the two new registration scenarios). TypeScript, ESLint and production build pass. New tests cover code expiry, attempt limits, one-use approvals, applicant privacy, owner/MFA/confirmation gates, environment binding, live unlock, email-provider failure, uncertain-outcome recovery blocking and strict local adapter TLS. Email/provisioning tests use synthetic transports and dependencies; no approval email was sent to the real mailbox and no hosted user was created. GitHub CI is also required before manual main promotion.

## Invitation setup and account continuity

The invitation follow-up removes applicant password input, generates a private high-entropy initial credential and emails an identity-checked, expiring one-use provider recovery link after central approval. The Web companion accepts fragment tokens and keeps previous reset links compatible. Local checks cover invitation delivery, secret non-disclosure, failure without duplicate provisioning and durable handoff with a simulated post-commit configuration failure.

The approved handoff was applied to the existing staging private control schema: one account/one owner, 2,657 encrypted bytes, identical account credentials and MFA verified. Live/staging application data is preserved. The local dashboard now reports durableState=postgres and is left running. No new project, paid service, actual applicant invitation or actual application account was created by this follow-up.

## Admin recovery downloads and overview counts — 7 December 2026

Implemented locally on `feat/admin-backups-and-overview`. Production build, TypeScript and ESLint pass. The security/unit suite passes 58 cases, and all 11 disposable PostgreSQL cases pass, including exact counts after a new insert despite stale planner estimates, independent backup-worker advisory liveness, immutable revision-cached reads and refreshed access revisions. All 26 browser scenarios pass, including the new confirmed overview/table export and mobile checksum-verified ZIP journeys. Backup ZIP tests verify standard-reader byte equality, ciphertext-only entries, private extraction permissions and oversized/unsafe-file rejection. Adapter tests use synthetic Backend modules to verify both fixed environment pins, snapshot-only calls and cleanup on success/preflight failure.

The actual backend snapshot engine and encryption were verified in the preceding local recovery drill. The new dashboard adapter has not taken a hosted backup during implementation; browser snapshot/provider responses are synthetic. The backup-only worker is opt-in and no permanent process, daily schedule, offsite upload, production deployment or application transfer was started. The existing 8 MiB per-download, one-hour/latest-per-environment retention and query/export limits are documented in OPERATIONS.md.

## Administrator invitation email and copy link — 7 December 2026

Invitations now use the existing configured sender to email only the normalized recipient address, while returning the identical private enrollment URL for copying. Provider acceptance, unavailable configuration and uncertain/rejected delivery are labelled separately. Copy links remain valid after email failures. Per-invite idempotency, recipient/environment binding, owner/fresh-MFA checks and token-free audit entries are preserved.

Production build, TypeScript and ESLint pass. All 63 security/unit cases and four targeted browser scenarios pass, covering accepted email plus copy link, missing configuration plus usable copy link, rejection/timeouts, recipient-only delivery, scope/owner denials and existing clipboard feedback. Tests use synthetic transports and identities; no actual invitation email was sent and the local changes have not been deployed.
