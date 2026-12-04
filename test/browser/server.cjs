// Isolated synthetic control state. Both actual database connections are disabled.
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  { spawn } = require("node:child_process");
const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "belivrhq-admin-browser-"),
  ),
  key = crypto.randomBytes(32),
  salt = crypto.randomBytes(16).toString("hex");
const hash = (s) => crypto.createHash("sha256").update(s).digest("hex");
const testTitles = [
  ...fs
    .readFileSync(path.join(__dirname, "dashboard.e2e.ts"), "utf8")
    .matchAll(/test\(\s*"([^"]+)"/g),
].map((m) => m[1]);
const account = {
  id: "a1111111-1111-4111-8111-111111111111",
  email: "owner@example.test",
  name: "Browser Test Owner",
  role: "owner",
  environments: ["staging", "live"],
  password:
    salt +
    ":" +
    crypto
      .scryptSync("Synthetic browser password 2026!", salt, 64, {
        N: 32768,
        r: 8,
        p: 1,
        maxmem: 64 * 1024 * 1024,
      })
      .toString("hex"),
  secret: "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PX",
  lastCounter: -1,
  recovery: testTitles.map((title) =>
    hash("browser-recovery-" + hash(title).slice(0, 20)),
  ),
  disabled: false,
  createdAt: new Date().toISOString(),
};
const state = {
  version: 1,
  bootstrapHash: "",
  bootstrapExpiresAt: 0,
  accounts: [account],
  sessions: [],
  invites: [],
  enrollments: [],
  audit: [],
  jobs: [],
  challenges: [],
  attempts: {},
  observations: {},
  workerSeen: 0,
};
const iv = crypto.randomBytes(12),
  cipher = crypto.createCipheriv("aes-256-gcm", key, iv),
  bytes = Buffer.concat([cipher.update(JSON.stringify(state)), cipher.final()]);
fs.writeFileSync(
  path.join(directory, "admin-state.enc"),
  Buffer.concat([Buffer.from("BLVRAD01"), iv, bytes, cipher.getAuthTag()]),
  { mode: 0o600 },
);
const app = spawn(
  process.execPath,
  [
    require.resolve("next/dist/bin/next"),
    "dev",
    "--hostname",
    "127.0.0.1",
    "--port",
    "3102",
  ],
  {
    stdio: "inherit",
    shell: false,
    env: {
      ...process.env,
      ADMIN_TEST_BUILD_DIRECTORY: ".next-browser",
      ADMIN_ORIGIN: "http://127.0.0.1:3102",
      ADMIN_STATE_DIR: directory,
      ADMIN_STATE_KEY: key.toString("hex"),
      ADMIN_CONTROL_DATABASE_URL: "",
      RESEND_API_KEY: "",
      LIVE_SUPABASE_SERVICE_ROLE_KEY: "",
      STAGING_SUPABASE_SERVICE_ROLE_KEY: "",
      LIVE_DATABASE_URL: "",
      STAGING_DATABASE_URL: "",
      ADMIN_ENVIRONMENTS: "staging,live",
    },
  },
);
let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  app.kill("SIGTERM");
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
app.on("exit", (code) => {
  fs.rmSync(directory, { recursive: true, force: true });
  process.exitCode = code || 0;
});
