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
