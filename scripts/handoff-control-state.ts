import fs from "node:fs";
import path from "node:path";
import { loadConfig, PROJECTS } from "../src/server/config";
import { handoffControlState } from "../src/server/control-handoff";
import { ControlStore } from "../src/server/store";
async function main() {
  const config = loadConfig();
  if (config.cloud) throw Error();
  // Refuse a live app during the local snapshot/config switch.
  try {
    await fetch(config.origin + "/api/admin/status", {
      signal: AbortSignal.timeout(1500),
    });
    throw Error("APP_RUNNING");
  } catch (error) {
    if (error instanceof Error && error.message === "APP_RUNNING") throw error;
  }
  if (config.storeURL) {
    const store = new ControlStore(config);
    try {
      const state = await store.read();
      console.log(
        JSON.stringify({
          alreadyDurable: true,
          accounts: state.accounts.length,
          project: PROJECTS.staging,
        }),
      );
    } finally {
      await store.close();
    }
    return;
  }
  const file = path.join(config.root, ".env.vercel.json"),
    canonical = JSON.parse(fs.readFileSync(file, "utf8"));
  for (const scope of [canonical.preview, canonical.production]) {
    if (scope?.ADMIN_STATE_KEY && scope.ADMIN_STATE_KEY !== config.key)
      throw Error();
    if (
      scope?.ADMIN_CONTROL_DATABASE_URL &&
      scope.ADMIN_CONTROL_DATABASE_URL !== config.databases.staging.url
    )
      throw Error();
  }
  const backup = path.join(config.stateDir, "env-backups");
  fs.mkdirSync(backup, { recursive: true, mode: 0o700 });
  fs.writeFileSync(
    path.join(backup, "before-durable-state-" + Date.now() + ".json"),
    fs.readFileSync(file),
    { flag: "wx", mode: 0o600 },
  );
  const receipt = await handoffControlState(config, () => {
    canonical.shared.ADMIN_CONTROL_DATABASE_URL = config.databases.staging.url;
    canonical.shared.ADMIN_CONTROL_CA_FILE = config.databases.staging.ca;
    canonical.shared.ADMIN_STATE_KEY = config.key;
    for (const scope of [canonical.preview, canonical.production]) {
      delete scope.ADMIN_CONTROL_DATABASE_URL;
      delete scope.ADMIN_CONTROL_CA_FILE;
      delete scope.ADMIN_STATE_KEY;
    }
    const temp = file + ".handoff.tmp";
    try {
      fs.writeFileSync(temp, JSON.stringify(canonical, null, 2) + "\n", {
        flag: "wx",
        mode: 0o600,
      });
      fs.renameSync(temp, file);
    } finally {
      fs.rmSync(temp, { force: true });
    }
  });
  console.log(JSON.stringify(receipt));
}
main().catch(() => {
  console.error(
    "Account handoff stopped safely. Stop the local app and worker first, then check private configuration and recovery receipts. Preserve any durable-state fence; never fall back to a separate local account store after an uncertain commit. No credentials were logged.",
  );
  process.exitCode = 1;
});
