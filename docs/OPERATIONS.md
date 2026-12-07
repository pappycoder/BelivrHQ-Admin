# Local operations

## Keep a recoverable dashboard

In My account, choose **Encrypted control backup**, complete fresh MFA if prompted, and type the displayed phrase. Save the `.enc` file privately. Store the matching `ADMIN_STATE_KEY` separately. Neither is sufficient alone. The backup includes accounts, sessions, audit and jobs; it is not an application database backup. For state exceeding the API response limit, stop the app/worker and copy `.ops/admin-state.enc` privately instead.

Before durable handoff only: to restore local dashboard state, stop the app and worker, preserve the current `.ops` directory, place the chosen encrypted snapshot at `.ops/admin-state.enc` with mode 0600, and use its matching key. Start the app and verify integrity/sign-in. Restoring an old snapshot can resurrect sessions, invitations and old job state: revoke other sessions/invitations immediately, and never replay old queued/running transfer jobs. Recovery requires private state inspection before restarting the worker when such jobs exist.

After durable handoff, accounts live in the private staging control row. Restoring the old local file will not change them; the durable fence deliberately blocks local fallback. Stop all writers and use a reviewed private parameterized restore of the encrypted control row with its matching key. Preserve the current row first, review old sessions/jobs and keep the fence. See ACCOUNT-CONTINUITY.md.

A crash can leave `.ops/admin-state.lock`. Stop all app/worker processes and preserve state before removing that empty lock directory. Never remove it while a writer is active. State integrity or unknown job outcomes are not bypassed automatically.

## Refresh records and counts

In Database explorer or Table analytics, the general **Refresh** button starts the existing one-use read confirmation for the selected table. Current query filters and sorting are retained; paging restarts at the first page and previous row selections are cleared after success. **Load records** remains available in the query panel.

The confirmed result includes the exact whole-table count and the query-matched count alongside the rows, read from the same database snapshot. The selected table summary then shows **rows · exact count** instead of its planner estimate. Pagination shows the matching count separately from the loaded page size. Refresh analytics also updates its charts.

Overview initially labels PostgreSQL estimates. Its general **Refresh** now requests a one-use confirmation, then returns exact counts for all catalogued tables in one read-only repeatable-read snapshot. The top total and individual table rows show the resulting exact counts and observation time. No ANALYZE or data update is performed. Exact counts remain subject to the existing query timeout; if counting fails, existing displayed values are retained. Background metadata monitoring remains estimated and is labelled accordingly. Overview XLSX/PDF exports also take a fresh exact-count snapshot.

Each row in Table overview has XLSX/PDF exports. Public tables export up to 10,000 redacted records after their own confirmation; provider-managed tables export analytics/metadata, never raw Auth/Storage records. The confirmation names the selected table and environment. Explorer exports retain the current query filters.

Copy buttons show a check for two seconds after a successful clipboard write and display a dismissible toast, including inside confirmation/invitation dialogs. Success toasts clear after four seconds; clipboard-denial errors stay visible with instructions for manual copying. Toasts never include the copied phrase or private invitation URL.

## Invite an administrator

Open Administrators → Invite administrator. Select email, role and allowed environments. Confirm the exact phrase. The existing configured email sender sends the private one-use enrollment link to the entered recipient address, and the result dialog also keeps that same link available to copy. The dialog distinguishes provider acceptance from unavailable or unconfirmed email delivery; a failed/uncertain email attempt does not discard the copy link. Delivery uses the existing `RESEND_API_KEY` and `RESEND_FROM`, with a per-invite idempotency key. No copy is sent to the owner or approval mailbox. If email is unavailable, share the link privately with that exact recipient. The recipient sets their own password, enrolls an authenticator and saves recovery codes. This grants dashboard access only. The owner can revoke an unused invite, change details/grants or disable an account from Administrators. These operations require fresh MFA and confirmation.

## Refresh staging from live

This replaces existing staging application records, Supabase Auth logins and uploaded files. It never accepts live as a destination. No transfer has been executed as part of this build.

1. Keep the sibling BelivrHQ-Backend checkout and its private `.ops` copy credentials, CA certificates, encryption keys and recovery configuration. Retain the original backend staging-copy vault key/backups. On this computer the existing verified PostgreSQL 17 tools have been retained in the private Admin `.ops/postgresql17` directory. Check the configured tools path exists on other installations; `/tmp` tools may disappear after reboot. Set private `shared.POSTGRES_BIN` to your verified installation if needed.
2. Ensure source and staging organizations still show Free and enough included capacity is available. The existing copy engine rejects capacity/key/transfer-budget failures; there is no paid fallback or upgrade. This consumes existing Free quotas and can be refused when limits are reached.
3. Stop staging writers/workers, scheduled jobs, messages and outbound integrations. The dashboard records your maintenance attestation; it cannot stop every other deployment for you. Keep them stopped until acceptance completes.
4. Start the dashboard with `npm run dev` (or production `npm start`). Database transfers should show Local runner **Online**. Sign in as an owner with both live and staging grants and complete fresh MFA.
5. Open Database transfers. Verify the fixed source `wghdeciprsbeinglusbj` and staging destination `knmlbctuukwsrxdwndst`. Read and check all three attestations.
6. Choose Review and queue staging refresh. Review and type the exact confirmation phrase. The one-use authorization has a bounded queue window. Queued jobs can be cancelled before the worker claims them.
7. Keep this computer awake and the worker running. The existing backend engine performs read-only source preflight, key compatibility/capacity checks and verified encrypted source/staging backups before restore. It verifies database, Auth and uploaded files after copying. Watch phase/history in the dashboard.
8. If successful, run staging application acceptance (sign-in, tenant isolation, representative records and file access), review outbound integrations, then reopen staging writers. Source/live stays read-only throughout the transfer.

A preflight failure before restore reports staging unchanged. A failed transfer with verified recovery reports previous staging restored. An uncertain/crashed outcome is marked **review**, blocking new writes and transfers. Do not simply retry, edit job status or resume staging traffic. Keep staging offline, retain the backend `.ops/staging-copy-backups` receipt/encrypted backups and Admin `.ops/job-diagnostics` encrypted diagnostics. Use the backend's existing private recovery runbook and verify the actual staging database/Auth/files. Manual review resolution is deliberately not a one-click dashboard operation.

The launcher runs the worker locally. For future hosted UI, an explicit local worker using the same durable encrypted control state remains necessary; Vercel requests never run pg_dump/restore. Deployment rollback does not undo database transfers.

## Monitoring, logs and rollback

Overview/Table analytics provide on-demand PostgreSQL statistics and local observation history. Audit trail shows privileged-action outcomes. Transfer history shows runner phases and verification; private encrypted runner diagnostics live in `.ops/job-diagnostics`. Local app/worker process messages appear in the terminal without raw provider details.

Once a future GitHub/Vercel release is configured, CI logs appear in GitHub Actions, deployment runtime logs in the Admin Vercel project, and smoke/rollback outcomes in the prepare/promote jobs. There are no external email/SMS alerts currently. The release helper only rolls back the deployment alias to its verified prior deployment when ownership/branch safeguards pass. It never restores a database automatically as part of deployment rollback.

## Application recovery ZIPs

Open **Recovery backups**, select the intended environment and verify the worker is online. Confirm that the existing projects are on Free plans and the backup decryption key is stored separately, then choose **Create encrypted backup**. Complete recent MFA and the typed confirmation when prompted. Progress updates automatically. On success, choose **Download ZIP**, confirm, and save the ZIP plus its `.sha256` file. The browser checks the completed ZIP checksum before saving. Upload both to the restricted Google Drive recovery folder; download and check the checksum independently. This does not configure a daily backup or verify an offsite copy.

The ZIP contains encrypted public-schema/database data, persistent Auth records, application-encryption-key inventory and stored file bytes plus ciphertext checksums/instructions. It never contains the backup decryption key. Provider settings, deployment secrets and dashboard control state still require their separate recovery procedures. ZIP members request private 0600 permissions; extract into a 0700 directory and enforce permissions if the extraction tool does not preserve them.

The hosted dashboard cannot run `pg_dump`. On the configured recovery computer, from this Admin checkout, run:

```bash
npm run worker:backup
```

This is separate from `npm run worker` and cannot claim or execute database transfers. It must use the same encrypted dashboard account store and key as the dashboard, with every intended backup environment included in `ADMIN_ENVIRONMENTS`; a hosted dashboard requires the existing shared durable control-store configuration. No new schema or service is created. Durable liveness uses a dedicated advisory lock with a recent database pulse; it does not mark the transfer worker online. Only one durable backup worker may hold this lock. Access revocations and changes are rechecked when claiming work and before publishing an archive.

Prerequisites are the existing private Backend checkout (`BACKEND_COPY_ROOT`), pinned `.ops/staging-copy.credentials.json` and `.env.vercel.json`, separate `.ops/staging-copy.backup-key`, approved `.ops/staging-copy.cost.json`, compatible PostgreSQL tools (`POSTGRES_BIN` or credentials setting), persistent space and private RAM-backed temporary storage (default `/dev/shm`, or a configured `TMPDIR`). The existing budget cannot be increased by the UI. Neither dashboard nor worker logs record content, keys or download tickets. A per-job RAM directory is removed after child completion, including failure; verified encrypted snapshots remain under Backend `.ops/admin-recovery-backups`.

For bounded use of the existing encrypted control row, downloadable ZIPs are capped at **8 MiB**, retained for **one hour**, with only the latest successful ZIP per environment available. At most two transient archives are cached, within the existing 32 MiB control-state bound. Reads validate the current database revision before using an immutable cache, so chunks avoid repeatedly fetching the full encrypted artifact; revision checks still fail closed and reflect account/session revocations. Transient artifact caches are excluded from the separate dashboard control backup. Oversized full encrypted snapshots remain on the recovery computer for the existing manual packaging/upload procedure; no truncated ZIP is offered.

An interrupted job is marked failed after its heartbeat expires and is never automatically retried. Resolve active/review database transfers before queuing a backup; a queued/running backup also prevents a new transfer. Sign-in sessions and download capabilities remain environment-bound; capabilities expire after five minutes and each chunk still requires the current owner session and fresh MFA. A new confirmation is required to restart an expired download.
