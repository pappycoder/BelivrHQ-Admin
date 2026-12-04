# GitHub repository

Repository: https://github.com/pappycoder/BelivrHQ-Admin

The supplied repository's original history, MIT license and public visibility are preserved. Private environment files, control state, database backups and exports remain ignored and are checked before commit/push. Application runtime credentials stay in the private canonical environment file and Vercel. The existing deployment token is stored only as encrypted GitHub environment secrets for release jobs.

- Default branch: main. Development/acceptance branch: staging.
- Main/staging branch protections require a pull request, up-to-date **Required admin checks**, resolved conversations and no force pushes/deletion; administrators are included. As in the existing web repository, no additional external reviewer is mandatory, allowing the owner to review/merge manually.
- Automatic merging, squash merging, rebase merging and automatic branch deletion are disabled. Merge commits preserve the long-lived staging branch and checked promotion history.
- GitHub Actions defaults to read-only workflow permissions. The staging-to-main PR job alone receives pull-request write permission. The combined Actions PR-creation/review setting is enabled; automation never approves or merges.
- `ADMIN_RELEASE_ENABLED=true` enables checked deployment. Successful staging preparation, promotion and smoke checks create/reuse a main PR; merging remains manual. Setting the variable to false disables deployment and changes the generated PR to CI-only acceptance.
- GitHub staging and production environments permit their matching staging/main branches. Both environments have this Admin project’s own IDs and the existing deployment token configured. Direct Vercel Git deployments are disabled so CI controls promotion.
- Dependency alerts/security update PRs, secret scanning, secret push protection and private vulnerability reporting are enabled using the public repository's available features. Dependabot checks npm weekly. ESLint and TypeScript major updates require manual compatibility review: the current React/import/accessibility plugins support ESLint through v9, and typescript-eslint rejects TS 7. Compatible and security updates continue to be checked. CODEOWNERS identifies the repository owner; SECURITY.md and the PR template describe reporting/review expectations.

After a green staging run, review the generated main PR and merge manually. This setup does not merge application changes into main or create paid infrastructure.
