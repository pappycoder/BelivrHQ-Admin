import fs from "node:fs";
import path from "node:path";
import { ensure } from "./errors";
export type Environment = "staging" | "live";
export const PROJECTS = {
  staging: "knmlbctuukwsrxdwndst",
  live: "wghdeciprsbeinglusbj",
} as const;
export const APPLICATION_ORIGINS = {
  live: "https://www.belivrhq.com",
  staging: "https://staging.belivrhq.com",
} as const;
export type AdminConfig = ReturnType<typeof loadConfig>;
export function loadConfig(
  root = process.cwd(),
  env: NodeJS.ProcessEnv = process.env,
) {
  const file = path.join(root, ".env.vercel.json");
  let local: Record<string, string> = {};
  if (!env.VERCEL && fs.existsSync(file)) {
    const stat = fs.lstatSync(file);
    ensure(
      stat.isFile() && !stat.isSymbolicLink() && !(stat.mode & 0o077),
      "Protect .env.vercel.json with file mode 0600.",
      503,
    );
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    local = {
      ...data.shared,
      ...data[
        env.ADMIN_CONFIG_SCOPE === "production" ? "production" : "preview"
      ],
    };
  }
  const value = (name: string, fallback = "") =>
    env[name] ?? local[name] ?? fallback;
  const origin = value("ADMIN_ORIGIN", "http://127.0.0.1:3002");
  const url = new URL(origin);
  ensure(
    url.origin === origin &&
      (url.protocol === "https:" ||
        ["127.0.0.1", "localhost"].includes(url.hostname)),
    "Use HTTPS or a loopback-only local origin.",
    503,
  );
  ensure(
    !env.VERCEL || url.protocol === "https:",
    "Hosted dashboard access requires HTTPS.",
    503,
  );
  const allowedTargets = value("ADMIN_ENVIRONMENTS", "staging,live")
    .split(",")
    .map((v) => v.trim());
  ensure(
    allowedTargets.length > 0 &&
      allowedTargets.every((v) => v === "staging" || v === "live"),
    "Configure only staging/live dashboard environments.",
    503,
  );
  const key = value("ADMIN_STATE_KEY");
  ensure(
    /^[a-f0-9]{64}$/i.test(key),
    "Run npm run admin:init to prepare private owner setup.",
    503,
  );
  const storeURL = value("ADMIN_CONTROL_DATABASE_URL");
  ensure(
    !env.VERCEL || storeURL,
    "Hosted access requires configured durable encrypted control state; local filesystem state is not supported on Vercel.",
    503,
  );
  return {
    root,
    origin,
    key,
    allowedTargets: allowedTargets as Environment[],
    cloud: !!env.VERCEL,
    storeURL,
    storeCA: value("ADMIN_CONTROL_CA_FILE"),
    stateDir: path.resolve(root, value("ADMIN_STATE_DIR", ".ops")),
    backendRoot: value(
      "BACKEND_COPY_ROOT",
      path.resolve(root, "../BelivrHQ-Backend"),
    ),
    pgBin: value("POSTGRES_BIN"),
    application: {
      mailKey: value("RESEND_API_KEY"),
      mailFrom: value("RESEND_FROM"),
      serviceKeys: {
        live: value("LIVE_SUPABASE_SERVICE_ROLE_KEY"),
        staging: value("STAGING_SUPABASE_SERVICE_ROLE_KEY"),
      },
    },
    databases: Object.fromEntries(
      (Object.keys(PROJECTS) as Environment[]).map((target) => [
        target,
        {
          url: value(`${target.toUpperCase()}_DATABASE_URL`),
          ca: value(`${target.toUpperCase()}_CA_FILE`),
          ref: PROJECTS[target],
        },
      ]),
    ) as Record<Environment, { url: string; ca: string; ref: string }>,
  };
}
export function databaseIdentity(raw: string, target: Environment) {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`Configure the pinned ${target} database connection.`);
  }
  const ref = PROJECTS[target];
  const direct =
    url.hostname === `db.${ref}.supabase.co` &&
    decodeURIComponent(url.username) === "postgres";
  const pooler =
    /^aws-[0-9]+-[a-z0-9-]+\.pooler\.supabase\.com$/.test(url.hostname) &&
    decodeURIComponent(url.username) === `postgres.${ref}`;
  ensure(
    ["postgres:", "postgresql:"].includes(url.protocol) &&
      url.pathname === "/postgres" &&
      (!url.port || url.port === "5432") &&
      !url.hash &&
      url.password &&
      (direct || pooler),
    `The ${target} connection must match its pinned Supabase project on port 5432.`,
    503,
  );
  for (const key of url.searchParams.keys())
    ensure(
      [
        "schema",
        "sslmode",
        "sslrootcert",
        "pgbouncer",
        "connection_limit",
        "pool_timeout",
      ].includes(key),
      "Unreviewed database connection override.",
      503,
    );
  ensure(
    !url.searchParams.has("schema") ||
      url.searchParams.get("schema") === "public",
    "Unreviewed database schema.",
    503,
  );
  ensure(
    !url.searchParams.has("pgbouncer") ||
      url.searchParams.get("pgbouncer") === "false",
    "Transaction poolers are unsupported.",
    503,
  );
  return url;
}
