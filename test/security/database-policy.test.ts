import { it, expect } from "vitest";
import {
  databaseIdentity,
  PROJECTS,
  loadConfig,
} from "../../src/server/config";
import {
  filterSQL,
  redact,
  secretColumn,
  type Table,
  readSchema,
} from "../../src/server/database";
const table: Table = {
  id: "public.members",
  schema: "public",
  name: "members",
  estimatedRows: 1,
  bytes: 1,
  indexBytes: 0,
  deadRows: 0,
  lastAnalyze: null,
  mode: "editable",
  reason: "test",
  rls: true,
  scans: 0,
  indexScans: 0,
  columns: [
    {
      name: "id",
      type: "uuid",
      nullable: false,
      defaultValue: null,
      generated: false,
      primary: true,
      secret: false,
    },
    {
      name: "name",
      type: "text",
      nullable: false,
      defaultValue: null,
      generated: false,
      primary: false,
      secret: false,
    },
    {
      name: "secret_ciphertext",
      type: "text",
      nullable: true,
      defaultValue: null,
      generated: false,
      primary: false,
      secret: true,
    },
    {
      name: "amount",
      type: "numeric",
      nullable: false,
      defaultValue: null,
      generated: false,
      primary: false,
      secret: false,
    },
  ],
};
it("pins both project identities and refuses aliases, transaction poolers and connection overrides", () => {
  const good = `postgresql://postgres:synthetic@db.${PROJECTS.staging}.supabase.co/postgres`;
  expect(databaseIdentity(good, "staging").hostname).toContain(
    PROJECTS.staging,
  );
  for (const bad of [
    good.replace(PROJECTS.staging, PROJECTS.live),
    good.replace("postgres:synthetic@", "postgres:synthetic@evil.example/"),
    good + "?host=evil.example",
    good.replace("/postgres", ":6543/postgres"),
  ])
    expect(() => databaseIdentity(bad, "staging")).toThrow();
});
it("parameterizes filter values and checks identifiers against the catalog", () => {
  const injection = "'; DROP TABLE public.members;--";
  const result = filterSQL(
    table,
    readSchema.parse({
      table: table.id,
      filters: [{ column: "name", operator: "eq", value: injection }],
    }),
  );
  expect(result.sql).not.toContain(injection);
  expect(result.values).toEqual([injection]);
  for (const column of [
    "name; DROP TABLE members",
    "secret_ciphertext",
    "not-a-column",
  ])
    expect(() =>
      filterSQL(
        table,
        readSchema.parse({
          table: table.id,
          filters: [{ column, operator: "eq", value: "test" }],
        }),
      ),
    ).toThrow();
});
it("bounds filters, pages and arrays and uses numeric comparisons for numeric columns", () => {
  expect(() =>
    readSchema.parse({ table: table.id, pageSize: 100000 }),
  ).toThrow();
  expect(() => readSchema.parse({ table: table.id, page: -1 })).toThrow();
  const result = filterSQL(
    table,
    readSchema.parse({
      table: table.id,
      filters: [{ column: "amount", operator: "gt", value: "12.5" }],
    }),
  );
  expect(result.sql).toContain("::numeric");
  expect(() =>
    filterSQL(
      table,
      readSchema.parse({
        table: table.id,
        filters: [
          { column: "amount", operator: "gt", value: "12; DROP TABLE" },
        ],
      }),
    ),
  ).toThrow();
});
it("redacts nested credentials without redacting ordinary names and emails", () => {
  expect(secretColumn("password_hash")).toBe(true);
  expect(secretColumn("data", "bytea")).toBe(true);
  expect(
    redact({
      email: "person@example.test",
      settings: { api_token: "private", name: "A" },
      list: [{ password: "hidden" }],
    }),
  ).toEqual({
    email: "person@example.test",
    settings: { api_token: "[REDACTED]", name: "A" },
    list: [{ password: "[REDACTED]" }],
  });
});
it("fails closed for hosted local state and insecure origins", () => {
  expect(() =>
    loadConfig("/nonexistent", {
      NODE_ENV: "test",
      VERCEL: "1",
      ADMIN_STATE_KEY: "a".repeat(64),
      ADMIN_ORIGIN: "https://admin.example.test",
    }),
  ).toThrow(/durable/);
  expect(() =>
    loadConfig("/nonexistent", {
      NODE_ENV: "test",
      ADMIN_STATE_KEY: "a".repeat(64),
      ADMIN_ORIGIN: "http://public.example.test",
    }),
  ).toThrow(/HTTPS/);
});
