-- Retire all application access to the legacy simulated-order ledgers.
-- Preserve tables and historical rows; they are no longer part of the product.
-- No broker or real-order execution is introduced by this migration.
BEGIN;

REVOKE ALL PRIVILEGES ON TABLE
  public.paper_accounts,
  public.paper_orders,
  public.trading_paper_accounts,
  public.trading_paper_orders
FROM PUBLIC, anonymous, authenticated;

DROP POLICY IF EXISTS paper_accounts_owner_select ON public.paper_accounts;
DROP POLICY IF EXISTS paper_accounts_owner_insert ON public.paper_accounts;
DROP POLICY IF EXISTS paper_accounts_owner_all ON public.paper_accounts;

DROP POLICY IF EXISTS paper_orders_owner_select ON public.paper_orders;
DROP POLICY IF EXISTS paper_orders_owner_insert ON public.paper_orders;
DROP POLICY IF EXISTS paper_orders_owner_all ON public.paper_orders;

DROP POLICY IF EXISTS trading_paper_accounts_owner_select ON public.trading_paper_accounts;
DROP POLICY IF EXISTS trading_paper_accounts_owner_insert ON public.trading_paper_accounts;
DROP POLICY IF EXISTS trading_paper_accounts_owner_all ON public.trading_paper_accounts;

DROP POLICY IF EXISTS trading_paper_orders_owner_select ON public.trading_paper_orders;
DROP POLICY IF EXISTS trading_paper_orders_owner_insert ON public.trading_paper_orders;
DROP POLICY IF EXISTS trading_paper_orders_owner_all ON public.trading_paper_orders;

-- The trigger only protected inserts into the retired simulated-order table.
-- Removing it closes the legacy order path; historical rows are untouched.
DROP TRIGGER IF EXISTS trading_paper_order_limits ON public.trading_paper_orders;
DROP FUNCTION IF EXISTS public.enforce_trading_paper_order_limits();

COMMIT;
