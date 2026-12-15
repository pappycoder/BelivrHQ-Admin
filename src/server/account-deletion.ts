import { z } from "zod";
import { createClient } from "@supabase/supabase-js";
import type { PoolClient } from "pg";
import { ensure, AdminError } from "./errors";
import { PROJECTS, type AdminConfig, type Environment } from "./config";
export const deletionTarget = z
  .object({
    kind: z.enum(["church", "auth_user"]),
    id: z
      .string()
      .uuid()
      .transform((v) => v.toLowerCase()),
  })
  .strict();
export const deletionRecordsInput = deletionTarget
  .extend({
    table: z
      .string()
      .regex(/^(public|auth|storage)\.[a-z_][a-z0-9_]*$/)
      .max(120),
    page: z.number().int().min(0).max(100000).default(0),
  })
  .strict();
export const deletionStartInput = deletionTarget
  .extend({ digest: z.string().regex(/^[a-f0-9]{32}$/) })
  .strict();
export const deletionStepInput = z
  .object({
    id: z.string().uuid(),
    phase: z.enum(["storage", "records", "finalize"]),
  })
  .strict();
export const deletionStatusInput = z
  .object({ id: z.string().uuid().optional() })
  .strict();
export type DeletionPreview = {
  kind: "church" | "auth_user";
  targetId: string;
  label: string | null;
  rootExists: boolean;
  operationId?: string | null;
  tables: {
    table: string;
    effect: "delete" | "detach";
    column?: string;
    count: number;
  }[];
  storageObjects: number;
  waitUntil: string | null;
  blockers: { reason: string; table?: string; count?: number }[];
  digest: string;
  at: string;
};
export interface DeletionStorage {
  ready: (environment: Environment) => boolean;
  remove: (
    environment: Environment,
    bucket: string,
    paths: string[],
  ) => Promise<boolean>;
}
export function deletionStorage(config: AdminConfig): DeletionStorage {
  return {
    ready: (environment) => !!config.application.serviceKeys[environment],
    remove: async (environment, bucket, paths) => {
      ensure(
        config.application.serviceKeys[environment],
        "Configure the existing environment's Storage service key before removing files.",
        503,
      );
      ensure(
        /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,99}$/.test(bucket) &&
          paths.length > 0 &&
          paths.length <= 100 &&
          paths.every(
            (p) => p.length > 0 && p.length <= 4096 && !/[\u0000\r\n]/.test(p),
          ),
        "The approved Storage inventory needs review.",
        409,
      );
      try {
        const client = createClient(
          `https://${PROJECTS[environment]}.supabase.co`,
          config.application.serviceKeys[environment],
          {
            auth: {
              persistSession: false,
              autoRefreshToken: false,
              detectSessionInUrl: false,
            },
            global: {
              fetch: (url, init) =>
                fetch(url, {
                  ...init,
                  redirect: "error",
                  signal: AbortSignal.timeout(6000),
                }),
            },
          },
        );
        const { error } = await client.storage.from(bucket).remove(paths);
        return !error;
      } catch {
        return false;
      }
    },
  };
}
export async function deletionReady(client: PoolClient) {
  const result = await client.query(
    "SELECT to_regprocedure('public.belivrhq_deletion_preview(text,text,boolean)') IS NOT NULL AS ready",
  );
  ensure(
    result.rows[0]?.ready,
    "Apply the backend account-deletion migration before using this view.",
    503,
  );
}
export async function previewDeletion(
  client: PoolClient,
  input: z.infer<typeof deletionTarget>,
  versions = true,
) {
  await deletionReady(client);
  const result = await client.query(
    "SELECT public.belivrhq_deletion_preview($1,$2,$3) AS preview",
    [input.kind, input.id, versions],
  );
  return result.rows[0].preview as DeletionPreview;
}
export async function deletionStep(
  client: PoolClient,
  environment: Environment,
  input: z.infer<typeof deletionStepInput>,
  storage: DeletionStorage,
) {
  await client.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");
  await deletionReady(client);
  const result = await client.query(
    "SELECT id,kind,target_id,state FROM public.account_deletions WHERE id=$1 FOR UPDATE",
    [input.id],
  );
  const job = result.rows[0];
  ensure(job, "Deletion operation not found.", 404);
  if (job.state === "complete")
    return { ...job, targetId: job.target_id, storageObjects: 0, tables: [] };
  const preview = await previewDeletion(
    client,
    { kind: job.kind, id: job.target_id },
    false,
  );
  ensure(
    !preview.blockers.length,
    "The deletion has new blockers. Review its remaining records.",
    409,
  );
  if (preview.waitUntil)
    return {
      ...preview,
      id: job.id,
      state: "cleaning",
      waitingForUploads: true,
    };
  if (input.phase === "storage") {
    const files = await client.query(
      "SELECT bucket,path FROM public.belivrhq_deletion_storage($1,$2) LIMIT 100",
      [job.kind, job.target_id],
    );
    if (!files.rows.length)
      return { ...preview, id: job.id, state: "cleaning" };
    const bucket = files.rows[0].bucket;
    const paths = files.rows
      .filter((row) => row.bucket === bucket)
      .map((row) => String(row.path));
    ensure(
      storage.ready(environment),
      "Configure this environment's Storage service key before continuing cleanup.",
      503,
    );
    const accepted = await storage.remove(environment, bucket, paths);
    // The provider commits its own transaction. READ COMMITTED observes the result;
    // API success alone never establishes that files have actually disappeared.
    const after = await previewDeletion(
      client,
      { kind: job.kind, id: job.target_id },
      false,
    );
    return {
      ...after,
      id: job.id,
      state: "cleaning",
      storageReviewRequired:
        !accepted || after.storageObjects >= preview.storageObjects,
    };
  }
  ensure(
    preview.storageObjects === 0,
    "Remove the approved Storage files before deleting database records.",
    409,
  );
  const functionName =
    input.phase === "records"
      ? "belivrhq_deletion_batch"
      : "belivrhq_deletion_finish";
  try {
    const update = await client.query(
      `SELECT public.${functionName}($1) AS result`,
      [job.id],
    );
    return update.rows[0].result;
  } catch (error) {
    if (error instanceof AdminError) throw error;
    // SQL/provider diagnostics may contain identifiers or data. Never expose them.
    throw new AdminError(
      409,
      "Deletion could not finish. Refresh its remaining records and resolve any blocker before retrying.",
    );
  }
}
