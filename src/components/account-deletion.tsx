"use client";
import { useRef, useState } from "react";
import DataGrid, { type GridRow } from "./data-grid";
import GlassDisclosure from "./glass-disclosure";
import type { Action } from "../server/actions";
import type { DeletionPreview } from "../server/account-deletion";
type Confirm = (
  action: Action,
  payload: unknown,
  done?: (result: unknown) => void | Promise<void>,
) => Promise<void>;
type Job = Partial<DeletionPreview> & {
  id: string;
  kind: "church" | "auth_user";
  targetId: string;
  state: "cleaning" | "complete";
  storageReady?: boolean;
  storageReviewRequired?: boolean;
};
type Preview = DeletionPreview & { storageReady: boolean };
const when = (value: unknown) =>
  value
    ? new Date(String(value)).toLocaleString(undefined, { timeZone: "UTC" }) +
      " UTC"
    : "—";
export default function AccountDeletion({
  confirm,
  busy,
  environment,
}: {
  confirm: Confirm;
  busy: boolean;
  environment: string;
}) {
  const [kind, setKind] = useState<"church" | "auth_user">("church"),
    [target, setTarget] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null),
    [job, setJob] = useState<Job | null>(null),
    [jobs, setJobs] = useState<GridRow[]>([]);
  const [records, setRecords] = useState<{
    table: string;
    rows: GridRow[];
    page: number;
  } | null>(null);
  const version = useRef(0);
  const reset = () => {
    ++version.current;
    setPreview(null);
    setJob(null);
    setRecords(null);
  };
  async function run(
    action: Action,
    payload: unknown,
    done: (result: unknown) => void,
  ) {
    const v = ++version.current;
    await confirm(action, payload, (result) => {
      if (v === version.current) done(result);
    });
  }
  const current = job?.state === "cleaning" ? job : preview;
  const rows = current?.tables ?? [];
  const count = rows.reduce((sum, row) => sum + Number(row.count), 0);
  const blocked = !!current?.blockers?.length;
  const waiting = !!current?.waitUntil;
  const finished = job?.state === "complete";
  async function inspect(table: string, page = 0) {
    if (!current?.kind || !current.targetId) return;
    await run(
      "deletion-records",
      { kind: current.kind, id: current.targetId, table, page },
      (result) => setRecords(result as typeof records),
    );
  }
  return (
    <section className="card acquisition-report account-deletion">
      <h2>Account deletion</h2>
      <p>
        Review every affected table before deleting a church or Auth user in{" "}
        {environment}. Archived records are included.
      </p>
      <form
        className="acquisition-filters"
        onSubmit={(event) => {
          event.preventDefault();
          void run(
            "deletion-preview",
            { kind, id: target.trim() },
            (result) => {
              setPreview(result as Preview);
              setJob(null);
              setRecords(null);
            },
          );
        }}
      >
        <label>
          Account type
          <select
            aria-label="Account type"
            value={kind}
            disabled={busy}
            onChange={(e) => {
              reset();
              setKind(e.target.value as typeof kind);
            }}
          >
            <option value="church">Church</option>
            <option value="auth_user">Auth user</option>
          </select>
        </label>
        <label>
          Account ID
          <input
            value={target}
            disabled={busy}
            onChange={(e) => {
              reset();
              setTarget(e.target.value);
            }}
            maxLength={36}
            placeholder="Paste the church or Auth user UUID"
            required
          />
        </label>
        <button className="button primary" disabled={busy || !target.trim()}>
          Review affected records
        </button>
      </form>
      <p className="muted">
        Church deletion includes its exclusive Auth identities. User deletion
        removes login data and personal memberships; the church, directory
        members and shared activity remain.
      </p>
      {(current || finished) && (
        <>
          <h2>
            {finished
              ? "Deletion completed"
              : (current?.label ?? current?.targetId)}
          </h2>
          {finished ? (
            <p role="status">
              The approved account records and files have been removed. An Auth
              user that was already missing does not block completion.
            </p>
          ) : (
            <>
              {current?.kind === "auth_user" && !current.rootExists && (
                <p role="status">
                  The Auth user is already absent. Remaining personal records
                  can still be cleaned up.
                </p>
              )}
              <div className="account-pagination">
                <strong>{count.toLocaleString()} affected rows</strong>
                <span>
                  {Number(current?.storageObjects ?? 0).toLocaleString()}{" "}
                  uploaded files · {current?.targetId}
                </span>
              </div>
              <DataGrid
                label="Deletion impact"
                selectable={false}
                actionsLabel="Records"
                columns={["table", "effect", "column", "count"]}
                rows={rows}
                rowKey={(row) =>
                  `${row.table}:${row.effect}:${row.column ?? ""}`
                }
                rowActions={(row) => (
                  <button
                    className="button small"
                    disabled={busy}
                    aria-label={`List ${row.table} ${row.effect} records`}
                    onClick={() => void inspect(String(row.table))}
                  >
                    List records
                  </button>
                )}
                empty="No related database records remain."
              />
              {!!current?.storageObjects && (
                <button
                  className="button"
                  disabled={busy}
                  onClick={() => void inspect("storage.objects")}
                >
                  List uploaded files
                </button>
              )}
              {current?.blockers?.map((blocker, index) => (
                <p role="alert" className="deletion-blocker" key={index}>
                  {blocker.reason}
                  {blocker.table
                    ? ` · ${blocker.table} (${blocker.count})`
                    : ""}
                </p>
              ))}
              {waiting && (
                <p role="status">
                  Existing signed upload links expire at{" "}
                  {when(current?.waitUntil)}. Cleanup can continue after that
                  time.
                </p>
              )}
              {job?.storageReviewRequired && (
                <p role="alert">
                  Storage cleanup needs review. The operation remains
                  unfinished; refresh its status before retrying.
                </p>
              )}
              {records && (
                <GlassDisclosure open title={`${records.table} · record IDs`}>
                  <DataGrid
                    label="Affected record identifiers"
                    selectable={false}
                    rows={records.rows}
                    columns={[
                      ...new Set(
                        records.rows.flatMap((row) => Object.keys(row)),
                      ),
                    ]}
                    empty="No records remain on this page."
                  />
                  <div className="account-pagination">
                    <span>
                      Page {records.page + 1} · IDs only; credentials and
                      private content stay hidden
                    </span>
                    <button
                      className="button small"
                      disabled={busy || records.page === 0}
                      onClick={() =>
                        void inspect(records.table, records.page - 1)
                      }
                    >
                      Previous records
                    </button>
                    <button
                      className="button small"
                      disabled={busy || records.rows.length < 100}
                      onClick={() =>
                        void inspect(records.table, records.page + 1)
                      }
                    >
                      Next records
                    </button>
                  </div>
                </GlassDisclosure>
              )}
              {!job && preview?.operationId && (
                <button
                  className="button"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      "deletion-status",
                      { id: preview.operationId },
                      (result) => {
                        setJob(result as Job);
                        setRecords(null);
                      },
                    )
                  }
                >
                  Review existing deletion
                </button>
              )}
              {!job && preview && !preview.operationId && (
                <button
                  className="button danger"
                  disabled={
                    busy ||
                    blocked ||
                    (!count && !preview.storageObjects) ||
                    (!preview.storageReady && preview.storageObjects > 0) ||
                    (!preview.rootExists && preview.kind === "church")
                  }
                  onClick={() =>
                    void run(
                      "deletion-start",
                      {
                        kind: preview.kind,
                        id: preview.targetId,
                        digest: preview.digest,
                      },
                      (result) => {
                        setJob({ ...preview, ...(result as Job) });
                        setRecords(null);
                      },
                    )
                  }
                >
                  Start permanent deletion
                </button>
              )}
              {!current?.storageReady && !!current?.storageObjects && (
                <p role="alert">
                  Configure this environment’s existing Storage service key
                  before deletion can start.
                </p>
              )}
              {job && (
                <div className="account-pagination">
                  <button
                    className="button"
                    disabled={busy}
                    onClick={() =>
                      void run("deletion-status", { id: job.id }, (result) => {
                        setJob(result as Job);
                        setRecords(null);
                      })
                    }
                  >
                    Refresh deletion status
                  </button>
                  <button
                    className="button danger"
                    disabled={
                      busy ||
                      blocked ||
                      waiting ||
                      (!current?.storageReady && !!current?.storageObjects)
                    }
                    onClick={() =>
                      void run(
                        "deletion-step",
                        {
                          id: job.id,
                          phase:
                            Number(current?.storageObjects) > 0
                              ? "storage"
                              : count > 1000
                                ? "records"
                                : "finalize",
                        },
                        (result) => {
                          setJob({ ...job, ...(result as Job) });
                          setRecords(null);
                        },
                      )
                    }
                  >
                    {Number(current?.storageObjects) > 0
                      ? "Remove next 100 files"
                      : count > 1000
                        ? "Process next 1,000 records"
                        : "Finish permanent deletion"}
                  </button>
                </div>
              )}
              {job && (
                <p className="muted">
                  Cleanup is paused between confirmed steps. The account remains
                  locked until completion; you can reopen this operation below.
                </p>
              )}
            </>
          )}
        </>
      )}
      <GlassDisclosure title="Resume a deletion">
        <button
          className="button"
          disabled={busy}
          onClick={() =>
            void run("deletion-status", {}, (result) =>
              setJobs((result as { jobs: GridRow[] }).jobs),
            )
          }
        >
          Load deletion operations
        </button>
        <DataGrid
          label="Deletion operations"
          selectable={false}
          rows={jobs.map((row) => ({
            ...row,
            created_at: when(row.created_at),
          }))}
          columns={["id", "kind", "target_id", "state", "created_at"]}
          actionsLabel="Review"
          rowActions={(row) => (
            <button
              className="button small"
              disabled={busy}
              aria-label={`Review deletion ${row.id}`}
              onClick={() =>
                void run("deletion-status", { id: row.id }, (result) => {
                  setJob(result as Job);
                  setPreview(null);
                  setRecords(null);
                })
              }
            >
              Review operation
            </button>
          )}
        />
      </GlassDisclosure>
    </section>
  );
}
