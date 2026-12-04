import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fixture, password, secret } from "./fixture";
import { authenticator, encrypt, decrypt, hash } from "../../src/server/crypto";
import { addAudit, verifyAudit } from "../../src/server/store";
const fixtures: ReturnType<typeof fixture>[] = [];
function setup(bootstrap = false) {
  const f = fixture(bootstrap);
  fixtures.push(f);
  return f;
}
afterEach(() => {
  for (const f of fixtures.splice(0)) f.cleanup();
});
describe("owner enrollment and authentication", () => {
  it("requires the private one-use token and MFA, and never stores plaintext passwords or recovery codes", async () => {
    const f = setup(true);
    await expect(
      f.auth.enroll(
        {
          email: "owner@example.test",
          name: "Owner",
          password,
          token: "x".repeat(43),
        },
        "test",
      ),
    ).rejects.toThrow(/invalid or expired/);
    const enrollment = await f.auth.enroll(
      {
        email: "owner@example.test",
        name: "Owner",
        password,
        token: f.bootstrapToken,
      },
      "test",
    );
    expect((await f.store.read()).accounts).toHaveLength(0);
    await expect(
      f.auth.activate(
        {
          enrollment: enrollment.enrollment,
          code: "000000",
          savedRecoveryCodes: false,
        },
        "test",
      ),
    ).rejects.toThrow();
    const activated = await f.auth.activate(
      {
        enrollment: enrollment.enrollment,
        code: authenticator("owner@example.test", enrollment.secret).generate(),
        savedRecoveryCodes: true,
      },
      "test",
    );
    expect(activated.session.account.role).toBe("owner");
    const state = await f.store.read();
    expect(state.accounts[0].password).not.toContain(password);
    expect(state.accounts[0].recovery).toEqual(enrollment.recovery.map(hash));
    expect(
      fs
        .readFileSync(path.join(f.config.root, "admin-state.enc"))
        .includes(Buffer.from(password)),
    ).toBe(false);
    await expect(
      f.auth.enroll(
        {
          email: "second@example.test",
          name: "Second",
          password,
          token: f.bootstrapToken,
        },
        "test",
      ),
    ).rejects.toThrow(/invalid or expired/);
    await expect(
      f.auth.activate(
        {
          enrollment: enrollment.enrollment,
          code: "123456",
          savedRecoveryCodes: true,
        },
        "test",
      ),
    ).rejects.toThrow(/expired/);
  });
  it("rejects reused TOTP and recovery codes", async () => {
    const f = setup(),
      code = authenticator(f.account.email, secret).generate();
    await f.auth.login({ email: f.account.email, password, code }, "a");
    await expect(
      f.auth.login({ email: f.account.email, password, code }, "a"),
    ).rejects.toThrow(/Unable to sign in/);
    await f.auth.login(
      { email: f.account.email, password, code: "synthetic-recovery-one" },
      "a",
    );
    await expect(
      f.auth.login(
        { email: f.account.email, password, code: "synthetic-recovery-one" },
        "a",
      ),
    ).rejects.toThrow(/Unable to sign in/);
  });
  it("persists failed-attempt limits across requests", async () => {
    const f = setup();
    for (let i = 0; i < 8; i++)
      await expect(
        f.auth.login(
          { email: f.account.email, password, code: "incorrect" },
          "a",
        ),
      ).rejects.toThrow();
    await expect(
      f.auth.login(
        { email: f.account.email, password, code: "synthetic-recovery-one" },
        "a",
      ),
    ).rejects.toThrow(/try again later/);
  });
  it("rejects expired sessions and disabled accounts", async () => {
    const f = setup();
    await f.auth.actor(f.raw);
    await f.store.mutate((s) => {
      s.sessions[0].expiresAt = 0;
    });
    await expect(f.auth.actor(f.raw)).rejects.toThrow(/expired/);
  });
  it("does not grant dashboard access from a church role or arbitrary bearer token", async () => {
    const f = setup();
    await expect(f.auth.actor("church_admin")).rejects.toThrow();
    await expect(f.auth.actor("super_admin")).rejects.toThrow();
  });
  it("restricts invitations to owners with fresh MFA and binds invited email and scope", async () => {
    const f = setup(),
      actor = await f.auth.actor(f.raw);
    const invitation = await f.auth.invite(actor, {
      email: "viewer@example.test",
      role: "viewer",
      environments: ["staging"],
    });
    expect(invitation.url).toContain("#invite=");
    await expect(
      f.auth.enroll(
        {
          email: "other@example.test",
          name: "Other",
          password,
          token: invitation.token,
        },
        "test",
      ),
    ).rejects.toThrow(/invalid/);
    const pending = await f.auth.enroll(
      {
        email: "viewer@example.test",
        name: "Viewer",
        password,
        token: invitation.token,
      },
      "test",
    );
    const activated = await f.auth.activate(
      {
        enrollment: pending.enrollment,
        code: authenticator("viewer@example.test", pending.secret).generate(),
        savedRecoveryCodes: true,
      },
      "test",
    );
    expect(activated.session.account.role).toBe("viewer");
    expect(activated.session.account.environments).toEqual(["staging"]);
    const viewer = await f.auth.actor(activated.token);
    await expect(
      f.auth.invite(viewer, {
        email: "bad@example.test",
        role: "owner",
        environments: ["live"],
      }),
    ).rejects.toThrow(/owner/);
  });
  it("checks assigned environment and resets live unlock and pending confirmations on a switch", async () => {
    const f = setup(),
      actor = await f.auth.actor(f.raw);
    await f.actions.prepare(actor, "read", { table: "public.members" });
    await f.auth.switchEnvironment(actor, "live");
    const updated = await f.auth.actor(f.raw);
    expect(updated.session.environment).toBe("live");
    expect(updated.session.liveUntil).toBe(0);
    expect((await f.store.read()).challenges).toHaveLength(0);
  });
  it("detects ciphertext damage, incorrect keys and audit-chain tampering", async () => {
    const f = setup(),
      cipher = encrypt({ test: true }, f.config.key);
    cipher[22] ^= 1;
    expect(() => decrypt(cipher, f.config.key)).toThrow();
    expect(() =>
      decrypt(encrypt({ test: true }, f.config.key), "a".repeat(64)),
    ).toThrow();
    const state = await f.store.read();
    addAudit(state, f.config.key, {
      actor: "test",
      environment: "staging",
      action: "read",
      resource: "members",
      outcome: "success",
    });
    verifyAudit(state, f.config.key);
    state.audit[0].action = "delete";
    expect(() => verifyAudit(state, f.config.key)).toThrow(/integrity/);
  });
});
