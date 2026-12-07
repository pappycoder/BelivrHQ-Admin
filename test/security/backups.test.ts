import { afterEach, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { fixture } from "./fixture";
import { BackupService, MAX_BACKUP_ZIP } from "../../src/server/backups";
import { tick } from "../../scripts/backup-worker";
import type { Action } from "../../src/server/actions";
const fixtures: ReturnType<typeof fixture>[] = [];
function setup() {
  const f = fixture();
  fixtures.push(f);
  return f;
}
afterEach(() => {
  for (const f of fixtures.splice(0)) f.cleanup();
});
async function action(
  f: ReturnType<typeof fixture>,
  type: Action,
  payload: unknown,
) {
  const actor = await f.auth.actor(f.raw),
    c = await f.actions.prepare(actor, type, payload);
  return f.actions.execute(actor, {
    id: c.id,
    phrase: c.phrase,
    action: type,
    payload,
  });
}
const payload = { keyStoredSeparately: true, freePlansConfirmed: true };
async function online(f: ReturnType<typeof fixture>) {
  const heartbeat = await f.store.startBackupHeartbeat();
  await heartbeat.pulse();
  return heartbeat;
}
async function artifact(f: ReturnType<typeof fixture>) {
  const id = randomUUID(),
    data = Buffer.from("PK\x03\x04synthetic encrypted archive");
  await f.store.mutate((s) => {
    s.backupArtifacts = [
      {
        jobId: id,
        environment: "staging",
        expiresAt: Date.now() + 60000,
        fileName: `belivrhq-staging-backup-${id}.zip`,
        encryptedZip: data.toString("base64"),
        bytes: data.length,
        sha256: createHash("sha256").update(data).digest("hex"),
      },
    ];
  });
  return { id, data };
}
it("requires owner, fresh MFA, strict payload and a separate online backup worker", async () => {
  const f = setup();
  await f.store.mutate((s) => {
    s.workerSeen = Date.now();
  });
  await expect(action(f, "backup-create", payload)).rejects.toThrow(
    /backup-only worker/,
  );
  await online(f);
  await expect(
    action(f, "backup-create", { ...payload, command: "restore" }),
  ).rejects.toThrow();
  await expect(
    action(f, "backup-create", { ...payload, keyStoredSeparately: false }),
  ).rejects.toThrow();
  await f.store.mutate((s) => {
    s.accounts[0].role = "operator";
  });
  await expect(action(f, "backup-create", payload)).rejects.toThrow(/owner/);
  await f.store.mutate((s) => {
    s.accounts[0].role = "owner";
    s.sessions[0].mfaAt = 0;
  });
  await expect(action(f, "backup-create", payload)).rejects.toThrow(/MFA/);
  expect((await f.store.read()).backupJobs).toBeUndefined();
});
it("queues once after a payload-bound confirmation and never creates a transfer", async () => {
  const f = setup();
  await online(f);
  const actor = await f.auth.actor(f.raw),
    c = await f.actions.prepare(actor, "backup-create", payload);
  const dto = { id: c.id, phrase: c.phrase, action: "backup-create", payload };
  await f.actions.execute(actor, dto);
  await expect(f.actions.execute(actor, dto)).rejects.toThrow(/already used/);
  await expect(action(f, "backup-create", payload)).rejects.toThrow(
    /already queued/,
  );
  const state = await f.store.read();
  expect(state.jobs).toEqual([]);
  expect(state.backupJobs).toHaveLength(1);
  expect(state.backupJobs![0].environment).toBe("staging");
  expect(f.calls).toEqual([]);
});
it("binds download chunks to owner session, environment, digest and expiry without returning ciphertext in listings", async () => {
  const f = setup(),
    a = await artifact(f),
    actor = await f.auth.actor(f.raw);
  const service = new BackupService(f.store, f.auth),
    result = await action(f, "backup-download", { id: a.id });
  const ticket = result.result as Awaited<
    ReturnType<BackupService["authorizeDownload"]>
  >;
  expect(
    Buffer.from(
      (await service.chunk(actor, { ...ticket, index: 0 })).data,
      "base64",
    ),
  ).toEqual(a.data);
  for (const tampered of [
    { ...ticket, signature: "invalid" },
    { ...ticket, expiresAt: Date.now() - 1 },
    { ...ticket, id: randomUUID() },
  ])
    await expect(
      service.chunk(actor, { ...tampered, index: 0 }),
    ).rejects.toThrow();
  await expect(
    service.chunk(
      { ...actor, session: { ...actor.session, id: "other" } },
      { ...ticket, index: 0 },
    ),
  ).rejects.toThrow();
  await expect(
    service.chunk(
      { ...actor, session: { ...actor.session, environment: "live" } },
      { ...ticket, index: 0 },
    ),
  ).rejects.toThrow();
  expect(JSON.stringify(await service.list(actor))).not.toContain(
    a.data.toString("base64"),
  );
  await f.store.mutate((s) => {
    s.backupArtifacts![0].expiresAt = 1;
  });
  await expect(service.chunk(actor, { ...ticket, index: 0 })).rejects.toThrow(
    /expired/,
  );
});
it("backup worker publishes only bounded encrypted artifacts, leaves transfer jobs untouched and records sanitized failures", async () => {
  const f = setup();
  await online(f);
  await action(f, "backup-create", payload);
  const zip = Buffer.from("PK\x03\x04synthetic");
  await tick(f.store, async (_store, job) => {
    expect(job.environment).toBe("staging");
    return zip;
  });
  let state = await f.store.read();
  expect(state.backupJobs![0].status).toBe("succeeded");
  expect(state.jobs).toEqual([]);
  expect(state.workerSeen).toBe(0);
  expect(state.backupArtifacts![0].bytes).toBe(zip.length);
  await action(f, "backup-create", payload);
  await tick(f.store, async () => {
    throw Error("private password must never reach UI");
  });
  state = await f.store.read();
  expect(state.backupJobs![1].status).toBe("failed");
  expect(JSON.stringify(state)).not.toContain(
    "private password must never reach UI",
  );
  await action(f, "backup-create", payload);
  await tick(f.store, async () => Buffer.alloc(MAX_BACKUP_ZIP + 1));
  expect((await f.store.read()).backupJobs![2].status).toBe("failed");
});
it("does not run backups during transfer review or after requesting owner revocation", async () => {
  const f = setup();
  await online(f);
  await action(f, "backup-create", payload);
  await f.store.mutate((s) => {
    s.accounts[0].disabled = true;
  });
  let called = false;
  await tick(f.store, async () => {
    called = true;
    return Buffer.alloc(0);
  });
  expect(called).toBe(false);
  expect((await f.store.read()).backupJobs![0].status).toBe("failed");
});
it("advertises backup liveness independently and rejects an unsafe local heartbeat", async () => {
  const f = setup(),
    heartbeat = await online(f);
  expect(await f.store.backupWorkerOnline()).toBe(true);
  expect((await f.store.read()).workerSeen).toBe(0);
  await heartbeat.close();
  expect(await f.store.backupWorkerOnline()).toBe(false);
  const file = path.join(f.config.stateDir, "backup-worker-heartbeat");
  fs.symlinkSync(path.join(f.config.stateDir, "admin-state.enc"), file);
  await expect(f.store.backupWorkerOnline()).rejects.toThrow(/private/);
});
it("refreshes exact overview counts only after a one-use confirmed action", async () => {
  const f = setup();
  let exact = false;
  f.db.overview = async (_env, value) => {
    exact = !!value;
    return { tables: [], exactRows: 1 } as never;
  };
  const actor = await f.auth.actor(f.raw),
    c = await f.actions.prepare(actor, "overview-refresh", {});
  expect(exact).toBe(false);
  const dto = {
    id: c.id,
    phrase: c.phrase,
    action: "overview-refresh",
    payload: {},
  };
  await f.actions.execute(actor, dto);
  expect(exact).toBe(true);
  await expect(f.actions.execute(actor, dto)).rejects.toThrow(/already used/);
});
