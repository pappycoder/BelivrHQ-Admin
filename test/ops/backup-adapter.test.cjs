const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { run } = require("../../scripts/run-recovery-backup.cjs");
for (const environment of ["live", "staging"]) {
  test(`backup adapter pins ${environment}, invokes only snapshot operations, verifies before ZIP and always cleans plaintext`, async () => {
    const root = fs.mkdtempSync(
      path.join(os.tmpdir(), "belivrhq-backup-adapter-"),
    );
    try {
      const ops = path.join(root, "scripts/ops");
      fs.mkdirSync(ops, { recursive: true });
      fs.mkdirSync(path.join(root, ".ops"));
      fs.writeFileSync(path.join(root, "package.json"), "{}");
      const marker = path.join(root, "cleaned"),
        calls = path.join(root, "calls");
      const module = (name, content) =>
        fs.writeFileSync(path.join(ops, name + ".cjs"), content);
      module(
        "staging-copy",
        `exports.PROJECTS={live:'wghdeciprsbeinglusbj',staging:'knmlbctuukwsrxdwndst'};exports.connection=(env,config)=>{if(env!==${JSON.stringify(environment)}||config.target!==env)throw Error('target mismatch');return{role:env}};exports.privateDirectory=p=>{require('fs').mkdirSync(p,{recursive:true,mode:448});return p};exports.loadCredentials=()=>({version:1,maxEstimatedTransferBytes:1000});`,
      );
      module(
        "staging-copy-config",
        "exports.loadCopyConfig=()=>({live:{target:'live'},staging:{target:'staging'}})",
      );
      module(
        "staging-copy-vault",
        `exports.createVault=()=>({cleanup:()=>require('fs').writeFileSync(${JSON.stringify(marker)},'yes')})`,
      );
      module(
        "staging-copy-cost",
        `exports.checkCost=(policy,env)=>{require('assert/strict').equal(env,${JSON.stringify(environment)});require('assert/strict').equal(policy.maxEstimatedTransferBytes,1000)}`,
      );
      module(
        "staging-copy-driver",
        `exports.createDriver=()=>({inspect:async()=>({}),checkSpace:()=>{},snapshot:async(target,destination)=>{const fs=require('fs'),path=require('path');for(const name of ['manifest.enc','database.dump.enc','encryption-keys.json.enc'])fs.writeFileSync(path.join(destination,name),'BLVRBK01synthetic ciphertext',{mode:384});return{encryptedDirectory:destination,manifest:{createdAt:new Date().toISOString()}}},verifyBundle:async()=>require('fs').writeFileSync(${JSON.stringify(calls)},'verified'),restore:()=>{throw Error('restore must never be called')}})`,
      );
      const result = await run({
        backendRoot: root,
        pgBin: "",
        environment,
        createdAt: new Date().toISOString(),
      });
      assert.equal(fs.readFileSync(calls, "utf8"), "verified");
      assert.equal(
        Buffer.from(result.encryptedZip, "base64").readUInt32LE(0),
        0x04034b50,
      );
      assert.equal(fs.readFileSync(marker, "utf8"), "yes");
      fs.unlinkSync(marker);
      module(
        "staging-copy-driver",
        "exports.createDriver=()=>({inspect:async()=>{throw Error('synthetic preflight error')}})",
      );
      delete require.cache[
        require.resolve(path.join(ops, "staging-copy-driver.cjs"))
      ];
      await assert.rejects(
        run({
          backendRoot: root,
          pgBin: "",
          environment,
          createdAt: new Date().toISOString(),
        }),
      );
      assert.equal(fs.readFileSync(marker, "utf8"), "yes");
      await assert.rejects(
        run({
          backendRoot: root,
          environment: "legacy",
          createdAt: new Date().toISOString(),
        }),
        /authorization/,
      );
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
}
