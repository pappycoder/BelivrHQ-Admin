const { test } = require("node:test");
const assert = require("node:assert/strict");
const { plan } = require("../../scripts/vercel-env.cjs");
test("merges shared and scoped configuration while withholding local-only runner paths", () => {
  const config = {
    shared: {
      ADMIN_STATE_KEY: "a".repeat(64),
      BACKEND_COPY_ROOT: "/private/local",
      POSTGRES_BIN: "/private/tools",
      ADMIN_STATE_DIR: ".ops",
    },
    preview: { ADMIN_ORIGIN: "http://127.0.0.1:3002" },
    production: { ADMIN_ORIGIN: "https://admin.example.test" },
  };
  const result = plan(config, "preview");
  assert.equal(result.find((x) => x.name === "ADMIN_STATE_KEY").type, "secret");
  assert.equal(result.find((x) => x.name === "ADMIN_ORIGIN").type, "config");
  assert.equal(
    result.some((x) => x.name === "BACKEND_COPY_ROOT"),
    false,
  );
  assert.equal(
    result.find((x) => x.name === "ADMIN_ORIGIN").value,
    "http://127.0.0.1:3002",
  );
});
test("never pushes redacted values, client-prefixed credentials or multiline assignments", () => {
  for (const shared of [
    { ADMIN_STATE_KEY: "[SENSITIVE]" },
    { ADMIN_STATE_KEY: "[ENCRYPTED]" },
    { NEXT_PUBLIC_DATABASE_URL: "private" },
    { ADMIN_STATE_KEY: "line\nbreak" },
  ])
    assert.throws(() =>
      plan({ shared, preview: {}, production: {} }, "production"),
    );
});

test("hosted Preview receives no live credentials while Production keeps owner-selected access", () => {
  const config = {
    shared: {
      LIVE_DATABASE_URL: "private-live",
      LIVE_SUPABASE_SERVICE_ROLE_KEY: "private-live-key",
      STAGING_DATABASE_URL: "private-staging",
    },
    preview: {},
    production: {},
  };
  assert.equal(
    plan(config, "preview").some((x) => x.name.startsWith("LIVE_")),
    false,
  );
  assert.equal(
    plan(config, "preview").some((x) => x.name === "STAGING_DATABASE_URL"),
    true,
  );
  assert.equal(
    plan(config, "production").some((x) => x.name === "LIVE_DATABASE_URL"),
    true,
  );
});
