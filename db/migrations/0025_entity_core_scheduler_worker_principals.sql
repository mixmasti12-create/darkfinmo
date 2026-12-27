-- Authenticated Entity Core scheduler worker principals.
-- This creates a protected registry only; it does not create login roles,
-- credentials, workers, timers, pollers, recurring schedules or production activation.
BEGIN;

CREATE TABLE IF NOT EXISTS public.entity_core_scheduler_worker_principals (
  principal_id uuid PRIMARY KEY,
  login_role name NOT NULL UNIQUE,
  agent_id text NOT NULL CHECK (
    agent_id IN ('commander','data-scout','quant-strategist','risk-auditor','ux-intelligence')
  ),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  CONSTRAINT entity_core_scheduler_worker_principals_active_check
    CHECK ((active AND revoked_at IS NULL) OR (NOT active AND revoked_at IS NOT NULL))
);

COMMENT ON TABLE public.entity_core_scheduler_worker_principals IS
  'Owner-administered mapping from a distinct PostgreSQL LOGIN role to one canonical scheduler employee identity. Caller-supplied worker labels are never authoritative.';

ALTER TABLE public.entity_core_scheduler_worker_principals ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.entity_core_scheduler_worker_principals
  FROM PUBLIC, anonymous, authenticated, darkfinmo_entity_core_scheduler_service;
GRANT SELECT ON TABLE public.entity_core_scheduler_worker_principals
  TO darkfinmo_entity_core_scheduler_service;

DROP POLICY IF EXISTS entity_core_scheduler_worker_principals_service_read
  ON public.entity_core_scheduler_worker_principals;
CREATE POLICY entity_core_scheduler_worker_principals_service_read
  ON public.entity_core_scheduler_worker_principals
  FOR SELECT TO darkfinmo_entity_core_scheduler_service
  USING (true);

COMMIT;
