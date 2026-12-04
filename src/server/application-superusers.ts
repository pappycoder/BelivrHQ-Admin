import { randomInt, randomUUID } from "node:crypto";
import { z } from "zod";
import { ControlStore, addAudit } from "./store";
import { canonical, mac, same } from "./crypto";
import { ensure, AdminError } from "./errors";
import type { Actor, State } from "./types";
export const APPROVAL_EMAIL = "belivrhq@gmail.com";
export const applicationRegistration = z
  .object({
    email: z
      .string()
      .trim()
      .email()
      .max(254)
      .transform((v) => v.toLowerCase()),
    firstName: z.string().trim().min(1).max(80),
    lastName: z.string().trim().min(1).max(80),
    phone: z.string().trim().max(40).default(""),
    churchMode: z.enum(["existing", "new"]),
    churchId: z.string().uuid().optional(),
    churchName: z.string().trim().max(160).optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.churchMode === "existing" && !v.churchId)
      ctx.addIssue({
        code: "custom",
        message: "Choose an existing church UUID.",
        path: ["churchId"],
      });
    if (v.churchMode === "new" && !v.churchName)
      ctx.addIssue({
        code: "custom",
        message: "Enter the new church name.",
        path: ["churchName"],
      });
  });
export type ApplicationRegistration = z.infer<typeof applicationRegistration>;
export const completeRegistration = z
  .object({
    approvalId: z.string().uuid(),
    code: z.string().regex(/^\d{10}$/),
    registration: applicationRegistration,
  })
  .strict();
export interface ProvisionedApplicationUser {
  profileId: string;
  churchId: string;
  branchId: string;
  role: "super_admin";
  invitationSent: boolean;
}
export type ApprovalMailer = (input: {
  id: string;
  code: string;
  registration: ApplicationRegistration;
  environment: "staging" | "live";
  expiresAt: number;
}) => Promise<void>;
export type ApplicationProvisioner = (
  registration: ApplicationRegistration,
  environment: "staging" | "live",
) => Promise<ProvisionedApplicationUser>;
export function applicationWriteBlocked(state: State) {
  return (state.superuserApprovals || []).some(
    (a) => a.status === "provisioning" || a.status === "review",
  );
}
function owner(state: State, actor: Actor) {
  const account = state.accounts.find(
    (a) => a.id === actor.account.id && !a.disabled && a.role === "owner",
  );
  const session = state.sessions.find(
    (s) =>
      s.id === actor.session.id &&
      s.accountId === account?.id &&
      s.environment === actor.session.environment &&
      s.expiresAt > Date.now() &&
      s.absoluteExpiresAt > Date.now(),
  );
  ensure(
    account && session && account.environments.includes(session.environment),
    "An active owner session for the selected environment is required.",
    403,
  );
  ensure(
    session.mfaAt > Date.now() - 5 * 60000,
    "Verify your current MFA code before this action.",
    403,
  );
  return { account, session };
}
export class ApplicationSuperusers {
  constructor(
    readonly store: ControlStore,
    readonly mail: ApprovalMailer,
    readonly provision: ApplicationProvisioner,
  ) {}
  private digest(registration: ApplicationRegistration) {
    return mac(
      this.store.config.key,
      "application-registration:" + canonical(registration),
    );
  }
  async request(actor: Actor, raw: unknown) {
    const registration = applicationRegistration.parse(raw),
      id = randomUUID(),
      code = String(randomInt(0, 10000000000)).padStart(10, "0"),
      now = Date.now(),
      expiresAt = now + 10 * 60000;
    await this.store.mutate((state) => {
      const current = owner(state, actor);
      ensure(
        this.store.config.allowedTargets.includes(current.session.environment),
        "This environment is disabled.",
        403,
      );
      const entries = (state.superuserApprovals ||= []);
      ensure(
        !applicationWriteBlocked(state),
        "Application provisioning needs review before another registration.",
        409,
      );
      const recent = entries.filter((a) => a.createdAt > now - 86400000);
      ensure(
        recent.length < 12 &&
          recent.filter((a) => a.createdAt > now - 3600000).length < 6 &&
          recent.filter(
            (a) =>
              a.actor === current.account.id && a.createdAt > now - 3600000,
          ).length < 3,
        "Approval email request limit reached. Try again later.",
        429,
      );
      ensure(
        !recent.some(
          (a) => a.actor === current.account.id && a.createdAt > now - 60000,
        ),
        "Wait one minute before requesting another approval code.",
        429,
      );
      for (const entry of entries)
        if (
          entry.actor === current.account.id &&
          entry.environment === current.session.environment &&
          ["sending", "ready"].includes(entry.status)
        )
          entry.status = "cancelled";
      state.superuserApprovals = entries.filter(
        (a) => a.createdAt > now - 30 * 86400000,
      );
      state.superuserApprovals.push({
        id,
        actor: current.account.id,
        sessionId: current.session.id,
        environment: current.session.environment,
        digest: this.digest(registration),
        codeHash: mac(this.store.config.key, `application-code:${id}:${code}`),
        expiresAt,
        createdAt: now,
        attempts: 0,
        status: "sending",
      });
      addAudit(state, this.store.config.key, {
        actor: current.account.id,
        environment: current.session.environment,
        action: "application-superuser.code-request",
        resource: id,
        outcome: "intent",
      });
    });
    try {
      await this.mail({
        id,
        code,
        registration,
        environment: actor.session.environment,
        expiresAt,
      });
      await this.store.mutate((state) => {
        const entry = state.superuserApprovals!.find((a) => a.id === id)!;
        ensure(
          entry.status === "sending" && entry.expiresAt > Date.now(),
          "The approval request expired or was cancelled; request another code.",
          409,
        );
        owner(state, actor);
        entry.status = "ready";
        addAudit(state, this.store.config.key, {
          actor: actor.account.id,
          environment: entry.environment,
          action: "application-superuser.code-sent",
          resource: id,
          outcome: "accepted",
        });
      });
    } catch {
      await this.store
        .mutate((state) => {
          const entry = state.superuserApprovals?.find((a) => a.id === id);
          if (entry && entry.status === "sending") entry.status = "failed";
          addAudit(state, this.store.config.key, {
            actor: actor.account.id,
            environment: actor.session.environment,
            action: "application-superuser.code-send",
            resource: id,
            outcome: "failed",
          });
        })
        .catch(() => {});
      throw new AdminError(
        503,
        "The approval email could not be confirmed. No application account was created. Check email configuration and contact the administrator before requesting another code.",
      );
    }
    return {
      approvalId: id,
      expiresAt,
      approvalEmail: APPROVAL_EMAIL,
      message: `A registration approval code has been sent to the administrator email (${APPROVAL_EMAIL}). Contact the administrator for the code to complete registration. No application account has been created yet.`,
    };
  }
  async complete(actor: Actor, raw: unknown) {
    const input = completeRegistration.parse(raw);
    const claim = await this.store.mutate((state) => {
      const current = owner(state, actor),
        entry = state.superuserApprovals?.find(
          (a) => a.id === input.approvalId,
        );
      ensure(
        this.store.config.allowedTargets.includes(current.session.environment),
        "This environment is disabled.",
        403,
      );
      ensure(
        !state.jobs.some((j) =>
          ["queued", "running", "review"].includes(j.status),
        ) && !applicationWriteBlocked(state),
        "A transfer or provisioning operation is active or needs review.",
        409,
      );
      ensure(
        entry &&
          entry.status === "ready" &&
          entry.expiresAt > Date.now() &&
          entry.attempts < 5 &&
          entry.actor === current.account.id &&
          entry.sessionId === current.session.id &&
          entry.environment === current.session.environment &&
          same(entry.digest, this.digest(input.registration)),
        "Approval is expired, used or does not match these registration details and session. Request a new code.",
        409,
      );
      if (
        !same(
          entry.codeHash,
          mac(
            this.store.config.key,
            `application-code:${entry.id}:${input.code}`,
          ),
        )
      ) {
        entry.attempts++;
        if (entry.attempts >= 5) entry.status = "locked";
        addAudit(state, this.store.config.key, {
          actor: current.account.id,
          environment: entry.environment,
          action: "application-superuser.code-rejected",
          resource: entry.id,
          outcome: "denied",
        });
        return { valid: false };
      }
      if (current.session.environment === "live")
        ensure(
          current.session.liveUntil > Date.now(),
          "Live writes are locked. Unlock live edits and review again.",
          403,
        );
      entry.status = "provisioning";
      entry.codeHash = "";
      addAudit(state, this.store.config.key, {
        actor: current.account.id,
        environment: entry.environment,
        action: "application-superuser.provision",
        resource: entry.id,
        outcome: "intent",
      });
      return { valid: true };
    });
    ensure(
      claim.valid,
      "The approval code is incorrect. After five incorrect attempts a new approval is required.",
      400,
    );
    let result: ProvisionedApplicationUser;
    try {
      result = await this.provision(
        input.registration,
        actor.session.environment,
      );
    } catch (error) {
      const safeFailure =
        error instanceof AdminError && error.code === "PROVISIONING_UNCHANGED";
      await this.store
        .mutate((state) => {
          const entry = state.superuserApprovals!.find(
            (a) => a.id === input.approvalId,
          )!;
          entry.status = safeFailure ? "failed" : "review";
          addAudit(state, this.store.config.key, {
            actor: actor.account.id,
            environment: entry.environment,
            action: "application-superuser.provision",
            resource: entry.id,
            outcome: entry.status,
          });
        })
        .catch(() => {});
      throw new AdminError(
        503,
        safeFailure
          ? "Provisioning was refused before account creation or the newly created login was removed. Check the existing account/church and reference-role configuration before requesting a new code."
          : "The provisioning outcome needs review. Do not retry. Have the administrator inspect the selected environment's Auth users and application profile before continuing.",
        safeFailure ? "PROVISIONING_UNCHANGED" : "OUTCOME_REVIEW",
      );
    }
    try {
      await this.store.mutate((state) => {
        const entry = state.superuserApprovals!.find(
          (a) => a.id === input.approvalId,
        )!;
        entry.status = "succeeded";
        addAudit(state, this.store.config.key, {
          actor: actor.account.id,
          environment: entry.environment,
          action: "application-superuser.invitation",
          resource: result.profileId,
          outcome: result.invitationSent ? "accepted" : "delivery-review",
        });
        addAudit(state, this.store.config.key, {
          actor: actor.account.id,
          environment: entry.environment,
          action: "application-superuser.provision",
          resource: result.profileId,
          outcome: "success",
          detail: "approval=" + entry.id,
        });
      });
    } catch {
      throw new AdminError(
        503,
        "Account creation completed but final audit persistence needs review. Do not register this user again.",
        "OUTCOME_REVIEW",
      );
    }
    return {
      ...result,
      environment: actor.session.environment,
      message: result.invitationSent
        ? "A password setup invitation was sent to the applicant’s own email. They must open it, choose their password, then sign in and configure authenticator security."
        : "The application account was created, but invitation delivery could not be confirmed. Do not register it again. The applicant can use Forgot password on the selected application’s login page once email delivery is available.",
    };
  }
}
