BEGIN;
-- Existing Auth user with an application profile and no membership yet.
INSERT INTO public.tb_users (auth_user_id, display_name)
VALUES ('00000000-0000-4000-8000-000000000102', 'Invitee');

SET LOCAL ROLE service_role;
DO $$
DECLARE
  owner_auth constant uuid := '00000000-0000-4000-8000-000000000101';
  invitee_auth constant uuid := '00000000-0000-4000-8000-000000000102';
  provisioned jsonb;
  invitation jsonb;
  accepted jsonb;
  retry jsonb;
  recovered jsonb;
BEGIN
  provisioned := public.fn_provision_authenticated_user(owner_auth, 'Creator', 'Personal');
  invitation := public.fn_create_household_invitation(
    owner_auth, (provisioned->>'householdId')::uuid, 'b@example.invalid',
    repeat('a',64), clock_timestamp() + interval '1 day',
    '00000000-0000-4000-8000-000000000111'
  );
  accepted := public.fn_accept_household_invitation_by_id(invitee_auth, (invitation->>'invitationId')::uuid);
  retry := public.fn_accept_household_invitation_by_id(invitee_auth, (invitation->>'invitationId')::uuid);
  recovered := public.fn_provision_authenticated_user(invitee_auth, 'Invitee', 'Personal');
  IF accepted->>'status' IS DISTINCT FROM 'ACCEPTED'
     OR retry->>'alreadyAccepted' IS DISTINCT FROM 'true'
     OR retry->>'memberId' IS DISTINCT FROM accepted->>'memberId'
     OR recovered->>'status' IS DISTINCT FROM 'ALREADY_PROVISIONED'
     OR recovered->>'memberId' IS DISTINCT FROM accepted->>'memberId'
     OR recovered->>'householdId' IS DISTINCT FROM provisioned->>'householdId'
  THEN RAISE EXCEPTION 'Invitation or provisioning recovery changed'; END IF;
END;
$$;
RESET ROLE;

DO $$
BEGIN
  IF (SELECT count(*) FROM public.tb_households) <> 1
     OR (SELECT count(*) FROM public.tb_household_members) <> 2
     OR (SELECT count(*) FROM public.tb_household_members m JOIN public.tb_users u ON u.id=m.user_id
         WHERE u.auth_user_id='00000000-0000-4000-8000-000000000102' AND m.role='MEMBER' AND m.status='ACTIVE') <> 1
     OR (SELECT count(*) FROM public.tb_household_members m JOIN public.tb_users u ON u.id=m.user_id
         WHERE u.auth_user_id='00000000-0000-4000-8000-000000000101' AND m.role='OWNER' AND m.status='ACTIVE') <> 1
     OR has_function_privilege('anon','public.fn_provision_authenticated_user(uuid,text,text)','EXECUTE')
     OR has_function_privilege('authenticated','public.fn_provision_authenticated_user(uuid,text,text)','EXECUTE')
     OR NOT has_function_privilege('service_role','public.fn_provision_authenticated_user(uuid,text,text)','EXECUTE')
  THEN RAISE EXCEPTION 'Membership, uniqueness or onboarding permission mismatch'; END IF;
END;
$$;

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '00000000-0000-4000-8000-000000000102';
DO $$
BEGIN
  IF (SELECT count(*) FROM public.tb_notifications WHERE type='HOUSEHOLD_INVITATION_ACCEPTED') <> 0
  THEN RAISE EXCEPTION 'Invitee can read the owner notification'; END IF;
END;
$$;
SET LOCAL request.jwt.claim.sub = '00000000-0000-4000-8000-000000000101';
DO $$
BEGIN
  IF (SELECT count(*) FROM public.tb_notifications WHERE type='HOUSEHOLD_INVITATION_ACCEPTED') <> 1
  THEN RAISE EXCEPTION 'Owner cannot read their invitation notification'; END IF;
END;
$$;
ROLLBACK;
\echo A321_INVITATION_AND_RLS_PASS
