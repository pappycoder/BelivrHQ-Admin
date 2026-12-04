import { expect, it } from "vitest";
import { loadProvisioningRuntime } from "../../src/server/provisioning-runtime";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

it("ships the application provisioning runtime without a sibling backend checkout or database connection", () => {
  const runtime = loadProvisioningRuntime();
  expect(runtime.PrismaClient).toBeTypeOf("function");
  expect(runtime.PrismaPg).toBeTypeOf("function");
  expect(runtime.createClient).toBeTypeOf("function");
  expect(runtime.engine).toHaveProperty("validateAdmin", expect.any(Function));
  expect(runtime.engine.provisionAdmin).toBeTypeOf("function");
  expect(Object.keys(runtime.engine).sort()).toEqual([
    "provisionAdmin",
    "validateAdmin",
  ]);
});

it("retains the reviewed schema and excludes application migrations", () => {
  const source = JSON.parse(
    readFileSync("config/provisioning-source.json", "utf8"),
  );
  expect(
    createHash("sha256")
      .update(readFileSync("prisma/schema.prisma"))
      .digest("hex"),
  ).toBe(source.schemaSHA256);
  expect(
    createHash("sha256")
      .update(readFileSync("vendor/application-provisioning.cjs"))
      .digest("hex"),
  ).toBe(source.bundledSHA256);
  expect(source.adminRunsMigrations).toBe(false);
  expect(source.migrationsOwnedBy).toBe("BelivrHQ-Backend");
});
