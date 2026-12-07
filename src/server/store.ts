import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { Pool, type PoolConfig } from "pg";
import { type AdminConfig, databaseIdentity } from "./config";
import { decrypt, encrypt, mac, canonical, same } from "./crypto";
import { ensure } from "./errors";
import type { Audit, State } from "./types";
export function addAudit(
  state: State,
  key: string,
  fields: Pick<
    Audit,
    "actor" | "environment" | "action" | "resource" | "outcome"
  > & { detail?: string },
) {
  const entry = {
    id: randomUUID(),
    at: new Date().toISOString(),
    ...fields,
    detail: fields.detail || "",
    previous: state.audit.at(-1)?.signature || "0",
  };
  state.audit.push({ ...entry, signature: mac(key, canonical(entry)) });
  return entry.id;
}
export function verifyAudit(state: State, key: string) {
  let previous = "0";
  for (const entry of state.audit) {
    const { signature, ...fields } = entry;
    ensure(
      fields.previous === previous &&
        same(mac(key, canonical(fields)), signature),
      "Audit integrity verification failed. Keep this dashboard offline and review the private backup.",
      503,
    );
    previous = signature;
  }
}
export class ControlStore {
  private pool?: Pool;
  private workerCache?: { revision: string; state: State; loadedAt: number };
  constructor(
    readonly config: AdminConfig,
    private readonly poolFactory: (options: PoolConfig) => Pool = (options) =>
      new Pool(options),
  ) {}
  private decode(bytes: Buffer) {
    const state = decrypt<State>(bytes, this.config.key);
    ensure(
      state.version === 1 &&
        Array.isArray(state.accounts) &&
        Array.isArray(state.audit),
      "Unrecognized control state.",
      503,
    );
    verifyAudit(state, this.config.key);
    return state;
  }
  private file() {
    return path.join(this.config.stateDir, "admin-state.enc");
  }
  private localRead() {
    ensure(
      !fs.existsSync(
        path.join(this.config.stateDir, "durable-control-state.json"),
      ),
      "This account store has moved to durable storage. Restore its database configuration; local fallback is disabled.",
      503,
    );
    ensure(
      fs.existsSync(this.file()),
      "Run npm run admin:init before starting the dashboard.",
      503,
    );
    const stat = fs.lstatSync(this.file());
    ensure(
      stat.isFile() &&
        !stat.isSymbolicLink() &&
        !(stat.mode & 0o077) &&
        stat.size <= 32 * 1024 * 1024,
      "Control state must be a private, bounded regular file.",
      503,
    );
    const state = this.decode(fs.readFileSync(this.file()));
    const heartbeat = path.join(this.config.stateDir, "worker-heartbeat");
    if (fs.existsSync(heartbeat)) {
      const h = fs.lstatSync(heartbeat);
      ensure(
        h.isFile() && !h.isSymbolicLink() && !(h.mode & 0o077) && h.size < 64,
        "Worker heartbeat must be private.",
        503,
      );
      const value = Number(fs.readFileSync(heartbeat, "utf8"));
      state.workerSeen =
        Number.isFinite(value) && value <= Date.now() + 1000 ? value : 0;
    }
    return state;
  }
  private database() {
    if (!this.pool) {
      const url = databaseIdentity(this.config.storeURL, "staging");
      this.pool = this.poolFactory({
        host: url.hostname,
        port: 5432,
        database: "postgres",
        user: decodeURIComponent(url.username),
        password: decodeURIComponent(url.password),
        ssl: {
          rejectUnauthorized: true,
          ...(this.config.storeCA
            ? {
                ca: fs.readFileSync(
                  path.resolve(this.config.root, this.config.storeCA),
                ),
              }
            : {}),
        },
        max: 2,
        connectionTimeoutMillis: 10000,
        statement_timeout: 10000,
      });
      this.pool.on("error", () =>
        console.warn(
          "Admin control-state connection interrupted; provider details suppressed.",
        ),
      );
    }
    return this.pool;
  }
  async read(): Promise<State> {
    if (!this.config.storeURL) return this.localRead();
    return this.workerSnapshot();
  }

  async mutate<T>(fn: (state: State) => T): Promise<T> {
    if (this.config.storeURL) {
      const client = await this.database().connect();
      try {
        await client.query("BEGIN");
        const result = await client.query(
          "SELECT payload,worker_seen FROM belivrhq_admin.control_state WHERE id=1 FOR UPDATE",
        );
        ensure(
          result.rowCount === 1,
          "Durable control state is uninitialized.",
          503,
        );
        const state = this.decode(result.rows[0].payload);
        state.workerSeen = Number(result.rows[0].worker_seen || 0);
        const value = fn(state);
        ensure(
          !(value instanceof Promise),
          "Control-state transactions require synchronous callbacks.",
          503,
        );
        const bytes = encrypt(state, this.config.key);
        ensure(
          bytes.length <= 32 * 1024 * 1024,
          "Control state exceeds its reviewed size; archive it securely before continuing.",
          503,
        );
        await client.query(
          "UPDATE belivrhq_admin.control_state SET payload=$1,revision=revision+1,updated_at=now() WHERE id=1",
          [bytes],
        );
        await client.query("COMMIT");
        return value;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    }
    const lock = path.join(this.config.stateDir, "admin-state.lock");
    try {
      fs.mkdirSync(lock, { mode: 0o700 });
    } catch {
      throw new Error(
        "Control state is busy or locked. Retry shortly; do not remove a lock while the local runner is active.",
      );
    }
    try {
      const state = this.localRead(),
        value = fn(state);
      ensure(
        !(value instanceof Promise),
        "Control-state transactions require synchronous callbacks.",
        503,
      );
      const bytes = encrypt(state, this.config.key);
      ensure(
        bytes.length <= 32 * 1024 * 1024,
        "Control state exceeds its reviewed size; retain a private archive before continuing.",
        503,
      );
      const temp = path.join(this.config.stateDir, `state-${randomUUID()}.tmp`);
      try {
        const fd = fs.openSync(temp, "wx", 0o600);
        try {
          fs.writeFileSync(fd, bytes);
          fs.fsyncSync(fd);
        } finally {
          fs.closeSync(fd);
        }
        fs.renameSync(temp, this.file());
        const directory = fs.openSync(this.config.stateDir, "r");
        try {
          fs.fsyncSync(directory);
        } finally {
          fs.closeSync(directory);
        }
      } finally {
        fs.rmSync(temp, { force: true });
      }
      return value;
    } finally {
      fs.rmdirSync(lock);
    }
  }
  async workerSnapshot(): Promise<State> {
    if (!this.config.storeURL) return this.read();
    const revision = await this.database().query(
      "SELECT revision,worker_seen FROM belivrhq_admin.control_state WHERE id=1",
    );
    ensure(
      revision.rowCount === 1,
      "Durable control state is uninitialized.",
      503,
    );
    if (
      this.workerCache?.revision === String(revision.rows[0].revision) &&
      Date.now() - this.workerCache.loadedAt < 30000
    ) {
      const state = structuredClone(this.workerCache.state);
      state.workerSeen = Number(revision.rows[0].worker_seen || 0);
      return state;
    }
    const result = await this.database().query(
      "SELECT payload,worker_seen,revision FROM belivrhq_admin.control_state WHERE id=1",
    );
    ensure(
      result.rowCount === 1,
      "Durable control state is uninitialized.",
      503,
    );
    const state = this.decode(result.rows[0].payload);
    state.workerSeen = Number(result.rows[0].worker_seen || 0);
    this.workerCache = {
      revision: String(result.rows[0].revision),
      state,
      loadedAt: Date.now(),
    };
    return structuredClone(state);
  }
  async publishHeartbeat() {
    const seen = Date.now();
    if (this.config.storeURL) {
      await this.database().query(
        "UPDATE belivrhq_admin.control_state SET worker_seen=$1 WHERE id=1",
        [seen],
      );
      return;
    }
    const file = path.join(this.config.stateDir, "worker-heartbeat"),
      temp = file + "-" + randomUUID();
    fs.writeFileSync(temp, String(seen), { flag: "wx", mode: 0o600 });
    try {
      fs.renameSync(temp, file);
    } finally {
      fs.rmSync(temp, { force: true });
    }
  }
  async backupWorkerOnline() {
    if (this.config.storeURL) {
      const result = await this.database().query(`SELECT EXISTS(
        SELECT 1 FROM pg_locks l JOIN pg_stat_activity a ON a.pid=l.pid
        WHERE l.database=(SELECT oid FROM pg_database WHERE datname=current_database()) AND l.locktype='advisory' AND l.classid=731928 AND l.objid=2 AND l.objsubid=2 AND l.granted
          AND a.state_change > now()-interval '45 seconds'
      ) AS online`);
      return result.rows[0].online === true;
    }
    const file = path.join(this.config.stateDir, "backup-worker-heartbeat");
    if (!fs.existsSync(file)) return false;
    const stat = fs.lstatSync(file);
    ensure(
      stat.isFile() &&
        !stat.isSymbolicLink() &&
        !(stat.mode & 0o077) &&
        stat.size < 64,
      "Backup worker heartbeat must be private.",
      503,
    );
    const seen = Number(fs.readFileSync(file, "utf8"));
    return (
      Number.isFinite(seen) &&
      seen <= Date.now() + 1000 &&
      seen > Date.now() - 45000
    );
  }
  async startBackupHeartbeat() {
    // A dedicated advisory lock advertises the backup worker without adding a
    // schema or rewriting encrypted artifacts every heartbeat. Transfer liveness
    // uses its existing independent column and remains untouched.
    if (this.config.storeURL) {
      const client = await this.database().connect();
      const result = await client.query(
        "SELECT pg_try_advisory_lock(731928,2) AS acquired",
      );
      if (!result.rows[0].acquired) {
        client.release();
        throw new Error("A backup worker is already active.");
      }
      return {
        pulse: async () => {
          await client.query("SELECT 1");
        },
        close: async () => {
          try {
            await client.query("SELECT pg_advisory_unlock(731928,2)");
          } finally {
            client.release();
          }
        },
      };
    }
    const file = path.join(this.config.stateDir, "backup-worker-heartbeat");
    return {
      pulse: async () => {
        const temp = file + "-" + randomUUID();
        try {
          fs.writeFileSync(temp, String(Date.now()), {
            flag: "wx",
            mode: 0o600,
          });
          fs.renameSync(temp, file);
        } finally {
          fs.rmSync(temp, { force: true });
        }
      },
      close: async () => {
        fs.rmSync(file, { force: true });
      },
    };
  }
  async close() {
    this.workerCache = undefined;
    await this.pool?.end();
  }
}
