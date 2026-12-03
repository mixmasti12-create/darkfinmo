-- Server-only storage for GitHub App and Render connector credentials.
-- darkfinmo_connector_service is a restricted NOLOGIN role. The private server
-- DB connection may SET ROLE to it and it has no BYPASSRLS privilege.
CREATE ROLE darkfinmo_connector_service NOLOGIN NOINHERIT NOBYPASSRLS;
CREATE ROLE darkfinmo_connector_login LOGIN NOINHERIT NOBYPASSRLS;
GRANT darkfinmo_connector_service TO darkfinmo_connector_login;
-- The owner membership is administrative only. The application must connect as
-- darkfinmo_connector_login and SET ROLE to the restricted service role.
GRANT darkfinmo_connector_service TO neondb_owner;
GRANT CONNECT ON DATABASE neondb TO darkfinmo_connector_login;
GRANT USAGE ON SCHEMA public, auth TO darkfinmo_connector_service;
GRANT SELECT ON public.auth_user_context TO darkfinmo_connector_service;
GRANT EXECUTE ON FUNCTION public.current_user_id() TO darkfinmo_connector_service;
GRANT EXECUTE ON FUNCTION auth.user_id() TO darkfinmo_connector_service;

CREATE TABLE public.user_connector_secrets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT public.current_user_id(),
  connector_id text NOT NULL CHECK (connector_id IN ('github', 'render')),
  resource_id text NOT NULL CHECK (length(resource_id) BETWEEN 1 AND 160),
  secret_kind text NOT NULL CHECK (
    (connector_id = 'github' AND secret_kind = 'github_user_tokens')
    OR (connector_id = 'render' AND secret_kind = 'render_api_key')
  ),
  encrypted_record jsonb NOT NULL CHECK (
    jsonb_typeof(encrypted_record) = 'object'
    AND encrypted_record->>'version' = '2'
    AND encrypted_record->>'algorithm' = 'aes-256-gcm'
    AND length(encrypted_record->>'keyVersion') BETWEEN 1 AND 32
    AND length(encrypted_record->>'iv') BETWEEN 1 AND 64
    AND length(encrypted_record->>'authTag') BETWEEN 1 AND 64
    AND length(encrypted_record->>'ciphertext') BETWEEN 1 AND 32768
    AND pg_column_size(encrypted_record) <= 24576
  ),
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_connector_secrets_owner_fk
    FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  CONSTRAINT user_connector_secrets_owner_resource_unique
    UNIQUE (user_id, connector_id, resource_id, secret_kind)
);
CREATE INDEX user_connector_secrets_owner_updated_idx
  ON public.user_connector_secrets (user_id, connector_id, updated_at DESC);
ALTER TABLE public.user_connector_secrets ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.user_connector_secrets FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_connector_secrets TO darkfinmo_connector_service;
CREATE POLICY user_connector_secrets_service_owner
  ON public.user_connector_secrets FOR ALL TO darkfinmo_connector_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

CREATE TABLE public.user_connector_oauth_states (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT public.current_user_id(),
  connector_id text NOT NULL CHECK (connector_id = 'github'),
  state_hash text NOT NULL CHECK (length(state_hash) = 64 AND state_hash ~ '^[a-f0-9]+'),
  pkce_verifier_record jsonb NOT NULL CHECK (
    jsonb_typeof(pkce_verifier_record) = 'object'
    AND pkce_verifier_record->>'version' = '2'
    AND pkce_verifier_record->>'algorithm' = 'aes-256-gcm'
    AND length(pkce_verifier_record->>'keyVersion') BETWEEN 1 AND 32
    AND length(pkce_verifier_record->>'iv') BETWEEN 1 AND 64
    AND length(pkce_verifier_record->>'authTag') BETWEEN 1 AND 64
    AND length(pkce_verifier_record->>'ciphertext') BETWEEN 1 AND 2048
    AND pg_column_size(pkce_verifier_record) <= 4096
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  CONSTRAINT user_connector_oauth_state_owner_fk
    FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  CONSTRAINT user_connector_oauth_state_expiry
    CHECK (expires_at > created_at AND expires_at <= created_at + interval '10 minutes'),
  CONSTRAINT user_connector_oauth_state_hash_unique UNIQUE (state_hash)
);
CREATE INDEX user_connector_oauth_state_owner_expiry_idx
  ON public.user_connector_oauth_states (user_id, expires_at);
ALTER TABLE public.user_connector_oauth_states ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.user_connector_oauth_states FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_connector_oauth_states TO darkfinmo_connector_service;
CREATE POLICY user_connector_oauth_states_service_owner
  ON public.user_connector_oauth_states FOR ALL TO darkfinmo_connector_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

CREATE TABLE public.user_connector_repository_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT public.current_user_id(),
  provider_account_id text NOT NULL CHECK (provider_account_id ~ '^[1-9][0-9]{0,19}$'),
  repository_id bigint NOT NULL CHECK (repository_id > 0),
  repository_owner text NOT NULL CHECK (length(repository_owner) BETWEEN 1 AND 39),
  repository_name text NOT NULL CHECK (length(repository_name) BETWEEN 1 AND 100),
  repository_full_name text NOT NULL CHECK (length(repository_full_name) BETWEEN 3 AND 140),
  selected_at timestamptz NOT NULL DEFAULT now(),
  last_verified_at timestamptz,
  revoked_at timestamptz,
  CONSTRAINT user_connector_repository_grants_owner_fk
    FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  CONSTRAINT user_connector_repository_grants_identity_check
    CHECK (lower(repository_full_name) = lower(repository_owner || '/' || repository_name)),
  CONSTRAINT user_connector_repository_grants_owner_repo_unique UNIQUE (user_id, repository_id)
);
CREATE INDEX user_connector_repository_grants_owner_active_idx
  ON public.user_connector_repository_grants (user_id, selected_at DESC)
  WHERE revoked_at IS NULL;
ALTER TABLE public.user_connector_repository_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.user_connector_repository_grants FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_connector_repository_grants TO darkfinmo_connector_service;
CREATE POLICY user_connector_repository_grants_service_owner
  ON public.user_connector_repository_grants FOR ALL TO darkfinmo_connector_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

GRANT SELECT, INSERT, UPDATE ON TABLE public.user_connector_links TO darkfinmo_connector_service;
CREATE POLICY user_connector_links_service_owner
  ON public.user_connector_links FOR ALL TO darkfinmo_connector_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

GRANT INSERT ON TABLE public.user_connector_audit_events TO darkfinmo_connector_service;
CREATE POLICY user_connector_audit_events_service_insert
  ON public.user_connector_audit_events FOR INSERT TO darkfinmo_connector_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);
),
  pkce_verifier_record jsonb NOT NULL CHECK (
    jsonb_typeof(pkce_verifier_record) = 'object'
    AND pkce_verifier_record->>'version' = '2'
    AND pkce_verifier_record->>'algorithm' = 'aes-256-gcm'
    AND length(pkce_verifier_record->>'keyVersion') BETWEEN 1 AND 32
    AND length(pkce_verifier_record->>'iv') BETWEEN 1 AND 64
    AND length(pkce_verifier_record->>'authTag') BETWEEN 1 AND 64
    AND length(pkce_verifier_record->>'ciphertext') BETWEEN 1 AND 2048
    AND pg_column_size(pkce_verifier_record) <= 4096
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  CONSTRAINT user_connector_oauth_state_owner_fk
    FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  CONSTRAINT user_connector_oauth_state_expiry
    CHECK (expires_at > created_at AND expires_at <= created_at + interval '10 minutes'),
  CONSTRAINT user_connector_oauth_state_hash_unique UNIQUE (state_hash)
);
CREATE INDEX user_connector_oauth_state_owner_expiry_idx
  ON public.user_connector_oauth_states (user_id, expires_at);
ALTER TABLE public.user_connector_oauth_states ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.user_connector_oauth_states FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_connector_oauth_states TO darkfinmo_connector_service;
CREATE POLICY user_connector_oauth_states_service_owner
  ON public.user_connector_oauth_states FOR ALL TO darkfinmo_connector_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

CREATE TABLE public.user_connector_repository_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT public.current_user_id(),
  provider_account_id text NOT NULL CHECK (provider_account_id ~ '^[1-9][0-9]{0,19}$'),
  repository_id bigint NOT NULL CHECK (repository_id > 0),
  repository_owner text NOT NULL CHECK (length(repository_owner) BETWEEN 1 AND 39),
  repository_name text NOT NULL CHECK (length(repository_name) BETWEEN 1 AND 100),
  repository_full_name text NOT NULL CHECK (length(repository_full_name) BETWEEN 3 AND 140),
  selected_at timestamptz NOT NULL DEFAULT now(),
  last_verified_at timestamptz,
  revoked_at timestamptz,
  CONSTRAINT user_connector_repository_grants_owner_fk
    FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  CONSTRAINT user_connector_repository_grants_identity_check
    CHECK (lower(repository_full_name) = lower(repository_owner || '/' || repository_name)),
  CONSTRAINT user_connector_repository_grants_owner_repo_unique UNIQUE (user_id, repository_id)
);
CREATE INDEX user_connector_repository_grants_owner_active_idx
  ON public.user_connector_repository_grants (user_id, selected_at DESC)
  WHERE revoked_at IS NULL;
ALTER TABLE public.user_connector_repository_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.user_connector_repository_grants FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_connector_repository_grants TO darkfinmo_connector_service;
CREATE POLICY user_connector_repository_grants_service_owner
  ON public.user_connector_repository_grants FOR ALL TO darkfinmo_connector_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

GRANT SELECT, INSERT, UPDATE ON TABLE public.user_connector_links TO darkfinmo_connector_service;
CREATE POLICY user_connector_links_service_owner
  ON public.user_connector_links FOR ALL TO darkfinmo_connector_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

GRANT INSERT ON TABLE public.user_connector_audit_events TO darkfinmo_connector_service;
CREATE POLICY user_connector_audit_events_service_insert
  ON public.user_connector_audit_events FOR INSERT TO darkfinmo_connector_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);
),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  CONSTRAINT user_connector_oauth_state_owner_fk
    FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  CONSTRAINT user_connector_oauth_state_expiry
    CHECK (expires_at > created_at AND expires_at <= created_at + interval '10 minutes'),
  CONSTRAINT user_connector_oauth_state_hash_unique UNIQUE (state_hash)
);
CREATE INDEX user_connector_oauth_state_owner_expiry_idx
  ON public.user_connector_oauth_states (user_id, expires_at);
ALTER TABLE public.user_connector_oauth_states ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.user_connector_oauth_states FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_connector_oauth_states TO darkfinmo_connector_service;
CREATE POLICY user_connector_oauth_states_service_owner
  ON public.user_connector_oauth_states FOR ALL TO darkfinmo_connector_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

CREATE TABLE public.user_connector_repository_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT public.current_user_id(),
  provider_account_id text NOT NULL CHECK (provider_account_id ~ '^[1-9][0-9]{0,19}$'),
  repository_id bigint NOT NULL CHECK (repository_id > 0),
  repository_owner text NOT NULL CHECK (length(repository_owner) BETWEEN 1 AND 39),
  repository_name text NOT NULL CHECK (length(repository_name) BETWEEN 1 AND 100),
  repository_full_name text NOT NULL CHECK (length(repository_full_name) BETWEEN 3 AND 140),
  selected_at timestamptz NOT NULL DEFAULT now(),
  last_verified_at timestamptz,
  revoked_at timestamptz,
  CONSTRAINT user_connector_repository_grants_owner_fk
    FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  CONSTRAINT user_connector_repository_grants_identity_check
    CHECK (lower(repository_full_name) = lower(repository_owner || '/' || repository_name)),
  CONSTRAINT user_connector_repository_grants_owner_repo_unique UNIQUE (user_id, repository_id)
);
CREATE INDEX user_connector_repository_grants_owner_active_idx
  ON public.user_connector_repository_grants (user_id, selected_at DESC)
  WHERE revoked_at IS NULL;
ALTER TABLE public.user_connector_repository_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.user_connector_repository_grants FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_connector_repository_grants TO darkfinmo_connector_service;
CREATE POLICY user_connector_repository_grants_service_owner
  ON public.user_connector_repository_grants FOR ALL TO darkfinmo_connector_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

GRANT SELECT, INSERT, UPDATE ON TABLE public.user_connector_links TO darkfinmo_connector_service;
CREATE POLICY user_connector_links_service_owner
  ON public.user_connector_links FOR ALL TO darkfinmo_connector_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

GRANT INSERT ON TABLE public.user_connector_audit_events TO darkfinmo_connector_service;
CREATE POLICY user_connector_audit_events_service_insert
  ON public.user_connector_audit_events FOR INSERT TO darkfinmo_connector_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);
),
  pkce_verifier_record jsonb NOT NULL CHECK (
    jsonb_typeof(pkce_verifier_record) = 'object'
    AND pkce_verifier_record->>'version' = '2'
    AND pkce_verifier_record->>'algorithm' = 'aes-256-gcm'
    AND length(pkce_verifier_record->>'keyVersion') BETWEEN 1 AND 32
    AND length(pkce_verifier_record->>'iv') BETWEEN 1 AND 64
    AND length(pkce_verifier_record->>'authTag') BETWEEN 1 AND 64
    AND length(pkce_verifier_record->>'ciphertext') BETWEEN 1 AND 2048
    AND pg_column_size(pkce_verifier_record) <= 4096
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  CONSTRAINT user_connector_oauth_state_owner_fk
    FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  CONSTRAINT user_connector_oauth_state_expiry
    CHECK (expires_at > created_at AND expires_at <= created_at + interval '10 minutes'),
  CONSTRAINT user_connector_oauth_state_hash_unique UNIQUE (state_hash)
);
CREATE INDEX user_connector_oauth_state_owner_expiry_idx
  ON public.user_connector_oauth_states (user_id, expires_at);
ALTER TABLE public.user_connector_oauth_states ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.user_connector_oauth_states FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_connector_oauth_states TO darkfinmo_connector_service;
CREATE POLICY user_connector_oauth_states_service_owner
  ON public.user_connector_oauth_states FOR ALL TO darkfinmo_connector_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

CREATE TABLE public.user_connector_repository_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT public.current_user_id(),
  provider_account_id text NOT NULL CHECK (provider_account_id ~ '^[1-9][0-9]{0,19}$'),
  repository_id bigint NOT NULL CHECK (repository_id > 0),
  repository_owner text NOT NULL CHECK (length(repository_owner) BETWEEN 1 AND 39),
  repository_name text NOT NULL CHECK (length(repository_name) BETWEEN 1 AND 100),
  repository_full_name text NOT NULL CHECK (length(repository_full_name) BETWEEN 3 AND 140),
  selected_at timestamptz NOT NULL DEFAULT now(),
  last_verified_at timestamptz,
  revoked_at timestamptz,
  CONSTRAINT user_connector_repository_grants_owner_fk
    FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  CONSTRAINT user_connector_repository_grants_identity_check
    CHECK (lower(repository_full_name) = lower(repository_owner || '/' || repository_name)),
  CONSTRAINT user_connector_repository_grants_owner_repo_unique UNIQUE (user_id, repository_id)
);
CREATE INDEX user_connector_repository_grants_owner_active_idx
  ON public.user_connector_repository_grants (user_id, selected_at DESC)
  WHERE revoked_at IS NULL;
ALTER TABLE public.user_connector_repository_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.user_connector_repository_grants FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_connector_repository_grants TO darkfinmo_connector_service;
CREATE POLICY user_connector_repository_grants_service_owner
  ON public.user_connector_repository_grants FOR ALL TO darkfinmo_connector_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

GRANT SELECT, INSERT, UPDATE ON TABLE public.user_connector_links TO darkfinmo_connector_service;
CREATE POLICY user_connector_links_service_owner
  ON public.user_connector_links FOR ALL TO darkfinmo_connector_service
  USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id);

GRANT INSERT ON TABLE public.user_connector_audit_events TO darkfinmo_connector_service;
CREATE POLICY user_connector_audit_events_service_insert
  ON public.user_connector_audit_events FOR INSERT TO darkfinmo_connector_service
  WITH CHECK ((SELECT public.current_user_id()) = user_id);
