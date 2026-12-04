-- Explicit local-to-production control-state handoff, EXISTING STAGING only.
-- Applied only by the reviewed handoff helper; never automatically at app/CI startup.
-- Keep this independent schema outside application public-schema refreshes.
BEGIN;
CREATE SCHEMA IF NOT EXISTS belivrhq_admin AUTHORIZATION postgres;
REVOKE ALL ON SCHEMA belivrhq_admin FROM PUBLIC, anon, authenticated;
CREATE TABLE IF NOT EXISTS belivrhq_admin.control_state (
 id integer PRIMARY KEY CHECK (id=1),
 payload bytea NOT NULL,
 worker_seen bigint NOT NULL DEFAULT 0,
 revision bigint NOT NULL DEFAULT 1,
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE belivrhq_admin.control_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON belivrhq_admin.control_state FROM PUBLIC, anon, authenticated;
COMMIT;
-- Import the authenticated encrypted local state through a private parameterized
-- server connection. Do not paste the key into SQL or expose this schema via API.
