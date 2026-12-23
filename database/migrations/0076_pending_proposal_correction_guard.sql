BEGIN;

-- The existing authorized update wrappers persist the correction metadata in
-- the presented movement JSON. Reject completion atomically while it exists.
CREATE FUNCTION public.fn_guard_pending_proposal_correction()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $$
BEGIN
  IF OLD.status = 'AWAITING_CONFIRMATION'
     AND NEW.status = 'COMPLETED'
     AND (OLD.payload -> 'expense' ? 'pendingCorrection'
          OR OLD.payload -> 'income' ? 'pendingCorrection') THEN
    RAISE EXCEPTION 'Pending proposal has an incomplete correction'
      USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.fn_guard_pending_proposal_correction() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.fn_guard_pending_proposal_correction() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER trg_guard_pending_proposal_correction
BEFORE UPDATE OF status ON public.tb_pending_proposals
FOR EACH ROW EXECUTE FUNCTION public.fn_guard_pending_proposal_correction();

COMMIT;
