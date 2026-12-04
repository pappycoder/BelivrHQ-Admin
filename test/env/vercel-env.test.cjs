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
