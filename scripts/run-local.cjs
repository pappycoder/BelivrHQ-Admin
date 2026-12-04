#!/usr/bin/env node
"use strict";
const { spawn } = require("node:child_process"),
  path = require("node:path"),
  fs = require("node:fs");
const root = path.resolve(__dirname, "..");
if (!fs.existsSync(path.join(root, ".ops/admin-state.enc"))) {
  console.error(
    "Run npm run admin:init first, then claim your owner account in the browser.",
  );
  process.exit(1);
}
const mode = process.argv[2];
if (!["dev", "start"].includes(mode)) process.exit(1);
const localEnv = {
  ...process.env,
  ADMIN_ORIGIN: "http://127.0.0.1:3002",
  ADMIN_ENVIRONMENTS: process.env.ADMIN_ENVIRONMENTS || "staging,live",
};
const worker = spawn(
  process.execPath,
  [
    require.resolve("ts-node/dist/bin.js"),
    "--transpile-only",
    "--project",
    path.join(root, "tsconfig.scripts.json"),
    path.join(root, "scripts/worker.ts"),
  ],
  { cwd: root, stdio: "inherit", shell: false, env: localEnv },
);
const app = spawn(
  process.execPath,
  [
    require.resolve("next/dist/bin/next"),
    mode,
    "--hostname",
    "127.0.0.1",
    "--port",
    "3002",
  ],
  { cwd: root, stdio: "inherit", shell: false, env: localEnv },
);
let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  app.kill("SIGTERM");
  worker.kill("SIGTERM");
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
app.on("exit", (code) => {
  if (!stopping) {
    stopping = true;
    worker.kill("SIGTERM");
    process.exitCode = code || 0;
  }
});
worker.on("exit", (code) => {
  if (!stopping && code) {
    console.error(
      "Local transfer worker stopped. Database transfers remain unavailable until it restarts.",
    );
  }
});
