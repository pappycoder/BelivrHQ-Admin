# Local operations

## Keep a recoverable dashboard

In My account, choose **Encrypted control backup**, complete fresh MFA if prompted, and type the displayed phrase. Save the `.enc` file privately. Store the matching `ADMIN_STATE_KEY` separately. Neither is sufficient alone. The backup includes accounts, sessions, audit and jobs; it is not an application database backup. For state exceeding the API response limit, stop the app/worker and copy `.ops/admin-state.enc` privately instead.

Before durable handoff only: to restore local dashboard state, stop the app and worker, preserve the current `.ops` directory, place the chosen encrypted snapshot at `.ops/admin-state.enc` with mode 0600, and use its matching key. Start the app and verify integrity/sign-in. Restoring an old snapshot can resurrect sessions, invitations and old job state: revoke other sessions/invitations immediately, and never replay old queued/running transfer jobs. Recovery requires private state inspection before restarting the worker when such jobs exist.

After durable handoff, accounts live in the private staging control row. Restoring the old local file will not change them; the durable fence deliberately blocks local fallback. Stop all writers and use a reviewed private parameterized restore of the encrypted control row with its matching key. Preserve the current row first, review old sessions/jobs and keep the fence. See ACCOUNT-CONTINUITY.md.

A crash can leave `.ops/admin-state.lock`. Stop all app/worker processes and preserve state before removing that empty lock directory. Never remove it while a writer is active. State integrity or unknown job outcomes are not bypassed automatically.

## Refresh records and counts

In Database explorer or Table analytics, the general **Refresh** button starts the existing one-use read confirmation for the selected table. Current query filters and sorting are retained; paging restarts at the first page and previous row selections are cleared after success. **Load records** remains available in the query panel.

The confirmed result includes the exact whole-table count and the query-matched count alongside the rows, read from the same database snapshot. The selected table summary then shows **rows · exact count** instead of its planner estimate. Pagination shows the matching count separately from the loaded page size. Refresh analytics also updates its charts.

Overview and provider-managed metadata continue to label database-wide row totals as estimates; refreshing metadata does not run unrestricted record reads or analyze the database. Exact counts are calculated on demand for the confirmed table and remain subject to the existing query time limits.

Copy buttons show a check for two seconds after a successful clipboard write and display a dismissible toast, including inside confirmation/invitation dialogs. Success toasts clear after four seconds; clipboard-denial errors stay visible with instructions for manual copying. Toasts never include the copied phrase or private invitation URL.

## Invite an administrator

Open Administrators → Invite administrator. Select email, role and allowed environments. Confirm the exact phrase, then privately share the one-use link. The recipient sets their own password, enrolls an authenticator and saves recovery codes. This grants dashboard access only. The owner can revoke an unused invite, change details/grants or disable an account from Administrators. These operations require fresh MFA and confirmation.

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
