const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { run } = require("../../scripts/run-staging-transfer.cjs");
for (const [mode, outcome] of [
  ["preflight", "unchanged"],
  ["interrupted", "review"],
  ["recovered", "recovered"],
  ["success", "success"],
])
  test(`transfer adapter classifies ${mode} without broadening source or destination`, async () => {
    const root = fs.mkdtempSync(
      path.join(os.tmpdir(), "belivrhq-admin-adapter-"),
    );
    try {
      fs.mkdirSync(path.join(root, "scripts/ops"), { recursive: true });
      fs.mkdirSync(path.join(root, ".ops"));
      fs.writeFileSync(path.join(root, "package.json"), "{}");
      fs.writeFileSync(path.join(root, ".ops/staging-copy.cost.json"), "{}");
      const write = (name, source) =>
        fs.writeFileSync(path.join(root, "scripts/ops", name + ".cjs"), source);
      write(
        "staging-copy-config",
        "exports.loadCopyConfig=()=>({synthetic:true})",
      );
      write(
        "staging-copy-vault",
        `exports.createVault=()=>({cleanup:()=>require('fs').writeFileSync(${JSON.stringify(path.join(root, "cleaned"))},'yes')})`,
      );
      write(
        "staging-copy-driver",
        "exports.createDriver=()=>({restore:async()=>{}})",
      );
      write(
        "staging-copy",
        `class CopyError extends Error{};exports.CopyError=CopyError;exports.PROJECTS={live:'wghdeciprsbeinglusbj',staging:'knmlbctuukwsrxdwndst'};exports.execute=async input=>{require('node:assert/strict').equal(input.source,'live');require('node:assert/strict').equal(input.confirmation,'REPLACE STAGING knmlbctuukwsrxdwndst FROM LIVE wghdeciprsbeinglusbj');require('node:assert/strict').equal(input.maintenance,'STAGING_WRITERS_AND_OUTBOUND_STOPPED');if(${JSON.stringify(mode)}==='preflight')throw new CopyError('Preflight refused');await input.driver.restore();if(${JSON.stringify(mode)}==='recovered')throw new CopyError('Copy failed; the previous staging snapshot was restored and verified. Source/live was never a write target.');if(${JSON.stringify(mode)}==='interrupted')throw Error('Unknown connection outcome');return {receiptFile:'synthetic-receipt',verification:{database:true,auth:true,storage:true}};}`,
      );
      const result = await run({ backendRoot: root, pgBin: "" });
      assert.equal(result.ok, outcome === "success");
      if (outcome === "success")
        assert.equal(result.receipt, "synthetic-receipt");
      else assert.equal(result.outcome, outcome);
      assert.equal(fs.readFileSync(path.join(root, "cleaned"), "utf8"), "yes");
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
