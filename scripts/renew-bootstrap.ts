import fs from "node:fs";
import path from "node:path";
import { randomBytes, createHash } from "node:crypto";
import { loadConfig } from "../src/server/config";
import { ControlStore } from "../src/server/store";
async function main() {
  const config = loadConfig();
  if (config.cloud || config.storeURL)
    throw Error("Bootstrap renewal requires the original local setup.");
  const tokenFile = path.join(config.stateDir, "bootstrap-token");
  if (fs.existsSync(tokenFile)) {
    const stat = fs.lstatSync(tokenFile);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.mode & 0o077)
      throw Error("Bootstrap token must be a private regular file.");
  }
  const store = new ControlStore(config),
    token = randomBytes(32).toString("base64url");
  try {
    await store.mutate((state) => {
      if (state.accounts.length)
        throw Error(
          "Existing administrator accounts prevent bootstrap renewal.",
        );
      state.bootstrapHash = createHash("sha256").update(token).digest("hex");
      state.bootstrapExpiresAt = Date.now() + 24 * 60 * 60 * 1000;
      state.enrollments = [];
    });
    fs.writeFileSync(tokenFile, token + "\n", { mode: 0o600 });
    console.log(
      "Unclaimed local bootstrap renewed for 24 hours. Open .ops/bootstrap-token privately; no token was logged.",
    );
  } finally {
    await store.close();
  }
}
main().catch(() => {
  console.error(
    "Bootstrap renewal refused. Stop the local app/worker, confirm there are no administrator accounts, and check private setup permissions. Existing owners cannot be reset with this command.",
  );
  process.exitCode = 1;
});
