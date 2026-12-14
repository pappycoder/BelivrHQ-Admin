import {
  deletionTarget,
  deletionRecordsInput,
  deletionStartInput,
  deletionStepInput,
  deletionStatusInput,
} from "./account-deletion";
import { accountUsageInput, accountHistoryInput } from "./account-monitor";
import {
  ApplicationSuperusers,
  applicationRegistration,
  completeRegistration,
  applicationWriteBlocked,
} from "./application-superusers";
import {
  approvalMailer,
  applicationProvisioner,
} from "./application-provisioner";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { ensure, AdminError } from "./errors";
import {
  canonical,
  mac,
  encrypt,
  hash,
  passwordHash,
  passwordValid,
  same,
} from "./crypto";
import { ControlStore, addAudit } from "./store";
import { AuthService, publicAccount } from "./auth";
import { DatabaseService, readSchema } from "./database";
import { BackupService } from "./backups";
import { PROJECTS } from "./config";
import type { Actor, State } from "./types";
export const actionSchema = z.enum([
  "read",
  "overview-refresh",
  "backup-create",
  "backup-download",
  "acquisition-read",
  "account-usage-read",
  "account-history-read",
  "deletion-preview",
  "deletion-records",
  "deletion-start",
  "deletion-step",
  "deletion-status",
  "create",
  "update",
  "delete",
  "export",
  "invite",
  "account-update",
  "account-disable",
  "unlock-live",
  "switch",
  "transfer",
  "job-cancel",
  "invite-revoke",
  "sessions-revoke",
  "control-backup",
  "application-superuser-request",
  "application-superuser-complete",
]);
export type Action = z.infer<typeof actionSchema>;
const row = z
  .object({
    key: z.record(z.string(), z.unknown()),
    version: z.string().regex(/^\d+$/),
  })
  .strict();
const mutations = z
  .object({
    table: z.string().min(1).max(200),
    values: z.record(z.string(), z.unknown()).optional(),
    rows: z.array(row).max(100).optional(),
  })
  .strict();
const accountUpdate = z
  .object({
    id: z.string().uuid(),
    name: z.string().trim().min(2).max(100).optional(),
    email: z
      .string()
      .email()
      .max(254)
      .transform((v) => v.toLowerCase())
      .optional(),
    password: z.string().min(16).max(128).optional(),
    currentPassword: z.string().max(128).optional(),
    role: z.enum(["owner", "operator", "viewer"]).optional(),
    environments: z
      .array(z.enum(["staging", "live"]))
      .min(1)
      .max(2)
      .optional(),
  })
  .strict();
const transfer = z
  .object({
    maintenance: z.literal("STAGING_WRITERS_AND_OUTBOUND_STOPPED"),
    backupAcknowledged: z.literal(true),
    freePlansConfirmed: z.literal(true),
    source: z.literal("live"),
  })
  .strict();
export function normalizeAction(action: Action, payload: unknown): unknown {
  if (action === "deletion-preview") return deletionTarget.parse(payload);
  if (action === "deletion-records") return deletionRecordsInput.parse(payload);
  if (action === "deletion-start") return deletionStartInput.parse(payload);
  if (action === "deletion-step") return deletionStepInput.parse(payload);
  if (action === "deletion-status") return deletionStatusInput.parse(payload);
  if (action === "application-superuser-request")
    return applicationRegistration.parse(payload);
  if (action === "application-superuser-complete")
    return completeRegistration.parse(payload);
  if (action === "account-usage-read") return accountUsageInput.parse(payload);
  if (action === "account-history-read")
    return accountHistoryInput.parse(payload);
  if (action === "acquisition-read")
    return z
      .object({
        start: z.iso.date(),
        end: z.iso.date(),
      })
      .strict()
      .refine(
        (v) =>
          v.start <= v.end &&
          Date.parse(v.end) - Date.parse(v.start) <= 366 * 86400000,
        "Choose a date range of at most 366 days.",
      )
      .parse(payload);
  if (action === "backup-create")
    return z
      .object({
        freePlansConfirmed: z.literal(true),
        keyStoredSeparately: z.literal(true),
      })
      .strict()
      .parse(payload);
  if (action === "backup-download")
    return z.object({ id: z.string().uuid() }).strict().parse(payload);
  if (action === "read") return readSchema.parse(payload);
  if (["create", "update", "delete"].includes(action))
    return mutations.parse(payload);
  if (action === "export")
    return z
      .object({
        kind: z.enum([
          "records",
          "overview",
          "analytics",
          "audit",
          "jobs",
          "administrators",
          "invitations",
        ]),
        format: z.enum(["pdf", "xlsx"]),
        view: z
          .object({
            filters: z.record(z.string(), z.string().max(500)).optional(),
            sort: z.string().max(100).optional(),
            direction: z.enum(["asc", "desc"]).optional(),
            selectedIds: z.array(z.string().uuid()).max(1000).optional(),
          })
          .strict()
          .optional(),
        query: readSchema.optional(),
        table: z.string().max(200).optional(),
      })
      .strict()
      .parse(payload);
  if (action === "invite")
    return z
      .object({
        email: z.string().email().max(254),
        role: z.enum(["owner", "operator", "viewer"]),
        environments: z
          .array(z.enum(["staging", "live"]))
          .min(1)
          .max(2),
      })
      .strict()
      .parse(payload);
  if (action === "account-update") return accountUpdate.parse(payload);
  if (action === "account-disable")
    return z
      .object({ id: z.string().uuid(), disabled: z.boolean() })
      .strict()
      .parse(payload);
  if (action === "switch")
    return z
      .object({ environment: z.enum(["staging", "live"]) })
      .strict()
      .parse(payload);
  if (action === "transfer") return transfer.parse(payload);
  if (action === "invite-revoke" || action === "sessions-revoke")
    return z.object({ id: z.string().uuid() }).strict().parse(payload);
  if (action === "job-cancel")
    return z.object({ id: z.string().uuid() }).strict().parse(payload);
  return z.object({}).strict().parse(payload);
}
export function assertActive(state: State, actor: Actor) {
  const account = state.accounts.find(
      (a) => a.id === actor.account.id && !a.disabled,
    ),
    session = state.sessions.find(
      (s) =>
        s.id === actor.session.id &&
        s.accountId === actor.account.id &&
        s.expiresAt > Date.now() &&
        s.absoluteExpiresAt > Date.now(),
    );
  ensure(
    account && session && account.environments.includes(session.environment),
    "Dashboard access changed. Sign in again.",
    401,
  );
  ensure(
    session.environment === actor.session.environment,
    "The selected environment changed. Reload and review.",
    409,
  );
  return { account, session };
}
export class ActionService {
  constructor(
    readonly store: ControlStore,
    readonly auth: AuthService,
    readonly db: DatabaseService,
    readonly applicationUsers = new ApplicationSuperusers(
      store,
      approvalMailer(store.config),
      applicationProvisioner(store.config),
    ),
  ) {}
  private policy(actor: Actor, action: Action) {
    if (
      ![
        "read",
        "acquisition-read",
        "account-usage-read",
        "account-history-read",
        "overview-refresh",
        "export",
        "switch",
        "account-update",
        "sessions-revoke",
      ].includes(action)
    )
      ensure(
        actor.account.role !== "viewer",
        "This administrator has read-only access.",
        403,
      );
    if (
      [
        "deletion-preview",
        "deletion-records",
        "deletion-start",
        "deletion-step",
        "deletion-status",
        "invite",
        "account-disable",
        "transfer",
        "unlock-live",
        "job-cancel",
        "invite-revoke",
        "control-backup",
        "backup-create",
        "backup-download",
        "application-superuser-request",
        "application-superuser-complete",
      ].includes(action)
    )
      this.auth.owner(actor);
    if (
      ![
        "read",
        "acquisition-read",
        "account-usage-read",
        "account-history-read",
        "overview-refresh",
        "export",
        "switch",
      ].includes(action)
    )
      this.auth.fresh(actor);
    if (
      [
        "create",
        "update",
        "delete",
        "application-superuser-complete",
        "deletion-start",
        "deletion-step",
      ].includes(action) &&
      actor.session.environment === "live"
    )
      ensure(
        actor.session.liveUntil > Date.now(),
        "Live writes are locked. An owner must explicitly unlock this session for five minutes.",
        403,
      );
    if (action === "transfer")
      ensure(
        actor.account.environments.includes("live") &&
          actor.account.environments.includes("staging"),
        "The transfer requires access to both environments.",
        403,
      );
  }
  async prepare(actor: Actor, action: Action, raw: unknown) {
    const payload = normalizeAction(action, raw) as Record<string, unknown>;
    this.policy(actor, action);
    const control =
      [
        "invite",
        "account-update",
        "account-disable",
        "job-cancel",
        "invite-revoke",
        "sessions-revoke",
        "control-backup",
      ].includes(action) ||
      (action === "export" &&
        ["audit", "jobs", "administrators", "invitations"].includes(
          String(payload.kind),
        ));
    const displayEnvironment =
      action === "transfer"
        ? "staging"
        : action === "unlock-live"
          ? "live"
          : control
            ? "control"
            : actor.session.environment;
    const resource = String(
      (action === "acquisition-read" ? "acquisition" : "") ||
        (action === "account-usage-read" ? "account-usage" : "") ||
        (action === "account-history-read" ? String(payload.churchId) : "") ||
        (action.startsWith("application-superuser-")
          ? "application-superuser"
          : "") ||
        payload.table ||
        (payload.query as Record<string, unknown> | undefined)?.table ||
        payload.id ||
        payload.email ||
        payload.kind ||
        (action === "switch"
          ? payload.environment
          : action === "transfer"
            ? "staging"
            : "dashboard"),
    );
    const phrase =
      action === "transfer"
        ? `COPY LIVE TO STAGING ${PROJECTS.staging}`
        : action === "unlock-live"
          ? `UNLOCK LIVE ${PROJECTS.live}`
          : action === "switch"
            ? `SWITCH DATABASE TO ${String(payload.environment).toUpperCase()}`
            : `${action.toUpperCase()} ${displayEnvironment.toUpperCase()} ${resource}${action === "invite" ? " [" + (payload.environments as string[]).join(",").toUpperCase() + "]" : ""}`;
    const id = randomUUID(),
      expiresAt = Date.now() + 5 * 60000;
    await this.store.mutate((state) => {
      const current = assertActive(state, actor);
      this.policy(current, action);
      state.challenges = state.challenges.filter(
        (c) => c.expiresAt > Date.now(),
      );
      state.challenges.push({
        id,
        accountId: actor.account.id,
        sessionId: actor.session.id,
        environment: actor.session.environment,
        action,
        resource,
        digest: action.startsWith("application-superuser-")
          ? mac(this.store.config.key, canonical(payload))
          : hash(canonical(payload)),
        auditEnvironment: displayEnvironment,
        phrase,
        expiresAt,
        used: false,
      });
    });
    return {
      id,
      phrase,
      expiresAt,
      environment: displayEnvironment,
      resource,
      action,
      warning: ["deletion-start", "deletion-step"].includes(action)
        ? "This permanently removes the reviewed account-owned records and files. Cleanup is resumable, but completed deletion steps cannot be undone. Missing Auth users are treated as already removed; shared records are retained when deleting a user."
        : action === "backup-create"
          ? "Creates a read-only encrypted database, Auth and file snapshot. Download the ZIP and keep its decryption key separately. Dashboard downloads support archives up to 8 MiB; larger archives remain in the private worker folder. No offsite upload is performed."
          : action === "transfer"
            ? "This replaces staging application records, logins and files. Live is read-only. Verified encrypted backups and maintenance are mandatory."
            : action === "delete"
              ? "This permanently deletes the selected business records; database foreign-key rules still apply."
              : actor.session.environment === "live"
                ? "You are operating on LIVE. Review the exact scope before confirming."
                : "Review the selected staging scope before confirming.",
    };
  }
  async execute(actor: Actor, input: unknown) {
    const dto = z
      .object({
        id: z.string().uuid(),
        phrase: z.string().max(500),
        action: actionSchema,
        payload: z.unknown(),
      })
      .strict()
      .parse(input);
    const payload = normalizeAction(dto.action, dto.payload) as Record<
      string,
      unknown
    >;
    const challenge = await this.store.mutate((state) => {
      const current = assertActive(state, actor);
      this.policy(current, dto.action);
      const c = state.challenges.find((c) => c.id === dto.id);
      ensure(
        c &&
          !c.used &&
          c.expiresAt > Date.now() &&
          c.accountId === current.account.id &&
          c.sessionId === current.session.id &&
          c.environment === current.session.environment &&
          c.action === dto.action &&
          same(
            c.digest,
            dto.action.startsWith("application-superuser-")
              ? mac(this.store.config.key, canonical(payload))
              : hash(canonical(payload)),
          ) &&
          same(c.phrase, dto.phrase),
        "Confirmation is expired, already used or does not match this action. Review a new confirmation.",
        409,
      );
      if (
        [
          "create",
          "update",
          "delete",
          "transfer",
          "application-superuser-complete",
          "deletion-start",
          "deletion-step",
        ].includes(dto.action)
      )
        ensure(
          !applicationWriteBlocked(state) &&
            !state.jobs.some((j) =>
              ["queued", "running", "review"].includes(j.status),
            ),
          "A transfer is active or needs recovery review. Resolve it before database writes.",
          409,
        );
      c.used = true;
      addAudit(state, this.store.config.key, {
        actor: current.account.id,
        environment: c.auditEnvironment || c.environment,
        action: dto.action,
        resource: c.resource,
        outcome: "intent",
        detail: "confirmation=" + c.id,
      });
      return { ...c };
    });
    let completed = false;
    try {
      const result = await this.run(actor, dto.action, payload);
      completed = true;
      await this.store.mutate((state) =>
        addAudit(state, this.store.config.key, {
          actor: actor.account.id,
          environment: challenge.auditEnvironment || challenge.environment,
          action: dto.action,
          resource: challenge.resource,
          outcome: "success",
          detail: "confirmation=" + challenge.id,
        }),
      );
      return { environment: challenge.environment, result };
    } catch (error) {
      await this.store
        .mutate((state) =>
          addAudit(state, this.store.config.key, {
            actor: actor.account.id,
            environment: challenge.auditEnvironment || challenge.environment,
            action: dto.action,
            resource: challenge.resource,
            outcome:
              (error instanceof AdminError &&
                error.code === "OUTCOME_REVIEW") ||
              [
                "create",
                "update",
                "delete",
                "deletion-start",
                "deletion-step",
              ].includes(dto.action)
                ? "review"
                : "failed",
            detail: "No automatic retry; confirmation=" + challenge.id,
          }),
        )
        .catch(() => {});
      if (
        completed &&
        ![
          "read",
          "acquisition-read",
          "account-usage-read",
          "account-history-read",
          "deletion-preview",
          "deletion-records",
          "deletion-status",
          "export",
        ].includes(dto.action)
      )
        throw new AdminError(
          503,
          "The action completed but its final audit outcome could not be verified. Review the affected records and audit trail before retrying.",
          "OUTCOME_REVIEW",
        );
      throw error;
    }
  }
  private async run(
    actor: Actor,
    action: Action,
    payload: Record<string, unknown>,
  ): Promise<unknown> {
    const target = actor.session.environment;
    if (action === "application-superuser-request")
      return this.applicationUsers.request(actor, payload);
    if (action === "application-superuser-complete")
      return this.applicationUsers.complete(actor, payload);
    if (action === "deletion-preview")
      return this.db.deletionPreview(target, payload);
    if (action === "deletion-records")
      return this.db.deletionRecords(target, payload);
    if (action === "deletion-start")
      return this.db.deletionStart(target, payload, actor.account.id);
    if (action === "deletion-step")
      return this.db.deletionContinue(target, payload);
    if (action === "deletion-status")
      return this.db.deletionStatus(target, payload);
    if (action === "account-usage-read")
      return this.db.accountUsage(target, payload);
    if (action === "account-history-read")
      return this.db.accountHistory(target, payload);
    if (action === "acquisition-read")
      return this.db.acquisition(
        target,
        payload as { start: string; end: string },
      );
    if (action === "overview-refresh") return this.db.overview(target, true);
    if (action === "backup-create")
      return new BackupService(this.store, this.auth).queue(actor);
    if (action === "backup-download")
      return new BackupService(this.store, this.auth).authorizeDownload(
        actor,
        String(payload.id),
      );
    if (action === "read") return this.db.records(target, payload);
    if (["create", "update", "delete"].includes(action))
      return this.db.mutate(target, {
        ...payload,
        operation: action,
      } as Parameters<DatabaseService["mutate"]>[1]);
    if (action === "invite") return this.auth.invite(actor, payload);
    if (action === "export") {
      const kind = payload.kind;
      if (kind === "records") {
        ensure(payload.query, "Choose table filters before exporting.");
        return {
          kind,
          ...(await this.db.records(target, payload.query, 10000)),
        };
      }
      if (kind === "overview")
        return { kind, data: await this.db.overview(target, true) };
      if (kind === "analytics") {
        ensure(typeof payload.table === "string", "Choose a table.");
        return { kind, data: await this.db.analytics(target, payload.table) };
      }
      this.auth.owner(actor);
      const state = await this.store.read();
      let data: Record<string, unknown>[] = (
        kind === "audit"
          ? state.audit
          : kind === "jobs"
            ? state.jobs
            : kind === "administrators"
              ? state.accounts.map(publicAccount)
              : state.invites.map((i) => ({
                  id: i.id,
                  email: i.email,
                  role: i.role,
                  environments: i.environments,
                  expiresAt: i.expiresAt,
                  used: i.used,
                }))
      )
        .slice(-10000)
        .reverse()
        .map((item) => ({ ...item }));
      const view = payload.view as
        | {
            filters?: Record<string, string>;
            sort?: string;
            direction?: string;
            selectedIds?: string[];
          }
        | undefined;
      if (view?.selectedIds?.length)
        data = data.filter((r) => view.selectedIds!.includes(String(r.id)));
      if (view?.filters)
        data = data.filter((r) =>
          Object.entries(view.filters!).every(([key, value]) =>
            String(r[key] ?? "")
              .toLowerCase()
              .includes(value.toLowerCase()),
          ),
        );
      if (view?.sort) {
        const key = view.sort;
        data.sort(
          (a, b) =>
            String(a[key] ?? "").localeCompare(
              String(b[key] ?? ""),
              undefined,
              { numeric: true },
            ) * (view.direction === "desc" ? -1 : 1),
        );
      }
      return { kind, data, limit: 10000 };
    }
    if (action === "switch") {
      await this.auth.switchEnvironment(
        actor,
        payload.environment as "staging" | "live",
      );
      return { switched: true };
    }
    if (action === "unlock-live") {
      ensure(
        target === "live",
        "Select live before requesting a live-write unlock.",
      );
      return this.store.mutate((state) => {
        const current = assertActive(state, actor);
        current.session.liveUntil = Date.now() + 5 * 60000;
        return { liveUnlockedUntil: current.session.liveUntil };
      });
    }
    if (action === "account-update")
      return this.updateAccount(actor, accountUpdate.parse(payload));
    if (action === "account-disable")
      return this.store.mutate((state) => {
        const current = assertActive(state, actor);
        this.auth.owner(current);
        const account = state.accounts.find((a) => a.id === payload.id);
        ensure(account, "Administrator not found.", 404);
        ensure(
          account.id !== actor.account.id,
          "You cannot disable your own account.",
        );
        ensure(
          !(
            payload.disabled &&
            account.role === "owner" &&
            state.accounts.filter((a) => a.role === "owner" && !a.disabled)
              .length <= 1
          ),
          "The final owner cannot be disabled.",
        );
        account.disabled = !!payload.disabled;
        state.sessions = state.sessions.filter(
          (s) => s.accountId !== account.id,
        );
        return publicAccount(account);
      });
    if (action === "transfer")
      return this.store.mutate((state) => {
        const current = assertActive(state, actor);
        this.auth.owner(current);
        this.auth.fresh(current);
        ensure(
          state.workerSeen > Date.now() - 30000,
          "Start the local worker before queuing a transfer.",
          503,
        );
        ensure(
          !(state.backupJobs || []).some((j) =>
            ["queued", "running"].includes(j.status),
          ),
          "Wait for the backup to finish before starting a transfer.",
          409,
        );
        const id = randomUUID();
        state.jobs.push({
          id,
          kind: "live-to-staging",
          actor: actor.account.id,
          status: "queued",
          freePlansConfirmed: true,
          createdAt: new Date().toISOString(),
          expiresAt: Date.now() + 10 * 60000,
          phase: "Waiting for the local worker",
        });
        return { id, status: "queued" };
      });
    if (action === "invite-revoke")
      return this.store.mutate((state) => {
        const current = assertActive(state, actor);
        this.auth.owner(current);
        const invite = state.invites.find((i) => i.id === payload.id);
        ensure(
          invite && !invite.used,
          "Invitation is expired, used or revoked.",
          409,
        );
        invite.used = true;
        state.enrollments = state.enrollments.filter(
          (e) => e.inviteId !== invite.id,
        );
        return { revoked: true };
      });
    if (action === "sessions-revoke")
      return this.store.mutate((state) => {
        const current = assertActive(state, actor);
        ensure(
          payload.id === current.account.id || current.account.role === "owner",
          "Only an owner can revoke another administrator's sessions.",
          403,
        );
        const before = state.sessions.length;
        state.sessions = state.sessions.filter(
          (s) =>
            s.accountId !== payload.id ||
            (payload.id === current.account.id && s.id === current.session.id),
        );
        return { revoked: before - state.sessions.length };
      });
    if (action === "control-backup") {
      this.auth.owner(actor);
      this.auth.fresh(actor);
      const snapshot = await this.store.read();
      // Full application archives have their own recovery key and download flow;
      // exclude transient ZIP caches from the separate dashboard account backup.
      snapshot.backupArtifacts = [];
      return {
        fileName:
          "belivrhq-admin-control-" +
          new Date().toISOString().slice(0, 10) +
          ".enc",
        encrypted: encrypt(snapshot, this.store.config.key).toString("base64"),
        keyIncluded: false,
      };
    }
    if (action === "job-cancel")
      return this.store.mutate((state) => {
        const job = state.jobs.find((j) => j.id === payload.id);
        ensure(
          job && job.status === "queued",
          "Only a queued transfer can be cancelled. Running or recovery jobs require operator review.",
          409,
        );
        job.status = "cancelled";
        job.finishedAt = new Date().toISOString();
        return { cancelled: true };
      });
    throw new Error("Unsupported administrative action.");
  }
  private async updateAccount(
    actor: Actor,
    dto: z.infer<typeof accountUpdate>,
  ) {
    ensure(
      dto.id === actor.account.id || actor.account.role === "owner",
      "You can only update your own administrator details.",
      403,
    );
    if (dto.role || dto.environments) this.auth.owner(actor);
    return this.store.mutate((state) => {
      const current = assertActive(state, actor);
      this.auth.fresh(current);
      ensure(
        dto.id === current.account.id || current.account.role === "owner",
        "Administrator access changed.",
        403,
      );
      const account = state.accounts.find((a) => a.id === dto.id);
      ensure(account, "Administrator not found.", 404);
      if (dto.password || dto.email)
        ensure(
          dto.currentPassword &&
            passwordValid(dto.currentPassword, current.account.password),
          "Enter your current password to change email or password.",
          403,
        );
      if (dto.password)
        ensure(
          account.id === actor.account.id,
          "Administrators choose their own passwords. Do not set another administrator's password.",
          403,
        );
      if (dto.role || dto.environments) this.auth.owner(current);
      if (dto.role && dto.role !== "owner" && account.role === "owner")
        ensure(
          state.accounts.filter((a) => a.role === "owner" && !a.disabled)
            .length > 1,
          "The last owner cannot be demoted.",
        );
      if (dto.email)
        ensure(
          !state.accounts.some(
            (a) => a.id !== account.id && a.email === dto.email,
          ),
          "Another administrator uses this email.",
          409,
        );
      if (dto.environments && dto.id === actor.account.id)
        ensure(
          dto.environments.some((v) =>
            this.store.config.allowedTargets.includes(v),
          ),
          "Keep access to at least one environment supported by this deployment.",
        );
      if (dto.name) account.name = dto.name;
      if (dto.email) account.email = dto.email;
      if (dto.password) account.password = passwordHash(dto.password);
      if (dto.role) account.role = dto.role;
      if (dto.environments)
        account.environments = [...new Set(dto.environments)];
      if (dto.email || dto.password || dto.role || dto.environments)
        state.sessions = state.sessions.filter(
          (s) => s.accountId !== account.id,
        );
      return {
        account: publicAccount(account),
        signInAgain:
          !!(dto.email || dto.password || dto.role || dto.environments) &&
          account.id === actor.account.id,
      };
    });
  }
}
