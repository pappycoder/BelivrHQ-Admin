# Keep local dashboard accounts for production

The same dashboard email/password, authenticator and unused recovery codes work across local and future hosted Admin instances when both use the same encrypted control-state row and ADMIN_STATE_KEY. No identity is recreated or promoted during handoff.

`npm run admin:handoff` imports the original encrypted local payload into the private `belivrhq_admin.control_state` table on the existing pinned staging project. It creates no new Supabase project, paid plan or hosted worker. It checks conservative Free-plan database headroom, strict TLS, schema ownership, RLS and absent anon/authenticated privileges. It refuses a different existing destination account store. Source encrypted state and private canonical environment backups are retained.

Stop the local app/worker before handoff. The helper locks the local account store, snapshots and verifies its audit chain, imports the identical encrypted bytes transactionally and verifies account fields after import. A durable-state fence blocks future local-file fallback, including after uncertain COMMIT/configuration errors. Rerunning can finish an identical interrupted import; it will not overwrite subsequently changed durable accounts.

The private canonical `.env.vercel.json` then supplies the shared staging control database URL, trusted CA and unchanged ADMIN_STATE_KEY to local and future production scopes. Future production deployment must use the canonical environment push workflow and its own HTTPS origin/project identity. Merely pushing Git source does not configure Vercel secrets. Never replace the key, initialize a separate hosted store or restore a stale local account file to bypass an error.

Account identity is retained; the browser must sign in again on a new production hostname because browser cookies belong to their original host. Existing local login sessions can continue after the handoff. If the first owner has not yet been enrolled, the same private bootstrap token claims the first owner directly in durable storage. Local bootstrap renewal still refuses when any administrator exists.

Live-to-staging application refreshes operate on public/Auth/Storage scopes and preserve the independent control schema. Do not delete/recreate the entire staging Supabase project or add dependencies from this schema into public. Backup the encrypted row and keep the key separately. The existing Free database's normal quota/availability limits still apply; no paid fallback is enabled.

The local transfer runner checks a small revision value while idle and downloads the encrypted account/audit payload only when that revision changes. Heartbeats do not increment the revision. This avoids repeatedly consuming Free egress for unchanged audit history.
