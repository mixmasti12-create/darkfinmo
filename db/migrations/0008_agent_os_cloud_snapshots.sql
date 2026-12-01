-- One explicit, private cloud snapshot per authenticated account.
-- This is additive: it does not alter or replace any existing account tables.
BEGIN;

CREATE TABLE IF NOT EXISTS public.agent_os_cloud_snapshots (
  user_id uuid PRIMARY KEY DEFAULT public.current_user_id(),
  snapshot_version smallint NOT NULL CHECK (snapshot_version = 1),
  payload jsonb NOT NULL CHECK (
    jsonb_typeof(payload) = 'object'
    AND pg_column_size(payload) <= 900000
  ),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT agent_os_cloud_snapshots_user_fk
    FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE
);

ALTER TABLE public.agent_os_cloud_snapshots ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.agent_os_cloud_snapshots
  FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.agent_os_cloud_snapshots
  TO authenticated;

DROP POLICY IF EXISTS agent_os_cloud_snapshots_owner_select
  ON public.agent_os_cloud_snapshots;
DROP POLICY IF EXISTS agent_os_cloud_snapshots_owner_insert
  ON public.agent_os_cloud_snapshots;
DROP POLICY IF EXISTS agent_os_cloud_snapshots_owner_update
  ON public.agent_os_cloud_snapshots;

CREATE POLICY agent_os_cloud_snapshots_owner_select
  ON public.agent_os_cloud_snapshots
  FOR SELECT TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);

CREATE POLICY agent_os_cloud_snapshots_owner_insert
  ON public.agent_os_cloud_snapshots
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

CREATE POLICY agent_os_cloud_snapshots_owner_update
  ON public.agent_os_cloud_snapshots
  FOR UPDATE TO authenticated
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

COMMIT;
