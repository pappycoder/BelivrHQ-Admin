import fs from "node:fs";
import { randomBytes } from "node:crypto";
import path from "node:path";
import {
  APPLICATION_ORIGINS,
  databaseIdentity,
  PROJECTS,
  type AdminConfig,
  type Environment,
} from "./config";
import { AdminError, ensure } from "./errors";
import type {
  ApplicationProvisioner,
  ApplicationRegistration,
  ProvisionedApplicationUser,
  ApprovalMailer,
} from "./application-superusers";
import { APPROVAL_EMAIL } from "./application-superusers";
export function provisioningReady(config: AdminConfig, target: Environment) {
  try {
    databaseIdentity(config.databases[target].url, target);
    return (
      !config.cloud &&
      fs.existsSync(path.join(config.backendRoot, "scripts/ops/backend.cjs")) &&
      !!config.application.serviceKeys[target] &&
      !!config.application.mailKey &&
      !!config.application.mailFrom
    );
  } catch {
    return false;
  }
}
export function approvalMailer(
  config: AdminConfig,
  transport: typeof fetch = fetch,
): ApprovalMailer {
  return async (input) => {
    ensure(
      provisioningReady(config, input.environment),
      "Configure the local provisioning adapter and existing email delivery credentials before requesting a code.",
      503,
    );
    const from = config.application.mailFrom;
    ensure(
      !/[\r\n]/.test(from) && from.includes("@"),
      "Configure the approved email sender.",
      503,
    );
    const response = await transport("https://api.resend.com/emails", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: `Bearer ${config.application.mailKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `belivrhq-application-superuser/${input.id}`,
      },
      body: JSON.stringify({
        from,
        to: [APPROVAL_EMAIL],
        subject: `BelivrHQ ${input.environment.toUpperCase()} superuser approval`,
        text: [
          "A dashboard owner requested an application superuser registration.",
          `Environment: ${input.environment.toUpperCase()}`,
          `Supabase project: ${PROJECTS[input.environment]}`,
          `Applicant: ${input.registration.firstName} ${input.registration.lastName}`,
          `Applicant email: ${input.registration.email}`,
          `Church: ${input.registration.churchMode === "existing" ? input.registration.churchId : input.registration.churchName}`,
          `Approval request: ${input.id}`,
          `Approval code: ${input.code}`,
          `Expires: ${new Date(input.expiresAt).toISOString()}`,
          "Only give this code to the authorized registering user after verifying the applicant and environment. The code works once for these exact details and the requesting owner's session. No application account has been created yet. If this was unexpected, do not share the code.",
        ].join("\n"),
      }),
    });
    let accepted = false;
    try {
      const result = await response.json();
      accepted =
        response.ok && typeof result.id === "string" && result.id.length > 0;
    } catch {}
    ensure(
      accepted,
      "Email delivery was not accepted. No account was created.",
      503,
    );
  };
}
// The existing backend remains the single implementation of profile/church/Auth provisioning.
// This local adapter is intentionally unavailable on Vercel until that backend is packaged/reviewed there.
export function applicationProvisioner(
  config: AdminConfig,
  transport: typeof fetch = fetch,
): ApplicationProvisioner {
  return async (registration: ApplicationRegistration, target: Environment) => {
    let authAttempted = false;
    let authRefused = false;
    let newUserId = "";
    let db: { $disconnect: () => Promise<void> } | undefined;
    try {
      ensure(
        provisioningReady(config, target),
        "Local provisioning is not configured.",
        503,
      );
      const connection = config.databases[target],
        url = databaseIdentity(connection.url, target);
      const requireBackend = process
        .getBuiltinModule("module")
        .createRequire(
          path.join(fs.realpathSync(config.backendRoot), "package.json"),
        );
      const engine = requireBackend("./scripts/ops/backend.cjs") as {
        provisionAdmin: (
          db: unknown,
          auth: unknown,
          input: unknown,
        ) => Promise<Omit<ProvisionedApplicationUser, "invitationSent">>;
      };
      const { PrismaClient } = requireBackend("@prisma/client") as {
        PrismaClient: new (options: unknown) => {
          $disconnect: () => Promise<void>;
        };
      };
      const { PrismaPg } = requireBackend("@prisma/adapter-pg") as {
        PrismaPg: new (options: unknown) => unknown;
      };
      const { createClient } = requireBackend("@supabase/supabase-js") as {
        createClient: (
          url: string,
          key: string,
          options: unknown,
        ) => {
          auth: {
            admin: Record<string, unknown> & {
              createUser: (input: unknown) => Promise<unknown>;
            };
          };
        };
      };
      const adapter = new PrismaPg({
        host: url.hostname,
        port: 5432,
        database: "postgres",
        user: decodeURIComponent(url.username),
        password: decodeURIComponent(url.password),
        ssl: {
          rejectUnauthorized: true,
          ...(connection.ca
            ? { ca: fs.readFileSync(path.resolve(config.root, connection.ca)) }
            : {}),
        },
        max: 1,
        connectionTimeoutMillis: 10000,
        statement_timeout: 15000,
        options:
          "-c lock_timeout=2000 -c idle_in_transaction_session_timeout=20000",
      });
      db = new PrismaClient({ adapter, log: [], errorFormat: "minimal" });
      const original = createClient(
        `https://${PROJECTS[target]}.supabase.co`,
        config.application.serviceKeys[target],
        { auth: { persistSession: false, autoRefreshToken: false } },
      ).auth.admin;
      const auth = {
        createUser: async (input: unknown) => {
          authAttempted = true;
          const response = (await original.createUser(input)) as {
            error?: { status?: number };
            data?: { user?: unknown };
          };
          authRefused =
            !!response.error &&
            [400, 401, 403, 409, 422, 429].includes(
              response.error.status || 0,
            ) &&
            !response.data?.user;
          const created = (response.data?.user as { id?: string } | undefined)
            ?.id;
          if (!response.error && created) newUserId = created;
          return response;
        },
        deleteUser: (id: string) =>
          (original.deleteUser as (id: string) => Promise<unknown>).call(
            original,
            id,
          ),
      };
      const result = await engine.provisionAdmin(db, auth, {
        ...registration,
        password: randomBytes(48).toString("base64url") + "Aa1!",
        role: "super_admin",
        authMode: "new",
        authId: "",
        churchId: registration.churchId || "",
        churchName: registration.churchName || "",
      });
      // The applicant receives a standard one-use Supabase recovery capability.
      // The initial random credential is never exposed, stored here or emailed.
      let invitationSent = false;
      try {
        ensure(newUserId, "New Auth identity could not be confirmed.");
        const generated = await (
          original.generateLink as (input: unknown) => Promise<{
            error?: unknown;
            data?: {
              user?: { id?: string; email?: string };
              properties?: { hashed_token?: string };
            };
          }>
        ).call(original, {
          type: "recovery",
          email: registration.email,
          options: {
            redirectTo: new URL("/reset-password", APPLICATION_ORIGINS[target])
              .href,
          },
        });
        const hash = generated.data?.properties?.hashed_token;
        ensure(
          !generated.error &&
            generated.data?.user?.id === newUserId &&
            generated.data?.user?.email?.toLowerCase() === registration.email &&
            typeof hash === "string" &&
            /^[A-Za-z0-9_-]{32,256}$/.test(hash),
          "The setup capability did not match the newly created account.",
        );
        await sendSetupInvitation(config, transport, {
          target,
          email: registration.email,
          firstName: registration.firstName,
          userId: newUserId,
          tokenHash: hash,
        });
        invitationSent = true;
      } catch {
        /* Account creation is verified; never blindly repeat it after a mail failure. */
      }
      return { ...result, invitationSent };
    } catch (error) {
      const compensated =
        error instanceof Error &&
        error.message ===
          "Database provisioning failed; the newly created auth account was removed. Existing accounts were untouched.";
      throw new AdminError(
        503,
        "Application provisioning stopped; provider details suppressed.",
        !authAttempted || authRefused || compensated
          ? "PROVISIONING_UNCHANGED"
          : "OUTCOME_REVIEW",
      );
    } finally {
      await db?.$disconnect().catch(() => {});
    }
  };
}

export async function sendSetupInvitation(
  config: AdminConfig,
  transport: typeof fetch,
  input: {
    target: Environment;
    email: string;
    firstName: string;
    userId: string;
    tokenHash: string;
  },
) {
  const link = new URL("/reset-password", APPLICATION_ORIGINS[input.target]);
  link.searchParams.set("setup", "invitation");
  link.hash = new URLSearchParams({ token_hash: input.tokenHash }).toString();
  const response = await transport("https://api.resend.com/emails", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    headers: {
      Authorization: `Bearer ${config.application.mailKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key": `belivrhq-superuser-invitation/${input.userId}`,
    },
    body: JSON.stringify({
      from: config.application.mailFrom,
      to: [input.email],
      subject: `Your BelivrHQ ${input.target.toUpperCase()} superadmin invitation`,
      text: [
        `Hello ${input.firstName},`,
        "Your application superadmin invitation has been approved.",
        `Environment: ${input.target.toUpperCase()}`,
        "Choose your own password using this expiring, single-use link:",
        link.href,
        "The administrator does not know your password. The link follows this project's configured Supabase recovery expiry. Open it only on a trusted device, then sign in and configure authenticator security.",
        "If the link expires or email delivery was delayed, use Forgot password on the same application's login page. Do not share this invitation.",
      ].join("\n"),
    }),
  });
  let accepted = false;
  try {
    const data = await response.json();
    accepted = response.ok && typeof data.id === "string";
  } catch {}
  ensure(accepted, "Invitation delivery was not confirmed.", 503);
}
