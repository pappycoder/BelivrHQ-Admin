import { it, expect, vi } from "vitest";
import type { PoolClient } from "pg";
import { fixture } from "./fixture";
import { normalizeAction } from "../../src/server/actions";
import {
  deletionStep,
  type DeletionStorage,
} from "../../src/server/account-deletion";
const id = "a1111111-1111-4111-8111-111111111111";
const cases = [
  ["deletion-preview", { kind: "church", id }, "deletionPreview"],
  [
    "deletion-records",
    { kind: "church", id, table: "public.members", page: 0 },
    "deletionRecords",
  ],
  [
    "deletion-start",
    { kind: "church", id, digest: "a".repeat(32) },
    "deletionStart",
  ],
  ["deletion-step", { id, phase: "finalize" }, "deletionContinue"],
  ["deletion-status", { id }, "deletionStatus"],
] as const;
for (const [action, payload, method] of cases) {
  it(`${action} is owner-only, fresh-MFA, single-use and payload-bound`, async () => {
    const f = fixture();
    try {
      const actor = await f.auth.actor(f.raw);
      const call = vi.fn().mockResolvedValue({ state: "complete" });
      Object.assign(f.db, { [method]: call });
      const challenge = await f.actions.prepare(actor, action, payload);
      await expect(
        f.actions.execute(actor, {
          id: challenge.id,
          phrase: challenge.phrase,
          action,
          payload: { ...payload, id: "b1111111-1111-4111-8111-111111111111" },
        }),
      ).rejects.toThrow(/does not match/);
      expect(call).not.toHaveBeenCalled();
      await f.actions.execute(actor, {
        id: challenge.id,
        phrase: challenge.phrase,
        action,
        payload,
      });
      expect(call).toHaveBeenCalledTimes(1);
      await expect(
        f.actions.execute(actor, {
          id: challenge.id,
          phrase: challenge.phrase,
          action,
          payload,
        }),
      ).rejects.toThrow(/already used/);
      await f.store.mutate((s) => {
        s.sessions[0].mfaAt = 0;
      });
      await expect(
        f.actions.prepare(await f.auth.actor(f.raw), action, payload),
      ).rejects.toThrow();
      await f.store.mutate((s) => {
        s.sessions[0].mfaAt = Date.now();
        s.accounts[0].role = "operator";
      });
      await expect(
        f.actions.prepare(await f.auth.actor(f.raw), action, payload),
      ).rejects.toThrow(/owner/i);
    } finally {
      f.cleanup();
    }
  });
}
for (const [action, payload] of cases.filter(([a]) =>
  ["deletion-start", "deletion-step"].includes(a),
))
  it(`${action} requires an explicit live unlock`, async () => {
    const f = fixture();
    try {
      await f.auth.switchEnvironment(await f.auth.actor(f.raw), "live");
      await expect(
        f.actions.prepare(await f.auth.actor(f.raw), action, payload),
      ).rejects.toThrow(/locked/);
    } finally {
      f.cleanup();
    }
  });
it("rejects injected IDs, table names, phases and unbounded pages", () => {
  for (const [action, payload] of [
    ["deletion-preview", { kind: "church", id: "' OR true--" }],
    [
      "deletion-records",
      { kind: "church", id, table: "auth.users;DELETE", page: 0 },
    ],
    [
      "deletion-records",
      { kind: "church", id, table: "public.members", page: 100001 },
    ],
    ["deletion-step", { id, phase: "sql" }],
    [
      "deletion-start",
      { kind: "church", id, digest: "a".repeat(32), sql: "DELETE" },
    ],
  ] as const)
    expect(() => normalizeAction(action, payload)).toThrow();
});
function mockClient(files = 2) {
  let inventory = files;
  const query = vi.fn(async (sql: string) => {
    if (sql.includes("to_regprocedure")) return { rows: [{ ready: true }] };
    if (sql.includes("FROM public.account_deletions"))
      return {
        rows: [{ id, kind: "church", target_id: id, state: "cleaning" }],
      };
    if (sql.includes("belivrhq_deletion_preview"))
      return {
        rows: [
          {
            preview: {
              kind: "church",
              targetId: id,
              blockers: [],
              tables: [],
              storageObjects: inventory,
              waitUntil: null,
            },
          },
        ],
      };
    if (sql.includes("FROM public.belivrhq_deletion_storage"))
      return {
        rows: [
          { bucket: "media", path: id + "/one.png" },
          { bucket: "media", path: id + "/two.png" },
          { bucket: "other", path: id + "/three.png" },
        ],
      };
    if (sql.includes("belivrhq_deletion_finish"))
      return { rows: [{ result: { id, state: "complete" } }] };
    return { rows: [] };
  });
  return {
    client: { query } as unknown as PoolClient,
    query,
    removed: () => {
      inventory = 0;
    },
  };
}
it("Storage success alone cannot finalize deletion or claim physical cleanup", async () => {
  const m = mockClient();
  const remove = vi.fn().mockResolvedValue(true);
  const result = await deletionStep(
    m.client,
    "staging",
    { id, phase: "storage" },
    { ready: () => true, remove },
  );
  expect(remove).toHaveBeenCalledExactlyOnceWith("staging", "media", [
    id + "/one.png",
    id + "/two.png",
  ]);
  expect(result).toMatchObject({
    state: "cleaning",
    storageObjects: 2,
    storageReviewRequired: true,
  });
  expect(
    m.query.mock.calls.some(([sql]) =>
      sql.includes("belivrhq_deletion_finish"),
    ),
  ).toBe(false);
});
it("provider failure leaves cleanup unfinished and no records are deleted", async () => {
  const m = mockClient();
  const storage: DeletionStorage = {
    ready: () => true,
    remove: vi.fn().mockResolvedValue(false),
  };
  const result = await deletionStep(
    m.client,
    "staging",
    { id, phase: "storage" },
    storage,
  );
  expect(result.storageReviewRequired).toBe(true);
  await expect(
    deletionStep(m.client, "staging", { id, phase: "finalize" }, storage),
  ).rejects.toThrow(/Storage files/);
});
it("provider cleanup is verified against a fresh database inventory", async () => {
  const m = mockClient();
  const storage: DeletionStorage = {
    ready: () => true,
    remove: async () => {
      m.removed();
      return true;
    },
  };
  expect(
    await deletionStep(m.client, "staging", { id, phase: "storage" }, storage),
  ).toMatchObject({
    storageObjects: 0,
    storageReviewRequired: false,
    state: "cleaning",
  });
  expect(
    await deletionStep(m.client, "staging", { id, phase: "finalize" }, storage),
  ).toMatchObject({ state: "complete" });
});
it("SQL diagnostics never escape deletion-step failures", async () => {
  const m = mockClient(0);
  m.query.mockImplementation(async (sql: string) => {
    if (sql.includes("belivrhq_deletion_finish"))
      throw new Error("secret db detail and private row");
    if (sql.includes("to_regprocedure")) return { rows: [{ ready: true }] };
    if (sql.includes("FROM public.account_deletions"))
      return {
        rows: [{ id, kind: "church", target_id: id, state: "cleaning" }],
      };
    return {
      rows: [
        {
          preview: {
            kind: "church",
            targetId: id,
            blockers: [],
            tables: [],
            storageObjects: 0,
            waitUntil: null,
          },
        },
      ],
    };
  });
  await expect(
    deletionStep(
      m.client,
      "staging",
      { id, phase: "finalize" },
      { ready: () => true, remove: vi.fn() },
    ),
  ).rejects.toThrow(
    "Deletion could not finish. Refresh its remaining records and resolve any blocker before retrying.",
  );
});
for (const [action, payload] of cases.filter(([a]) =>
  ["deletion-start", "deletion-step"].includes(a),
))
  it(`${action} remains blocked during transfer recovery`, async () => {
    const f = fixture();
    try {
      const actor = await f.auth.actor(f.raw);
      const c = await f.actions.prepare(actor, action, payload);
      await f.store.mutate((s) => {
        s.jobs.push({
          id,
          kind: "live-to-staging",
          status: "review",
          actor: actor.account.id,
          createdAt: new Date().toISOString(),
          expiresAt: Date.now() + 60000,
          phase: "Synthetic recovery",
        });
      });
      await expect(
        f.actions.execute(actor, {
          id: c.id,
          phrase: c.phrase,
          action,
          payload,
        }),
      ).rejects.toThrow(/transfer/i);
    } finally {
      f.cleanup();
    }
  });
