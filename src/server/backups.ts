import { randomUUID } from "node:crypto";
import { ensure } from "./errors";
import { mac, same } from "./crypto";
import { ControlStore } from "./store";
import { AuthService } from "./auth";
import type { Actor, BackupArtifact, State } from "./types";

// Two latest artifacts (one per environment) leave room under the existing 32 MiB
// encrypted control-state limit. Larger full snapshots stay on the worker disk.
export const MAX_BACKUP_ZIP = 8 * 1024 * 1024;
export const BACKUP_CHUNK = 256 * 1024;
export class BackupService {
  constructor(
    readonly store: ControlStore,
    readonly auth: AuthService,
  ) {}
  private policy(actor: Actor) {
    this.auth.owner(actor);
    this.auth.fresh(actor);
  }
  private current(state: State, actor: Actor) {
    const account = state.accounts.find(
      (a) => a.id === actor.account.id && !a.disabled,
    );
    const session = state.sessions.find(
      (s) =>
        s.id === actor.session.id &&
        s.accountId === actor.account.id &&
        s.environment === actor.session.environment &&
        s.expiresAt > Date.now() &&
        s.absoluteExpiresAt > Date.now(),
    );
    ensure(
      account && session && account.environments.includes(session.environment),
      "Dashboard access changed. Sign in again.",
      401,
    );
    this.policy({ account, session });
  }
  async queue(actor: Actor) {
    this.policy(actor);
    ensure(
      await this.store.backupWorkerOnline(),
      "Start the backup-only worker before creating a backup.",
      503,
    );
    return this.store.mutate((state) => {
      this.current(state, actor);
      ensure(
        !state.jobs.some((j) =>
          ["queued", "running", "review"].includes(j.status),
        ),
        "Resolve the database transfer before taking a backup.",
        409,
      );
      state.backupJobs ||= [];
      ensure(
        !state.backupJobs.some((j) => ["queued", "running"].includes(j.status)),
        "A backup is already queued or running.",
        409,
      );
      const id = randomUUID();
      state.backupJobs.push({
        id,
        environment: actor.session.environment,
        actor: actor.account.id,
        status: "queued",
        createdAt: new Date().toISOString(),
        expiresAt: Date.now() + 10 * 60000,
        phase: "Waiting for backup worker",
      });
      return { id, status: "queued" };
    });
  }
  private artifact(artifacts: BackupArtifact[], actor: Actor, id: string) {
    const artifact = artifacts.find(
      (a) =>
        a.jobId === id &&
        a.environment === actor.session.environment &&
        a.expiresAt > Date.now(),
    );
    ensure(
      artifact &&
        Number.isSafeInteger(artifact.bytes) &&
        artifact.bytes > 0 &&
        artifact.bytes <= MAX_BACKUP_ZIP,
      "Backup download expired or is unavailable. Create a new backup.",
      404,
    );
    return artifact;
  }
  async authorizeDownload(actor: Actor, id: string) {
    this.policy(actor);
    const state = await this.store.read();
    this.current(state, actor);
    const artifact = this.artifact(state.backupArtifacts || [], actor, id);
    const expiresAt = Math.min(artifact.expiresAt, Date.now() + 5 * 60000);
    const signature = mac(
      this.store.config.key,
      JSON.stringify([
        id,
        actor.account.id,
        actor.session.id,
        actor.session.environment,
        artifact.sha256,
        expiresAt,
      ]),
    );
    return {
      id,
      expiresAt,
      signature,
      fileName: artifact.fileName,
      sha256: artifact.sha256,
      bytes: artifact.bytes,
      chunks: Math.ceil(artifact.bytes / BACKUP_CHUNK),
    };
  }
  async chunk(
    actor: Actor,
    input: { id: string; expiresAt: number; signature: string; index: number },
  ) {
    this.policy(actor);
    const state = await this.store.read();
    this.current(state, actor);
    const artifact = this.artifact(
      state.backupArtifacts || [],
      actor,
      input.id,
    );
    ensure(
      input.expiresAt > Date.now() &&
        input.expiresAt <= artifact.expiresAt &&
        same(
          input.signature,
          mac(
            this.store.config.key,
            JSON.stringify([
              input.id,
              actor.account.id,
              actor.session.id,
              actor.session.environment,
              artifact.sha256,
              input.expiresAt,
            ]),
          ),
        ),
      "Backup download authorization expired or changed. Confirm a new download.",
      403,
    );
    const data = Buffer.from(artifact.encryptedZip, "base64");
    ensure(
      data.length === artifact.bytes,
      "Backup artifact is incomplete.",
      503,
    );
    ensure(
      Number.isInteger(input.index) &&
        input.index >= 0 &&
        input.index * BACKUP_CHUNK < data.length,
      "Unknown backup chunk.",
      400,
    );
    return {
      index: input.index,
      data: data
        .subarray(input.index * BACKUP_CHUNK, (input.index + 1) * BACKUP_CHUNK)
        .toString("base64"),
    };
  }
  async list(actor: Actor) {
    this.auth.owner(actor);
    const state = await this.store.read();
    return {
      workerOnline: await this.store.backupWorkerOnline(),
      maxDownloadBytes: MAX_BACKUP_ZIP,
      rows: (state.backupJobs || [])
        .filter((j) => j.environment === actor.session.environment)
        .slice(-50)
        .reverse()
        .map((j) => ({
          ...j,
          downloadable: (state.backupArtifacts || []).some(
            (a) => a.jobId === j.id && a.expiresAt > Date.now(),
          ),
        })),
    };
  }
}
