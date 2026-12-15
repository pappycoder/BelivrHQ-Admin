import { it, expect } from "vitest";
import { Client } from "pg";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { accountUsage, accountHistory } from "../../src/server/account-monitor";
const raw = process.env.ADMIN_TEST_DATABASE_URL;
it.skipIf(!raw)(
  "reads accurate, isolated and paginated usage/history inside a real read-only PostgreSQL snapshot",
  async () => {
    const url = new URL(raw!);
    expect(["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)).toBe(
      true,
    );
    expect(url.pathname).toMatch(/_admin_test$/);
    if (url.searchParams.has("host"))
      expect(url.searchParams.get("host")).toMatch(
        /^\/tmp\/belivrhq-admin-pg-/,
      );
    const root = new Client({ connectionString: url.toString(), ssl: false });
    const database = "monitor_" + randomUUID().replaceAll("-", "") + "_test";
    await root.connect();
    let client: Client | undefined;
    try {
      await root.query(`CREATE DATABASE "${database}"`);
      url.pathname = "/" + database;
      client = new Client({ connectionString: url.toString(), ssl: false });
      await client.connect();
      await client.query(
        fs.readFileSync(
          path.join(
            process.cwd(),
            "test/security/account-monitor-contract.sql",
          ),
          "utf8",
        ),
      );
      const id = "a1111111-1111-4111-8111-111111111111",
        other = "b1111111-1111-4111-8111-111111111111";
      const seed = async (sql: string, args: string[]) => {
        for (const statement of sql.split(";").filter((s) => s.trim())) {
          if (statement.includes("$2") && !statement.includes("$1"))
            await client!.query(statement.replaceAll("$2", "$1"), [args[1]]);
          else
            await client!.query(
              statement,
              statement.includes("$2") ? args : [args[0]],
            );
        }
      };
      await client.query(
        `INSERT INTO churches VALUES($1,'Grace Church',now()-interval '3 months',NULL),($2,'Other Church',now(),NULL);
    `,
        [id, other],
      );
      await client.query(
        `INSERT INTO platform_subscriptions VALUES($1,'essentials','monthly',now()+interval '1 month',now()-interval '2 months',now()-interval '3 months',NULL,NULL,NULL);
    `,
        [id],
      );
      await client.query(
        `INSERT INTO church_usage_anchors VALUES($1,date_trunc('month',now())-interval '1 day');
    `,
        [id],
      );
      await seed(
        `INSERT INTO members VALUES($1,NULL),($1,now()),($2,NULL); INSERT INTO profiles VALUES($1,ARRAY['church_admin'],'admin@example.test');
    INSERT INTO staff_invitation_reservations VALUES($1,'staff@example.test',now()+interval '1 hour'),($1,'expired@example.test',now()-interval '1 hour');
    INSERT INTO media_assets VALUES('published',$1,1000); INSERT INTO church_upload_reservations VALUES('published',$1,5000),('held',$1,5000);
    INSERT INTO church_usage_ledger VALUES($1,'email_sends',7,date_trunc('month',now())-interval '1 day'),($1,'email_sends',99,date_trunc('month',now())-interval '2 months');
    INSERT INTO forms VALUES($1,'[{},{}]'); INSERT INTO billing_mandates VALUES($1,false,'cancelled',now()-interval '1 month',now(),now(),'completed','NEVER_RETURN_TOKEN');`,
        [id, other],
      );
      for (const [
        key,
        table,
        kind,
        amount,
        feature,
        scope,
        predicate,
        limit,
      ] of [
        ["members", "members", "records", "1", null, "church_id", "TRUE", 100],
        [
          "staff",
          "profiles",
          "records",
          "1",
          null,
          "church_id",
          "cardinality(role)>0",
          2,
        ],
        [
          "storage",
          "media_assets",
          "bytes",
          "size_bytes",
          null,
          "church_id",
          "TRUE",
          100000000,
        ],
        [
          "email_sends",
          "messages",
          "monthly",
          "1",
          "email",
          "church_id",
          "TRUE",
          0,
        ],
        [
          "form_fields",
          "forms",
          "per_record",
          "jsonb_array_length(fields)",
          "forms",
          "church_id",
          "TRUE",
          0,
        ],
      ])
        await client.query("INSERT INTO plan_usage_policies VALUES($1,$2)", [
          key,
          JSON.stringify({
            table,
            kind,
            amount,
            feature,
            scope,
            predicate,
            label: key,
            group: "Test",
            limits: { essentials: limit },
          }),
        ]);
      await seed(
        `INSERT INTO subscription_payments SELECT $1,'payment-'||g,now()-make_interval(days=>g),CASE WHEN g%2=0 THEN now() ELSE NULL END,'essentials','monthly','renewal',5,'USD',CASE WHEN g%2=0 THEN 'success' ELSE 'failed' END,CASE WHEN g%2=0 THEN 'applied' ELSE 'pending' END,NULL,now()+interval '1 month' FROM generate_series(1,27) g;
    INSERT INTO subscription_payments VALUES($2,'foreign-payment',now(),now(),'network','annual','renewal',228,'USD','success','applied',NULL,now());`,
        [id, other],
      );
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      await client.query("SET LOCAL TIME ZONE 'UTC'");
      const connection = client as unknown as import("pg").PoolClient;
      const overview = await accountUsage(connection, {
        search: "Grace",
        page: 0,
      });
      expect(overview.total).toBe(1);
      expect(overview.accounts[0]).toMatchObject({
        members_used: "2",
        staff_used: "2",
        storage_used: "10000",
        plan: "essentials",
      });
      const details = await accountHistory(connection, {
        churchId: id,
        page: 0,
      });
      expect(
        details.resources.find((r) => r.resource === "email_sends"),
      ).toMatchObject({ used: "7", accessible: false });
      expect(
        details.resources.find((r) => r.resource === "form_fields"),
      ).toMatchObject({ used: "2" });
      expect(details.payments).toHaveLength(25);
      expect(details.hasMore).toBe(true);
      expect(details.payments[0].amount).toBe(5);
      expect(JSON.stringify(details)).not.toMatch(
        /NEVER_RETURN_TOKEN|foreign-payment/,
      );
      const older = await accountHistory(connection, { churchId: id, page: 1 });
      expect(older.payments).toHaveLength(2);
      expect(older.hasMore).toBe(false);
      expect(
        await accountUsage(connection, { search: "%' OR true--", page: 0 }),
      ).toMatchObject({ accounts: [], total: 0 });
      await client.query("ROLLBACK");
    } finally {
      await client?.end();
      await root.query(`DROP DATABASE IF EXISTS "${database}"`);
      await root.end();
    }
  },
  30000,
);
