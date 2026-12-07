import { it, expect, vi } from "vitest";
import { fixture } from "./fixture";
import { normalizeAction } from "../../src/server/actions";
it("binds aggregate acquisition reads to confirmed dates, environment and one-use authorization", async () => {
  const f = fixture();
  try {
    const actor = await f.auth.actor(f.raw);
    const read = vi.fn().mockResolvedValue({ cohorts: [], observations: [] });
    f.db.acquisition = read;
    const payload = { start: "2026-11-01", end: "2026-12-06" };
    const challenge = await f.actions.prepare(actor, "acquisition-read", payload);
    await expect(f.actions.execute(actor, { id: challenge.id, phrase: challenge.phrase, action: "acquisition-read", payload: { ...payload, start: "2026-01-01" } })).rejects.toThrow(/does not match/);
    expect(read).not.toHaveBeenCalled();
    await f.actions.execute(actor, { id: challenge.id, phrase: challenge.phrase, action: "acquisition-read", payload });
    expect(read).toHaveBeenCalledWith("staging", payload);
    await expect(f.actions.execute(actor, { id: challenge.id, phrase: challenge.phrase, action: "acquisition-read", payload })).rejects.toThrow(/already used/);
  } finally { f.cleanup(); }
});
it("rejects invalid, reversed and excessive acquisition date ranges", () => {
  for(const payload of [{ start: "2026-12-06' OR true--", end: "2026-12-06" }, { start: "2026-12-06", end: "2026-01-01" }, { start: "2020-01-01", end: "2026-12-06" }]) expect(() => normalizeAction("acquisition-read",payload)).toThrow();
});
