BEGIN;

-- Serialize the policy change with claims, lease checks and link revocation.
SELECT pg_catalog.pg_advisory_xact_lock(18443, 43);

CREATE OR REPLACE FUNCTION public.fn_resolve_whatsapp_identity_locked(p_sender TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  legacy_user_id UUID;
  verified_link public.tb_whatsapp_links;
BEGIN
  IF p_sender IS NULL OR p_sender = '' THEN RETURN NULL; END IF;

  -- Keep the collision check and lock order from 0060.
  SELECT u.id INTO legacy_user_id
    FROM public.tb_users AS u
    WHERE u.external_identifier = p_sender
    FOR SHARE;
  SELECT l.* INTO verified_link
    FROM public.tb_whatsapp_links AS l
    WHERE l.sender = p_sender AND l.status = 'ACTIVE'
    FOR SHARE;
  IF NOT FOUND OR
     (legacy_user_id IS NOT NULL AND legacy_user_id IS DISTINCT FROM verified_link.user_id) THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'userId', verified_link.user_id,
    'origin', 'VERIFIED',
    'linkId', verified_link.id,
    'authorizationVersion', verified_link.authorization_version
  );
END;
$$;

COMMIT;
