BEGIN;

-- Deferred constraint triggers can fire after a SECURITY DEFINER Web RPC
-- returns, when the effective role is authenticated again.
ALTER FUNCTION public.fn_validate_expense_distributions() OWNER TO postgres;
ALTER FUNCTION public.fn_validate_expense_distributions() SECURITY DEFINER;
ALTER FUNCTION public.fn_validate_expense_distributions() SET search_path TO pg_catalog;

REVOKE ALL ON FUNCTION public.fn_validate_expense_distributions()
  FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
