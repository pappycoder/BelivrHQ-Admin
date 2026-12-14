import {
  deletionTarget,
  deletionRecordsInput,
  deletionStartInput,
  deletionStepInput,
  deletionStatusInput,
  deletionStorage,
  deletionReady,
  previewDeletion,
  deletionStep,
  type DeletionStorage,
} from "./account-deletion";
import { accountUsage, accountHistory } from "./account-monitor";
import fs from "node:fs";
import { Pool, type PoolClient, type PoolConfig } from "pg";
import { z } from "zod";
import { type AdminConfig, type Environment, databaseIdentity } from "./config";
import { ensure, AdminError } from "./errors";
export const quote = (name: string) => '"' + name.replaceAll('"', '""') + '"';
export const secretColumn = (name: string, type = "") =>
  /password|secret|token|ciphertext|recovery|private_key|signing_key|authorization|cookie|(^|_)salt($|_)|(^|_)hash($|_)/i.test(
    name,
  ) || type === "bytea";
const protectedTable =
  /(authenticator|verified_mfa|session|token|secret|audit|payment|transaction|ledger|pastoral|integration|permission|(^|_)roles?($|_)|subscription|billing|acquisition|deletion|giving$)/i;
export interface Column {
  name: string;
  type: string;
  nullable: boolean;
  defaultValue: string | null;
  generated: boolean;
  primary: boolean;
  secret: boolean;
}
export interface Table {
  schema: string;
  name: string;
  id: string;
  estimatedRows: number;
  exactRows?: number;
  bytes: number;
  indexBytes: number;
  deadRows: number;
  lastAnalyze: string | null;
  columns: Column[];
  mode: "editable" | "readonly" | "metadata";
  reason: string;
  rls: boolean;
  scans: number;
  indexScans: number;
}
export const filterSchema = z
  .object({
    column: z.string().min(1).max(100),
    operator: z.enum([
      "eq",
      "neq",
      "contains",
      "in",
      "gt",
      "gte",
      "lt",
      "lte",
      "null",
      "notnull",
    ]),
    value: z
      .union([z.string().max(1000), z.array(z.string().max(500)).max(50)])
      .optional(),
  })
  .strict();
export const readSchema = z
  .object({
    table: z.string().min(1).max(200),
    filters: z.array(filterSchema).max(20).default([]),
    sort: z.string().max(100).optional(),
    direction: z.enum(["asc", "desc"]).default("asc"),
    page: z.number().int().min(0).max(1000).default(0),
    pageSize: z.number().int().min(1).max(100).default(25),
  })
  .strict();
export type ReadInput = z.infer<typeof readSchema>;
export function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (
    value &&
    typeof value === "object" &&
    !Buffer.isBuffer(value) &&
    !(value instanceof Date)
  )
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [
        k,
        secretColumn(k) ? "[REDACTED]" : redact(v),
      ]),
    );
  return value;
}
export function filterSQL(table: Table, input: ReadInput) {
  const values: unknown[] = [];
  const parts = input.filters.map((filter) => {
    const column = table.columns.find(
      (c) => c.name === filter.column && !c.secret,
    );
    ensure(column, "Choose an available, non-sensitive filter column.");
    const name = quote(column.name);
    if (filter.operator === "null" || filter.operator === "notnull")
      return name + (filter.operator === "null" ? " IS NULL" : " IS NOT NULL");
    if (filter.operator === "in") {
      ensure(
        Array.isArray(filter.value) && filter.value.length,
        "Choose at least one filter value.",
      );
      values.push(filter.value);
      return `${name}::text = ANY($${values.length}::text[])`;
    }
    ensure(typeof filter.value === "string", "Enter a filter value.");
    if (filter.operator === "contains") {
      values.push("%" + filter.value.replace(/[\\%_]/g, "\\$&") + "%");
      return `${name}::text ILIKE $${values.length} ESCAPE '\\'`;
    }
    const operator = {
      eq: "=",
      neq: "<>",
      gt: ">",
      gte: ">=",
      lt: "<",
      lte: "<=",
    }[filter.operator];
    if (
      ["gt", "gte", "lt", "lte"].includes(filter.operator) &&
      /^(smallint|integer|bigint|numeric|decimal|real|double precision)/.test(
        column.type,
      )
    ) {
      ensure(
        /^-?(?:\d+\.?\d*|\.\d+)$/.test(filter.value),
        "Enter a numeric comparison value.",
      );
      values.push(filter.value);
      return `${name}::numeric ${operator} $${values.length}::numeric`;
    }
    values.push(filter.value);
    return `${name}::text ${operator} $${values.length}`;
  });
  return { sql: parts.length ? " WHERE " + parts.join(" AND ") : "", values };
}
export class DatabaseService {
  private pools = new Map<Environment, Pool>();
  constructor(
    readonly config: AdminConfig,
    private readonly poolFactory: (
      options: PoolConfig,
      target: Environment,
    ) => Pool = (options) => new Pool(options),
    readonly deletionFiles: DeletionStorage = deletionStorage(config),
  ) {}
  private pool(target: Environment) {
    let pool = this.pools.get(target);
    if (!pool) {
      const c = this.config.databases[target],
        u = databaseIdentity(c.url, target);
      pool = this.poolFactory(
        {
          host: u.hostname,
          port: 5432,
          database: "postgres",
          user: decodeURIComponent(u.username),
          password: decodeURIComponent(u.password),
          ssl: {
            rejectUnauthorized: true,
            ...(c.ca ? { ca: fs.readFileSync(c.ca) } : {}),
          },
          max: 2,
          connectionTimeoutMillis: 10000,
          idleTimeoutMillis: 10000,
          statement_timeout: 8000,
          query_timeout: 10000,
          options:
            "-c default_transaction_read_only=on -c lock_timeout=2000 -c idle_in_transaction_session_timeout=15000",
        },
        target,
      );
      pool.on("error", () =>
        console.warn(
          "Admin database idle connection interrupted; provider details suppressed.",
        ),
      );
      this.pools.set(target, pool);
    }
    return pool;
  }
  async transaction<T>(
    target: Environment,
    write: boolean,
    fn: (client: PoolClient) => Promise<T>,
  ) {
    const client = await this.pool(target).connect();
    let committing = false;
    try {
      await client.query(
        write
          ? "BEGIN READ WRITE"
          : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
      );
      await client.query("SET LOCAL TimeZone='UTC'");
      const result = await fn(client);
      committing = true;
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      if (write && committing)
        throw new AdminError(
          503,
          "The database commit outcome needs review. Inspect the selected records before any retry.",
          "OUTCOME_REVIEW",
        );
      throw error;
    } finally {
      client.release();
    }
  }
  async catalog(target: Environment) {
    return this.transaction(target, false, async (client) =>
      this.catalogWith(client),
    );
  }
  private async catalogWith(client: PoolClient): Promise<Table[]> {
    const tables = (
      await client.query(
        `SELECT n.nspname AS schema,c.relname AS name,c.relrowsecurity AS rls,GREATEST(c.reltuples,0)::bigint::text AS rows,pg_total_relation_size(c.oid)::text AS bytes,pg_indexes_size(c.oid)::text AS indexes,COALESCE(s.n_dead_tup,0)::text AS dead,s.last_analyze,COALESCE(s.seq_scan,0)::text AS scans,COALESCE(s.idx_scan,0)::text AS index_scans FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_stat_user_tables s ON s.relid=c.oid WHERE c.relkind IN ('r','p') AND n.nspname NOT IN ('pg_catalog','information_schema','belivrhq_admin') AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp%' ORDER BY n.nspname,c.relname`,
      )
    ).rows;
    const columns = (
      await client.query(
        `SELECT n.nspname AS schema,c.relname AS table_name,a.attname AS name,format_type(a.atttypid,a.atttypmod) AS type,NOT a.attnotnull AS nullable,pg_get_expr(d.adbin,d.adrelid) AS default_value,(a.attgenerated<>'' OR a.attidentity<>'') AS generated,EXISTS(SELECT 1 FROM pg_index i WHERE i.indrelid=c.oid AND i.indisprimary AND a.attnum=ANY(i.indkey)) AS primary FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum WHERE a.attnum>0 AND NOT a.attisdropped AND c.relkind IN ('r','p') AND n.nspname NOT IN ('pg_catalog','information_schema','belivrhq_admin') AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp%' ORDER BY n.nspname,c.relname,a.attnum`,
      )
    ).rows;
    return tables.map((t) => {
      const cols: Column[] = columns
        .filter((c) => c.schema === t.schema && c.table_name === t.name)
        .map((c) => ({
          name: c.name,
          type: c.type,
          nullable: c.nullable,
          defaultValue: c.default_value ? "Database default" : null,
          generated: c.generated,
          primary: c.primary,
          secret: secretColumn(c.name, c.type),
        }));
      const managed = t.schema !== "public",
        protectedData = protectedTable.test(t.name),
        primary = cols.some((c) => c.primary);
      return {
        schema: t.schema,
        name: t.name,
        id: t.schema + "." + t.name,
        estimatedRows: Number(t.rows),
        bytes: Number(t.bytes),
        indexBytes: Number(t.indexes),
        deadRows: Number(t.dead),
        lastAnalyze: t.last_analyze?.toISOString() || null,
        columns: cols,
        mode: managed
          ? "metadata"
          : protectedData || !primary
            ? "readonly"
            : "editable",
        reason: managed
          ? "Provider-managed schema: metrics only; use the provider's audited management workflows."
          : protectedData
            ? "Security, audit, private notes and provider-controlled financial state use protected application workflows."
            : !primary
              ? "A primary key is required for safe editing."
              : "Owner-authorized business records; row versions and typed confirmations required.",
        rls: t.rls,
        scans: Number(t.scans),
        indexScans: Number(t.index_scans),
      };
    });
  }
  private async table(client: PoolClient, id: string) {
    const table = (await this.catalogWith(client)).find((t) => t.id === id);
    ensure(table, "Table not found.", 404);
    return table;
  }
  async overview(target: Environment, exact = false) {
    return this.transaction(target, false, async (client) => {
      const tables = await this.catalogWith(client);
      if (exact) {
        // One statement, one snapshot, one existing statement timeout; identifiers
        // come exclusively from the server catalog and are quoted independently.
        if (tables.length) {
          const counts = await client.query(
            tables
              .map(
                (table, i) =>
                  `SELECT $${i + 1}::text AS id,count(*)::text AS count FROM ${quote(table.schema)}.${quote(table.name)}`,
              )
              .join(" UNION ALL "),
            tables.map((table) => table.id),
          );
          const byId = new Map(
            counts.rows.map((row) => [row.id, Number(row.count)]),
          );
          for (const table of tables) table.exactRows = byId.get(table.id)!;
        }
      }
      const stat = (
        await client.query(
          `SELECT pg_database_size(current_database())::text AS bytes,numbackends,xact_commit::text,xact_rollback::text,blks_read::text,blks_hit::text,deadlocks::text,temp_bytes::text,stats_reset FROM pg_stat_database WHERE datname=current_database()`,
        )
      ).rows[0];
      const activity = (
        await client.query(
          "SELECT COALESCE(state,'unknown') AS state,count(*)::int AS count FROM pg_stat_activity WHERE datname=current_database() GROUP BY state",
        )
      ).rows;
      const storage = (
        await client.query(
          `SELECT count(*)::int AS files,COALESCE(sum(CASE WHEN metadata->>'size' ~ '^[0-9]+$' THEN (metadata->>'size')::bigint ELSE 0 END),0)::text AS bytes FROM storage.objects`,
        )
      ).rows[0];
      const commits = Number(stat.xact_commit),
        rollbacks = Number(stat.xact_rollback),
        hits = Number(stat.blks_hit),
        reads = Number(stat.blks_read);
      return {
        at: new Date().toISOString(),
        environment: target,
        project: this.config.databases[target].ref,
        databaseBytes: Number(stat.bytes),
        tableCount: tables.length,
        estimatedRows: tables.reduce((n, t) => n + t.estimatedRows, 0),
        exactRows: exact ? tables.reduce((n, t) => n + t.exactRows!, 0) : null,
        countKind: exact ? "exact" : "estimate",
        indexBytes: tables.reduce((n, t) => n + t.indexBytes, 0),
        deadRows: tables.reduce((n, t) => n + t.deadRows, 0),
        connections: Number(stat.numbackends),
        cacheHitPercent: hits + reads ? (100 * hits) / (hits + reads) : null,
        commits,
        rollbacks,
        rollbackPercent:
          commits + rollbacks
            ? (100 * rollbacks) / (commits + rollbacks)
            : null,
        deadlocks: Number(stat.deadlocks),
        tempBytes: Number(stat.temp_bytes),
        statsResetAt: stat.stats_reset?.toISOString() || null,
        storage: { files: storage.files, bytes: Number(storage.bytes) },
        activity,
        tables,
        limitations: [
          exact
            ? "Exact counts share the displayed read-only snapshot; later writes require another refresh."
            : "Row counts are PostgreSQL planner estimates, not billing or exact counts.",
          "Counters cover the database statistics window, which may reset.",
          "Historical charts begin when this dashboard observes the environment.",
          "Provider billing, CPU, memory and distributed traces are unavailable without a configured provider integration.",
        ],
      };
    });
  }
  async accountUsage(target: Environment, input: unknown) {
    return this.transaction(target, false, (client) =>
      accountUsage(client, input),
    );
  }
  async accountHistory(target: Environment, input: unknown) {
    return this.transaction(target, false, (client) =>
      accountHistory(client, input),
    );
  }
  async deletionPreview(target: Environment, raw: unknown) {
    const input = deletionTarget.parse(raw);
    return this.transaction(target, false, async (client) => ({
      ...(await previewDeletion(client, input)),
      storageReady: this.deletionFiles.ready(target),
    }));
  }
  async deletionRecords(target: Environment, raw: unknown) {
    const input = deletionRecordsInput.parse(raw);
    return this.transaction(target, false, async (client) => {
      await deletionReady(client);
      const result = await client.query(
        "SELECT public.belivrhq_deletion_records($1,$2,$3,$4) AS rows",
        [input.kind, input.id, input.table, input.page],
      );
      return {
        rows: result.rows[0].rows,
        page: input.page,
        table: input.table,
      };
    });
  }
  async deletionStart(target: Environment, raw: unknown, operatorId: string) {
    const input = deletionStartInput.parse(raw);
    return this.transaction(target, true, async (client) => {
      const preview = await previewDeletion(client, input);
      ensure(
        !preview.storageObjects || this.deletionFiles.ready(target),
        "Configure this environment's Storage service key before starting deletion.",
        503,
      );
      const result = await client.query(
        "SELECT public.belivrhq_deletion_start($1,$2,$3,$4) AS job",
        [input.kind, input.id, input.digest, operatorId],
      );
      return result.rows[0].job;
    });
  }
  async deletionStatus(target: Environment, raw: unknown) {
    const input = deletionStatusInput.parse(raw);
    return this.transaction(target, false, async (client) => {
      await deletionReady(client);
      if (!input.id)
        return {
          jobs: (
            await client.query(
              "SELECT id,kind,target_id,state,created_at,finished_at FROM public.account_deletions WHERE requested_by<>'database' OR state='cleaning' ORDER BY (state='cleaning') DESC,created_at DESC,id LIMIT 100",
            )
          ).rows,
        };
      const job = (
        await client.query(
          "SELECT id,kind,target_id,state FROM public.account_deletions WHERE id=$1",
          [input.id],
        )
      ).rows[0];
      ensure(job, "Deletion operation not found.", 404);
      if (job.state === "complete")
        return {
          ...job,
          targetId: job.target_id,
          storageObjects: 0,
          tables: [],
        };
      return {
        ...(await previewDeletion(
          client,
          { kind: job.kind, id: job.target_id },
          false,
        )),
        id: job.id,
        state: job.state,
        storageReady: this.deletionFiles.ready(target),
      };
    });
  }
  async deletionContinue(target: Environment, raw: unknown) {
    const input = deletionStepInput.parse(raw);
    return this.transaction(target, true, async (client) => {
      const result = await deletionStep(
        client,
        target,
        input,
        this.deletionFiles,
      );
      return {
        ...result,
        storageReady: this.deletionFiles.ready(target),
        ...(result.state === "complete"
          ? { tables: [], storageObjects: 0, blockers: [] }
          : {}),
      };
    });
  }
  async acquisition(
    target: Environment,
    input: { start: string; end: string },
  ) {
    return this.transaction(target, false, async (client) => {
      await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await client.query("SET LOCAL TIME ZONE 'UTC'");
      const dates = [input.start, input.end];
      const cohorts = await client.query(
        `
        WITH cohort AS (
          SELECT c.id,c.created_at,COALESCE(a.referral_source,'unknown') AS referral_source,
            COALESCE(a.campaign->>'source','unknown') AS source,
            COALESCE(a.campaign->>'campaign','unknown') AS campaign,
            EXISTS(SELECT 1 FROM public.subscription_payments p WHERE p.church_id=c.id
              AND p.status='success' AND p.application_status='applied' AND p.verified_at IS NOT NULL) AS paid,
            EXISTS(SELECT 1 FROM public.members m WHERE m.church_id=c.id AND m.created_at<=c.created_at+interval '30 days')
            AND (EXISTS(SELECT 1 FROM public.attendance t WHERE t.church_id=c.id AND t.created_at<=c.created_at+interval '30 days')
              OR EXISTS(SELECT 1 FROM public.transactions t WHERE t.church_id=c.id AND t.status='success' AND t.created_at<=c.created_at+interval '30 days')) AS activated
          FROM public.churches c LEFT JOIN public.church_acquisition a ON a.church_id=c.id
          WHERE c.created_at >= $1::date AND c.created_at < $2::date+interval '1 day'
            AND c.name !~* '^BHQ-(ACCEPTANCE|CAPACITY|RESTORE)-'
        ) SELECT source,campaign,referral_source,count(*)::int AS registrations,
          count(*) FILTER(WHERE paid)::int AS verified_paid_churches,
          count(*) FILTER(WHERE activated)::int AS activated_within_30_days,
          count(*) FILTER(WHERE created_at<=now()-interval '30 days')::int AS mature_cohort,
          count(*) FILTER(WHERE activated AND created_at<=now()-interval '30 days')::int AS mature_activated,
          round(100.0*count(*) FILTER(WHERE activated AND created_at<=now()-interval '30 days')/
            NULLIF(count(*) FILTER(WHERE created_at<=now()-interval '30 days'),0),1) AS activation_percent
        FROM cohort GROUP BY source,campaign,referral_source ORDER BY registrations DESC LIMIT 500`,
        dates,
      );
      const observations = await client.query(
        `SELECT day,event,campaign->>'source' AS source,
        campaign->>'campaign' AS campaign,sum(count)::int AS observations
        FROM public.acquisition_daily WHERE day >= $1::date AND day <= $2::date
        AND COALESCE(campaign->>'campaign','') !~* '^BHQ-(ACCEPTANCE|CAPACITY|RESTORE)-'
        GROUP BY day,event,campaign->>'source',campaign->>'campaign' ORDER BY day DESC LIMIT 500`,
        dates,
      );
      return { cohorts: cohorts.rows, observations: observations.rows };
    });
  }

  async analytics(target: Environment, id: string) {
    return this.transaction(target, false, async (client) => {
      const table = await this.table(client, id);
      const indexes = (
        await client.query(
          `SELECT i.indexrelname AS name,i.idx_scan::text AS scans,pg_relation_size(i.indexrelid)::text AS bytes FROM pg_stat_user_indexes i WHERE i.schemaname=$1 AND i.relname=$2 ORDER BY pg_relation_size(i.indexrelid) DESC`,
          [table.schema, table.name],
        )
      ).rows.map((i) => ({
        ...i,
        scans: Number(i.scans),
        bytes: Number(i.bytes),
      }));
      const columns = (
        await client.query(
          "SELECT attname AS name,null_frac AS null_fraction,n_distinct AS distinct_estimate FROM pg_stats WHERE schemaname=$1 AND tablename=$2 ORDER BY attname",
          [table.schema, table.name],
        )
      ).rows.filter((c) => !secretColumn(c.name));
      let growth: Record<string, unknown>[] = [];
      if (
        table.schema === "public" &&
        table.columns.some(
          (c) => c.name === "created_at" && /timestamp|date/.test(c.type),
        )
      )
        growth = (
          await client.query(
            `SELECT date_trunc('day',created_at)::date::text AS day,count(*)::int AS count FROM ${quote(table.schema)}.${quote(table.name)} WHERE created_at>=CURRENT_DATE-INTERVAL '30 days' GROUP BY 1 ORDER BY 1`,
          )
        ).rows;
      return { table, indexes, columns, growth, at: new Date().toISOString() };
    });
  }
  async records(target: Environment, raw: unknown, exportLimit?: number) {
    const input = readSchema.parse(raw);
    return this.transaction(target, false, async (client) => {
      const table = await this.table(client, input.table);
      ensure(
        table.mode !== "metadata",
        "This managed table exposes metrics only.",
        403,
      );
      const columns = table.columns.filter((c) => !c.secret);
      ensure(columns.length, "No readable columns.", 403);
      const sort = input.sort
        ? columns.find((c) => c.name === input.sort)
        : columns.find((c) => c.primary) || columns[0];
      ensure(sort, "Invalid sort column.");
      const filters = filterSQL(table, input),
        limit = exportLimit || input.pageSize,
        offset = exportLimit ? 0 : input.page * input.pageSize;
      const counts = (
        await client.query(
          `SELECT count(*)::text AS total,${filters.sql ? `count(*) FILTER (WHERE ${filters.sql.slice(" WHERE ".length)})` : "count(*)"}::text AS matched FROM ${quote(table.schema)}.${quote(table.name)}`,
          filters.values,
        )
      ).rows[0];
      const totalRows = Number(counts.total),
        matchedRows = Number(counts.matched);
      ensure(
        Number.isSafeInteger(totalRows) &&
          totalRows >= 0 &&
          Number.isSafeInteger(matchedRows) &&
          matchedRows >= 0,
        "The record count exceeds the supported range.",
      );
      const order = (column: Column) =>
        quote(column.name) + (/^json/.test(column.type) ? "::text" : "");
      const tie = columns
        .filter((c) => c.primary && c.name !== sort.name)
        .map((c) => ", " + order(c) + " ASC")
        .join("");
      const values = [...filters.values, limit + 1, offset];
      const result = await client.query(
        `SELECT ${columns.map((c) => quote(c.name)).join(",")},xmin::text AS __version FROM ${quote(table.schema)}.${quote(table.name)}${filters.sql} ORDER BY ${order(sort)} ${input.direction.toUpperCase()} NULLS LAST${tie} LIMIT $${values.length - 1} OFFSET $${values.length}`,
        values,
      );
      return {
        table,
        columns: columns.map((c) => c.name),
        rows: result.rows.slice(0, limit).map((row) => {
          const { __version, ...values } = row;
          return {
            values: redact(values) as Record<string, unknown>,
            key: Object.fromEntries(
              columns
                .filter((c) => c.primary)
                .map((c) => [c.name, row[c.name]]),
            ),
            version: __version as string,
          };
        }),
        hasMore: result.rows.length > limit,
        totalRows,
        matchedRows,
        limit,
        at: new Date().toISOString(),
      };
    });
  }
  async mutate(
    target: Environment,
    input: {
      table: string;
      operation: "create" | "update" | "delete";
      values?: Record<string, unknown>;
      rows?: { key: Record<string, unknown>; version: string }[];
    },
  ) {
    return this.transaction(target, true, async (client) => {
      const table = await this.table(client, input.table);
      ensure(
        input.operation !== "delete" ||
          !["public.churches", "public.profiles"].includes(table.id),
        "Use Account deletion to review all linked records before removing a church or login.",
        403,
      );
      ensure(table.mode === "editable", table.reason, 403);
      const writable = table.columns.filter(
        (c) =>
          !c.secret &&
          !c.generated &&
          !c.primary &&
          ![
            "created_at",
            "updated_at",
            "role",
            "roles",
            "permissions",
            "is_admin_hq",
            "user_id",
            "subscription_status",
            "paid_until",
            "plan",
            "billing_cycle",
          ].includes(c.name),
      );
      const values = input.values || {},
        names = Object.keys(values);
      ensure(
        names.length <= 50 &&
          names.every((name) => writable.some((c) => c.name === name)),
        "Payload contains an immutable, sensitive or unknown column.",
      );
      for (const name of names) {
        const c = writable.find((c) => c.name === name)!;
        ensure(values[name] !== null || c.nullable, `${name} cannot be null.`);
        ensure(
          JSON.stringify(values[name]).length <= 20000,
          "A field exceeds its supported size.",
        );
      }
      const tableName = quote(table.schema) + "." + quote(table.name);
      if (input.operation === "create") {
        const parameters = names.map((n) =>
          /^jsonb?$/.test(table.columns.find((c) => c.name === n)!.type)
            ? JSON.stringify(values[n])
            : values[n],
        );
        await client.query(
          names.length
            ? `INSERT INTO ${tableName} (${names.map(quote).join(",")}) VALUES (${names.map((_, i) => "$" + (i + 1)).join(",")})`
            : `INSERT INTO ${tableName} DEFAULT VALUES`,
          parameters,
        );
        return { changed: 1 };
      }
      ensure(
        input.rows && input.rows.length > 0 && input.rows.length <= 100,
        "Select between 1 and 100 rows.",
      );
      ensure(
        input.operation === "delete" || names.length > 0,
        "Choose fields to update.",
      );
      const primary = table.columns.filter((c) => c.primary);
      const seen = new Set<string>();
      for (const row of input.rows) {
        ensure(
          primary.length &&
            Object.keys(row.key).length === primary.length &&
            primary.every((c) => Object.hasOwn(row.key, c.name)) &&
            /^\d+$/.test(row.version),
          "A complete row key and version are required.",
        );
        const identity = JSON.stringify(primary.map((c) => row.key[c.name]));
        ensure(!seen.has(identity), "Duplicate row selection.");
        seen.add(identity);
        const parameters: unknown[] =
          input.operation === "update"
            ? names.map((n) =>
                /^jsonb?$/.test(table.columns.find((c) => c.name === n)!.type)
                  ? JSON.stringify(values[n])
                  : values[n],
              )
            : [];
        const where = primary.map((c) => {
          parameters.push(row.key[c.name]);
          return `${quote(c.name)}=$${parameters.length}`;
        });
        parameters.push(row.version);
        where.push(`xmin::text=$${parameters.length}`);
        const query =
          input.operation === "delete"
            ? `DELETE FROM ${tableName}`
            : `UPDATE ${tableName} SET ${names.map((n, i) => `${quote(n)}=$${i + 1}`).join(",")}`;
        const result = await client.query(
          query + " WHERE " + where.join(" AND "),
          parameters,
        );
        ensure(
          result.rowCount === 1,
          "A selected record changed or disappeared. Reload and review before retrying.",
          409,
        );
      }
      return { changed: input.rows.length };
    });
  }
  async close() {
    await Promise.all([...this.pools.values()].map((p) => p.end()));
  }
}
