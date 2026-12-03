-- Account-owned GitHub and Render connection metadata.
-- No provider tokens, API keys, private keys or encrypted secret blobs belong here.
-- Provider credentials remain disabled until a separate server-only storage path is commissioned.

CREATE TABLE IF NOT EXISTS public.user_connector_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT public.current_user_id(),
  connector_id text NOT NULL CHECK (connector_id IN ('github', 'render')),
  connection_state text NOT NULL DEFAULT 'not_connected'
    CHECK (connection_state IN (
      'not_connected',
      'pending_installation',
      'connected_read_only',
      'connected_write_pending_approval',
      'revoked',
      'error'
    )),
  provider_account_id text CHECK (provider_account_id IS NULL OR length(provider_account_id) BETWEEN 1 AND 160),
  provider_label text CHECK (provider_label IS NULL OR length(provider_label) BETWEEN 1 AND 160),
  selected_resources jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(selected_resources) = 'array' AND pg_column_size(selected_resources) <= 16384),
  permission_summary jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(permission_summary) = 'object' AND pg_column_size(permission_summary) <= 8192),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  last_verified_at timestamptz,
  revoked_at timestamptz,
  CONSTRAINT user_connector_links_owner_fk
    FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  CONSTRAINT user_connector_links_state_timestamps
    CHECK (
      (connection_state = 'revoked' AND revoked_at IS NOT NULL)
      OR (connection_state <> 'revoked')
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS user_connector_links_owner_provider_unique
  ON public.user_connector_links (user_id, connector_id);

CREATE INDEX IF NOT EXISTS user_connector_links_owner_updated_idx
  ON public.user_connector_links (user_id, updated_at DESC);

ALTER TABLE public.user_connector_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.user_connector_links FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_connector_links TO authenticated;

DROP POLICY IF EXISTS user_connector_links_owner_select ON public.user_connector_links;
DROP POLICY IF EXISTS user_connector_links_owner_insert ON public.user_connector_links;
DROP POLICY IF EXISTS user_connector_links_owner_update ON public.user_connector_links;
DROP POLICY IF EXISTS user_connector_links_owner_delete ON public.user_connector_links;

CREATE POLICY user_connector_links_owner_select
  ON public.user_connector_links FOR SELECT TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);

CREATE POLICY user_connector_links_owner_insert
  ON public.user_connector_links FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

CREATE POLICY user_connector_links_owner_update
  ON public.user_connector_links FOR UPDATE TO authenticated
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

CREATE POLICY user_connector_links_owner_delete
  ON public.user_connector_links FOR DELETE TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);

CREATE TABLE IF NOT EXISTS public.user_connector_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT public.current_user_id(),
  connector_id text NOT NULL CHECK (connector_id IN ('github', 'render')),
  event_type text NOT NULL CHECK (event_type IN (
    'connect_started',
    'connect_completed',
    'connect_failed',
    'scope_updated',
    'disconnected',
    'accessed',
    'revoked',
    'credential_rotated',
    'approval_granted',
    'approval_used'
  )),
  action_summary text NOT NULL CHECK (length(action_summary) BETWEEN 1 AND 500),
  resource_refs jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(resource_refs) = 'array' AND pg_column_size(resource_refs) <= 8192),
  task_ref text CHECK (task_ref IS NULL OR length(task_ref) <= 160),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_connector_audit_events_owner_fk
    FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS user_connector_audit_owner_created_idx
  ON public.user_connector_audit_events (user_id, created_at DESC);

ALTER TABLE public.user_connector_audit_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.user_connector_audit_events FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT ON TABLE public.user_connector_audit_events TO authenticated;

DROP POLICY IF EXISTS user_connector_audit_owner_select ON public.user_connector_audit_events;
DROP POLICY IF EXISTS user_connector_audit_owner_insert ON public.user_connector_audit_events;

CREATE POLICY user_connector_audit_owner_select
  ON public.user_connector_audit_events FOR SELECT TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);

CREATE POLICY user_connector_audit_owner_insert
  ON public.user_connector_audit_events FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.current_user_id()) = user_id);
