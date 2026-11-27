-- DarkFinMo Trading Intelligence v1.
-- User-owned research and PAPER-only ledger. This migration must first be
-- applied to the isolated validation branch and accepted there; never apply
-- it to the Neon default/production branch without explicit release approval.

CREATE TABLE IF NOT EXISTS public.trading_paper_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT public.current_user_id(),
  account_name text NOT NULL CHECK (length(account_name) BETWEEN 1 AND 80),
  currency text NOT NULL CHECK (currency IN ('INR', 'USD')),
  initial_cash numeric(18,2) NOT NULL CHECK (initial_cash > 0 AND initial_cash <= 1000000000),
  created_at timestamptz NOT NULL DEFAULT now(),
  demo_only boolean NOT NULL DEFAULT true CHECK (demo_only = true),
  UNIQUE (user_id, account_name),
  UNIQUE (id, user_id),
  CONSTRAINT trading_paper_accounts_user_fk
    FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.trading_paper_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT public.current_user_id(),
  account_id uuid NOT NULL,
  client_order_id uuid NOT NULL,
  symbol text NOT NULL CHECK (length(symbol) BETWEEN 1 AND 32),
  exchange text CHECK (exchange IS NULL OR length(exchange) <= 32),
  side text NOT NULL CHECK (side IN ('buy', 'sell')),
  quantity numeric(20,8) NOT NULL CHECK (quantity > 0),
  reference_price numeric(20,8) NOT NULL CHECK (reference_price > 0),
  fill_price numeric(20,8) NOT NULL CHECK (fill_price > 0),
  fees numeric(16,2) NOT NULL DEFAULT 0 CHECK (fees >= 0),
  slippage_bps integer NOT NULL DEFAULT 0 CHECK (slippage_bps BETWEEN 0 AND 10000),
  state text NOT NULL DEFAULT 'simulated_filled' CHECK (state = 'simulated_filled'),
  source_timestamp timestamptz NOT NULL,
  filled_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  demo_only boolean NOT NULL DEFAULT true CHECK (demo_only = true),
  UNIQUE (user_id, client_order_id),
  CONSTRAINT trading_paper_orders_account_owner_fk
    FOREIGN KEY (account_id, user_id)
    REFERENCES public.trading_paper_accounts(id, user_id) ON DELETE CASCADE,
  CONSTRAINT trading_paper_orders_user_fk
    FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.trading_strategy_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT public.current_user_id(),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  strategy text NOT NULL CHECK (length(strategy) BETWEEN 1 AND 64),
  data_hash text NOT NULL CHECK (length(data_hash) BETWEEN 1 AND 128),
  metrics jsonb NOT NULL CHECK (jsonb_typeof(metrics) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  demo_only boolean NOT NULL DEFAULT true CHECK (demo_only = true),
  CHECK (pg_column_size(metrics) <= 200000),
  CONSTRAINT trading_strategy_runs_user_fk
    FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.trading_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT public.current_user_id(),
  symbol text NOT NULL CHECK (length(symbol) BETWEEN 1 AND 32),
  condition text NOT NULL CHECK (condition IN ('above', 'below')),
  target_price numeric(20,8) NOT NULL CHECK (target_price > 0),
  active boolean NOT NULL DEFAULT true,
  triggered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  demo_only boolean NOT NULL DEFAULT true CHECK (demo_only = true),
  CONSTRAINT trading_alerts_user_fk
    FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.trading_research_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT public.current_user_id(),
  symbol text NOT NULL CHECK (length(symbol) BETWEEN 1 AND 32),
  source_url text NOT NULL CHECK (source_url LIKE 'https://%' AND length(source_url) <= 2048),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 240),
  notes text CHECK (notes IS NULL OR length(notes) <= 3000),
  verification_status text NOT NULL DEFAULT 'user_supplied_unverified'
    CHECK (verification_status = 'user_supplied_unverified'),
  captured_at timestamptz NOT NULL DEFAULT now(),
  demo_only boolean NOT NULL DEFAULT true CHECK (demo_only = true),
  CONSTRAINT trading_research_evidence_user_fk
    FOREIGN KEY (user_id) REFERENCES neon_auth."user"(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS trading_paper_accounts_owner_created_idx
  ON public.trading_paper_accounts(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS trading_paper_orders_account_filled_idx
  ON public.trading_paper_orders(account_id, filled_at);
CREATE INDEX IF NOT EXISTS trading_paper_orders_account_instrument_filled_idx
  ON public.trading_paper_orders(account_id, user_id, symbol, exchange, filled_at)
  WHERE state = 'simulated_filled';
CREATE INDEX IF NOT EXISTS trading_strategy_runs_owner_created_idx
  ON public.trading_strategy_runs(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS trading_alerts_owner_active_idx
  ON public.trading_alerts(user_id, active, created_at DESC);
CREATE INDEX IF NOT EXISTS trading_research_owner_captured_idx
  ON public.trading_research_evidence(user_id, captured_at DESC);

ALTER TABLE public.trading_paper_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trading_paper_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trading_strategy_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trading_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trading_research_evidence ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.trading_paper_accounts FROM PUBLIC, anonymous, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.trading_paper_orders FROM PUBLIC, anonymous, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.trading_strategy_runs FROM PUBLIC, anonymous, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.trading_alerts FROM PUBLIC, anonymous, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.trading_research_evidence FROM PUBLIC, anonymous, authenticated;

GRANT SELECT, INSERT ON TABLE public.trading_paper_accounts TO authenticated;
GRANT SELECT, INSERT ON TABLE public.trading_paper_orders TO authenticated;
GRANT SELECT, INSERT ON TABLE public.trading_strategy_runs TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.trading_alerts TO authenticated;
GRANT SELECT, INSERT ON TABLE public.trading_research_evidence TO authenticated;


-- Serialize paper ledger writes by account and enforce cash / long-only
-- inventory at the database boundary, not only in the browser UI.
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

DROP TRIGGER IF EXISTS trading_paper_order_limits ON public.trading_paper_orders;
CREATE TRIGGER trading_paper_order_limits
  BEFORE INSERT ON public.trading_paper_orders
  FOR EACH ROW EXECUTE FUNCTION public.enforce_trading_paper_order_limits();


DROP POLICY IF EXISTS trading_paper_accounts_owner_select ON public.trading_paper_accounts;
DROP POLICY IF EXISTS trading_paper_accounts_owner_insert ON public.trading_paper_accounts;
DROP POLICY IF EXISTS trading_paper_orders_owner_select ON public.trading_paper_orders;
DROP POLICY IF EXISTS trading_paper_orders_owner_insert ON public.trading_paper_orders;
DROP POLICY IF EXISTS trading_strategy_runs_owner_select ON public.trading_strategy_runs;
DROP POLICY IF EXISTS trading_strategy_runs_owner_insert ON public.trading_strategy_runs;
DROP POLICY IF EXISTS trading_alerts_owner_all ON public.trading_alerts;
DROP POLICY IF EXISTS trading_research_evidence_owner_select ON public.trading_research_evidence;
DROP POLICY IF EXISTS trading_research_evidence_owner_insert ON public.trading_research_evidence;

CREATE POLICY trading_paper_accounts_owner_select ON public.trading_paper_accounts
  FOR SELECT TO authenticated USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY trading_paper_accounts_owner_insert ON public.trading_paper_accounts
  FOR INSERT TO authenticated WITH CHECK ((SELECT public.current_user_id()) = user_id AND demo_only = true);

CREATE POLICY trading_paper_orders_owner_select ON public.trading_paper_orders
  FOR SELECT TO authenticated USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY trading_paper_orders_owner_insert ON public.trading_paper_orders
  FOR INSERT TO authenticated WITH CHECK (
    (SELECT public.current_user_id()) = user_id AND demo_only = true AND state = 'simulated_filled'
    AND EXISTS (
      SELECT 1 FROM public.trading_paper_accounts account
      WHERE account.id = account_id AND account.user_id = (SELECT public.current_user_id())
    )
  );

CREATE POLICY trading_strategy_runs_owner_select ON public.trading_strategy_runs
  FOR SELECT TO authenticated USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY trading_strategy_runs_owner_insert ON public.trading_strategy_runs
  FOR INSERT TO authenticated WITH CHECK ((SELECT public.current_user_id()) = user_id AND demo_only = true);

CREATE POLICY trading_alerts_owner_all ON public.trading_alerts
  FOR ALL TO authenticated USING ((SELECT public.current_user_id()) = user_id)
  WITH CHECK ((SELECT public.current_user_id()) = user_id AND demo_only = true);

CREATE POLICY trading_research_evidence_owner_select ON public.trading_research_evidence
  FOR SELECT TO authenticated USING ((SELECT public.current_user_id()) = user_id);
CREATE POLICY trading_research_evidence_owner_insert ON public.trading_research_evidence
  FOR INSERT TO authenticated WITH CHECK (
    (SELECT public.current_user_id()) = user_id
    AND verification_status = 'user_supplied_unverified' AND demo_only = true
  );
