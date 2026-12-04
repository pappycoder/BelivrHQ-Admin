# Create application superuser

This is separate from dashboard administrator invitations. It provisions a Supabase Auth login and BelivrHQ `super_admin` application profile in **one** selected environment. It never copies the account to the other environment, adopts an existing login or promotes an existing profile.

## Use the screen

1. Sign in as a dashboard owner with permission for the desired database. Open **Application superusers**.
2. Select **Registration database** (Staging or Live). Switching requires confirmation and discards any previous form/approval. For live completion, use the environment banner's five-minute live unlock when prompted.
3. Enter the applicant's name, application login email and optional phone. The owner never enters or receives the applicant's password. Choose an existing church UUID or a new church name. A new church receives the existing unpaid Essentials/monthly subscription record; this does not grant paid access.
4. Choose **Review and send approval code**. Complete fresh MFA if prompted and type the exact confirmation phrase. No applicant password is collected.
5. The screen states that a code was sent to **belivrhq@gmail.com** and tells the registering user to contact the administrator for it. The administrator verifies the applicant, church and database in the email before sharing the code. No applicant password is emailed.
6. Enter the ten-digit code within ten minutes. Choose **Review and complete registration**, complete fresh MFA if needed and type the displayed phrase. Only after valid code verification is the provisioning routine called.
7. On success, the applicant receives a password setup invitation at their own email. They open the expiring one-use link, choose their password, then sign in to the selected BelivrHQ application and configure its authenticator security. Dashboard MFA and application MFA are separate.

There is no public signup endpoint for superusers. The form is owner-operated; its applicant can enter details while the owner manages the authorized session. This mailbox approval is an administrator decision, not proof that the applicant controls their login email.

## No application data before approval

Before approval there is no Supabase Auth user, application profile, church or subscription creation. Form fields stay in browser memory and transient server request memory; they are not placed in pending-registration database rows, local storage or logs. The encrypted dashboard control store holds only HMAC-bound payload/code digests, actor/session/environment identifiers, expiry, attempt counts, status and audit events. It necessarily records that an approval was requested, without applicant fields. The email provider processes the explicitly requested approval message containing the applicant name/email, church, environment and code.

The code is never returned by an API, included in audit entries or persisted in plaintext. It is single-use and bound to exact form details, the requesting owner session and database. Five incorrect codes lock a request. Requests are limited to one per minute per owner, three per hour per owner, six per hour globally and twelve per day globally. Another request invalidates the owner's older unused request for that environment. Email failure/timeout does not create an account and makes that approval unusable. Provider acceptance does not guarantee inbox delivery; check spam/provider delivery logs if the administrator cannot find it.

## Configuration

On this workstation, existing backend credentials were copied privately into Admin `.env.vercel.json`; no real email or account creation was performed during implementation. `npm run admin:sync:provisioning` fills these from the existing pinned backend canonical environment file, preserving a private backup and refusing conflicting values:

- `LIVE_SUPABASE_SERVICE_ROLE_KEY`, `STAGING_SUPABASE_SERVICE_ROLE_KEY`
- `RESEND_API_KEY`, `RESEND_FROM`

Existing Admin pinned database URLs/CA certificates and trusted `BACKEND_COPY_ROOT` are also required. Credentials remain server-side and ignored by Git. No new email account, provider plan or paid service is created. The bounded sends use the existing provider's quota. Local synthetic tests never contact Resend or Supabase.

The adapter uses the reviewed backend provisioning routine bundled in `vendor/application-provisioning.cjs`, with a strictly pinned TLS Prisma connection and matching Supabase Auth origin. The generated client, backend-owned schema and SDK ship with Admin for local/hosted parity; provenance is recorded in `config/provisioning-source.json`. Admin does not run application migrations. The separate database-transfer worker still uses the local backend checkout.

## Recovery

No automatic retry follows account provisioning. A verified pre-creation refusal or verified compensation is marked failed; request a fresh code only after checking the reported cause. An uncertain outcome is marked **review** and blocks further writes/transfers. Preserve control state/audit, inspect the selected project's Auth users and application profiles, and reconcile privately before resolving that state. A stale `provisioning` status after a crash is also treated as blocked. Do not delete status entries to bypass recovery. A final audit persistence failure may mean the account already exists; never blindly register it again.

Application provisioning preserves existing console safeguards: seeded role/permissions, duplicate-profile refusal, active church lookup, serializable profile/church/branch/subscription transaction and compensating deletion of a newly created Auth user on a verified profile transaction failure.

## Invitation transport

After the approval code is verified, the shared provisioning engine creates a new account using a high-entropy server-generated credential that is never disclosed, persisted by Admin or emailed. A standard Supabase recovery capability is generated only for that exact newly created Auth UUID; a mismatched returned identity is refused. The custom invitation goes only to the approved applicant email through the existing Resend configuration. The owner receives neither a password nor the setup token.

The companion web password page accepts the capability from the URL fragment, removes it from browser history and sends it to the existing backend password-reset endpoint only on form submission. Supabase controls expiry and one-use verification; existing backend session/MFA revocation behavior is reused. No account lookup by username grants password setup. Both the Admin and companion web changes must be promoted before relying on the new invitation links in production.

If account creation succeeds but invitation generation/delivery fails, the account remains created, the approval remains consumed, and the audit/UI state explicitly reports delivery review. Do not register again. The applicant can use the selected application login page’s existing Forgot password flow to prove email ownership and complete setup once delivery is available.
