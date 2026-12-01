-- Non-destructive retirement of the legacy paper-ledger write surface.
-- Keep all tables, rows, and authenticated owner-scoped SELECT access. The
-- application runtime no longer exposes paper accounts or paper orders.
-- Revoke only privileges/policies that still permit new paper ledger writes.
BEGIN;

REVOKE ALL PRIVILEGES ON TABLE
  public.paper_accounts,
  public.paper_orders,
  public.trading_paper_accounts,
  public.trading_paper_orders
FROM PUBLIC, anonymous, authenticated;

GRANT SELECT ON TABLE
  public.paper_accounts,
  public.paper_orders,
  public.trading_paper_accounts,
  public.trading_paper_orders
TO authenticated;

DROP POLICY IF EXISTS paper_accounts_owner_insert ON public.paper_accounts;
DROP POLICY IF EXISTS paper_orders_owner_insert ON public.paper_orders;
DROP POLICY IF EXISTS trading_paper_accounts_owner_insert ON public.trading_paper_accounts;
DROP POLICY IF EXISTS trading_paper_orders_owner_insert ON public.trading_paper_orders;

COMMIT;
