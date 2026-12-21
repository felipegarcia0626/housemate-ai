BEGIN;

-- Run only after 0071 in an isolated HouseMate PostgreSQL database.
INSERT INTO auth.users(id,email,email_confirmed_at)
VALUES ('71000000-0000-4000-8000-000000000001','individual@example.test',now()),
       ('71000000-0000-4000-8000-000000000002','adoption@example.test',now());

SET LOCAL request.jwt.claim.sub = '71000000-0000-4000-8000-000000000001';
SET LOCAL request.jwt.claim.role = 'authenticated';
SET LOCAL ROLE authenticated;
DO $$
DECLARE first_id uuid := public.fn_ensure_individual_household();
BEGIN
  IF first_id IS NULL OR public.fn_ensure_individual_household() IS DISTINCT FROM first_id THEN
    RAISE EXCEPTION 'Individual household initialization is not idempotent';
  END IF;
  IF has_function_privilege(current_user,'public.fn_adopt_individual_household(uuid,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'Adoption must be restricted to the migration operator';
  END IF;
END;
$$;
RESET ROLE;

DO $$
DECLARE
  personal uuid;
  owner_id uuid;
  member_id uuid;
  legacy_household uuid;
  legacy_member uuid;
  legacy_owner uuid;
  legacy_income uuid;
  adopted_id uuid;
BEGIN
  SELECT u.id, h.id INTO STRICT owner_id, personal
  FROM public.tb_users u JOIN public.tb_households h ON h.individual_owner_user_id = u.id
  WHERE u.auth_user_id = '71000000-0000-4000-8000-000000000001';
  SELECT id INTO STRICT member_id FROM public.tb_household_members WHERE household_id = personal;
  BEGIN
    UPDATE public.tb_households SET name = 'Renamed' WHERE id = personal;
    RAISE EXCEPTION 'Individual household renamed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    UPDATE public.tb_household_members SET status = 'LEFT' WHERE id = member_id;
    RAISE EXCEPTION 'Individual member left';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    DELETE FROM public.tb_households WHERE id = personal;
    RAISE EXCEPTION 'Individual household deleted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    UPDATE public.tb_household_members SET role = 'MEMBER' WHERE id = member_id;
    RAISE EXCEPTION 'Individual household transferred';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  INSERT INTO public.tb_users(auth_user_id,display_name,external_identifier)
    VALUES ('71000000-0000-4000-8000-000000000002','C3.2 adoption','c32-fixture-adoption')
    RETURNING id INTO legacy_owner;
  BEGIN
    INSERT INTO public.tb_household_members(household_id,user_id,display_name,role,status)
    VALUES (personal,legacy_owner,'Unrelated','MEMBER','ACTIVE');
    RAISE EXCEPTION 'Individual household accepted another member';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO public.tb_household_invitations(household_id,inviter_member_id,invitee_email_normalized,token_hash,status,expires_at)
    VALUES (personal,member_id,'invitee@example.test','c32-fixture-token','PENDING',now()+interval '1 day');
    RAISE EXCEPTION 'Individual household accepted an invitation';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  INSERT INTO public.tb_households(name) VALUES ('Personal') RETURNING id INTO legacy_household;
  INSERT INTO public.tb_household_members(household_id,user_id,display_name,role,status)
    VALUES (legacy_household,legacy_owner,'Owner','OWNER','ACTIVE') RETURNING id INTO legacy_member;
  INSERT INTO public.tb_incomes(household_id,created_by,member_id,amount,income_date,description)
    VALUES (legacy_household,legacy_member,legacy_member,200000,current_date,'Preserved') RETURNING id INTO legacy_income;
  INSERT INTO public.tb_household_members(household_id,user_id,display_name,role,status)
    VALUES (legacy_household,owner_id,'Other','MEMBER','ACTIVE');
  BEGIN
    PERFORM public.fn_adopt_individual_household(legacy_owner,legacy_household);
    RAISE EXCEPTION 'Shared household was adopted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  DELETE FROM public.tb_household_members WHERE household_id = legacy_household AND user_id = owner_id;
  adopted_id := public.fn_adopt_individual_household(legacy_owner,legacy_household);
  IF adopted_id IS DISTINCT FROM legacy_household
    OR NOT EXISTS (SELECT FROM public.tb_households WHERE id=legacy_household AND name='Mis finanzas' AND individual_owner_user_id=legacy_owner)
    OR NOT EXISTS (SELECT FROM public.tb_incomes i WHERE i.id=legacy_income AND i.household_id=legacy_household AND i.member_id=legacy_member) THEN
    RAISE EXCEPTION 'Adoption did not preserve the original household and income';
  END IF;
END;
$$;

SELECT set_config('c32.household', id::text, true)
FROM public.tb_households WHERE individual_owner_user_id =
  (SELECT id FROM public.tb_users WHERE auth_user_id = auth.uid());
SELECT set_config('c32.member', id::text, true)
FROM public.tb_household_members WHERE household_id = current_setting('c32.household')::uuid;

SET LOCAL ROLE authenticated;
DO $$
DECLARE
  h uuid := current_setting('c32.household')::uuid;
  m uuid := current_setting('c32.member')::uuid;
  e uuid;
  i uuid;
BEGIN
  e := public.fn_create_web_expense(h,m,NULL,NULL,'C3.2',100,current_date,'Personal expense',
    '[]'::jsonb,jsonb_build_array(jsonb_build_object('householdMemberId',m,'amount',100,'percentage',100)));
  i := (public.fn_create_web_income(h,m,200,current_date,'Personal income',NULL)->>'id')::uuid;
  IF (public.fn_personal_finance_detail('expense',e)->>'household_id')::uuid IS DISTINCT FROM h
     OR (public.fn_personal_finance_detail('income',i)->>'household_id')::uuid IS DISTINCT FROM h THEN
    RAISE EXCEPTION 'Personal writes escaped the individual household';
  END IF;
  PERFORM public.fn_update_web_expense(h,e,false,NULL,true,'Edited personal expense',NULL,NULL,NULL,false,NULL,NULL,NULL);
  PERFORM public.fn_update_web_income(h,i,'{"description":"Edited personal income"}'::jsonb);
  IF public.fn_personal_finance_detail('expense',e)->>'description' IS DISTINCT FROM 'Edited personal expense'
     OR public.fn_personal_finance_detail('income',i)->>'description' IS DISTINCT FROM 'Edited personal income' THEN
    RAISE EXCEPTION 'Individual edit missing from consolidated detail';
  END IF;
  PERFORM public.fn_delete_web_expense(h,e);
  PERFORM public.fn_delete_web_income(h,i);
  IF public.fn_personal_finance_detail('expense',e) IS NOT NULL
     OR public.fn_personal_finance_detail('income',i) IS NOT NULL THEN
    RAISE EXCEPTION 'Individual delete missing from consolidated detail';
  END IF;
END;
$$;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
