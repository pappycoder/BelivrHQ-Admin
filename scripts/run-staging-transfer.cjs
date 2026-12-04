// Local worker adapter: reuse the tested backend engine; no SQL-copy implementation here.
"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  { createRequire } = require("node:module");
async function run({ backendRoot, pgBin }) {
  const root = fs.realpathSync(backendRoot),
    backend = createRequire(path.join(root, "package.json"));
  const { PROJECTS, execute, CopyError } = backend(
    "./scripts/ops/staging-copy.cjs",
  );
  if (
    PROJECTS.live !== "wghdeciprsbeinglusbj" ||
    PROJECTS.staging !== "knmlbctuukwsrxdwndst"
  )
    throw Error("Unreviewed copy engine identity.");
  const credentials = backend(
    "./scripts/ops/staging-copy-config.cjs",
  ).loadCopyConfig(
    path.join(root, ".ops/staging-copy.credentials.json"),
    path.join(root, ".env.vercel.json"),
  );
  const vault = backend("./scripts/ops/staging-copy-vault.cjs").createVault(
    path.join(root, ".ops/staging-copy.backup-key"),
  );
  const driver = backend("./scripts/ops/staging-copy-driver.cjs").createDriver({
    bin: pgBin || credentials.POSTGRES_BIN || "",
    vault,
  });
  const restore = driver.restore;
  let mutationStarted = false;
  driver.restore = async (...args) => {
    mutationStarted = true;
    return restore(...args);
  };
  try {
    const result = await execute({
      source: "live",
      credentials,
      confirmation:
        "REPLACE STAGING knmlbctuukwsrxdwndst FROM LIVE wghdeciprsbeinglusbj",
      maintenance: "STAGING_WRITERS_AND_OUTBOUND_STOPPED",
      directory: path.join(root, ".ops/staging-copy-backups"),
      driver,
      costPolicy: JSON.parse(
        fs.readFileSync(path.join(root, ".ops/staging-copy.cost.json")),
      ),
    });
    return {
      ok: true,
      receipt: result.receiptFile,
      verification: result.verification,
    };
  } catch (error) {
    return {
      ok: false,
      outcome: !mutationStarted
        ? "unchanged"
        : error instanceof CopyError &&
            error.message ===
              "Copy failed; the previous staging snapshot was restored and verified. Source/live was never a write target."
          ? "recovered"
          : "review",
      detail:
        error instanceof CopyError
          ? error.message
          : "Copy engine stopped without exposing provider details.",
    };
  } finally {
    vault.cleanup();
  }
}
if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.length !== 2) {
    console.error(
      "The worker adapter requires only its configured backend path and PostgreSQL tools path.",
    );
    process.exitCode = 1;
  } else
    run({ backendRoot: args[0], pgBin: args[1] })
      .then((result) => {
        console.log(JSON.stringify(result));
        if (!result.ok) process.exitCode = 1;
      })
      .catch(() => {
        console.log(
          JSON.stringify({
            ok: false,
            outcome: "unchanged",
            detail:
              "The copy engine could not initialize. No copy was started.",
          }),
        );
        process.exitCode = 1;
      });
}
module.exports = { run };
