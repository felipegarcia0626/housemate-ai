BEGIN;

-- Deferred checks run after the Web RPC returns to the authenticated role.
ALTER FUNCTION public.fn_validate_expense_item_total() OWNER TO postgres;
ALTER FUNCTION public.fn_validate_expense_item_total() SECURITY DEFINER;
ALTER FUNCTION public.fn_validate_expense_item_total() SET search_path TO pg_catalog;

REVOKE ALL ON FUNCTION public.fn_validate_expense_item_total()
  FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
