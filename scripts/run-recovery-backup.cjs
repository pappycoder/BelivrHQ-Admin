"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  { createRequire } = require("node:module");
// Fixed paths only. This adapter contains no restore/copy operation and never
// accepts credentials, SQL, destination paths or arbitrary arguments from a browser.
async function run({ backendRoot, pgBin, environment, createdAt }) {
  if (
    !["live", "staging"].includes(environment) ||
    !Number.isFinite(Date.parse(createdAt)) ||
    Date.now() - Date.parse(createdAt) > 10 * 60000 ||
    Date.parse(createdAt) > Date.now()
  )
    throw Error("Backup authorization expired.");
  const root = fs.realpathSync(backendRoot),
    backend = createRequire(path.join(root, "package.json"));
  const { PROJECTS, connection, privateDirectory, loadCredentials } = backend(
    "./scripts/ops/staging-copy.cjs",
  );
  if (
    PROJECTS.live !== "wghdeciprsbeinglusbj" ||
    PROJECTS.staging !== "knmlbctuukwsrxdwndst"
  )
    throw Error("Recovery engine project mismatch.");
  const credentials = backend(
    "./scripts/ops/staging-copy-config.cjs",
  ).loadCopyConfig(
    path.join(root, ".ops/staging-copy.credentials.json"),
    path.join(root, ".env.vercel.json"),
  );
  const vault = backend("./scripts/ops/staging-copy-vault.cjs").createVault(
    path.join(root, ".ops/staging-copy.backup-key"),
  );
  try {
    const target = connection(environment, credentials[environment]);
    const driver = backend(
      "./scripts/ops/staging-copy-driver.cjs",
    ).createDriver({ bin: pgBin || credentials.POSTGRES_BIN || "", vault });
    const info = await driver.inspect(target);
    const policy = loadCredentials(
      path.join(root, ".ops/staging-copy.cost.json"),
    );
    // The confirmed UI attests Free plans, but never increases the locally approved budget.
    backend("./scripts/ops/staging-copy-cost.cjs").checkCost(
      { ...policy, checkedAt: createdAt },
      environment,
      info,
      info,
    );
    const destination = privateDirectory(
      path.join(root, ".ops/admin-recovery-backups"),
    );
    driver.checkSpace(destination, info, info);
    const bundle = await driver.snapshot(target, destination);
    await driver.verifyBundle(bundle);
    const zip = require("./backup-zip.cjs").makeZip(
      bundle.encryptedDirectory,
      environment,
    );
    return {
      encryptedZip: zip.toString("base64"),
      createdAt: bundle.manifest.createdAt,
    };
  } finally {
    vault.cleanup();
  }
}
if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.length !== 4) process.exitCode = 1;
  else
    run({
      backendRoot: args[0],
      pgBin: args[1],
      environment: args[2],
      createdAt: args[3],
    })
      .then((result) => console.log(JSON.stringify(result)))
      .catch(() => {
        console.error(
          "Backup failed. Check private worker configuration and retained encrypted archives; no restore was attempted. Archives over 8 MiB remain on the worker.",
        );
        process.exitCode = 1;
      });
}
module.exports = { run };
