import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { loadConfig } from "../src/server/config";
import { ControlStore, addAudit } from "../src/server/store";
import { ensure } from "../src/server/errors";
import { MAX_BACKUP_ZIP } from "../src/server/backups";
import type { BackupJob } from "../src/server/types";

// Separate from the transfer worker: never claims or executes transfer jobs.
export async function tick(
  store: ControlStore,
  execute = executeBackup,
  pulse = async () => {},
) {
  const now = Date.now();
  const snapshot = await store.workerSnapshot();
  if (
    !(snapshot.backupJobs || []).some(
      (j) =>
        j.status === "queued" ||
        (j.status === "running" && (j.heartbeat || 0) < now - 90000),
    ) &&
    !(snapshot.backupArtifacts || []).some((a) => a.expiresAt <= now)
  )
    return;
  const job = await store.mutate((state) => {
    state.backupArtifacts = (state.backupArtifacts || []).filter(
      (a) => a.expiresAt > now,
    );
    for (const j of state.backupJobs || []) {
      if (j.status === "running" && (j.heartbeat || 0) < now - 90000) {
        j.status = "failed";
        j.phase =
          "Backup worker interrupted. No automatic retry; encrypted local snapshots are retained.";
        j.finishedAt = new Date().toISOString();
        addAudit(state, store.config.key, {
          actor: j.actor,
          environment: j.environment,
          action: "backup.interrupted",
          resource: j.id,
          outcome: "failed",
        });
      }
    }
    if (
      state.jobs.some((j) =>
        ["queued", "running", "review"].includes(j.status),
      ) ||
      (state.backupJobs || []).some((j) => j.status === "running")
    )
      return null;
    const candidate = (state.backupJobs || []).find(
      (j) => j.status === "queued",
    );
    if (!candidate) return null;
    const owner = state.accounts.find(
      (a) =>
        a.id === candidate.actor &&
        !a.disabled &&
        a.role === "owner" &&
        a.environments.includes(candidate.environment),
    );
    if (
      !owner ||
      candidate.expiresAt < now ||
      !store.config.allowedTargets.includes(candidate.environment)
    ) {
      candidate.status = "failed";
      candidate.phase = "Backup authorization expired or was revoked.";
      return null;
    }
    candidate.status = "running";
    candidate.heartbeat = now;
    candidate.phase =
      "Creating and verifying encrypted database, Auth and file snapshot";
    addAudit(state, store.config.key, {
      actor: candidate.actor,
      environment: candidate.environment,
      action: "backup.start",
      resource: candidate.id,
      outcome: "intent",
    });
    return { ...candidate };
  });
  if (!job) return;
  let continuity = true;
  const heartbeat = setInterval(() => {
    void pulse()
      .then(() =>
        store.mutate((state) => {
          const current = state.backupJobs?.find((j) => j.id === job.id);
          if (current?.status === "running") current.heartbeat = Date.now();
        }),
      )
      .catch(() => {
        continuity = false;
      });
  }, 10000);
  try {
    const zip = await execute(store, job);
    ensure(
      continuity &&
        zip.length <= MAX_BACKUP_ZIP &&
        zip.subarray(0, 4).equals(Buffer.from("PK\x03\x04")),
      "Invalid or oversized encrypted ZIP.",
    );
    const sha256 = createHash("sha256").update(zip).digest("hex");
    await store.mutate((state) => {
      const current = state.backupJobs!.find((j) => j.id === job.id)!;
      ensure(current.status === "running", "Backup continuity lost.");
      // Never deliver a completed backup after its requesting owner was revoked.
      ensure(
        state.accounts.some(
          (a) =>
            a.id === job.actor &&
            !a.disabled &&
            a.role === "owner" &&
            a.environments.includes(job.environment),
        ),
        "Owner access revoked.",
      );
      state.backupArtifacts = (state.backupArtifacts || []).filter(
        (a) => a.environment !== job.environment && a.expiresAt > Date.now(),
      );
      state.backupArtifacts.push({
        jobId: job.id,
        environment: job.environment,
        expiresAt: Date.now() + 60 * 60000,
        fileName: `belivrhq-${job.environment}-backup-${job.id}.zip`,
        sha256,
        bytes: zip.length,
        encryptedZip: zip.toString("base64"),
      });
      current.status = "succeeded";
      current.finishedAt = new Date().toISOString();
      current.sha256 = sha256;
      current.bytes = zip.length;
      current.phase =
        "Verified encrypted ZIP ready. Download within one hour; upload to your restricted recovery folder.";
      addAudit(state, store.config.key, {
        actor: job.actor,
        environment: job.environment,
        action: "backup.finish",
        resource: job.id,
        outcome: "success",
      });
    });
  } catch {
    await store.mutate((state) => {
      const current = state.backupJobs!.find((j) => j.id === job.id)!;
      current.status = "failed";
      current.finishedAt = new Date().toISOString();
      current.phase =
        "Backup stopped. Check worker setup or the 8 MiB download limit. Any complete encrypted snapshot is retained on the worker. No database restore was attempted.";
      addAudit(state, store.config.key, {
        actor: job.actor,
        environment: job.environment,
        action: "backup.finish",
        resource: job.id,
        outcome: "failed",
      });
    });
  } finally {
    clearInterval(heartbeat);
  }
}
async function executeBackup(
  store: ControlStore,
  job: BackupJob,
): Promise<Buffer> {
  const config = store.config,
    root = fs.realpathSync(config.backendRoot);
  const adapter = path.join(config.root, "scripts/run-recovery-backup.cjs");
  const scratch = fs.mkdtempSync(
    path.join(process.env.TMPDIR || "/dev/shm", "belivrhq-admin-backup-"),
  );
  fs.chmodSync(scratch, 0o700);
  return new Promise<Buffer>((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [adapter, root, config.pgBin, job.environment, job.createdAt],
      {
        cwd: config.root,
        shell: false,
        env: {
          PATH: process.env.PATH,
          HOME: process.env.HOME,
          LANG: "C.UTF-8",
          NODE_ENV: "production",
          TMPDIR: scratch,
        },
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 30 * 60000,
      },
    );
    let output = "",
      exceeded = false;
    child.stdout.on("data", (data) => {
      if (
        output.length + data.length >
        Math.ceil((MAX_BACKUP_ZIP * 4) / 3) + 4096
      ) {
        exceeded = true;
        child.kill();
      } else output += data.toString();
    });
    child.once("error", reject);
    child.once("close", (code) => {
      if (code !== 0 || exceeded) {
        reject(new Error("Backup adapter failed."));
        return;
      }
      try {
        resolve(Buffer.from(JSON.parse(output).encryptedZip, "base64"));
      } catch {
        reject(new Error("Invalid backup receipt."));
      }
    });
  }).finally(() => fs.rmSync(scratch, { recursive: true, force: true }));
}
async function main() {
  const store = new ControlStore(loadConfig());
  const heartbeat = await store.startBackupHeartbeat();
  let stopping = false;
  process.on("SIGINT", () => {
    stopping = true;
  });
  process.on("SIGTERM", () => {
    stopping = true;
  });
  console.log(
    "Backup-only worker ready. No backups start without an owner's dashboard confirmation.",
  );
  while (!stopping) {
    try {
      await heartbeat.pulse();
      await tick(store, undefined, heartbeat.pulse);
    } catch {
      console.error("Backup worker state unavailable; no new backup started.");
    }
    if (!stopping) await new Promise((resolve) => setTimeout(resolve, 15000));
  }
  await heartbeat.close();
  await store.close();
}
if (require.main === module)
  main().catch(() => {
    console.error("Backup worker stopped; private details suppressed.");
    process.exitCode = 1;
  });
