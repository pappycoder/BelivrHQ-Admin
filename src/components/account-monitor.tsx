"use client";
import { useRef, useState } from "react";
import DataGrid, { type GridRow } from "./data-grid";
import GlassDisclosure from "./glass-disclosure";
import type { Action } from "../server/actions";

type Confirm = (
  action: Action,
  payload: unknown,
  done?: (result: unknown) => void | Promise<void>,
) => Promise<void>;
type Accounts = {
  accounts: GridRow[];
  total: number;
  page: number;
  at: string;
};
type Detail = {
  account: GridRow;
  resources: GridRow[];
  payments: GridRow[];
  hasMore: boolean;
  page: number;
  at: string;
};
const date = (v: unknown) =>
  v
    ? new Date(String(v)).toISOString().replace("T", " ").slice(0, 19) + " UTC"
    : "—";
const count = (v: unknown, storage = false) =>
  Number(v) === -1
    ? "Unlimited"
    : storage
      ? Number(v) >= 1e9
        ? `${Number((Number(v) / 1e9).toFixed(2))} GB`
        : Number(v) >= 1e6
          ? `${Number((Number(v) / 1e6).toFixed(2))} MB`
          : `${Number(v).toLocaleString()} bytes`
      : Number(v).toLocaleString();
const pair = (used: unknown, limit: unknown, storage = false) =>
  `${count(used, storage)} / ${count(limit, storage)}`;

export default function AccountMonitor({
  confirm,
  busy,
  environment,
}: {
  confirm: Confirm;
  busy: boolean;
  environment: string;
}) {
  const [search, setSearch] = useState("");
  const [accounts, setAccounts] = useState<Accounts | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const version = useRef(0);
  async function load(page = 0) {
    const current = ++version.current;
    await confirm("account-usage-read", { search, page }, (result) => {
      if (current === version.current) {
        setAccounts(result as Accounts);
        setDetail(null);
      }
    });
  }
  async function inspect(churchId: string, page = 0) {
    const current = ++version.current;
    await confirm("account-history-read", { churchId, page }, (result) => {
      if (current === version.current) setDetail(result as Detail);
    });
  }
  const account = detail?.account;
  return (
    <section className="card acquisition-report account-monitor">
      <h2>Account usage & subscriptions</h2>
      <p>
        Church accounts in {environment}. Archived records and reserved uploads
        count toward usage.
      </p>
      <form
        className="acquisition-filters"
        onSubmit={(e) => {
          e.preventDefault();
          void load();
        }}
      >
        <label>
          Church name or ID
          <input
            value={search}
            maxLength={100}
            onChange={(e) => {
              ++version.current;
              setSearch(e.target.value);
              setAccounts(null);
              setDetail(null);
            }}
            placeholder="Search all church accounts"
          />
        </label>
        <button className="button primary" disabled={busy}>
          Load accounts
        </button>
      </form>
      <DataGrid
        label="Church account usage"
        selectable={false}
        actionsLabel="Details"
        columns={[
          "church",
          "plan",
          "cycle",
          "access",
          "paid_until",
          "members",
          "staff",
          "uploaded_storage",
          "archived",
        ]}
        rows={(accounts?.accounts ?? []).map((row) => ({
          ...row,
          plan: row.plan ?? "No subscription",
          paid_until: date(row.paid_until),
          members: pair(row.members_used, row.members_limit),
          staff: pair(row.staff_used, row.staff_limit),
          uploaded_storage: pair(row.storage_used, row.storage_limit, true),
          archived: row.archived_at ? "Yes" : "No",
        }))}
        empty="Load accounts to view their plans and usage."
        rowActions={(row) => (
          <button
            className="button small"
            disabled={busy}
            onClick={() => void inspect(String(row.church_id))}
            aria-label={`View usage and history for ${row.church}`}
          >
            View account
          </button>
        )}
      />
      {accounts && (
        <div className="account-pagination">
          <span>
            {accounts.total.toLocaleString()} accounts · Page{" "}
            {accounts.page + 1} · {date(accounts.at)}
          </span>
          <button
            className="button small"
            disabled={busy || accounts.page === 0}
            onClick={() => void load(accounts.page - 1)}
          >
            Previous accounts
          </button>
          <button
            className="button small"
            disabled={busy || (accounts.page + 1) * 25 >= accounts.total}
            onClick={() => void load(accounts.page + 1)}
          >
            Next accounts
          </button>
        </div>
      )}
      {detail && account && (
        <>
          <div className="account-pagination">
            <h2>{String(account.church)}</h2>
            <button
              className="button small"
              disabled={busy}
              onClick={() =>
                void inspect(String(account.church_id), detail.page)
              }
            >
              Refresh account
            </button>
          </div>
          <p>
            {String(account.plan ?? "No subscription")} ·{" "}
            {String(account.cycle ?? "—")} · Access ends{" "}
            {date(account.paid_until)}
          </p>
          <GlassDisclosure title="Subscription details">
            <dl className="account-facts">
              <dt>Account ID</dt>
              <dd>{String(account.church_id)}</dd>
              <dt>Scheduled plan</dt>
              <dd>
                {String(account.scheduled_plan ?? "None")}{" "}
                {String(account.scheduled_cycle ?? "")}
              </dd>
              <dt>Automatic renewal</dt>
              <dd>
                {account.automatic_renewal ? "Enabled" : "Disabled"} ·{" "}
                {String(account.renewal_state ?? "No mandate")}
              </dd>
              <dt>Trial started</dt>
              <dd>{date(account.trial_started_at)}</dd>
              <dt>Trial ends</dt>
              <dd>{date(account.trial_ends_at)}</dd>
              <dt>Renewal cancelled</dt>
              <dd>{date(account.cancelled_at)}</dd>
              <dt>Card verification refund</dt>
              <dd>{String(account.verification_refund ?? "Not applicable")}</dd>
            </dl>
          </GlassDisclosure>
          <DataGrid
            label="All feature usage"
            selectable={false}
            columns={[
              "category",
              "feature",
              "used",
              "allowance",
              "status",
              "resets_at",
            ]}
            rows={detail.resources.map((row) => ({
              ...row,
              used: count(row.used, row.kind === "bytes"),
              allowance: count(row.allowance, row.kind === "bytes"),
              status: !row.accessible
                ? "Unavailable on current subscription"
                : Number(row.allowance) === -1
                  ? "Unlimited"
                  : Number(row.used) > Number(row.allowance)
                    ? "Over limit"
                    : Number(row.used) === Number(row.allowance)
                      ? "Limit reached"
                      : Number(row.used) >= Number(row.allowance) * 0.8
                        ? "Approaching limit"
                        : "Available",
              resets_at: date(row.resets_at),
            }))}
          />
          <p className="muted">
            Current usage includes archived records. Fields per form shows the
            largest form.
          </p>
          <h2>Subscription history</h2>
          <DataGrid
            label="Subscription payment history"
            selectable={false}
            columns={[
              "created_at",
              "verified_at",
              "plan",
              "cycle",
              "intent",
              "amount",
              "currency",
              "status",
              "application_status",
              "target_paid_until",
              "reference",
            ]}
            rows={detail.payments.map((row) => ({
              ...row,
              created_at: date(row.created_at),
              verified_at: date(row.verified_at),
              target_paid_until: date(row.target_paid_until),
              amount: Number(row.amount).toFixed(2),
            }))}
            empty="No subscription payments recorded for this account."
          />
          <div className="account-pagination">
            <span>
              Page {detail.page + 1} · {date(detail.at)}
            </span>
            <button
              className="button small"
              disabled={busy || detail.page === 0}
              onClick={() =>
                void inspect(String(account.church_id), detail.page - 1)
              }
            >
              Newer payments
            </button>
            <button
              className="button small"
              disabled={busy || !detail.hasMore}
              onClick={() =>
                void inspect(String(account.church_id), detail.page + 1)
              }
            >
              Older payments
            </button>
          </div>
          <p className="muted">
            Includes pending and failed payments. Only verified, applied
            payments grant paid access. Dates use UTC; recorded amounts keep
            their original currency. Trial and latest cancellation dates appear
            in Subscription details.
          </p>
        </>
      )}
    </section>
  );
}
