-- Account-scoped durable store for prospective multi-horizon forecasts.
-- Forecast payloads are immutable after insertion. A pending row can move to
-- scored once; its original probabilities, model version and data identity
-- cannot be rewritten. Outcome sources remain explicitly unverified.
BEGIN;

CREATE TABLE IF NOT EXISTS public.forecast_learning_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT public.current_user_id()
    REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  record_key text NOT NULL CHECK (length(record_key) BETWEEN 1 AND 4096),
  forecast jsonb NOT NULL CHECK (
    jsonb_typeof(forecast) = 'object'
    AND pg_column_size(forecast) <= 65536
  ),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'scored')),
  outcome jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  settled_at timestamptz,
  CONSTRAINT forecast_learning_records_owner_key_unique UNIQUE (user_id, record_key),
  CONSTRAINT forecast_learning_records_state_consistent CHECK (
    (status = 'pending' AND outcome IS NULL AND settled_at IS NULL)
    OR
    (status = 'scored' AND jsonb_typeof(outcome) = 'object'
      AND pg_column_size(outcome) <= 16384 AND settled_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS forecast_learning_records_owner_created_idx
  ON public.forecast_learning_records (user_id, created_at DESC, id);

CREATE INDEX IF NOT EXISTS forecast_learning_records_owner_status_created_idx
  ON public.forecast_learning_records (user_id, status, created_at DESC);

ALTER TABLE public.forecast_learning_records ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.forecast_learning_records FROM PUBLIC, anonymous, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.forecast_learning_records TO authenticated;

DROP POLICY IF EXISTS forecast_learning_records_owner_select ON public.forecast_learning_records;
DROP POLICY IF EXISTS forecast_learning_records_owner_insert ON public.forecast_learning_records;
DROP POLICY IF EXISTS forecast_learning_records_owner_settle ON public.forecast_learning_records;

CREATE POLICY forecast_learning_records_owner_select
  ON public.forecast_learning_records
  FOR SELECT TO authenticated
  USING ((SELECT public.current_user_id()) = user_id);

CREATE POLICY forecast_learning_records_owner_insert
  ON public.forecast_learning_records
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.current_user_id()) = user_id
    AND status = 'pending'
    AND outcome IS NULL
    AND settled_at IS NULL
  );

-- RLS lets a user update only their own pending rows, and only into the scored
-- state. The trigger below protects the immutable forecast payload.
CREATE POLICY forecast_learning_records_owner_settle
  ON public.forecast_learning_records
  FOR UPDATE TO authenticated
  USING ((SELECT public.current_user_id()) = user_id AND status = 'pending')
  WITH CHECK ((SELECT public.current_user_id()) = user_id AND status = 'scored');

CREATE OR REPLACE FUNCTION public.enforce_forecast_learning_record_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  p_up numeric;
  p_down numeric;
  p_hold numeric;
  p_actual numeric;
  expected_brier numeric;
  expected_log_loss numeric;
  actual_return_pct numeric;
  cost_threshold_pct numeric;
  expected_class text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'pending' OR NEW.outcome IS NOT NULL OR NEW.settled_at IS NOT NULL THEN
      RAISE EXCEPTION 'Forecast records must be inserted as pending and unsettled';
    END IF;
    IF NEW.forecast->>'schemaVersion' IS DISTINCT FROM '1'
      OR NEW.forecast->>'kind' IS DISTINCT FROM 'shadow_forecast'
      OR NEW.forecast->>'status' IS DISTINCT FROM 'pending'
      OR NEW.forecast->'outcome' IS DISTINCT FROM 'null'::jsonb THEN
      RAISE EXCEPTION 'Forecast payload schema or pending state is invalid';
    END IF;
    IF length(COALESCE(NEW.forecast->>'instrument', '')) NOT BETWEEN 1 AND 64
      OR length(COALESCE(NEW.forecast->>'interval', '')) NOT BETWEEN 1 AND 32
      OR length(COALESCE(NEW.forecast->>'sourceName', '')) NOT BETWEEN 1 AND 160
      OR length(COALESCE(NEW.forecast->>'sourceReference', '')) > 500
      OR length(COALESCE(NEW.forecast->>'adjustmentTreatment', '')) NOT BETWEEN 1 AND 64
      OR length(COALESCE(NEW.forecast->>'modelVersion', '')) NOT BETWEEN 1 AND 100
      OR COALESCE((NEW.forecast->>'horizonBars')::integer, 0) NOT BETWEEN 1 AND 252
      OR COALESCE((NEW.forecast->>'asOfClose')::numeric, 0) <= 0 THEN
      RAISE EXCEPTION 'Forecast metadata is invalid';
    END IF;
    IF jsonb_typeof(NEW.forecast->'probabilities') IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'Forecast probability distribution is missing';
    END IF;
    p_up := (NEW.forecast->'probabilities'->>'up')::numeric;
    p_down := (NEW.forecast->'probabilities'->>'down')::numeric;
    p_hold := (NEW.forecast->'probabilities'->>'hold')::numeric;
    IF p_up IS NULL OR p_down IS NULL OR p_hold IS NULL
      OR p_up NOT BETWEEN 0 AND 1 OR p_down NOT BETWEEN 0 AND 1 OR p_hold NOT BETWEEN 0 AND 1
      OR abs((p_up + p_down + p_hold) - 1) > 0.002 THEN
      RAISE EXCEPTION 'Forecast probabilities must form a valid three-class distribution';
    END IF;
    IF (NEW.forecast->>'asOf')::timestamptz IS NULL
      OR (NEW.forecast->>'recordedAt')::timestamptz IS NULL THEN
      RAISE EXCEPTION 'Forecast timestamps are required';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.status <> 'pending' OR NEW.status <> 'scored'
      OR NEW.user_id IS DISTINCT FROM OLD.user_id
      OR NEW.record_key IS DISTINCT FROM OLD.record_key
      OR NEW.forecast IS DISTINCT FROM OLD.forecast
      OR NEW.created_at IS DISTINCT FROM OLD.created_at
      OR NEW.id IS DISTINCT FROM OLD.id THEN
      RAISE EXCEPTION 'A forecast is immutable and may be settled only once';
    END IF;
    IF jsonb_typeof(NEW.outcome) IS DISTINCT FROM 'object'
      OR length(COALESCE(NEW.outcome->>'targetTimestamp', '')) = 0
      OR length(COALESCE(NEW.outcome->>'scoredAt', '')) = 0
      OR COALESCE((NEW.outcome->>'targetClose')::numeric, 0) <= 0
      OR COALESCE(NEW.outcome->>'actualClass', '') NOT IN ('up', 'down', 'hold')
      OR COALESCE((NEW.outcome->>'actualReturnPct')::numeric, 'NaN'::numeric) = 'NaN'::numeric
      OR COALESCE((NEW.outcome->>'brierScore')::numeric, -1) NOT BETWEEN 0 AND 0.666667
      OR COALESCE((NEW.outcome->>'logLossScore')::numeric, -1) NOT BETWEEN 0 AND 27.631022
      OR NEW.outcome->>'sourceVerified' IS DISTINCT FROM 'false'
      OR NEW.outcome->>'outcomeSourceName' IS DISTINCT FROM NEW.forecast->>'sourceName'
      OR NEW.outcome->>'outcomeSourceReference' IS DISTINCT FROM NEW.forecast->>'sourceReference'
      OR (NEW.outcome->>'targetTimestamp')::timestamptz <= (NEW.forecast->>'asOf')::timestamptz
      OR (NEW.outcome->>'scoredAt')::timestamptz < (NEW.outcome->>'targetTimestamp')::timestamptz
      OR NEW.settled_at IS DISTINCT FROM (NEW.outcome->>'scoredAt')::timestamptz THEN
      RAISE EXCEPTION 'Forecast outcome is invalid or does not match the original source';
    END IF;

    p_up := (NEW.forecast->'probabilities'->>'up')::numeric;
    p_down := (NEW.forecast->'probabilities'->>'down')::numeric;
    p_hold := (NEW.forecast->'probabilities'->>'hold')::numeric;
    p_actual := CASE NEW.outcome->>'actualClass'
      WHEN 'up' THEN p_up
      WHEN 'down' THEN p_down
      ELSE p_hold
    END;
    expected_brier := (
      (p_up - CASE WHEN NEW.outcome->>'actualClass' = 'up' THEN 1 ELSE 0 END) ^ 2
      + (p_down - CASE WHEN NEW.outcome->>'actualClass' = 'down' THEN 1 ELSE 0 END) ^ 2
      + (p_hold - CASE WHEN NEW.outcome->>'actualClass' = 'hold' THEN 1 ELSE 0 END) ^ 2
    ) / 3;
    expected_log_loss := -ln(greatest(0.000000000001, least(1, p_actual)));
    actual_return_pct := ((NEW.outcome->>'targetClose')::numeric / (NEW.forecast->>'asOfClose')::numeric - 1) * 100;
    cost_threshold_pct := COALESCE((NEW.forecast->>'transactionCostAssumptionBpsRoundTrip')::numeric, 0) / 100;
    expected_class := CASE
      WHEN actual_return_pct > cost_threshold_pct THEN 'up'
      WHEN actual_return_pct < -cost_threshold_pct THEN 'down'
      ELSE 'hold'
    END;

    IF abs(actual_return_pct - (NEW.outcome->>'actualReturnPct')::numeric) > 0.000001
      OR NEW.outcome->>'actualClass' IS DISTINCT FROM expected_class
      OR abs(expected_brier - (NEW.outcome->>'brierScore')::numeric) > 0.000001
      OR abs(expected_log_loss - (NEW.outcome->>'logLossScore')::numeric) > 0.000001 THEN
      RAISE EXCEPTION 'Forecast scores must match the frozen probabilities and target close';
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS forecast_learning_records_integrity ON public.forecast_learning_records;
CREATE TRIGGER forecast_learning_records_integrity
  BEFORE INSERT OR UPDATE ON public.forecast_learning_records
  FOR EACH ROW EXECUTE FUNCTION public.enforce_forecast_learning_record_integrity();

COMMIT;
