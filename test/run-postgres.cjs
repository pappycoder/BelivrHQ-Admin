// Disposable local PostgreSQL only. Never connects to a configured Supabase project.
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  { spawnSync } = require("node:child_process");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "belivrhq-admin-pg-"));
const bin =
  process.env.ADMIN_TEST_PG_BIN ||
  "/tmp/belivrhq-pg17/usr/lib/postgresql/17/bin";
const data = path.join(root, "data");
let started = false;
function run(name, args) {
  const r = spawnSync(path.join(bin, name), args, {
    encoding: "utf8",
    timeout: 30000,
  });
  if (r.status !== 0 || r.error)
    throw Error("Disposable PostgreSQL setup failed.");
  return r;
}
try {
  run("initdb", [
    "-D",
    data,
    "-U",
    "postgres",
    "--auth=trust",
    "--no-locale",
    "--encoding=UTF8",
  ]);
  run("pg_ctl", [
    "-D",
    data,
    "-l",
    path.join(root, "postgres.log"),
    "-o",
    `-k ${root} -h '' -p 5547 -F`,
    "-w",
    "start",
  ]);
  started = true;
  run("createdb", [
    "-h",
    root,
    "-p",
    "5547",
    "-U",
    "postgres",
    "belivrhq_admin_test",
  ]);
  const url = new URL(
    "postgresql://postgres@localhost:5547/belivrhq_admin_test",
  );
  url.searchParams.set("host", root);
  const result = spawnSync(
    process.execPath,
    [
      path.join(
        path.dirname(require.resolve("vitest/package.json")),
        "vitest.mjs",
      ),
      "run",
      "test/security/postgres.test.ts",
      "test/security/account-monitor-postgres.test.ts",
    ],
    {
      stdio: "inherit",
      timeout: 120000,
      env: { ...process.env, ADMIN_TEST_DATABASE_URL: url.toString() },
    },
  );
  process.exitCode = result.status ?? 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  if (started) run("pg_ctl", ["-D", data, "-m", "immediate", "-w", "stop"]);
  fs.rmSync(root, { recursive: true, force: true });
}
