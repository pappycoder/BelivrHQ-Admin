import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { Pool, type PoolConfig } from "pg";
import { type AdminConfig, databaseIdentity, PROJECTS } from "./config";
import { ControlStore, verifyAudit } from "./store";
import { decrypt } from "./crypto";
import { ensure } from "./errors";
import type { State } from "./types";
export const DURABLE_FENCE = "durable-control-state.json";
export async function handoffControlState(
  config: AdminConfig,
  persistConfig: () => void,
  poolFactory: (options: PoolConfig) => Pool = (options) => new Pool(options),
) {
  ensure(
    !config.cloud && !config.storeURL,
    "Handoff requires the original local account store.",
    503,
  );
  const url = databaseIdentity(config.databases.staging.url, "staging"),
    lock = path.join(config.stateDir, "admin-state.lock");
  fs.mkdirSync(lock, { mode: 0o700 });
  let pool: Pool | undefined,
    committing = false;
  const fence = path.join(config.stateDir, DURABLE_FENCE);
  const fenceExisted = fs.existsSync(fence);
  try {
    const file = path.join(config.stateDir, "admin-state.enc"),
      stat = fs.lstatSync(file);
    ensure(
      stat.isFile() &&
        !stat.isSymbolicLink() &&
        !(stat.mode & 0o077) &&
        stat.size <= 32 * 1024 * 1024,
      "The source must be a bounded private encrypted account file.",
      503,
    );
    const bytes = fs.readFileSync(file),
      state = decrypt<State>(bytes, config.key);
    verifyAudit(state, config.key);
    ensure(
      state.version === 1 &&
        Array.isArray(state.accounts) &&
        Array.isArray(state.jobs),
      "Unrecognized account state.",
      503,
    );
    ensure(
      !state.jobs.some((j) =>
        ["queued", "running", "review"].includes(j.status),
      ) &&
        !(state.superuserApprovals || []).some((a) =>
          ["provisioning", "review"].includes(a.status),
        ),
      "Resolve active/recovery jobs before account handoff.",
      409,
    );
    const hash = createHash("sha256").update(bytes).digest("hex"),
      directory = path.join(config.stateDir, "control-handoff");
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    fs.writeFileSync(
      path.join(directory, `before-${randomUUID()}.enc`),
      bytes,
      { flag: "wx", mode: 0o600 },
    );
    pool = poolFactory({
      host: url.hostname,
      port: 5432,
      database: "postgres",
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      ssl: {
        rejectUnauthorized: true,
        ...(config.databases.staging.ca
          ? {
              ca: fs.readFileSync(
                path.resolve(config.root, config.databases.staging.ca),
              ),
            }
          : {}),
      },
      max: 1,
      connectionTimeoutMillis: 10000,
      statement_timeout: 15000,
    });
    pool.on("error", () => {});
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtext('belivrhq-admin-control-state-v1'))",
      );
      const size = Number(
        (
          await client.query(
            "SELECT pg_database_size(current_database())::text AS bytes",
          )
        ).rows[0].bytes,
      );
      ensure(
        size + bytes.length * 2 + 2 * 1024 * 1024 < 450 * 1024 * 1024,
        "Existing database free-plan headroom is insufficient; no paid fallback is allowed.",
        503,
      );
      const existing = await client.query(
        "SELECT nspname FROM pg_namespace WHERE nspname='belivrhq_admin'",
      );
      if (!existing.rowCount) {
        const migration = fs
          .readFileSync(
            path.join(config.root, "migrations/001-control-state.sql"),
            "utf8",
          )
          .replace(/^BEGIN;\s*$/gm, "")
          .replace(/^COMMIT;\s*$/gm, "");
        await client.query(migration);
      }
      const definition = await client.query(
        "SELECT c.relrowsecurity,pg_get_userbyid(c.relowner) AS owner FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='belivrhq_admin' AND c.relname='control_state' AND c.relkind='r'",
      );
      ensure(
        definition.rowCount === 1 &&
          definition.rows[0].relrowsecurity &&
          definition.rows[0].owner === "postgres",
        "Existing control schema ownership/RLS requires review.",
        503,
      );
      const access = await client.query(
        "SELECT has_schema_privilege('anon','belivrhq_admin','USAGE') OR has_schema_privilege('authenticated','belivrhq_admin','USAGE') OR has_table_privilege('anon','belivrhq_admin.control_state','SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('authenticated','belivrhq_admin.control_state','SELECT,INSERT,UPDATE,DELETE') AS exposed",
      );
      ensure(
        !access.rows[0].exposed,
        "Control state must not be exposed to application roles.",
        503,
      );
      const destination = await client.query(
        "SELECT payload FROM belivrhq_admin.control_state WHERE id=1 FOR UPDATE",
      );
      if (destination.rowCount) {
        const remote = Buffer.from(destination.rows[0].payload);
        verifyAudit(decrypt<State>(remote, config.key), config.key);
        ensure(
          remote.equals(bytes),
          "Existing durable accounts differ. Refusing to overwrite them.",
          409,
        );
      } else
        await client.query(
          "INSERT INTO belivrhq_admin.control_state(id,payload) VALUES(1,$1)",
          [bytes],
        );
      // Fence local fallback before COMMIT. An uncertain commit cannot start a second account store.
      fs.writeFileSync(
        fence,
        JSON.stringify({
          version: 1,
          destination: PROJECTS.staging,
          sourceSHA256: hash,
          at: new Date().toISOString(),
        }) + "\n",
        { mode: 0o600 },
      );
      committing = true;
      await client.query("COMMIT");
      const imported = await client.query(
        "SELECT payload FROM belivrhq_admin.control_state WHERE id=1",
      );
      ensure(
        imported.rowCount === 1 &&
          Buffer.from(imported.rows[0].payload).equals(bytes),
        "Durable account verification failed; preserve the fence and backup.",
        503,
      );
      persistConfig();
      const durable = new ControlStore(
        {
          ...config,
          storeURL: config.databases.staging.url,
          storeCA: config.databases.staging.ca,
        },
        poolFactory,
      );
      try {
        const verified = await durable.read();
        ensure(
          verified.accounts.length === state.accounts.length &&
            verified.accounts.every(
              (a, i) => JSON.stringify(a) === JSON.stringify(state.accounts[i]),
            ),
          "Account credentials/MFA did not verify after handoff.",
          503,
        );
      } finally {
        await durable.close();
      }
      const receipt = {
        destination: PROJECTS.staging,
        accounts: state.accounts.length,
        owners: state.accounts.filter((a) => a.role === "owner" && !a.disabled)
          .length,
        encryptedBytes: bytes.length,
        sourceSHA256: hash,
        verified: true,
        noNewPaidService: true,
      };
      fs.writeFileSync(
        path.join(directory, "receipt.json"),
        JSON.stringify(receipt, null, 2) + "\n",
        { mode: 0o600 },
      );
      return receipt;
    } catch (error) {
      if (!committing) {
        await client.query("ROLLBACK").catch(() => {});
        if (!fenceExisted) fs.rmSync(fence, { force: true });
      }
      throw error;
    } finally {
      client.release();
    }
  } finally {
    await pool?.end();
    fs.rmdirSync(lock);
  }
}
