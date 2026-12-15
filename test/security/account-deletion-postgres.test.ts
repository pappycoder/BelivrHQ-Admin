import { it, expect } from "vitest";
import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import { fixture } from "./fixture";
import { DatabaseService } from "../../src/server/database";
const connection = process.env.ACCOUNT_DELETION_TEST_DATABASE_URL;
it.skipIf(!connection)(
  "runs Admin preview, Storage verification and idempotent missing-Auth completion against the migrated local database",
  async () => {
    const url = new URL(connection!);
    expect(["127.0.0.1", "localhost", "[::1]"]).toContain(url.hostname);
    expect(url.pathname).toMatch(/test/);
    if (url.searchParams.has("host"))
      expect(url.searchParams.get("host")).toMatch(
        /^\/tmp\/belivrhq-account-delete-pg/,
      );
    const pool = new Pool({
        connectionString: connection,
        max: 2,
        options: "-c timezone=UTC",
      }),
      f = fixture(),
      church = randomUUID(),
      user = randomUUID(),
      profile = randomUUID();
    let removeSucceeds = false;
    const db = new DatabaseService(f.config, () => pool, {
      ready: () => true,
      remove: async (env, bucket, paths) => {
        expect(env).toBe("staging");
        expect(bucket).toBe("media");
        expect(paths).toEqual(["profiles/" + church + "/avatar.png"]);
        if (removeSucceeds)
          await pool.query("DELETE FROM storage.objects WHERE owner_id=$1", [
            user,
          ]);
        return removeSucceeds;
      },
    });
    try {
      await pool.query(
        "INSERT INTO churches(id,name,updated_at) VALUES($1,$2,now())",
        [church, "Deletion contract fixture"],
      );
      await pool.query(
        "INSERT INTO profiles(id,church_id,user_id,first_name,last_name,email,updated_at) VALUES($1,$2,$3,$4,$5,$6,now())",
        [
          profile,
          church,
          user,
          "Synthetic",
          "Owner",
          user + "@example.invalid",
        ],
      );
      // The Auth root is intentionally absent: legacy orphan profiles remain removable.
      await pool.query(
        "INSERT INTO storage.objects(bucket_id,name,owner_id) VALUES($1,$2,$3)",
        ["media", "profiles/" + church + "/avatar.png", user],
      );
      const p = await db.deletionPreview("staging", {
        kind: "church",
        id: church,
      });
      expect(p.storageObjects).toBe(1);
      expect(p.storageReady).toBe(true);
      const records = await db.deletionRecords("staging", {
        kind: "church",
        id: church,
        table: "public.profiles",
        page: 0,
      });
      expect(records.rows).toEqual([{ id: profile }]);
      const job = await db.deletionStart(
        "staging",
        { kind: "church", id: church, digest: p.digest },
        "synthetic-owner",
      );
      expect(
        await db.deletionContinue("staging", { id: job.id, phase: "storage" }),
      ).toMatchObject({
        state: "cleaning",
        storageObjects: 1,
        storageReviewRequired: true,
      });
      await expect(
        db.deletionContinue("staging", { id: job.id, phase: "finalize" }),
      ).rejects.toThrow(/Storage files/);
      removeSucceeds = true;
      expect(
        await db.deletionContinue("staging", { id: job.id, phase: "storage" }),
      ).toMatchObject({
        state: "cleaning",
        storageObjects: 0,
        storageReviewRequired: false,
      });
      expect(
        await db.deletionContinue("staging", { id: job.id, phase: "finalize" }),
      ).toMatchObject({ state: "complete", tables: [] });
      expect(
        await db.deletionContinue("staging", { id: job.id, phase: "finalize" }),
      ).toMatchObject({ state: "complete" });
      expect(
        (await pool.query("SELECT id FROM churches WHERE id=$1", [church]))
          .rowCount,
      ).toBe(0);
      expect(
        (await pool.query("SELECT id FROM profiles WHERE id=$1", [profile]))
          .rowCount,
      ).toBe(0);
      expect(await db.deletionStatus("staging", { id: job.id })).toMatchObject({
        state: "complete",
      });
    } finally {
      await pool.end();
      f.cleanup();
    }
  },
);
