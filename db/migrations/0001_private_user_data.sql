-- DarkFinmo private-user schema for Neon Auth + Data API.
-- This is the source-controlled baseline for the isolated validation schema.
-- It intentionally stores no auth credentials; Neon Auth owns neon_auth tables.

CREATE TABLE IF NOT EXISTS public.user_profiles (
  user_id uuid PRIMARY KEY DEFAULT (auth.user_id())::uuid,
  display_name text CHECK (display_name IS NULL OR length(display_name) <= 80),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.user_watchlist_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT (auth.user_id())::uuid,
  symbol text NOT NULL CHECK (length(symbol) BETWEEN 1 AND 32),
  added_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, symbol)
);

CREATE TABLE IF NOT EXISTS public.forecast_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT (auth.user_id())::uuid,
  instrument text NOT NULL CHECK (length(instrument) BETWEEN 1 AND 64),
  predicted_direction text NOT NULL CHECK (predicted_direction IN ('up','down','sideways','unknown')),
  probability numeric(5,4) CHECK (probability >= 0 AND probability <= 1),
  horizon text NOT NULL,
  hypothesis text CHECK (hypothesis IS NULL OR length(hypothesis) <= 2000),
  invalidation text CHECK (invalidation IS NULL OR length(invalidation) <= 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  outcome text NOT NULL DEFAULT 'unverified' CHECK (outcome = 'unverified'),
  outcome_recorded_at timestamptz CHECK (outcome_recorded_at IS NULL)
);

CREATE TABLE IF NOT EXISTS public.forecast_outcomes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT (auth.user_id())::uuid,
  forecast_id uuid NOT NULL REFERENCES public.forecast_snapshots(id) ON DELETE CASCADE,
  actual_direction text NOT NULL CHECK (actual_direction IN ('up','down','sideways','inconclusive')),
  notes text CHECK (notes IS NULL OR length(notes) <= 2000),
  evidence_status text NOT NULL DEFAULT 'user_supplied_unverified' CHECK (evidence_status = 'user_supplied_unverified'),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, forecast_id)
);

CREATE TABLE IF NOT EXISTS public.paper_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT (auth.user_id())::uuid UNIQUE,
  currency text NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  initial_virtual_cash numeric(16,2) NOT NULL DEFAULT 1000 CHECK (initial_virtual_cash = 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  demo_only boolean NOT NULL DEFAULT true CHECK (demo_only = true)
);

CREATE TABLE IF NOT EXISTS public.paper_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT (auth.user_id())::uuid,
  symbol text NOT NULL CHECK (length(symbol) BETWEEN 1 AND 64),
  side text NOT NULL CHECK (side IN ('buy','sell')),
  quantity numeric(20,8) NOT NULL CHECK (quantity > 0),
  reference_price numeric(20,8) NOT NULL CHECK (reference_price > 0),
  fees numeric(16,2) NOT NULL DEFAULT 0 CHECK (fees >= 0),
  slippage_bps integer NOT NULL DEFAULT 0 CHECK (slippage_bps BETWEEN 0 AND 10000),
  model_version text NOT NULL DEFAULT 'demo-v1',
  state text NOT NULL DEFAULT 'simulated' CHECK (state = 'simulated'),
  created_at timestamptz NOT NULL DEFAULT now(),
  demo_only boolean NOT NULL DEFAULT true CHECK (demo_only = true)
);

CREATE TABLE IF NOT EXISTS public.research_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT (auth.user_id())::uuid,
  source_url text NOT NULL CHECK (source_url LIKE 'https://%' AND length(source_url) <= 2048),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 240),
  notes text CHECK (notes IS NULL OR length(notes) <= 3000),
  captured_at timestamptz NOT NULL DEFAULT now(),
  verification_status text NOT NULL DEFAULT 'user_supplied_unverified' CHECK (verification_status = 'user_supplied_unverified')
);

DROP POLICY IF EXISTS user_profiles_owner_select ON public.user_profiles;

DROP POLICY IF EXISTS user_profiles_owner_insert ON public.user_profiles;

DROP POLICY IF EXISTS user_profiles_owner_update ON public.user_profiles;

DROP POLICY IF EXISTS user_profiles_owner_delete ON public.user_profiles;

DROP POLICY IF EXISTS watchlist_owner_all ON public.user_watchlist_items;

DROP POLICY IF EXISTS forecasts_owner_all ON public.forecast_snapshots;

DROP POLICY IF EXISTS forecast_snapshots_owner_select ON public.forecast_snapshots;

DROP POLICY IF EXISTS forecast_snapshots_owner_insert ON public.forecast_snapshots;

DROP POLICY IF EXISTS forecast_outcomes_owner_select ON public.forecast_outcomes;

DROP POLICY IF EXISTS forecast_outcomes_owner_insert ON public.forecast_outcomes;

DROP POLICY IF EXISTS paper_accounts_owner_all ON public.paper_accounts;

DROP POLICY IF EXISTS paper_accounts_owner_select ON public.paper_accounts;

DROP POLICY IF EXISTS paper_accounts_owner_insert ON public.paper_accounts;

DROP POLICY IF EXISTS paper_orders_owner_all ON public.paper_orders;

DROP POLICY IF EXISTS paper_orders_owner_select ON public.paper_orders;

DROP POLICY IF EXISTS paper_orders_owner_insert ON public.paper_orders;

DROP POLICY IF EXISTS research_evidence_owner_all ON public.research_evidence;

-- Upgrade the first validation draft (originally used text owner IDs) to auth UUIDs.
ALTER TABLE public.user_profiles ALTER COLUMN user_id DROP DEFAULT;

ALTER TABLE public.user_profiles ALTER COLUMN user_id TYPE uuid USING user_id::uuid;

ALTER TABLE public.user_watchlist_items ALTER COLUMN user_id DROP DEFAULT;

ALTER TABLE public.user_watchlist_items ALTER COLUMN user_id TYPE uuid USING user_id::uuid;

ALTER TABLE public.forecast_snapshots ALTER COLUMN user_id DROP DEFAULT;

ALTER TABLE public.forecast_snapshots ALTER COLUMN user_id TYPE uuid USING user_id::uuid;

ALTER TABLE public.paper_accounts ALTER COLUMN user_id DROP DEFAULT;

ALTER TABLE public.paper_accounts ALTER COLUMN user_id TYPE uuid USING user_id::uuid;

ALTER TABLE public.paper_orders ALTER COLUMN user_id DROP DEFAULT;

ALTER TABLE public.paper_orders ALTER COLUMN user_id TYPE uuid USING user_id::uuid;

ALTER TABLE public.research_evidence ALTER COLUMN user_id DROP DEFAULT;

ALTER TABLE public.research_evidence ALTER COLUMN user_id TYPE uuid USING user_id::uuid;

ALTER TABLE public.user_profiles ALTER COLUMN user_id SET DEFAULT (auth.user_id())::uuid;

ALTER TABLE public.user_watchlist_items ALTER COLUMN user_id SET DEFAULT (auth.user_id())::uuid;

ALTER TABLE public.forecast_snapshots ALTER COLUMN user_id SET DEFAULT (auth.user_id())::uuid;

ALTER TABLE public.paper_accounts ALTER COLUMN user_id SET DEFAULT (auth.user_id())::uuid;

ALTER TABLE public.paper_orders ALTER COLUMN user_id SET DEFAULT (auth.user_id())::uuid;

ALTER TABLE public.research_evidence ALTER COLUMN user_id SET DEFAULT (auth.user_id())::uuid;

ALTER TABLE public.paper_accounts DROP CONSTRAINT IF EXISTS paper_accounts_initial_cash_fixed;

ALTER TABLE public.paper_accounts ADD CONSTRAINT paper_accounts_initial_cash_fixed CHECK (initial_virtual_cash = 1000);

ALTER TABLE public.paper_orders DROP CONSTRAINT IF EXISTS paper_orders_simulated_only;

ALTER TABLE public.paper_orders ADD CONSTRAINT paper_orders_simulated_only CHECK (state = 'simulated');

ALTER TABLE public.research_evidence ALTER COLUMN verification_status SET DEFAULT 'user_supplied_unverified';

ALTER TABLE public.research_evidence DROP CONSTRAINT IF EXISTS research_evidence_unverified_only;

ALTER TABLE public.research_evidence ADD CONSTRAINT research_evidence_unverified_only CHECK (verification_status = 'user_supplied_unverified');

ALTER TABLE public.forecast_snapshots DROP CONSTRAINT IF EXISTS forecast_snapshots_frozen_outcome_only;

ALTER TABLE public.forecast_snapshots ADD CONSTRAINT forecast_snapshots_frozen_outcome_only CHECK (outcome = 'unverified' AND outcome_recorded_at IS NULL);

CREATE INDEX IF NOT EXISTS user_watchlist_items_user_added_idx ON public.user_watchlist_items (user_id, added_at DESC);

CREATE INDEX IF NOT EXISTS forecast_snapshots_user_created_idx ON public.forecast_snapshots (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS forecast_outcomes_user_recorded_idx ON public.forecast_outcomes (user_id, recorded_at DESC);

CREATE INDEX IF NOT EXISTS paper_orders_user_created_idx ON public.paper_orders (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS research_evidence_user_captured_idx ON public.research_evidence (user_id, captured_at DESC);

ALTER TABLE public.user_profiles DROP CONSTRAINT IF EXISTS user_profiles_user_id_auth_fk;

ALTER TABLE public.user_profiles ADD CONSTRAINT user_profiles_user_id_auth_fk FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE;

ALTER TABLE public.user_watchlist_items DROP CONSTRAINT IF EXISTS user_watchlist_items_user_id_auth_fk;

ALTER TABLE public.user_watchlist_items ADD CONSTRAINT user_watchlist_items_user_id_auth_fk FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE;

ALTER TABLE public.forecast_snapshots DROP CONSTRAINT IF EXISTS forecast_snapshots_user_id_auth_fk;

ALTER TABLE public.forecast_snapshots ADD CONSTRAINT forecast_snapshots_user_id_auth_fk FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE;

ALTER TABLE public.paper_accounts DROP CONSTRAINT IF EXISTS paper_accounts_user_id_auth_fk;

ALTER TABLE public.paper_accounts ADD CONSTRAINT paper_accounts_user_id_auth_fk FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE;

ALTER TABLE public.paper_orders DROP CONSTRAINT IF EXISTS paper_orders_user_id_auth_fk;

ALTER TABLE public.paper_orders ADD CONSTRAINT paper_orders_user_id_auth_fk FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE;

ALTER TABLE public.research_evidence DROP CONSTRAINT IF EXISTS research_evidence_user_id_auth_fk;

ALTER TABLE public.research_evidence ADD CONSTRAINT research_evidence_user_id_auth_fk FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE;

ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.user_watchlist_items ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.forecast_snapshots ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.forecast_outcomes ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.paper_accounts ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.paper_orders ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.research_evidence ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA public, auth TO authenticated;

REVOKE ALL PRIVILEGES ON SCHEMA auth FROM anonymous;

REVOKE ALL PRIVILEGES ON TABLE public.user_profiles FROM PUBLIC, anonymous, authenticated;

REVOKE ALL PRIVILEGES ON TABLE public.user_watchlist_items FROM PUBLIC, anonymous, authenticated;

REVOKE ALL PRIVILEGES ON TABLE public.forecast_snapshots FROM PUBLIC, anonymous, authenticated;

REVOKE ALL PRIVILEGES ON TABLE public.forecast_outcomes FROM PUBLIC, anonymous, authenticated;

REVOKE ALL PRIVILEGES ON TABLE public.paper_accounts FROM PUBLIC, anonymous, authenticated;

REVOKE ALL PRIVILEGES ON TABLE public.paper_orders FROM PUBLIC, anonymous, authenticated;

REVOKE ALL PRIVILEGES ON TABLE public.research_evidence FROM PUBLIC, anonymous, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_profiles TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_watchlist_items TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.research_evidence TO authenticated;

GRANT SELECT, INSERT ON TABLE public.forecast_snapshots TO authenticated;

GRANT SELECT, INSERT ON TABLE public.forecast_outcomes TO authenticated;

GRANT SELECT, INSERT ON TABLE public.paper_accounts TO authenticated;

GRANT SELECT, INSERT ON TABLE public.paper_orders TO authenticated;

DROP POLICY IF EXISTS user_profiles_owner_select ON public.user_profiles;

DROP POLICY IF EXISTS user_profiles_owner_insert ON public.user_profiles;

DROP POLICY IF EXISTS user_profiles_owner_update ON public.user_profiles;

DROP POLICY IF EXISTS user_profiles_owner_delete ON public.user_profiles;

DROP POLICY IF EXISTS watchlist_owner_all ON public.user_watchlist_items;

DROP POLICY IF EXISTS forecasts_owner_all ON public.forecast_snapshots;

DROP POLICY IF EXISTS forecast_snapshots_owner_select ON public.forecast_snapshots;

DROP POLICY IF EXISTS forecast_snapshots_owner_insert ON public.forecast_snapshots;

DROP POLICY IF EXISTS forecast_outcomes_owner_select ON public.forecast_outcomes;

DROP POLICY IF EXISTS forecast_outcomes_owner_insert ON public.forecast_outcomes;

DROP POLICY IF EXISTS paper_accounts_owner_all ON public.paper_accounts;

DROP POLICY IF EXISTS paper_accounts_owner_select ON public.paper_accounts;

DROP POLICY IF EXISTS paper_accounts_owner_insert ON public.paper_accounts;

DROP POLICY IF EXISTS paper_orders_owner_all ON public.paper_orders;

DROP POLICY IF EXISTS paper_orders_owner_select ON public.paper_orders;

DROP POLICY IF EXISTS paper_orders_owner_insert ON public.paper_orders;

DROP POLICY IF EXISTS research_evidence_owner_all ON public.research_evidence;

CREATE POLICY user_profiles_owner_select ON public.user_profiles FOR SELECT TO authenticated USING ((SELECT auth.user_id())::uuid = user_id);

CREATE POLICY user_profiles_owner_insert ON public.user_profiles FOR INSERT TO authenticated WITH CHECK ((SELECT auth.user_id())::uuid = user_id);

CREATE POLICY user_profiles_owner_update ON public.user_profiles FOR UPDATE TO authenticated USING ((SELECT auth.user_id())::uuid = user_id) WITH CHECK ((SELECT auth.user_id())::uuid = user_id);

CREATE POLICY user_profiles_owner_delete ON public.user_profiles FOR DELETE TO authenticated USING ((SELECT auth.user_id())::uuid = user_id);

CREATE POLICY watchlist_owner_all ON public.user_watchlist_items FOR ALL TO authenticated USING ((SELECT auth.user_id())::uuid = user_id) WITH CHECK ((SELECT auth.user_id())::uuid = user_id);

CREATE POLICY forecast_snapshots_owner_select ON public.forecast_snapshots FOR SELECT TO authenticated USING ((SELECT auth.user_id())::uuid = user_id);

CREATE POLICY forecast_snapshots_owner_insert ON public.forecast_snapshots FOR INSERT TO authenticated WITH CHECK ((SELECT auth.user_id())::uuid = user_id AND outcome = 'unverified' AND outcome_recorded_at IS NULL);

CREATE POLICY forecast_outcomes_owner_select ON public.forecast_outcomes FOR SELECT TO authenticated USING ((SELECT auth.user_id())::uuid = user_id);

CREATE POLICY forecast_outcomes_owner_insert ON public.forecast_outcomes FOR INSERT TO authenticated WITH CHECK ((SELECT auth.user_id())::uuid = user_id AND EXISTS (SELECT 1 FROM public.forecast_snapshots f WHERE f.id = forecast_id AND f.user_id = ((SELECT auth.user_id())::uuid)));

CREATE POLICY paper_accounts_owner_select ON public.paper_accounts FOR SELECT TO authenticated USING ((SELECT auth.user_id())::uuid = user_id);

CREATE POLICY paper_accounts_owner_insert ON public.paper_accounts FOR INSERT TO authenticated WITH CHECK ((SELECT auth.user_id())::uuid = user_id AND currency = 'INR' AND initial_virtual_cash = 1000 AND demo_only = true);

CREATE POLICY paper_orders_owner_select ON public.paper_orders FOR SELECT TO authenticated USING ((SELECT auth.user_id())::uuid = user_id);

CREATE POLICY paper_orders_owner_insert ON public.paper_orders FOR INSERT TO authenticated WITH CHECK ((SELECT auth.user_id())::uuid = user_id AND state = 'simulated' AND demo_only = true);

CREATE POLICY research_evidence_owner_all ON public.research_evidence FOR ALL TO authenticated USING ((SELECT auth.user_id())::uuid = user_id) WITH CHECK ((SELECT auth.user_id())::uuid = user_id AND verification_status = 'user_supplied_unverified');
