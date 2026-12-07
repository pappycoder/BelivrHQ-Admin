import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { Client, Pool } from "pg";
import { randomUUID } from "node:crypto";
import { fixture } from "./fixture";
import { DatabaseService } from "../../src/server/database";
import { ControlStore } from "../../src/server/store";
import fs from "node:fs";
import path from "node:path";
import { handoffControlState } from "../../src/server/control-handoff";
import { encrypt } from "../../src/server/crypto";
const raw = process.env.ADMIN_TEST_DATABASE_URL;
describe.skipIf(!raw)(
  "disposable PostgreSQL: records, isolation, concurrency and durable state",
  () => {
    const f = raw ? fixture() : null!,
      suffix = randomUUID().replaceAll("-", "").slice(0, 10),
      names = {
        staging: `badmin_${suffix}_staging_test`,
        live: `badmin_${suffix}_live_test`,
      };
    let root: Client, db: DatabaseService;
    const pools: Pool[] = [];
    const local = (database: string) => {
      const u = new URL(raw!);
      u.pathname = "/" + database;
      return { connectionString: u.toString(), ssl: false };
    };
    beforeAll(async () => {
      const url = new URL(raw!);
      expect(["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)).toBe(
        true,
      );
      expect(url.pathname).toMatch(/_admin_test$/);
      if (url.searchParams.has("host"))
        expect(url.searchParams.get("host")).toMatch(
          /^\/tmp\/belivrhq-admin-pg-/,
        );
      root = new Client({ connectionString: raw, ssl: false });
      await root.connect();
      for (const name of Object.values(names)) {
        await root.query(`CREATE DATABASE "${name}"`);
        const client = new Client(local(name));
        await client.connect();
        await client.query(
          `CREATE SCHEMA auth;CREATE SCHEMA storage;CREATE TABLE auth.users(id uuid PRIMARY KEY,encrypted_password text);CREATE TABLE storage.objects(id uuid PRIMARY KEY,metadata jsonb);CREATE TABLE public.members(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text UNIQUE NOT NULL,amount numeric DEFAULT 0,metadata jsonb,created_at timestamptz DEFAULT now());CREATE TABLE public.profile_authenticators(user_id uuid PRIMARY KEY,secret_ciphertext text);`,
        );
        await client.query(
          "INSERT INTO public.members(name,amount,metadata) VALUES($1,$2,$3)",
          [
            name === names.live ? "Live sentinel" : "Staging sentinel",
            12.5,
            JSON.stringify({ name: "public", api_token: "never export" }),
          ],
        );
        await client.end();
      }
      db = new DatabaseService(f.config, (_options, target) => {
        const pool = new Pool(local(names[target]));
        pools.push(pool);
        return pool;
      });
    }, 30000);
    afterAll(async () => {
      await db?.close();
      for (const pool of pools) expect(pool.ended).toBe(true);
      if (root) {
        for (const name of Object.values(names))
          await root.query(`DROP DATABASE IF EXISTS "${name}"`);
        await root.end();
      }
      f.cleanup();
    });
    it("reads acquisition cohorts from the existing environment and excludes fixtures", async () => {
      const c = new Client(local(names.staging));
      await c.connect();
      try {
        await c.query(`CREATE TABLE public.churches(id text PRIMARY KEY,name text,created_at timestamp);
          DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
          IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF; END $$;`);
        // A synthetic read-contract fixture, not an admin migration. Backend owns
        // deployment and RLS verification; this repository must test independently.
        await c.query(`CREATE TABLE public.church_acquisition (
          church_id text PRIMARY KEY REFERENCES public.churches(id),
          referral_source text, referral_other text, campaign jsonb NOT NULL DEFAULT '{}',
          created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP);
          CREATE TABLE public.acquisition_daily (
            day date NOT NULL,event text NOT NULL,campaign_key text NOT NULL,
            campaign jsonb NOT NULL,count integer NOT NULL DEFAULT 0,
            PRIMARY KEY(day,event,campaign_key));`);
        await c.query(`CREATE TABLE public.subscription_payments(church_id text,status text,application_status text,verified_at timestamp);
          ALTER TABLE public.members ADD COLUMN church_id text;
          CREATE TABLE public.attendance(church_id text,created_at timestamp);
          CREATE TABLE public.transactions(church_id text,status text,created_at timestamp);
          INSERT INTO public.churches VALUES ('real','Church',now()-interval '45 days'),('test','BHQ-ACCEPTANCE-fixture',now()-interval '45 days');
          INSERT INTO public.church_acquisition(church_id,referral_source,campaign) VALUES ('real','search','{"source":"google","campaign":"launch"}');
          INSERT INTO public.members(name,church_id,created_at) VALUES ('Acquisition member','real',now()-interval '40 days');
          INSERT INTO public.attendance VALUES ('real',now()-interval '40 days');
          INSERT INTO public.subscription_payments VALUES ('real','success','applied',now()-interval '40 days');
          INSERT INTO public.acquisition_daily(day,event,campaign_key,campaign,count) VALUES ((now() AT TIME ZONE 'UTC')::date,'landing_visit','real','{"source":"google"}',2),((now() AT TIME ZONE 'UTC')::date,'landing_visit','fixture','{"campaign":"BHQ-CAPACITY-fixture"}',9);`);
        const today = new Date().toISOString().slice(0, 10);
        const report = await db.acquisition("staging", {
          start: "2020-01-01",
          end: today,
        });
        expect(report.cohorts).toHaveLength(1);
        expect(report.cohorts[0]).toMatchObject({
          registrations: 1,
          verified_paid_churches: 1,
          activated_within_30_days: 1,
          activation_percent: "100.0",
        });
        expect(report.observations).toHaveLength(1);
        expect(report.observations[0].observations).toBe(2);
        expect(JSON.stringify(report)).not.toContain("Acquisition member");
        await expect(
          db.acquisition("live", { start: "2020-01-01", end: today }),
        ).rejects.toThrow();
      } finally {
        await c.query(
          "DELETE FROM public.members WHERE name='Acquisition member'",
        );
        await c.end();
      }
    });
    it("inventories managed schemas without exposing managed Auth rows", async () => {
      const overview = await db.overview("staging");
      expect(overview.tableCount).toBeGreaterThan(0);
      const catalog = overview.tables;
      expect(catalog.find((t) => t.id === "auth.users")!.mode).toBe("metadata");
      expect(
        catalog.find((t) => t.id === "public.profile_authenticators")!.mode,
      ).toBe("readonly");
      await expect(
        db.records("staging", { table: "auth.users" }),
      ).rejects.toThrow(/metrics only/);
    });
    it("refreshes exact overview counts despite stale planner estimates, without changing provider statistics", async () => {
      const c = new Client(local(names.staging));
      await c.connect();
      try {
        const before = await db.overview("staging");
        await c.query(
          "INSERT INTO public.members(name) VALUES('Exact-count fixture')",
        );
        const estimated = await db.overview("staging");
        const exact = await db.overview("staging", true);
        expect(
          estimated.tables.find((t) => t.id === "public.members")!
            .estimatedRows,
        ).toBe(
          before.tables.find((t) => t.id === "public.members")!.estimatedRows,
        );
        expect(exact.countKind).toBe("exact");
        expect(
          exact.tables.find((t) => t.id === "public.members")!.exactRows,
        ).toBe(
          Number(
            (await c.query("SELECT count(*) AS count FROM public.members"))
              .rows[0].count,
          ),
        );
        expect(exact.exactRows).toBe(
          exact.tables.reduce((n, t) => n + t.exactRows!, 0),
        );
        expect(exact.tables.find((t) => t.id === "auth.users")!.mode).toBe(
          "metadata",
        );
      } finally {
        await c.query(
          "DELETE FROM public.members WHERE name='Exact-count fixture'",
        );
        await c.end();
      }
    });
    it("filters actual SQL safely, redacts nested secrets and preserves source identity", async () => {
      const result = await db.records("staging", {
        table: "public.members",
        filters: [{ column: "name", operator: "contains", value: "Staging" }],
      });
      expect(result.rows).toHaveLength(1);
      expect(result.rows[0].values.metadata).toEqual({
        name: "public",
        api_token: "[REDACTED]",
      });
      const injected = await db.records("staging", {
        table: "public.members",
        filters: [
          {
            column: "name",
            operator: "eq",
            value: "'; DROP TABLE public.members;--",
          },
        ],
      });
      expect(injected.rows).toHaveLength(0);
      expect(
        (await db.records("live", { table: "public.members" })).rows[0].values
          .name,
      ).toBe("Live sentinel");
    });
    it("refreshes exact counts and filtered rows despite a zero planner estimate", async () => {
      const query = {
        table: "public.members",
        filters: [
          { column: "name", operator: "eq", value: "Count refresh fixture" },
        ],
      };
      const before = await db.records("staging", query);
      expect(before.table.estimatedRows).toBe(0);
      expect(before.totalRows).toBe(1);
      expect(before.matchedRows).toBe(0);
      await db.mutate("staging", {
        operation: "create",
        table: query.table,
        values: { name: "Count refresh fixture" },
      });
      const after = await db.records("staging", query);
      try {
        expect(after.table.estimatedRows).toBe(0);
        expect(after.totalRows).toBe(2);
        expect(after.matchedRows).toBe(1);
        expect(after.rows).toHaveLength(1);
        const page = await db.records("staging", {
          table: query.table,
          pageSize: 1,
        });
        expect(page.totalRows).toBe(2);
        expect(page.matchedRows).toBe(2);
        expect(page.hasMore).toBe(true);
        const injection = await db.records("staging", {
          table: query.table,
          filters: [{ column: "name", operator: "eq", value: "' OR 1=1; --" }],
        });
        expect(injection.totalRows).toBe(2);
        expect(injection.matchedRows).toBe(0);
        expect(injection.rows).toHaveLength(0);
      } finally {
        await db.mutate("staging", {
          operation: "delete",
          table: query.table,
          rows: after.rows,
        });
      }
    });
    it("creates, updates and deletes staging business records with row versions", async () => {
      await db.mutate("staging", {
        operation: "create",
        table: "public.members",
        values: {
          name: "Created safely",
          amount: "42.5",
          metadata: { safe: true },
        },
      });
      const created = (
        await db.records("staging", {
          table: "public.members",
          filters: [
            { column: "name", operator: "eq", value: "Created safely" },
          ],
        })
      ).rows[0];
      expect(created.values.metadata).toEqual({ safe: true });
      await db.mutate("staging", {
        operation: "update",
        table: "public.members",
        rows: [created],
        values: { name: "Updated safely" },
      });
      await expect(
        db.mutate("staging", {
          operation: "delete",
          table: "public.members",
          rows: [created],
        }),
      ).rejects.toThrow(/changed/);
      const updated = (
        await db.records("staging", {
          table: "public.members",
          filters: [
            { column: "name", operator: "eq", value: "Updated safely" },
          ],
        })
      ).rows[0];
      await db.mutate("staging", {
        operation: "delete",
        table: "public.members",
        rows: [updated],
      });
      expect(
        (await db.records("live", { table: "public.members" })).rows,
      ).toHaveLength(1);
    });
    it("rolls back a bulk mutation if any selected row is stale", async () => {
      const original = (
        await db.records("staging", { table: "public.members" })
      ).rows[0];
      await expect(
        db.mutate("staging", {
          operation: "update",
          table: "public.members",
          values: { amount: "99" },
          rows: [original, { key: { id: randomUUID() }, version: "0" }],
        }),
      ).rejects.toThrow(/changed/);
      expect(
        (await db.records("staging", { table: "public.members" })).rows[0]
          .values.amount,
      ).toBe("12.5");
    });
    it("refuses secret writes, unknown columns and protected tables", async () => {
      await expect(
        db.mutate("staging", {
          operation: "create",
          table: "public.profile_authenticators",
          values: { secret_ciphertext: "bad" },
        }),
      ).rejects.toThrow();
      await expect(
        db.mutate("staging", {
          operation: "create",
          table: "public.members",
          values: { "name) DROP TABLE public.members": "bad" },
        }),
      ).rejects.toThrow();
    });
    it("provides table growth and index/column metrics from actual catalogs", async () => {
      const result = await db.analytics("staging", "public.members");
      expect(result.indexes.length).toBeGreaterThan(0);
      expect(
        result.growth.reduce((n, r) => n + Number(r.count), 0),
      ).toBeGreaterThan(0);
    });
    it("serializes encrypted control-state updates across independent connections", async () => {
      const initial = await f.store.read(),
        client = new Client(local(names.staging));
      await client.connect();
      await client.query(
        "CREATE SCHEMA belivrhq_admin;CREATE TABLE belivrhq_admin.control_state(id int PRIMARY KEY,payload bytea NOT NULL,worker_seen bigint DEFAULT 0,revision bigint DEFAULT 1,updated_at timestamptz DEFAULT now())",
      );
      await client.query(
        "INSERT INTO belivrhq_admin.control_state(id,payload) VALUES(1,$1)",
        [encrypt(initial, f.config.key)],
      );
      await client.end();
      const config = { ...f.config, storeURL: f.config.databases.staging.url };
      const a = new ControlStore(config, () => new Pool(local(names.staging))),
        b = new ControlStore(config, () => new Pool(local(names.staging)));
      try {
        await Promise.all([
          a.mutate((s) => {
            s.bootstrapExpiresAt++;
          }),
          b.mutate((s) => {
            s.bootstrapExpiresAt++;
          }),
        ]);
        expect((await a.read()).bootstrapExpiresAt).toBe(
          initial.bootstrapExpiresAt + 2,
        );
        const copied = await a.read();
        copied.accounts[0].disabled = true;
        expect((await a.read()).accounts[0].disabled).toBe(false);
        await b.mutate((s) => {
          s.accounts[0].name = "Current access revision";
        });
        expect((await a.read()).accounts[0].name).toBe(
          "Current access revision",
        );
        const heartbeat = await a.startBackupHeartbeat();
        try {
          await heartbeat.pulse();
          expect(await b.backupWorkerOnline()).toBe(true);
          expect((await b.read()).workerSeen).toBe(0);
          await expect(b.startBackupHeartbeat()).rejects.toThrow(
            /already active/,
          );
        } finally {
          await heartbeat.close();
        }
        expect(await b.backupWorkerOnline()).toBe(false);
        const observed = new Pool(local(names.staging)),
          queries = vi.spyOn(observed, "query"),
          watcher = new ControlStore(config, () => observed);
        try {
          await watcher.workerSnapshot();
          queries.mockClear();
          await watcher.workerSnapshot();
          expect(
            queries.mock.calls
              .map((call) => String(call[0]))
              .some((sql) => sql.includes("payload")),
          ).toBe(false);
          await a.mutate((state) => {
            state.accounts[0].name = "Durable revision changed";
          });
          expect((await watcher.workerSnapshot()).accounts[0].name).toBe(
            "Durable revision changed",
          );
          expect(
            queries.mock.calls
              .map((call) => String(call[0]))
              .some((sql) => sql.includes("payload")),
          ).toBe(true);
        } finally {
          await watcher.close();
        }
      } finally {
        await a.close();
        await b.close();
      }
    });
    it("hands off the identical encrypted owner account, refuses overwrite and disables local fallback", async () => {
      const client = new Client(local(names.staging));
      await client.connect();
      await client.query("DROP SCHEMA belivrhq_admin CASCADE");
      await client.query(
        "DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF; IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF; END $$;",
      );
      await client.end();
      const initial = await f.store.read(),
        before = fs.readFileSync(
          path.join(f.config.stateDir, "admin-state.enc"),
        );
      const config = { ...f.config, root: process.cwd() };
      let persisted = false;
      const factory = () => new Pool(local(names.staging));
      await expect(
        handoffControlState(
          config,
          () => {
            throw Error("Simulated private configuration write failure");
          },
          factory,
        ),
      ).rejects.toThrow(/write failure/);
      await expect(f.store.read()).rejects.toThrow(/moved to durable/);
      const receipt = await handoffControlState(
        config,
        () => {
          persisted = true;
        },
        factory,
      );
      expect(persisted).toBe(true);
      expect(receipt.accounts).toBe(1);
      const durable = new ControlStore(
        { ...config, storeURL: config.databases.staging.url },
        factory,
      );
      try {
        const remote = await durable.read();
        expect(remote.accounts).toEqual(initial.accounts);
        expect(remote.accounts[0].password).toBe(initial.accounts[0].password);
        expect(remote.accounts[0].secret).toBe(initial.accounts[0].secret);
        await expect(f.store.read()).rejects.toThrow(/moved to durable/);
        expect(
          fs.readFileSync(path.join(f.config.stateDir, "admin-state.enc")),
        ).toEqual(before);
        await durable.mutate((state) => {
          state.accounts[0].name = "Updated durable owner";
        });
        await expect(
          handoffControlState(config, () => {}, factory),
        ).rejects.toThrow(/Refusing to overwrite/);
        expect(
          fs.existsSync(
            path.join(f.config.stateDir, "durable-control-state.json"),
          ),
        ).toBe(true);
        await expect(f.store.read()).rejects.toThrow(/moved to durable/);
      } finally {
        await durable.close();
      }
    });
  },
);
