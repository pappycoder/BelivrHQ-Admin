# Environment workflow and future deployment

Current operation is local only. The user-provided GitHub repository is connected. No new hosted services, paid plan or cloud schema were created. `.env.vercel.json` uses the sibling convention: `shared`, `preview` and `production`; scope values override shared. The file is ignored and mode 0600. `ADMIN_CONFIG_SCOPE=production` explicitly selects the production scope locally. Database credentials and encryption keys never use `NEXT_PUBLIC_`.

`npm run env:vercel:plan` lists names/types/scopes without values. Pull/push commands exist for preview, production and both. Push and pull refuse missing/unreviewed own Admin project IDs or links to existing/legacy applications. Local-only worker paths are excluded from Vercel push. Pull preserves existing private values when Vercel reports sensitive/redacted placeholders; it cannot recover saved Sensitive values. Protect the private `.ops/env-backups` directory too.

Install the local private-file Git guard with `npm run env:git:install`. CI runs `env:git:check`; do not force-add ignored private files. The public CA certificate is intentionally tracked, while database URLs and keys remain private.

## Future hosted setup

Do this only as a separately reviewed deployment. No paid service is required by the code, but account quotas/eligibility still need checking before deploying.

1. Create the intended separate GitHub repository and Admin Vercel project under the existing eligible account. Populate only this project's own IDs/domains in `config/releases.json`; do not reuse web/backend identities. Configure main/staging branches, required checks and manual main review. Disable direct Git deployments so release gates control promotion.
2. Use the verified account handoff in [ACCOUNT-CONTINUITY.md](ACCOUNT-CONTINUITY.md), which imports the identical encrypted local account state into the **existing staging** project’s private `belivrhq_admin` schema. Preserve that row and the same ADMIN_STATE_KEY. Do not initialize a second production identity store. There is no automatic migration/import at application startup or in CI.
3. Set `ADMIN_CONTROL_DATABASE_URL` to pinned staging, the trusted CA path, matching key and HTTPS `ADMIN_ORIGIN` in each runtime. Never use Vercel filesystem state. Preview should allow staging only; production can allow both. Use separate administrator grants to restrict access as well. Configure preview deployment access/protection consistently with authenticated smoke checks.
4. Configure the local worker with that same durable control-state database/key, existing backend checkout and verified PostgreSQL 17 tools. Keep credentials off browser clients and keep the local runner private. Test with synthetic/local jobs before authorizing a real refresh.
5. Use the canonical environment plan/push scripts. Configure GitHub environment secrets `VERCEL_TOKEN` and variables `VERCEL_PROJECT_ID`/`VERCEL_ORG_ID`, plus the release configuration. Only then set repository variable `ADMIN_RELEASE_ENABLED=true`.
6. Enable GitHub Actions PR creation at repository/organization levels if policy permits. Check staging CI, candidate readiness, acceptance/smoke and promotion. With deployment enabled, successful staging creates/reuses a staging-to-main PR; merging stays manual. While local-only (`ADMIN_RELEASE_ENABLED=false`), successful required CI checks create/reuse that PR without claiming hosted staging acceptance. Verify the initial release and guarded deployment rollback before relying on it.

The workflow includes lint/typecheck, production build, dependency audit, environment/release policy tests, synthetic browser tests and real disposable PostgreSQL tests. Prepare/promote jobs verify the checked branch head, project/team/environment identities, staging evidence and application readiness. Public readiness exposes no secrets and fails closed unless durable state works. Post-promotion smoke checks run before release acceptance; failed smoke can trigger guarded deployment-only rollback. Empty own deployment IDs/domains keep releases disabled now.

Local production testing: `npm run build`, then `npm start`. Loopback remains the default; changing origin is not a way to expose this local filesystem configuration publicly. Future scale, multi-instance control storage, retention and additional provider analytics need their own review.
