-- Account-owned workspace records for explicit cloud saves.
-- Dataset payloads are uploaded only after the user chooses Save to account.
-- Experiment payloads contain metrics/configuration, never raw CSV rows or predictions.

CREATE TABLE IF NOT EXISTS public.workspace_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT public.current_user_id(),
  record_type text NOT NULL CHECK (record_type IN ('dataset', 'experiment')),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT workspace_records_payload_size CHECK (pg_column_size(payload) <= 1048576),
  CONSTRAINT workspace_records_user_fk
    FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS workspace_records_owner_type_created_idx
  ON public.workspace_records (user_id, record_type, created_at DESC);

ALTER TABLE public.workspace_records ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.workspace_records FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.workspace_records TO authenticated;

DROP POLICY IF EXISTS workspace_records_owner_select ON public.workspace_records;
DROP POLICY IF EXISTS workspace_records_owner_insert ON public.workspace_records;
DROP POLICY IF EXISTS workspace_records_owner_delete ON public.workspace_records;

CREATE POLICY workspace_records_owner_select
  ON public.workspace_records FOR SELECT TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);

CREATE POLICY workspace_records_owner_insert
  ON public.workspace_records FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

CREATE POLICY workspace_records_owner_delete
  ON public.workspace_records FOR DELETE TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);
