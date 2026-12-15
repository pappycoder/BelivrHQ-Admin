- **2026-12-14 — Glass row scope disclosure.** Owner selected Glass row for every audited disclosure, including the administrative confirmation payload. Use a full-width glass summary, trailing chevron, native keyboard behavior, visible focus and reduced-motion support. Keep scrubbed payload contents mounted and retain typed confirmation, MFA, environment, audit and authorization gates. Test only the synthetic local dashboard.

- **2026-12-07 — Release admin backup, count/export and invitation updates.** Owner explicitly authorizes committing/pushing all current Admin changes, creating PRs and merging through staging and main. Preserve ordinary CI, checked staging deployment/smoke acceptance and manual main promotion. Do not start backup/transfer workers, send actual test invitations, change application records or introduce paid services as part of release verification.

- **2026-12-07 — Email dashboard invitations and retain copy links.** After owner/fresh-MFA/typed confirmation, send the exact single-use enrollment URL only to the normalized invited email through the existing configured sender. Keep fragment tokens out of persistent state/logs; use a per-invite provider idempotency key and audit delivery status without the link. Return the copy link even when email is unavailable/rejected/uncertain and label that outcome truthfully. Grant only environments the owner can manage. Test with synthetic email transports; no real invitation delivery during implementation.

- **2026-12-07 — Admin application recovery downloads and exact overview counts.** Owner/fresh-MFA/one-use confirmed backups use a separate backup-only local worker and the fixed pinned Backend snapshot engine; never dispatch a transfer or accept browser commands/paths. Preserve private RAM scratch, separate recovery key, encrypted snapshots, approved Free-plan budget and sanitized audit. Cache at most one 8 MiB encrypted ZIP per environment for one hour in existing encrypted control state, with session/environment/digest-bound chunk downloads and client SHA-256 verification. Larger complete archives remain on the private worker; no offsite upload/schedule is implied. Durable worker liveness uses an independent advisory lock, no new schema; reads check the current control revision before using an immutable decoded cache so revocations remain current without repeated artifact transfers. Overview Refresh and overview export calculate exact counts in one read-only repeatable-read snapshot under the existing timeout; row exports retain confirmations/redaction and provider metadata restrictions. Test only disposable/synthetic data; no hosted backup, deployment, invitation or transfer during implementation.

- **2026-12-07 — Independent acquisition report verification.** Use a synthetic database read-contract fixture in Admin tests; never require a sibling private checkout in CI. Backend migrations and modeled-table RLS checks remain backend-owned.

- **2026-12-06 — Launch readiness items 2–8: Acquisition view reads backend-owned Supabase tables through existing confirmed server-side environment access. No new admin database/schema/migration. Parameterized bounded date reports derive verified paid churches and mature activation cohorts; exclude labelled fixtures, protect acquisition tables from edits and preserve one-use confirmations, role gates, refresh and live/staging isolation.**

- **2026-12-06 — Confirmed table refresh and clipboard feedback.** General Refresh in explorer/analytics uses the existing one-use read confirmation and returns exact total/query-matched counts with rows in one repeatable-read snapshot. Retain current filters/sort, reset paging/selection and respect environment/managed-table guards. Database-wide metadata remains labelled as estimates. Copy controls show a temporary check only after a successful clipboard write, with dismissible feedback in the active dialog's top layer and a manual-copy error on denial. Validate with synthetic browser state and disposable local PostgreSQL; do not read hosted records or send real invitations for tests.

- **2026-12-06 — Branding PR merge readiness.** Patch vulnerable glob/minimatch resolutions and the ExcelJS unzipper dependency without weakening the security gate. Keep the legacy archiver stream contract and verify buffered/streaming XLSX round trips plus absolute-ignore handling for brace-containing directories.

- **2026-12-06 — Slightly brighter light theme.** Brighten light canvas, secondary surfaces and neutral/mint sidebar panels while preserving readable text/borders, saved theme behaviour and logo variants.

- **2026-12-06 — Match deeper web workspace dark palette.** Admin dark mode uses the web workspace neutral foundation (`#0B0B0B` canvas, `#151515` panels, `#2C2C2C` borders) on desktop and mobile. Preserve saved theme behaviour, correct logo variants and readable state colours.

- **2026-12-06 — Theme-aware brand follow-up.** Full saved light/dark themes across access and workspace views; semantic surfaces/states/chart colours, theme-matched wordmark/symbol, pre-paint preference, system fallback and cross-tab sync. Keep all existing access and confirmation safeguards.

- **2026-12-06 — Selected Prayer + Church branding.** Use the supplied kit masters and local `selection.json`; wordmark for full identity, structural B for compact navigation/icons, full colour on light surfaces and reversed white/mint on dark surfaces. Regenerate runtime derivatives locally with `npm run brand:generate`; preserve custom workspace accents and tenant-owned export branding. See docs/BRANDING.md.

# BelivrHQ-Admin

Separate local-first platform owner dashboard. Dashboard administrators are distinct from church users. No new paid service, new Supabase project, hosted schema change, invitation delivery, database refresh, GitHub repository creation or deployment without the applicable user request. Never print credentials or bootstrap tokens. Read only pinned live/staging projects; all transfer paths write staging only.

Use Node 22, Next.js App Router, TypeScript and existing sibling dependency versions. Keep privileged database connections, encrypted control state, sessions, MFA and confirmations server-side. Every table read/export/mutation needs a server-validated, one-use confirmation bound to operator, environment, action, payload and expiry. Live edits additionally need a short-lived explicit unlock and fresh MFA. Managed security tables, secrets, audit history and provider-controlled financial state are protected. All global access must pass dashboard authorization; tenant administrator roles alone grant nothing here.

Default local server binds 127.0.0.1:3002. Bootstrap owner through a private one-use local token, mandatory TOTP and saved recovery codes. Persist private control state encrypted and audit every privileged action. Fail closed on state, identity, TLS or audit errors. Do not expose database credentials, SQL text, query literals or record content in logs. Reuse the sibling backend staging-copy engine via a fixed local worker; never execute a browser-supplied command, path, SQL or destination.

Use `.env.vercel.json` with shared/preview/production scopes; private files are ignored and 0600. CI/release controls must mirror checked staging acceptance, manual main promotion, smoke checks and guarded deployment-only rollback. Release stays disabled until this project's own IDs, domains and durable state are configured. Never reuse another app's deployment identity. Preserve existing backend/web checkouts unless a change is necessary and explicitly documented. Run meaningful authorization, replay, confirmation, SQL injection, export redaction, environment isolation, recovery and browser regressions.

2026-12-04: Owner explicitly authorized a separate Create application superuser flow and approval codes sent only to belivrhq@gmail.com. Keep raw applicant fields/passwords out of persistent state before code verification. Short-lived, session/environment/payload-bound HMAC approval metadata is allowed. Reuse backend provisioning only after owner/fresh-MFA/typed-text/code gates; live additionally needs its unlock. No existing-login adoption/promotion. Rate-limit and never log/return approval codes. The existing email provider may be invoked by the confirmed UI flow; do not send real test emails or create real hosted accounts during implementation. User supplied pappycoder/BelivrHQ-Admin and authorized GitHub setup; preserve remote history/license, deploy locally first, keep automatic merging and Vercel release disabled, use normal CI/manual main promotion.

2026-12-04: User authorizes invitation-based applicant password setup and continuity of local dashboard accounts into production without new billing. Owner no longer chooses applicant passwords; reuse an expiring single-use provider recovery capability for the exact newly created account, emailed only to that applicant after central approval. Preserve existing backend provisioning and reset/session safeguards. The account handoff may create/import the private encrypted control schema on the EXISTING staging project, preserving password/MFA/recovery state and the encryption key, with backups, strict pins/TLS, capacity and access checks and a no-local-fallback fence. No application data reset, new Supabase project, paid service, production deployment or real test invitation/account creation. Keep manual main promotion.

2026-12-04: User authorizes merging Web #134 and Admin #1, creating/linking this Admin project on the existing Vercel Hobby team, deploying using the canonical environment scopes, and fixing CI/production failures. Preserve the shared durable owner identity and existing keys. Bundle the reviewed application provisioning routine for hosted execution; application migrations remain backend-owned. Keep automatic merging disabled and retain staging acceptance before production. No paid plans or services.

2026-12-04: User requests the remaining open PRs be merged, but explicitly chooses to keep ESLint 9 and close Admin #6 because current React/import/accessibility plugin peer ranges exclude ESLint 10. Preserve checks when integrating #5/#7/#8; use the native Next flat lint configuration, keep the Node 22 runtime and verify staging before manual main promotion. ESLint major updates remain a manual compatibility review.

2026-12-04: User also requests the newly generated dependency PRs be handled and explicitly chooses TypeScript 5 with #15 closed because typescript-eslint rejects TS 7. Integrate Next 16 (#14) and js-yaml 5 (#16) through the same staging acceptance/main promotion gates. Keep Node 22 and the existing free plans.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

- **2026-12-14 — Platform account usage and subscription history.** Add confirmed, environment-bound, read-only account reports using the backend-owned usage functions/policies and existing billing tables. Paginate church accounts and immutable payment facts; retain archived record and held-storage accounting, calendar-month ledger windows, original payment units/currencies, trial/refund/cancellation dates, and protected card/token fields. Never call the write-capable usage-period helper from Admin reads. No worker, polling, migration, provider call or hosted data mutation is needed. Test synthetic local PostgreSQL, one-use confirmations and mobile/desktop themes.

- **2026-12-14 — Account deletion.** Add an owner-only confirmed church/Auth cascade preview and resumable bounded cleanup. Preserve fresh MFA, one-use scope confirmations, explicit live unlock and generic protected-table rules. Backend owns the migration; missing Auth users are already removed, never alone a church-deletion error. Use real Storage API verification; no permanent worker. Local synthetic validation only; see docs/ACCOUNT-DELETION.md.
