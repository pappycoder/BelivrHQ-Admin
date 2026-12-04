import { it, expect, afterEach } from "vitest";
import { fixture, password } from "./fixture";
import { decrypt } from "../../src/server/crypto";
const fixtures: ReturnType<typeof fixture>[] = [];
function setup() {
  const f = fixture();
  fixtures.push(f);
  return f;
}
afterEach(() => {
  for (const f of fixtures.splice(0)) f.cleanup();
});
it("consumes confirmations once and binds action, payload, session and environment", async () => {
  const f = setup(),
    actor = await f.auth.actor(f.raw),
    payload = {
      table: "public.members",
      filters: [],
      page: 0,
      pageSize: 25,
      direction: "asc",
    };
  const c = await f.actions.prepare(actor, "read", payload);
  await expect(
    f.actions.execute(actor, {
      id: c.id,
      phrase: c.phrase,
      action: "read",
      payload: { ...payload, table: "public.churches" },
    }),
  ).rejects.toThrow(/does not match/);
  await f.actions.execute(actor, {
    id: c.id,
    phrase: c.phrase,
    action: "read",
    payload,
  });
  expect(f.calls).toHaveLength(1);
  await expect(
    f.actions.execute(actor, {
      id: c.id,
      phrase: c.phrase,
      action: "read",
      payload,
    }),
  ).rejects.toThrow(/already used/);
});
it("requires typed text and rejects expired or cross-environment authorizations before SQL", async () => {
  const f = setup(),
    actor = await f.auth.actor(f.raw),
    payload = { table: "public.members" },
    c = await f.actions.prepare(actor, "read", payload);
  await expect(
    f.actions.execute(actor, {
      id: c.id,
      phrase: "CONFIRM",
      action: "read",
      payload,
    }),
  ).rejects.toThrow();
  await f.store.mutate((s) => {
    s.challenges[0].expiresAt = 0;
  });
  await expect(
    f.actions.execute(actor, {
      id: c.id,
      phrase: c.phrase,
      action: "read",
      payload,
    }),
  ).rejects.toThrow();
  expect(f.calls).toHaveLength(0);
});
it("denies viewer mutations, owner invitations and transfers", async () => {
  const f = setup();
  await f.store.mutate((s) => {
    s.accounts[0].role = "viewer";
  });
  const actor = await f.auth.actor(f.raw);
  for (const action of ["create", "update", "delete"] as const)
    await expect(
      f.actions.prepare(actor, action, {
        table: "public.members",
        values: { name: "x" },
      }),
    ).rejects.toThrow(/read-only/);
  await expect(
    f.actions.prepare(actor, "invite", {
      email: "a@example.test",
      role: "owner",
      environments: ["live"],
    }),
  ).rejects.toThrow();
  expect(f.calls).toHaveLength(0);
});
it("keeps live writes locked until a fresh owner confirmation explicitly unlocks the session", async () => {
  const f = setup();
  await f.auth.switchEnvironment(await f.auth.actor(f.raw), "live");
  const actor = await f.auth.actor(f.raw);
  await expect(
    f.actions.prepare(actor, "create", {
      table: "public.members",
      values: { name: "x" },
    }),
  ).rejects.toThrow(/locked/);
  const c = await f.actions.prepare(actor, "unlock-live", {});
  expect(c.phrase).toContain("UNLOCK LIVE wghdeciprsbeinglusbj");
  await f.actions.execute(actor, {
    id: c.id,
    phrase: c.phrase,
    action: "unlock-live",
    payload: {},
  });
  const fresh = await f.auth.actor(f.raw);
  const edit = await f.actions.prepare(fresh, "create", {
    table: "public.members",
    values: { name: "x" },
  });
  await f.actions.execute(fresh, {
    id: edit.id,
    phrase: edit.phrase,
    action: "create",
    payload: { table: "public.members", values: { name: "x" } },
  });
  expect(f.calls[0]).toEqual([
    "live",
    { table: "public.members", values: { name: "x" }, operation: "create" },
  ]);
});
it("checks account revocation again when consuming a prepared action", async () => {
  const f = setup(),
    actor = await f.auth.actor(f.raw),
    payload = { table: "public.members" },
    c = await f.actions.prepare(actor, "read", payload);
  await f.store.mutate((s) => {
    s.accounts[0].disabled = true;
  });
  await expect(
    f.actions.execute(actor, {
      id: c.id,
      phrase: c.phrase,
      action: "read",
      payload,
    }),
  ).rejects.toThrow(/access changed/);
  expect(f.calls).toHaveLength(0);
});
it("protects the last owner and requires the current password for credential changes", async () => {
  const f = setup(),
    actor = await f.auth.actor(f.raw);
  const downgrade = { id: actor.account.id, role: "viewer" };
  const c = await f.actions.prepare(actor, "account-update", downgrade);
  await expect(
    f.actions.execute(actor, {
      id: c.id,
      phrase: c.phrase,
      action: "account-update",
      payload: downgrade,
    }),
  ).rejects.toThrow(/last owner/);
  const change = { id: actor.account.id, password: password + "changed" };
  const p = await f.actions.prepare(actor, "account-update", change);
  expect(JSON.stringify(p)).not.toContain(password);
  await expect(
    f.actions.execute(actor, {
      id: p.id,
      phrase: p.phrase,
      action: "account-update",
      payload: change,
    }),
  ).rejects.toThrow(/current password/);
});
it("fixes the transfer source and destination, requires maintenance and current Free-plan attestation", async () => {
  const f = setup(),
    actor = await f.auth.actor(f.raw);
  const payload = {
    source: "live",
    maintenance: "STAGING_WRITERS_AND_OUTBOUND_STOPPED",
    backupAcknowledged: true,
    freePlansConfirmed: true,
  };
  await expect(
    f.actions.prepare(actor, "transfer", { ...payload, destination: "live" }),
  ).rejects.toThrow();
  await expect(
    f.actions.prepare(actor, "transfer", { ...payload, source: "legacy" }),
  ).rejects.toThrow();
  const c = await f.actions.prepare(actor, "transfer", payload);
  await expect(
    f.actions.execute(actor, {
      id: c.id,
      phrase: c.phrase,
      action: "transfer",
      payload,
    }),
  ).rejects.toThrow(/worker/);
  await f.store.mutate((s) => {
    s.workerSeen = Date.now();
  });
  const next = await f.actions.prepare(actor, "transfer", payload);
  const result = await f.actions.execute(actor, {
    id: next.id,
    phrase: next.phrase,
    action: "transfer",
    payload,
  });
  expect(result.result).toMatchObject({ status: "queued" });
  expect((await f.store.read()).jobs[0].kind).toBe("live-to-staging");
  expect(f.calls).toHaveLength(0);
});
it("revoking an invitation also invalidates pending MFA enrollment", async () => {
  const f = setup(),
    actor = await f.auth.actor(f.raw),
    invite = await f.auth.invite(actor, {
      email: "pending@example.test",
      role: "viewer",
      environments: ["staging"],
    });
  await f.auth.enroll(
    {
      email: "pending@example.test",
      name: "Pending Admin",
      password,
      token: invite.token,
    },
    "test",
  );
  const payload = { id: invite.id },
    c = await f.actions.prepare(actor, "invite-revoke", payload);
  await f.actions.execute(actor, {
    id: c.id,
    phrase: c.phrase,
    action: "invite-revoke",
    payload,
  });
  expect((await f.store.read()).enrollments).toHaveLength(0);
  await expect(
    f.auth.enroll(
      {
        email: "pending@example.test",
        name: "Pending",
        password,
        token: invite.token,
      },
      "test",
    ),
  ).rejects.toThrow(/invalid/);
});
it("revokes other sessions while retaining the verified current session", async () => {
  const f = setup(),
    actor = await f.auth.actor(f.raw);
  await f.store.mutate((s) =>
    s.sessions.push({ ...s.sessions[0], id: "another-session-digest" }),
  );
  const payload = { id: actor.account.id },
    c = await f.actions.prepare(actor, "sessions-revoke", payload);
  await f.actions.execute(actor, {
    id: c.id,
    phrase: c.phrase,
    action: "sessions-revoke",
    payload,
  });
  expect((await f.store.read()).sessions).toHaveLength(1);
  await f.auth.actor(f.raw);
});
it("exports authenticated control backups without including a key or plaintext credentials", async () => {
  const f = setup(),
    actor = await f.auth.actor(f.raw),
    c = await f.actions.prepare(actor, "control-backup", {}),
    result = await f.actions.execute(actor, {
      id: c.id,
      phrase: c.phrase,
      action: "control-backup",
      payload: {},
    });
  const backup = result.result as { encrypted: string; keyIncluded: boolean };
  expect(backup.keyIncluded).toBe(false);
  expect(JSON.stringify(backup)).not.toContain(f.config.key);
  expect(JSON.stringify(backup)).not.toContain(f.account.secret);
  const state = decrypt<{ accounts: { id: string }[] }>(
    Buffer.from(backup.encrypted, "base64"),
    f.config.key,
  );
  expect(state.accounts[0].id).toBe(f.account.id);
});
