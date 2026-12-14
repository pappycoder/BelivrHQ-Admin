-- Synthetic, disposable read contract. Application schema remains backend-owned.
CREATE TABLE churches(id text PRIMARY KEY,name text,created_at timestamp,archived_at timestamp);
CREATE TABLE platform_subscriptions(church_id text,plan text,cycle text,paid_until timestamp,period_started_at timestamp,created_at timestamp,scheduled_plan text,scheduled_cycle text,enterprise_limits jsonb);
CREATE TABLE billing_mandates(church_id text,enabled boolean,state text,trial_started_at timestamp,trial_ends_at timestamp,cancelled_at timestamp,refund_state text,token_ciphertext text);
CREATE TABLE subscription_payments(church_id text,reference text,created_at timestamp,verified_at timestamp,plan text,cycle text,intent text,amount int,currency text,status text,application_status text,base_paid_until timestamp,target_paid_until timestamp);
CREATE TABLE plan_usage_policies(resource text,definition jsonb);
CREATE TABLE church_usage_anchors(church_id text,anchor timestamp);
CREATE TABLE church_usage_ledger(church_id text,resource text,quantity bigint,period_start timestamp);
CREATE TABLE members(church_id text,archived_at timestamp);
CREATE TABLE profiles(church_id text,role text[],email text);
CREATE TABLE staff_invitation_reservations(church_id text,email text,expires_at timestamp);
CREATE TABLE media_assets(id text,church_id text,size_bytes bigint);
CREATE TABLE church_upload_reservations(id text,church_id text,bytes bigint);
CREATE TABLE forms(church_id text,fields jsonb);
CREATE FUNCTION belivrhq_effective_plan(church text) RETURNS text LANGUAGE sql STABLE AS $$ SELECT plan FROM platform_subscriptions WHERE church_id=church $$;
CREATE FUNCTION belivrhq_has_feature(church text,feature text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT plan IN ('community','network','enterprise') FROM platform_subscriptions WHERE church_id=church $$;
CREATE FUNCTION belivrhq_usage_period(church text) RETURNS TABLE(start_at timestamp,end_at timestamp) LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Write-capable period helper must never run during admin reads'; END $$;
CREATE FUNCTION belivrhq_usage_limit(church TEXT, resource_name TEXT) RETURNS BIGINT
 LANGUAGE plpgsql VOLATILE SET search_path=public,pg_temp SET timezone='UTC' AS $$
DECLARE p TEXT; agreement JSONB; d JSONB; v JSONB;
BEGIN
 SELECT COALESCE(belivrhq_effective_plan(church),s.plan::text),s.enterprise_limits INTO p,agreement FROM platform_subscriptions s WHERE s.church_id=church;
 SELECT definition INTO d FROM plan_usage_policies WHERE resource=resource_name;
 IF d IS NULL THEN RAISE EXCEPTION 'Unknown usage resource'; END IF;
 IF COALESCE((d->>'uncapped')::boolean,FALSE) THEN RETURN -1; END IF;
 IF p='enterprise' THEN
  v:=agreement->resource_name;
  IF jsonb_typeof(v)='number' AND v::text ~ '^(-1|[0-9]+)$' THEN RETURN v::text::bigint; END IF;
  RETURN 0;
 END IF;
 RETURN COALESCE((d->'limits'->>p)::bigint,0);
END $$;

CREATE OR REPLACE FUNCTION belivrhq_usage_count(church TEXT, resource_name TEXT) RETURNS BIGINT
 LANGUAGE plpgsql VOLATILE SET search_path=public,pg_temp SET timezone='UTC' AS $$
DECLARE d JSONB; n BIGINT; a TIMESTAMP; table_name TEXT; predicate TEXT;
BEGIN
 SELECT definition INTO d FROM plan_usage_policies WHERE resource=resource_name;
 IF d IS NULL THEN RAISE EXCEPTION 'Unknown usage resource'; END IF;
 IF d->>'kind'='monthly' THEN
  SELECT start_at INTO a FROM belivrhq_usage_period(church);
  SELECT COALESCE(sum(quantity),0) INTO n FROM church_usage_ledger WHERE church_id=church AND resource=resource_name AND period_start=a;
  RETURN n;
 END IF;
 table_name:=d->>'table'; predicate:=d->>'predicate';
 IF d->>'kind'='per_record' THEN
  EXECUTE format('SELECT COALESCE(max(%s),0) FROM %I WHERE (%s)=$1',d->>'amount',table_name,d->>'scope') INTO n USING church;
 ELSE
  EXECUTE format('SELECT COALESCE(sum(%s),0) FROM %I WHERE (%s)=$1 AND (%s)',d->>'amount',table_name,d->>'scope',predicate) INTO n USING church;
 END IF;
 IF resource_name='staff' THEN
  n:=n+(SELECT count(*) FROM staff_invitation_reservations r WHERE r.church_id=church AND r.expires_at>CURRENT_TIMESTAMP AND NOT EXISTS(SELECT 1 FROM profiles p WHERE p.church_id=church AND cardinality(p.role)>0 AND lower(p.email)=lower(r.email)));
 ELSIF resource_name='storage' THEN
  n:=n+(SELECT COALESCE(sum(greatest(r.bytes-COALESCE(asset.size_bytes,0),0)),0) FROM church_upload_reservations r LEFT JOIN media_assets asset ON asset.id=r.id WHERE r.church_id=church);
 END IF;
 RETURN n;
END $$;
