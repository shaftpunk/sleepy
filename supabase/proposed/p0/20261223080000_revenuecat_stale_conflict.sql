-- P0 ONLY. Proposed forward migration; not applied to production.
-- Keep outside the automatic migrations directory until separately approved.
-- Patch only the deterministic business conflict, never engine serialization errors.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '15s';

DO $p0$
DECLARE
  target regprocedure := 'public.revenuecat_apply(uuid,text,text,bigint,jsonb,uuid,text)'::regprocedure;
  definition text;
  legacy_guard constant text := 'if not found or a.revision<>p_revision then raise exception ''Stale reconciliation'' using errcode=''40001''; end if;';
  safe_guard constant text := 'if not found or a.revision<>p_revision then RAISE SQLSTATE ''PT409'' USING MESSAGE = ''Stale reconciliation''; end if;';
BEGIN
  -- pg_get_functiondef retains the existing signature, body, SECURITY DEFINER,
  -- volatility and configuration. CREATE OR REPLACE retains owner and grants.
  -- Do not replace a historical copy of the rest of the business logic.
  SELECT pg_get_functiondef(target) INTO STRICT definition;
  IF strpos(definition, legacy_guard) = 0 THEN
    IF (length(definition) - length(replace(definition, safe_guard, ''))) / length(safe_guard) = 1 THEN
      RETURN; -- Already patched, without restoring the unsafe exception.
    END IF;
    RAISE EXCEPTION 'P0 precondition failed: expected revenuecat_apply revision guard not found';
  END IF;
  IF (length(definition) - length(replace(definition, legacy_guard, ''))) / length(legacy_guard) <> 1
     OR strpos(definition, safe_guard) <> 0 THEN
    RAISE EXCEPTION 'P0 precondition failed: ambiguous revenuecat_apply revision guard';
  END IF;
  EXECUTE replace(definition, legacy_guard, safe_guard);
END
$p0$;

COMMIT;
