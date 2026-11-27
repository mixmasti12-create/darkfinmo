-- Forward migration: scope simulated sell inventory to the exact symbol + exchange.
-- Migration 0004 is intentionally immutable because it may already be applied.
BEGIN;

CREATE INDEX IF NOT EXISTS trading_paper_orders_account_instrument_filled_idx
  ON public.trading_paper_orders(account_id, user_id, symbol, exchange, filled_at)
  WHERE state = 'simulated_filled';

CREATE OR REPLACE FUNCTION public.enforce_trading_paper_order_limits()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  account_initial_cash numeric(18,2);
  available_cash numeric(20,2);
  held_quantity numeric(20,8);
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.account_id::text, 0));

  SELECT account.initial_cash
    INTO account_initial_cash
    FROM public.trading_paper_accounts AS account
    WHERE account.id = NEW.account_id
      AND account.user_id = NEW.user_id
      AND account.demo_only = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Paper account not found or not owned by the authenticated user';
  END IF;

  -- Cash is account-wide because positions across all symbols consume the
  -- same buying power.
  SELECT
    account_initial_cash
    - COALESCE(SUM(
        CASE
          WHEN order_row.side = 'buy' THEN order_row.quantity * order_row.fill_price + order_row.fees
          ELSE -(order_row.quantity * order_row.fill_price - order_row.fees)
        END
      ), 0)
    INTO available_cash
    FROM public.trading_paper_orders AS order_row
    WHERE order_row.account_id = NEW.account_id
      AND order_row.user_id = NEW.user_id
      AND order_row.state = 'simulated_filled';

  -- Inventory must be checked for this exact instrument. Aggregate account
  -- inventory would incorrectly allow selling symbol A against symbol B.
  SELECT COALESCE(SUM(
      CASE WHEN order_row.side = 'buy' THEN order_row.quantity ELSE -order_row.quantity END
    ), 0)
    INTO held_quantity
    FROM public.trading_paper_orders AS order_row
    WHERE order_row.account_id = NEW.account_id
      AND order_row.user_id = NEW.user_id
      AND order_row.symbol = NEW.symbol
      AND order_row.exchange IS NOT DISTINCT FROM NEW.exchange
      AND order_row.state = 'simulated_filled';

  IF NEW.side = 'buy' AND NEW.quantity * NEW.fill_price + NEW.fees > available_cash THEN
    RAISE EXCEPTION 'Paper order exceeds the account cash balance';
  END IF;

  IF NEW.side = 'sell' AND NEW.quantity > held_quantity THEN
    RAISE EXCEPTION 'Paper sell cannot exceed the currently held long quantity';
  END IF;

  RETURN NEW;
END;
$$;

COMMIT;
