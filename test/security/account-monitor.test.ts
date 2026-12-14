import { it, expect, vi } from "vitest";
import { fixture } from "./fixture";
import { normalizeAction } from "../../src/server/actions";
import { accountUsage, accountHistory } from "../../src/server/account-monitor";
import type { PoolClient } from "pg";

for (const action of ["account-usage-read", "account-history-read"] as const) {
  it(`${action} requires an exact one-use, environment-bound read confirmation`, async () => {
    const f = fixture();
    try {
      const actor = await f.auth.actor(f.raw);
      const read = vi.fn().mockResolvedValue({ accounts: [] });
      f.db.accountUsage = read;
      f.db.accountHistory = read;
      const payload =
        action === "account-usage-read"
          ? { search: "Church", page: 0 }
          : { churchId: "a1111111-1111-4111-8111-111111111111", page: 0 };
      const challenge = await f.actions.prepare(actor, action, payload);
      await expect(
        f.actions.execute(actor, {
          id: challenge.id,
          phrase: challenge.phrase,
          action,
          payload: { ...payload, page: 1 },
        }),
      ).rejects.toThrow(/does not match/);
      expect(read).not.toHaveBeenCalled();
      await f.actions.execute(actor, {
        id: challenge.id,
        phrase: challenge.phrase,
        action,
        payload,
      });
      expect(read).toHaveBeenCalledExactlyOnceWith("staging", payload);
      await expect(
        f.actions.execute(actor, {
          id: challenge.id,
          phrase: challenge.phrase,
          action,
          payload,
        }),
      ).rejects.toThrow(/already used/);
    } finally {
      f.cleanup();
    }
  });
}
it("rejects invalid account IDs, unbounded pages and unexpected fields", () => {
  for (const p of [
    { churchId: "' OR true--" },
    { churchId: "a1111111-1111-4111-8111-111111111111", page: -1 },
    { churchId: "a1111111-1111-4111-8111-111111111111", token: "no" },
  ])
    expect(() => normalizeAction("account-history-read", p)).toThrow();
  expect(() =>
    normalizeAction("account-usage-read", { search: "a".repeat(101) }),
  ).toThrow();
  expect(() =>
    normalizeAction("account-usage-read", { page: 10001 }),
  ).toThrow();
});
it("parameterizes literal search and returns bounded rows without card data", async () => {
  const query = vi
    .fn()
    .mockResolvedValueOnce({ rows: [{ total: 0 }] })
    .mockResolvedValueOnce({ rows: [] });
  await accountUsage({ query } as unknown as PoolClient, {
    search: "%_' OR true--",
    page: 2,
  });
  expect(query.mock.calls[0][1]).toEqual([
    "%\\%\\_' OR true--%",
    "%_' OR true--",
  ]);
  expect(query.mock.calls[1][1][2]).toBe(50);
  expect(query.mock.calls[1][0]).not.toContain("OR true--");
});
it("never calls the write-capable monthly period function or selects tokens/lifecycle blobs", async () => {
  const query = vi
    .fn()
    .mockResolvedValueOnce({ rows: [{ church: "Fixture" }] })
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({
      rows: Array.from({ length: 26 }, (_, i) => ({ reference: String(i) })),
    });
  const result = await accountHistory({ query } as unknown as PoolClient, {
    churchId: "a1111111-1111-4111-8111-111111111111",
    page: 0,
  });
  expect(result.payments).toHaveLength(25);
  expect(result.hasMore).toBe(true);
  const sql = query.mock.calls.map((c) => c[0]).join(" ");
  expect(sql).not.toMatch(
    /belivrhq_usage_period\(|token_|lifecycle|SELECT\s+\*/i,
  );
  expect(sql).toContain("church_usage_ledger");
  expect(sql).toContain("belivrhq_has_feature");
});
