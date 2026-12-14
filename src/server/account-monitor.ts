import type { PoolClient } from "pg";
import { z } from "zod";
import { ensure } from "./errors";

export const accountUsageInput = z
  .object({
    search: z.string().trim().max(100).default(""),
    page: z.number().int().min(0).max(10000).default(0),
  })
  .strict();
export const accountHistoryInput = z
  .object({
    churchId: z.string().uuid(),
    page: z.number().int().min(0).max(10000).default(0),
  })
  .strict();

// These backend functions read counts/limits only for non-monthly resources.
// Never call belivrhq_usage_period/count(monthly): they can INSERT an anchor.
export async function accountUsage(client: PoolClient, raw: unknown) {
  const input = accountUsageInput.parse(raw);
  const search = "%" + input.search.replace(/[\\%_]/g, "\\$&") + "%";
  const total = await client.query(
    `SELECT count(*)::int AS total FROM public.churches
    WHERE name ILIKE $1 ESCAPE '\\' OR id::text=$2`,
    [search, input.search],
  );
  const accounts = await client.query(
    `SELECT c.id AS church_id,c.name AS church,
    c.archived_at,COALESCE(public.belivrhq_effective_plan(c.id),s.plan::text) AS plan,
    s.cycle,s.paid_until,s.scheduled_plan,s.scheduled_cycle,
    CASE WHEN public.belivrhq_effective_plan(c.id) IS NOT NULL AND s.paid_until>now()
      THEN 'active' WHEN s.church_id IS NULL THEN 'no_subscription' ELSE 'inactive' END AS access,
    public.belivrhq_usage_count(c.id,'members')::text AS members_used,
    public.belivrhq_usage_limit(c.id,'members')::text AS members_limit,
    public.belivrhq_usage_count(c.id,'staff')::text AS staff_used,
    public.belivrhq_usage_limit(c.id,'staff')::text AS staff_limit,
    public.belivrhq_usage_count(c.id,'storage')::text AS storage_used,
    public.belivrhq_usage_limit(c.id,'storage')::text AS storage_limit
    FROM public.churches c LEFT JOIN public.platform_subscriptions s ON s.church_id=c.id
    WHERE c.name ILIKE $1 ESCAPE '\\' OR c.id::text=$2
    ORDER BY lower(c.name),c.id LIMIT 25 OFFSET $3`,
    [search, input.search, input.page * 25],
  );
  return {
    accounts: accounts.rows,
    total: total.rows[0].total,
    page: input.page,
    at: new Date().toISOString(),
  };
}

export async function accountHistory(client: PoolClient, raw: unknown) {
  const input = accountHistoryInput.parse(raw);
  const account = await client.query(
    `SELECT c.id AS church_id,c.name AS church,
    COALESCE(public.belivrhq_effective_plan(c.id),s.plan::text) AS plan,s.cycle,s.paid_until,
    s.scheduled_plan,s.scheduled_cycle,m.enabled AS automatic_renewal,m.state AS renewal_state,
    m.trial_started_at,m.trial_ends_at,m.cancelled_at,m.refund_state AS verification_refund
    FROM public.churches c LEFT JOIN public.platform_subscriptions s ON s.church_id=c.id
    LEFT JOIN public.billing_mandates m ON m.church_id=c.id WHERE c.id=$1`,
    [input.churchId],
  );
  ensure(
    account.rows.length,
    "This church account is no longer available.",
    404,
  );
  // Pure read equivalent of the backend's calendar-month anchor calculation.
  const usage = await client.query(
    `WITH anchor AS (
    SELECT COALESCE(a.anchor,s.period_started_at,s.created_at,c.created_at) AS a
    FROM public.churches c LEFT JOIN public.platform_subscriptions s ON s.church_id=c.id
    LEFT JOIN public.church_usage_anchors a ON a.church_id=c.id WHERE c.id=$1
  ), months AS (SELECT a,((extract(year FROM now())::int-extract(year FROM a)::int)*12+
    extract(month FROM now())::int-extract(month FROM a)::int) AS n FROM anchor),
  period AS (SELECT a,n-CASE WHEN a+make_interval(months=>n)>now() THEN 1 ELSE 0 END AS n FROM months)
  SELECT p.resource,p.definition->>'label' AS feature,p.definition->>'group' AS category,
    p.definition->>'kind' AS kind,
    CASE WHEN p.definition->>'feature' IS NULL THEN TRUE ELSE public.belivrhq_has_feature($1,p.definition->>'feature') END AS accessible,
    CASE WHEN p.definition->>'kind'='monthly' THEN (SELECT COALESCE(sum(l.quantity),0)
      FROM public.church_usage_ledger l WHERE l.church_id=$1 AND l.resource=p.resource
      AND l.period_start=period.a+make_interval(months=>period.n))
      ELSE public.belivrhq_usage_count($1,p.resource) END::text AS used,
    public.belivrhq_usage_limit($1,p.resource)::text AS allowance,
    CASE WHEN p.definition->>'kind'='monthly' THEN period.a+make_interval(months=>period.n+1) END AS resets_at
    FROM public.plan_usage_policies p CROSS JOIN period ORDER BY category,feature`,
    [input.churchId],
  );
  const payments = await client.query(
    `SELECT reference,created_at,verified_at,plan,cycle,intent,
    amount,currency,status,application_status,base_paid_until,target_paid_until
    FROM public.subscription_payments WHERE church_id=$1
    ORDER BY created_at DESC,reference DESC LIMIT 26 OFFSET $2`,
    [input.churchId, input.page * 25],
  );
  return {
    account: account.rows[0],
    resources: usage.rows,
    payments: payments.rows.slice(0, 25),
    hasMore: payments.rows.length > 25,
    page: input.page,
    at: new Date().toISOString(),
  };
}
