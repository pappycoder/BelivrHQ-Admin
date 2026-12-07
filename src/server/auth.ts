import {
  adminInvitationMailer,
  type AdminInvitationMailer,
} from "./admin-invitation-mailer";
import { randomUUID } from "node:crypto";
import QRCode from "qrcode";
import { z } from "zod";
import {
  hash,
  token,
  same,
  passwordHash,
  passwordValid,
  authenticator,
  totpCounter,
} from "./crypto";
import { ensure, AdminError } from "./errors";
import { addAudit, ControlStore } from "./store";
import type { Actor, State, Account, Session, Role } from "./types";
import type { Environment } from "./config";
const emailSchema = z
  .string()
  .email()
  .max(254)
  .transform((v) => v.trim().toLowerCase());
const dummy = "00000000000000000000000000000000:" + "0".repeat(128);
const minute = 60000;
export function publicAccount(a: Account) {
  return {
    id: a.id,
    name: a.name,
    email: a.email,
    role: a.role,
    environments: a.environments,
    disabled: a.disabled,
    createdAt: a.createdAt,
  };
}
export function publicSession(actor: Actor) {
  return {
    account: publicAccount(actor.account),
    environment: actor.session.environment,
    expiresAt: actor.session.expiresAt,
    mfaFresh: actor.session.mfaAt > Date.now() - 5 * minute,
    liveUnlockedUntil: actor.session.liveUntil,
  };
}
function clean(state: State) {
  const now = Date.now();
  state.sessions = state.sessions.filter(
    (s) => s.expiresAt > now && s.absoluteExpiresAt > now,
  );
  state.enrollments = state.enrollments.filter((s) => s.expiresAt > now);
  state.challenges = state.challenges.filter((s) => s.expiresAt > now);
  for (const key of Object.keys(state.attempts))
    if (state.attempts[key].resetAt < now) delete state.attempts[key];
}
function rate(state: State, key: string, limit = 8) {
  const now = Date.now(),
    id = hash(key);
  const item =
    state.attempts[id]?.resetAt > now
      ? state.attempts[id]
      : { count: 0, resetAt: now + 15 * minute };
  item.count++;
  state.attempts[id] = item;
  return item.count <= limit;
}
function verifyFactor(account: Account, code: string) {
  const counter = totpCounter(
    account.email,
    account.secret,
    code,
    account.lastCounter,
  );
  if (counter !== null) {
    account.lastCounter = counter;
    return true;
  }
  const index = account.recovery.findIndex((v) => same(v, hash(code.trim())));
  if (index < 0) return false;
  account.recovery.splice(index, 1);
  return true;
}
export class AuthService {
  constructor(
    readonly store: ControlStore,
    readonly invitationMailer: AdminInvitationMailer = adminInvitationMailer(
      store.config,
    ),
  ) {}
  async status() {
    const state = await this.store.read();
    return {
      setupRequired: state.accounts.length === 0,
      bootstrapAvailable:
        state.accounts.length === 0 && state.bootstrapExpiresAt > Date.now(),
    };
  }
  async actor(sessionToken: string | undefined): Promise<Actor> {
    ensure(sessionToken, "Sign in to continue.", 401);
    const state = await this.store.read(),
      session = state.sessions.find((s) => same(s.id, hash(sessionToken)));
    ensure(
      session &&
        session.expiresAt > Date.now() &&
        session.absoluteExpiresAt > Date.now(),
      "Your session has expired. Sign in again.",
      401,
    );
    const account = state.accounts.find(
      (a) => a.id === session.accountId && !a.disabled,
    );
    ensure(
      account &&
        account.environments.includes(session.environment) &&
        this.store.config.allowedTargets.includes(session.environment),
      "Dashboard access is unavailable.",
      403,
    );
    return { account, session };
  }
  owner(actor: Actor) {
    ensure(
      actor.account.role === "owner",
      "Only an owner can perform this action.",
      403,
    );
  }
  fresh(actor: Actor) {
    ensure(
      actor.session.mfaAt > Date.now() - 5 * minute,
      "Verify your current MFA code before this action.",
      403,
    );
  }
  async enroll(input: unknown, network: string) {
    const dto = z
      .object({
        token: z.string().min(32).max(100),
        email: emailSchema,
        name: z.string().trim().min(2).max(100),
        password: z.string().min(16).max(128),
      })
      .strict()
      .parse(input);
    const secret = authenticator(dto.email).secret.base32,
      recovery = Array.from({ length: 10 }, () => token().slice(0, 16));
    const result = await this.store.mutate((state) => {
      clean(state);
      if (!rate(state, "enroll:" + network))
        return { error: "Too many setup attempts. Try again later." };
      const bootstrap =
        state.accounts.length === 0 &&
        state.bootstrapExpiresAt > Date.now() &&
        same(hash(dto.token), state.bootstrapHash);
      const invite = state.invites.find(
        (i) =>
          !i.used &&
          i.expiresAt > Date.now() &&
          same(i.hash, hash(dto.token)) &&
          i.email === dto.email,
      );
      if (!bootstrap && !invite)
        return {
          error: "This invitation or setup token is invalid or expired.",
        };
      if (state.accounts.some((a) => a.email === dto.email))
        return { error: "An administrator already uses this email." };
      const id = token();
      state.enrollments = state.enrollments.filter(
        (e) => e.inviteId !== (bootstrap ? "bootstrap" : invite!.id),
      );
      state.enrollments.push({
        id: hash(id),
        inviteId: bootstrap ? "bootstrap" : invite!.id,
        email: dto.email,
        name: dto.name,
        password: passwordHash(dto.password),
        secret,
        recovery: recovery.map(hash),
        expiresAt: Date.now() + 10 * minute,
      });
      return { enrollment: id };
    });
    if ("error" in result) throw new AdminError(400, result.error!);
    const otp = authenticator(dto.email, secret);
    return {
      ...result,
      secret,
      recovery,
      qr: await QRCode.toDataURL(otp.toString(), { width: 220, margin: 1 }),
      expiresIn: 600,
    };
  }
  async activate(input: unknown, network: string) {
    const dto = z
      .object({
        enrollment: z.string().min(32).max(100),
        code: z.string().regex(/^\d{6}$/),
        savedRecoveryCodes: z.literal(true),
      })
      .strict()
      .parse(input);
    const raw = token();
    const result = await this.store.mutate((state) => {
      clean(state);
      if (!rate(state, "activate:" + network))
        return { error: "Too many verification attempts. Try again later." };
      const pending = state.enrollments.find(
        (e) => same(e.id, hash(dto.enrollment)) && e.expiresAt > Date.now(),
      );
      if (!pending)
        return {
          error: "Enrollment expired. Start again with your invitation.",
        };
      const counter = totpCounter(pending.email, pending.secret, dto.code);
      if (counter === null)
        return { error: "Use the current code from your authenticator." };
      const first =
        state.accounts.length === 0 && pending.inviteId === "bootstrap";
      const invite = state.invites.find(
        (i) => i.id === pending.inviteId && !i.used && i.expiresAt > Date.now(),
      );
      if (!first && !invite)
        return { error: "Your invitation is no longer valid." };
      const account: Account = {
        id: randomUUID(),
        email: pending.email,
        name: pending.name,
        password: pending.password,
        secret: pending.secret,
        lastCounter: counter,
        recovery: pending.recovery,
        role: first ? "owner" : invite!.role,
        environments: first ? ["staging", "live"] : invite!.environments,
        disabled: false,
        createdAt: new Date().toISOString(),
      };
      ensure(
        !state.accounts.some((a) => a.email === account.email),
        "An account already exists.",
        409,
      );
      state.accounts.push(account);
      if (invite) invite.used = true;
      if (first) state.bootstrapHash = "";
      state.enrollments = state.enrollments.filter((e) => e.id !== pending.id);
      ensure(
        account.environments.some((v) =>
          this.store.config.allowedTargets.includes(v),
        ),
        "This deployment does not allow your assigned environments.",
        403,
      );
      delete state.attempts[hash("login-email:" + account.email)];
      const session = this.session(account, raw);
      state.sessions.push(session);
      addAudit(state, this.store.config.key, {
        actor: account.id,
        environment: "control",
        action: first ? "owner.bootstrap" : "admin.activate",
        resource: account.id,
        outcome: "success",
      });
      return { actor: { account, session } };
    });
    if ("error" in result) throw new AdminError(400, result.error!);
    return { token: raw, session: publicSession(result.actor!) };
  }
  private session(account: Account, raw: string): Session {
    const now = Date.now();
    return {
      id: hash(raw),
      accountId: account.id,
      expiresAt: now + 15 * minute,
      absoluteExpiresAt: now + 8 * 60 * minute,
      environment: account.environments
        .filter((v) => this.store.config.allowedTargets.includes(v))
        .includes("staging")
        ? "staging"
        : account.environments.find((v) =>
            this.store.config.allowedTargets.includes(v),
          )!,
      mfaAt: now,
      liveUntil: 0,
      createdAt: new Date().toISOString(),
    };
  }
  async login(input: unknown, network: string) {
    const dto = z
        .object({
          email: emailSchema,
          password: z.string().min(1).max(128),
          code: z.string().min(6).max(64),
        })
        .strict()
        .parse(input),
      raw = token();
    const result = await this.store.mutate((state) => {
      clean(state);
      if (
        !rate(state, "login-network:" + network, 100) ||
        !rate(state, "login-email:" + dto.email)
      )
        return {
          error: "Unable to sign in. Check your details or try again later.",
        };
      const account = state.accounts.find(
        (a) => a.email === dto.email && !a.disabled,
      );
      const valid = passwordValid(dto.password, account?.password || dummy);
      if (!account || !valid || !verifyFactor(account, dto.code)) {
        addAudit(state, this.store.config.key, {
          actor: "anonymous",
          environment: "control",
          action: "session.login",
          resource: "dashboard",
          outcome: "denied",
        });
        return {
          error: "Unable to sign in. Check your details or try again later.",
        };
      }
      ensure(
        account.environments.some((v) =>
          this.store.config.allowedTargets.includes(v),
        ),
        "This deployment does not allow your assigned environments.",
        403,
      );
      delete state.attempts[hash("login-email:" + account.email)];
      const session = this.session(account, raw);
      state.sessions.push(session);
      addAudit(state, this.store.config.key, {
        actor: account.id,
        environment: "control",
        action: "session.login",
        resource: "dashboard",
        outcome: "success",
      });
      return { actor: { account, session } };
    });
    if ("error" in result) throw new AdminError(401, result.error!);
    return { token: raw, session: publicSession(result.actor!) };
  }
  async logout(actor: Actor) {
    await this.store.mutate((state) => {
      state.sessions = state.sessions.filter((s) => s.id !== actor.session.id);
      addAudit(state, this.store.config.key, {
        actor: actor.account.id,
        environment: "control",
        action: "session.logout",
        resource: "dashboard",
        outcome: "success",
      });
    });
  }
  async stepUp(actor: Actor, input: unknown) {
    const dto = z
      .object({ code: z.string().min(6).max(64) })
      .strict()
      .parse(input);
    const ok = await this.store.mutate((state) => {
      const account = state.accounts.find(
          (a) => a.id === actor.account.id && !a.disabled,
        ),
        session = state.sessions.find((s) => s.id === actor.session.id);
      if (
        !rate(state, "stepup:" + actor.account.id) ||
        !account ||
        !session ||
        !verifyFactor(account, dto.code)
      )
        return false;
      session.mfaAt = Date.now();
      session.expiresAt = Math.min(
        session.absoluteExpiresAt,
        Date.now() + 15 * minute,
      );
      addAudit(state, this.store.config.key, {
        actor: account.id,
        environment: "control",
        action: "session.mfa",
        resource: "dashboard",
        outcome: "success",
      });
      return true;
    });
    ensure(
      ok,
      "MFA verification failed. Use a fresh authenticator code or unused recovery code.",
      401,
    );
  }
  async switchEnvironment(actor: Actor, environment: Environment) {
    ensure(
      actor.account.environments.includes(environment) &&
        this.store.config.allowedTargets.includes(environment),
      "This account cannot access that environment.",
      403,
    );
    await this.store.mutate((state) => {
      const session = state.sessions.find((s) => s.id === actor.session.id);
      ensure(session, "Session expired.", 401);
      session.environment = environment;
      session.liveUntil = 0;
      state.challenges = state.challenges.filter(
        (c) => c.sessionId !== session.id,
      );
      addAudit(state, this.store.config.key, {
        actor: actor.account.id,
        environment,
        action: "session.environment",
        resource: environment,
        outcome: "success",
      });
    });
  }
  async invite(actor: Actor, input: unknown) {
    this.owner(actor);
    this.fresh(actor);
    const dto = z
      .object({
        email: emailSchema,
        role: z.enum(["owner", "operator", "viewer"]),
        environments: z
          .array(z.enum(["staging", "live"]))
          .min(1)
          .max(2),
      })
      .strict()
      .parse(input);
    const raw = token(),
      id = randomUUID();
    await this.store.mutate((state) => {
      const account = state.accounts.find(
        (a) => a.id === actor.account.id && !a.disabled,
      );
      const session = state.sessions.find(
        (s) =>
          s.id === actor.session.id &&
          s.accountId === actor.account.id &&
          s.expiresAt > Date.now() &&
          s.absoluteExpiresAt > Date.now(),
      );
      ensure(
        account && session,
        "Dashboard access changed. Sign in again.",
        401,
      );
      this.owner({ account, session });
      this.fresh({ account, session });
      ensure(
        dto.environments.every(
          (environment) =>
            account.environments.includes(environment) &&
            this.store.config.allowedTargets.includes(environment),
        ),
        "You can invite administrators only to environments you are allowed to manage.",
        403,
      );
      ensure(
        !state.accounts.some((a) => a.email === dto.email),
        "An administrator already uses this email.",
        409,
      );
      state.invites.push({
        id,
        hash: hash(raw),
        email: dto.email,
        role: dto.role as Role,
        environments: [...new Set(dto.environments)],
        expiresAt: Date.now() + 30 * minute,
        createdBy: actor.account.id,
        used: false,
      });
      addAudit(state, this.store.config.key, {
        actor: actor.account.id,
        environment: "control",
        action: "admin.invite",
        resource: id,
        outcome: "success",
      });
    });
    const url =
      this.store.config.origin + "/#invite=" + encodeURIComponent(raw);
    let delivery: "accepted" | "unavailable" | "unconfirmed" = "unconfirmed";
    try {
      delivery = await this.invitationMailer({
        id,
        email: dto.email,
        url,
        role: dto.role,
        environments: dto.environments,
      });
    } catch {
      /* Keep the valid copy link after a provider timeout or rejection. */
    }
    await this.store.mutate((state) =>
      addAudit(state, this.store.config.key, {
        actor: actor.account.id,
        environment: "control",
        action: "admin.invite.email",
        resource: id,
        outcome: delivery,
      }),
    );
    return {
      id,
      email: dto.email,
      delivery,
      token: raw,
      url,
      expiresIn: 1800,
    };
  }
}
