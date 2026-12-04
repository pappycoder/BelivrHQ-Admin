#!/usr/bin/env node
"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const root = path.resolve(__dirname, ".."),
  directory = path.join(root, ".ops"),
  configFile = path.join(root, ".env.vercel.json");
function secure(file) {
  const s = fs.lstatSync(file);
  if (s.isSymbolicLink() || s.mode & 0o077)
    throw Error(
      "Private setup files must be owned locally with mode 0600 (directories 0700).",
    );
}
function seal(data, key) {
  const iv = crypto.randomBytes(12),
    c = crypto.createCipheriv("aes-256-gcm", Buffer.from(key, "hex"), iv);
  const body = Buffer.concat([c.update(JSON.stringify(data)), c.final()]);
  return Buffer.concat([Buffer.from("BLVRAD01"), iv, body, c.getAuthTag()]);
}
try {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  secure(directory);
  if (!fs.existsSync(configFile)) {
    const backend = path.resolve(root, "../BelivrHQ-Backend");
    let config = {},
      credentials = {};
    const canonical = path.join(backend, ".env.vercel.json"),
      copy = path.join(backend, ".ops/staging-copy.credentials.json");
    if (fs.existsSync(canonical)) {
      secure(canonical);
      config = JSON.parse(fs.readFileSync(canonical));
    }
    if (fs.existsSync(copy)) {
      secure(copy);
      credentials = JSON.parse(fs.readFileSync(copy));
    }
    const shared = {
      ADMIN_STATE_KEY: crypto.randomBytes(32).toString("hex"),
      ADMIN_STATE_DIR: ".ops",
      ADMIN_CONTROL_DATABASE_URL: "",
      ADMIN_CONTROL_CA_FILE: "config/certs/supabase-root.crt",
      BACKEND_COPY_ROOT: backend,
      POSTGRES_BIN: "/tmp/belivrhq-pg17/usr/lib/postgresql/17/bin",
    };
    for (const [role, scope] of [
      ["staging", "preview"],
      ["live", "production"],
    ]) {
      const values = { ...config.shared, ...config[scope] };
      shared[role.toUpperCase() + "_DATABASE_URL"] =
        values.DATABASE_URL || credentials[role]?.DATABASE_URL || "";
      shared[role.toUpperCase() + "_CA_FILE"] =
        "config/certs/supabase-root.crt";
    }
    fs.writeFileSync(
      configFile,
      JSON.stringify(
        {
          shared,
          preview: {
            ADMIN_ORIGIN: "http://127.0.0.1:3002",
            ADMIN_ENVIRONMENTS: "staging,live",
          },
          production: { ADMIN_ORIGIN: "", ADMIN_ENVIRONMENTS: "staging,live" },
        },
        null,
        2,
      ) + "\n",
      { flag: "wx", mode: 0o600 },
    );
  }
  secure(configFile);
  const config = JSON.parse(fs.readFileSync(configFile));
  if (!/^[a-f0-9]{64}$/i.test(config.shared?.ADMIN_STATE_KEY || ""))
    throw Error("Configure a private 32-byte hexadecimal ADMIN_STATE_KEY.");
  const stateFile = path.join(directory, "admin-state.enc");
  if (!fs.existsSync(stateFile)) {
    const raw = crypto.randomBytes(32).toString("base64url");
    const state = {
      version: 1,
      bootstrapHash: crypto.createHash("sha256").update(raw).digest("hex"),
      bootstrapExpiresAt: Date.now() + 24 * 60 * 60 * 1000,
      accounts: [],
      sessions: [],
      invites: [],
      enrollments: [],
      challenges: [],
      audit: [],
      jobs: [],
      attempts: {},
      observations: {},
      workerSeen: 0,
    };
    fs.writeFileSync(stateFile, seal(state, config.shared.ADMIN_STATE_KEY), {
      flag: "wx",
      mode: 0o600,
    });
    fs.writeFileSync(path.join(directory, "bootstrap-token"), raw + "\n", {
      flag: "wx",
      mode: 0o600,
    });
  }
  console.log(
    "Private setup prepared. Open .ops/bootstrap-token locally and claim the first owner at http://127.0.0.1:3002. No token or password was logged. Existing setup was preserved.",
  );
} catch {
  console.error(
    "Private setup stopped. Check file permissions, existing key configuration and local paths. No secret values were logged.",
  );
  process.exitCode = 1;
}
