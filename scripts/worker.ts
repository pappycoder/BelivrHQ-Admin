import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { loadConfig, PROJECTS } from "../src/server/config";
import { ControlStore, addAudit } from "../src/server/store";
import { encrypt } from "../src/server/crypto";
import { ensure } from "../src/server/errors";
const config = loadConfig(),
  store = new ControlStore(config);
let stopping = false;
process.on("SIGTERM", () => {
  stopping = true;
});
process.on("SIGINT", () => {
  stopping = true;
});
function copyArguments() {
  const root = fs.realpathSync(config.backendRoot),
    script = path.join(root, "scripts/staging-copy.cjs");
  ensure(
    fs.existsSync(script),
    "Configure the existing backend checkout for the local copy runner.",
  );
  const requireBackend = createRequire(path.join(root, "package.json")),
    engine = requireBackend("./scripts/ops/staging-copy.cjs") as {
      PROJECTS: Record<string, string>;
    };
  ensure(
    engine.PROJECTS.live === PROJECTS.live &&
      engine.PROJECTS.staging === PROJECTS.staging,
    "Copy engine pins do not match.",
  );
  return {
    root,
    args: [
      path.join(config.root, "scripts/run-staging-transfer.cjs"),
      root,
      config.pgBin || "",
    ],
  };
}
export async function tick() {
  await store.publishHeartbeat();
  const snapshot = await store.workerSnapshot();
  if (
    !snapshot.jobs.some(
      (j) =>
        j.status === "queued" ||
        (j.status === "running" && (j.heartbeat || 0) < Date.now() - 90000),
    )
  )
    return;
  const job = await store.mutate((state) => {
    state.workerSeen = Date.now();
    for (const j of state.jobs)
      if (j.status === "running" && (j.heartbeat || 0) < Date.now() - 90000) {
        j.status = "review";
        j.phase =
          "Worker continuity lost. Keep staging offline and review the retained encrypted backup before any retry.";
        addAudit(state, config.key, {
          actor: j.actor,
          environment: "staging",
          action: "transfer.continuity",
          resource: j.id,
          outcome: "review",
        });
      }
    if (state.jobs.some((j) => ["running", "review"].includes(j.status)))
      return null;
    const candidate = state.jobs.find((j) => j.status === "queued");
    if (!candidate) return null;
    const account = state.accounts.find(
      (a) =>
        a.id === candidate.actor &&
        !a.disabled &&
        a.role === "owner" &&
        a.environments.includes("live") &&
        a.environments.includes("staging"),
    );
    if (!account || candidate.expiresAt < Date.now()) {
      candidate.status = "cancelled";
      candidate.phase = "Authorization or queue window expired.";
      return null;
    }
    candidate.status = "running";
    candidate.startedAt = new Date().toISOString();
    candidate.heartbeat = Date.now();
    candidate.phase =
      "Verifying source, staging, key compatibility, Free-plan policy and encrypted recovery backups.";
    addAudit(state, config.key, {
      actor: candidate.actor,
      environment: "staging",
      action: "transfer.start",
      resource: candidate.id,
      outcome: "intent",
    });
    return { ...candidate };
  });
  if (!job) return;
  let output = "",
    errors = "",
    exceeded = false;
  const heartbeat = setInterval(() => {
    store
      .mutate((state) => {
        state.workerSeen = Date.now();
        const current = state.jobs.find((j) => j.id === job.id);
        if (current) current.heartbeat = Date.now();
      })
      .catch(() => {});
  }, 10000);
  try {
    const command = copyArguments();
    ensure(
      job.freePlansConfirmed,
      "The owner must confirm current Free plans before a transfer.",
    );
    const policyFile = path.join(command.root, ".ops/staging-copy.cost.json");
    let previousBudget = 256 * 1024 * 1024;
    if (fs.existsSync(policyFile)) {
      const previous = JSON.parse(fs.readFileSync(policyFile, "utf8"));
      if (
        Number.isSafeInteger(previous.maxEstimatedTransferBytes) &&
        previous.maxEstimatedTransferBytes > 0
      )
        previousBudget = Math.min(
          previousBudget,
          previous.maxEstimatedTransferBytes,
        );
    }
    fs.writeFileSync(
      policyFile,
      JSON.stringify(
        {
          version: 1,
          runner: "local",
          backups: "encrypted-local",
          checkedAt: job.createdAt,
          maxEstimatedTransferBytes: previousBudget,
          projects: {
            live: { ref: PROJECTS.live, plan: "Free" },
            staging: { ref: PROJECTS.staging, plan: "Free" },
          },
        },
        null,
        2,
      ) + "\n",
      { mode: 0o600 },
    );
    const exit = await new Promise<number | null>((resolve, reject) => {
      const child = spawn(process.execPath, command.args, {
        cwd: command.root,
        shell: false,
        env: {
          PATH: process.env.PATH,
          HOME: process.env.HOME,
          LANG: "C.UTF-8",
          NODE_ENV: process.env.NODE_ENV || "production",
        },
        stdio: ["ignore", "pipe", "pipe"],
      });
      child.stdout.on("data", (data) => {
        if (output.length < 4 * 1024 * 1024) output += data.toString();
        else exceeded = true;
      });
      child.stderr.on("data", (data) => {
        if (errors.length < 1024 * 1024) errors += data.toString();
        else exceeded = true;
      });
      child.once("error", reject);
      child.once("close", resolve);
    });
    const logDirectory = path.join(config.stateDir, "job-diagnostics");
    fs.mkdirSync(logDirectory, { recursive: true, mode: 0o700 });
    fs.writeFileSync(
      path.join(logDirectory, job.id + ".enc"),
      encrypt({ exit, output, errors, exceeded }, config.key),
      { mode: 0o600 },
    );
    let receipt: Record<string, unknown> | undefined;
    let report: { ok?: boolean; outcome?: string } = {};
    try {
      report = JSON.parse(output);
    } catch {}
    if (exit === 0 && !exceeded) {
      const result = JSON.parse(output);
      ensure(
        typeof result.receipt === "string",
        "The copy engine did not return a durable receipt.",
      );
      const allowed = fs.realpathSync(
          path.join(command.root, ".ops/staging-copy-backups"),
        ),
        file = fs.realpathSync(result.receipt);
      ensure(
        file.startsWith(allowed + path.sep),
        "Unexpected copy receipt path.",
      );
      receipt = JSON.parse(fs.readFileSync(file, "utf8"));
      ensure(
        receipt?.sourceProject === PROJECTS.live &&
          receipt.destinationProject === PROJECTS.staging,
        "Receipt project mismatch.",
      );
      const v = receipt.verification as Record<string, unknown>;
      ensure(
        v.database && v.auth && v.storage,
        "Copy verification is incomplete.",
      );
    }
    await store.mutate((state) => {
      const current = state.jobs.find((j) => j.id === job.id)!;
      current.status = receipt
        ? "succeeded"
        : report.outcome === "unchanged" || report.outcome === "recovered"
          ? "failed"
          : "review";
      current.phase = receipt
        ? "Database, Auth and files verified. Complete staging application acceptance before reopening writers."
        : report.outcome === "unchanged"
          ? "Preflight failed before any staging write. Check configuration, key compatibility and transfer policy before a new confirmation."
          : report.outcome === "recovered"
            ? "The copy failed; the previous staging database and files were restored and verified. Source/live was read-only."
            : "Copy failed or recovery needs review. Keep staging offline and inspect the encrypted local diagnostics and retained backups.";
      current.finishedAt = new Date().toISOString();
      if (receipt) {
        current.verification = { database: true, auth: true, storage: true };
        current.receipt = String(receipt.stagingBackup || "");
      }
      addAudit(state, config.key, {
        actor: job.actor,
        environment: "staging",
        action: "transfer.finish",
        resource: job.id,
        outcome: current.status,
      });
    });
  } catch {
    await store.mutate((state) => {
      const current = state.jobs.find((j) => j.id === job.id)!;
      current.status = "review";
      current.phase =
        "Runner could not establish a verified outcome. Inspect local configuration and retained recovery material; no automatic retry.";
      current.finishedAt = new Date().toISOString();
      addAudit(state, config.key, {
        actor: job.actor,
        environment: "staging",
        action: "transfer.finish",
        resource: job.id,
        outcome: "review",
      });
    });
  } finally {
    clearInterval(heartbeat);
  }
}
async function main() {
  console.log(
    "Local transfer worker ready. Transfers remain idle until an owner confirms one in the dashboard.",
  );
  while (!stopping) {
    try {
      await tick();
    } catch {
      console.error("Local worker state unavailable; no new transfer started.");
    }
    await new Promise((resolve) => setTimeout(resolve, 15000));
  }
  await store.close();
}
if (require.main === module)
  main().catch(() => {
    console.error("Local worker stopped safely; private details suppressed.");
    process.exitCode = 1;
  });
