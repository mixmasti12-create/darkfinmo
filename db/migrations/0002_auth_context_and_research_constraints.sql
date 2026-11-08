CREATE OR REPLACE VIEW public.auth_user_context
WITH (security_invoker = false)
AS SELECT auth.user_id()::uuid AS user_id;

CREATE OR REPLACE FUNCTION public.current_user_id()
RETURNS uuid
LANGUAGE sql
STABLE
PARALLEL SAFE
AS $$ SELECT user_id FROM public.auth_user_context $$;

REVOKE ALL ON public.auth_user_context FROM PUBLIC, anonymous;
GRANT SELECT ON public.auth_user_context TO authenticated;
REVOKE ALL ON FUNCTION public.current_user_id() FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.current_user_id() TO authenticated;

ALTER TABLE public.user_profiles ALTER COLUMN user_id SET DEFAULT public.current_user_id();
ALTER TABLE public.user_watchlist_items ALTER COLUMN user_id SET DEFAULT public.current_user_id();
ALTER TABLE public.forecast_snapshots ALTER COLUMN user_id SET DEFAULT public.current_user_id();
ALTER TABLE public.forecast_outcomes ALTER COLUMN user_id SET DEFAULT public.current_user_id();
ALTER TABLE public.paper_accounts ALTER COLUMN user_id SET DEFAULT public.current_user_id();
ALTER TABLE public.paper_orders ALTER COLUMN user_id SET DEFAULT public.current_user_id();
ALTER TABLE public.research_evidence ALTER COLUMN user_id SET DEFAULT public.current_user_id();

ALTER TABLE public.research_evidence DROP CONSTRAINT IF EXISTS research_evidence_verification_status_check;

DROP POLICY IF EXISTS user_profiles_owner_select ON public.user_profiles;
DROP POLICY IF EXISTS user_profiles_owner_insert ON public.user_profiles;
DROP POLICY IF EXISTS user_profiles_owner_update ON public.user_profiles;
DROP POLICY IF EXISTS user_profiles_owner_delete ON public.user_profiles;
DROP POLICY IF EXISTS watchlist_owner_all ON public.user_watchlist_items;
DROP POLICY IF EXISTS forecast_snapshots_owner_select ON public.forecast_snapshots;
DROP POLICY IF EXISTS forecast_snapshots_owner_insert ON public.forecast_snapshots;
DROP POLICY IF EXISTS forecast_outcomes_owner_select ON public.forecast_outcomes;
DROP POLICY IF EXISTS forecast_outcomes_owner_insert ON public.forecast_outcomes;
DROP POLICY IF EXISTS paper_accounts_owner_select ON public.paper_accounts;
DROP POLICY IF EXISTS paper_accounts_owner_insert ON public.paper_accounts;
DROP POLICY IF EXISTS paper_orders_owner_select ON public.paper_orders;
DROP POLICY IF EXISTS paper_orders_owner_insert ON public.paper_orders;
DROP POLICY IF EXISTS research_evidence_owner_all ON public.research_evidence;

CREATE POLICY user_profiles_owner_select ON public.user_profiles FOR SELECT TO authenticated USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY user_profiles_owner_insert ON public.user_profiles FOR INSERT TO authenticated WITH CHECK ((SELECT public.current_user_id()) = user_id);
CREATE POLICY user_profiles_owner_update ON public.user_profiles FOR UPDATE TO authenticated USING ((SELECT public.current_user_id()) = user_id) WITH CHECK ((SELECT public.current_user_id()) = user_id);
CREATE POLICY user_profiles_owner_delete ON public.user_profiles FOR DELETE TO authenticated USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY watchlist_owner_all ON public.user_watchlist_items FOR ALL TO authenticated USING ((SELECT public.current_user_id()) = user_id) WITH CHECK ((SELECT public.current_user_id()) = user_id);
CREATE POLICY forecast_snapshots_owner_select ON public.forecast_snapshots FOR SELECT TO authenticated USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY forecast_snapshots_owner_insert ON public.forecast_snapshots FOR INSERT TO authenticated WITH CHECK ((SELECT public.current_user_id()) = user_id AND outcome = 'unverified' AND outcome_recorded_at IS NULL);
CREATE POLICY forecast_outcomes_owner_select ON public.forecast_outcomes FOR SELECT TO authenticated USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY forecast_outcomes_owner_insert ON public.forecast_outcomes FOR INSERT TO authenticated WITH CHECK ((SELECT public.current_user_id()) = user_id AND EXISTS (SELECT 1 FROM public.forecast_snapshots f WHERE f.id = forecast_id AND f.user_id = (SELECT public.current_user_id())));
CREATE POLICY paper_accounts_owner_select ON public.paper_accounts FOR SELECT TO authenticated USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY paper_accounts_owner_insert ON public.paper_accounts FOR INSERT TO authenticated WITH CHECK ((SELECT public.current_user_id()) = user_id AND currency = 'INR' AND initial_virtual_cash = 1000 AND demo_only = true);
CREATE POLICY paper_orders_owner_select ON public.paper_orders FOR SELECT TO authenticated USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY paper_orders_owner_insert ON public.paper_orders FOR INSERT TO authenticated WITH CHECK ((SELECT public.current_user_id()) = user_id AND state = 'simulated' AND demo_only = true);
CREATE POLICY research_evidence_owner_all ON public.research_evidence FOR ALL TO authenticated USING ((SELECT public.current_user_id()) = user_id) WITH CHECK ((SELECT public.current_user_id()) = user_id AND verification_status = 'user_supplied_unverified');
