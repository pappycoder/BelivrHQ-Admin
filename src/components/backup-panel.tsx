"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowDownToLine, RefreshCw, ShieldCheck } from "lucide-react";
import { request } from "../lib/client";
import { bytes } from "./charts";
import CopyButton from "./copy-button";
import type { Action } from "../server/actions";
import {
  downloadRecoveryZip,
  type BackupDownload,
} from "../lib/recovery-download";
type Job = {
  id: string;
  status: string;
  phase: string;
  createdAt: string;
  sha256?: string;
  bytes?: number;
  downloadable: boolean;
};
export default function BackupPanel({
  environment,
  busy,
  confirm,
  notify,
  fail,
}: {
  environment: string;
  busy: boolean;
  confirm: (
    action: Action,
    payload: unknown,
    done?: (result: unknown) => void | Promise<void>,
  ) => Promise<void>;
  notify: (message: string) => void;
  fail: (error: unknown) => void;
}) {
  const [data, setData] = useState<{
    workerOnline: boolean;
    rows: Job[];
  } | null>(null);
  const [acknowledged, setAcknowledged] = useState(false),
    [freePlans, setFreePlans] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const generation = useRef(0);
  useEffect(() => {
    const current = ++generation.current;
    const load = async () => {
      try {
        const result = await request<{ workerOnline: boolean; rows: Job[] }>(
          "backups",
          environment,
        );
        if (generation.current === current) setData(result);
      } catch (error) {
        if (generation.current === current) fail(error);
      }
    };
    queueMicrotask(() => {
      if (generation.current !== current) return;
      setData(null);
      setAcknowledged(false);
      setFreePlans(false);
      void load();
    });
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 10000);
    return () => {
      generation.current = current + 1;
      clearInterval(timer);
    };
  }, [environment, fail]);
  async function refreshBackups() {
    const current = generation.current;
    try {
      const result = await request<{ workerOnline: boolean; rows: Job[] }>(
        "backups",
        environment,
      );
      if (generation.current === current) setData(result);
    } catch (error) {
      if (generation.current === current) fail(error);
    }
  }
  async function download(job: Job) {
    const current = generation.current;
    await confirm("backup-download", { id: job.id }, async (result) => {
      if (generation.current !== current) return;
      setDownloading(true);
      try {
        await downloadRecoveryZip(
          result as BackupDownload,
          environment,
          () => generation.current === current,
        );
        notify(
          "Encrypted ZIP and checksum downloaded. Upload both to your restricted recovery folder.",
        );
      } finally {
        if (generation.current === current) setDownloading(false);
      }
    });
  }
  return (
    <section className="card backup-panel">
      <div className="card-heading">
        <div>
          <h2>
            <ShieldCheck size={18} /> Recovery backups
          </h2>
          <p>
            {environment.toUpperCase()} · Database, persistent Auth records and
            application files
          </p>
        </div>
        <button
          className="button"
          disabled={busy || downloading}
          onClick={() => void refreshBackups()}
        >
          <RefreshCw size={15} /> Refresh backups
        </button>
      </div>
      <p>
        Backup worker:{" "}
        <strong>{data?.workerOnline ? "Online" : "Offline"}</strong>. Creating a
        backup reads the selected database; it does not replace any records.
      </p>
      {!data?.workerOnline && (
        <p className="source-note">
          Start the configured backup-only worker with{" "}
          <code>npm run worker:backup</code> on the recovery computer. It must
          use the same dashboard account store.
        </p>
      )}
      <p className="source-note">
        ZIP downloads: up to 8 MiB · available for one hour · latest backup per
        environment. Save the ZIP and checksum to your restricted Google Drive
        folder. Full snapshots, including larger archives, stay on the recovery
        computer.
      </p>
      <div className="backup-stack">
        <label>
          <input
            type="checkbox"
            checked={acknowledged}
            onChange={(e) => setAcknowledged(e.target.checked)}
          />{" "}
          I have stored the backup decryption key separately. It will not be
          included in the ZIP.
        </label>
        <label>
          <input
            type="checkbox"
            checked={freePlans}
            onChange={(e) => setFreePlans(e.target.checked)}
          />{" "}
          Both projects remain on their existing Free plans.
        </label>
      </div>
      <button
        className="button primary"
        disabled={
          busy ||
          downloading ||
          !data?.workerOnline ||
          !acknowledged ||
          !freePlans ||
          data.rows.some((j) => ["queued", "running"].includes(j.status))
        }
        onClick={() =>
          void confirm(
            "backup-create",
            { keyStoredSeparately: true, freePlansConfirmed: true },
            async () => {
              setData(await request("backups", environment));
              notify("Backup queued. Progress updates automatically.");
            },
          )
        }
      >
        <ShieldCheck size={15} /> Create encrypted backup
      </button>
      <div className="backup-stack" aria-live="polite">
        {data?.rows.map((job) => (
          <article key={job.id} className="card">
            <div className="card-heading">
              <div>
                <h3>
                  {job.status.toUpperCase()} ·{" "}
                  {new Date(job.createdAt).toLocaleString()}
                </h3>
                <p>{job.phase}</p>
              </div>
              {job.downloadable && (
                <button
                  className="button"
                  disabled={busy || downloading}
                  onClick={() => void download(job)}
                >
                  <ArrowDownToLine size={15} /> Download ZIP
                </button>
              )}
            </div>
            {job.bytes != null && (
              <p>
                {bytes(job.bytes)} · SHA-256: <code>{job.sha256}</code>{" "}
                {job.sha256 && (
                  <CopyButton
                    value={job.sha256}
                    label="Copy backup checksum"
                    notify={notify}
                    successMessage="Backup checksum copied."
                    failureMessage="Clipboard unavailable; copy the checksum manually."
                  />
                )}
              </p>
            )}
          </article>
        ))}
        {data && !data.rows.length && (
          <p>No backups requested for this environment yet.</p>
        )}
      </div>
    </section>
  );
}
