BEGIN;
DO $$
DECLARE expected jsonb := $a320_categories$__EXPECTED_CATEGORIES__$a320_categories$::jsonb;
BEGIN
  IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname LIKE 'tb\_%') <> 28
     OR EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = 'public' AND c.relkind = 'S')
     OR (SELECT count(*) FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace
         WHERE n.nspname = 'public' AND t.typtype = 'e') <> 6
     OR EXISTS (SELECT FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace
                WHERE n.nspname = 'public' AND t.typtype = 'd')
     OR EXISTS (SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
                WHERE n.nspname = 'public' AND p.prokind = 'p')
     THEN RAISE EXCEPTION 'Unexpected relation or type inventory'; END IF;

  IF (SELECT count(*) FROM public.tb_categories) <> 134 OR EXISTS (
    SELECT FROM jsonb_to_recordset(expected) AS e(
      id uuid, name text, movement_type text, level text, parent_id uuid, description text, is_active boolean
    ) LEFT JOIN public.tb_categories c ON c.id=e.id
    WHERE c.id IS NULL OR
      (c.name,c.movement_type,c.level,c.parent_id,c.description,c.is_active)
      IS DISTINCT FROM (e.name,e.movement_type,e.level,e.parent_id,e.description,e.is_active)
  ) THEN RAISE EXCEPTION 'Category seed content mismatch'; END IF;

  IF (SELECT array_agg(tablename::text ORDER BY tablename) FROM pg_publication_tables
      WHERE pubname='supabase_realtime') IS DISTINCT FROM ARRAY['a320_unrelated','tb_notifications']
     OR NOT EXISTS (SELECT FROM pg_class WHERE oid='public.tb_notifications'::regclass AND relrowsecurity)
     OR (SELECT count(*) FROM pg_policy WHERE polrelid='public.tb_notifications'::regclass) <> 2
     OR has_function_privilege('authenticated', 'public.fn_provision_authenticated_user(uuid,text,text)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.fn_provision_authenticated_user(uuid,text,text)', 'EXECUTE')
     THEN RAISE EXCEPTION 'Realtime, RLS or provisioning ACL mismatch'; END IF;

  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.tb_users'::regclass
                  AND confrelid='auth.users'::regclass AND contype='f' AND convalidated)
     OR EXISTS (SELECT FROM pg_constraint WHERE connamespace='public'::regnamespace AND NOT convalidated)
     OR (SELECT count(*) FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid
         WHERE i.indrelid='public.tb_categories'::regclass AND i.indisvalid AND i.indisunique
         AND i.indpred IS NOT NULL AND c.relname IN (
           'uq_tb_categories_legacy_name','uq_tb_categories_macro_name','uq_tb_categories_micro_name'
         )) <> 3
     OR NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public.tb_pending_proposals'::regclass
                    AND tgfoid='public.fn_set_pending_proposal_version()'::regprocedure AND tgenabled='O')
     OR EXISTS (SELECT FROM public.tb_users)
     OR EXISTS (SELECT FROM public.tb_households)
     OR EXISTS (SELECT FROM public.tb_expenses)
     OR EXISTS (SELECT FROM public.tb_incomes)
     THEN RAISE EXCEPTION 'Integrity, trigger or clean data check failed'; END IF;
END;
$$;

SET LOCAL ROLE service_role;
CREATE TEMP TABLE a320_provisioned AS
SELECT public.fn_provision_authenticated_user('00000000-0000-4000-8000-000000000101', 'User A', 'Personal') AS a,
       public.fn_provision_authenticated_user('00000000-0000-4000-8000-000000000102', 'User B', 'Personal') AS b;
ALTER TABLE a320_provisioned ADD COLUMN repeated jsonb;
UPDATE a320_provisioned SET repeated =
  public.fn_provision_authenticated_user('00000000-0000-4000-8000-000000000101', 'User A', 'Personal');
RESET ROLE;

DO $$
DECLARE result record;
BEGIN
  SELECT * INTO STRICT result FROM a320_provisioned;
  IF result.a->>'status' IS DISTINCT FROM 'PROVISIONING_COMPLETED'
     OR result.b->>'status' IS DISTINCT FROM 'PROVISIONING_COMPLETED'
     OR result.repeated->>'status' IS DISTINCT FROM 'ALREADY_PROVISIONED'
     OR result.a->>'householdId' IS NOT DISTINCT FROM result.b->>'householdId'
     OR result.a->>'householdId' IS DISTINCT FROM result.repeated->>'householdId'
     OR (SELECT count(*) FROM public.tb_households WHERE name='Personal') <> 2
     OR (SELECT count(*) FROM public.tb_household_members m JOIN public.tb_users u ON u.id=m.user_id
         JOIN auth.users a ON a.id=u.auth_user_id JOIN public.tb_households h ON h.id=m.household_id
         WHERE h.name='Personal' AND m.role='OWNER' AND m.status='ACTIVE') <> 2
     THEN RAISE EXCEPTION 'Per-user Personal provisioning failed'; END IF;
END;
$$;
ROLLBACK;
\echo A320_VERIFICATION_AND_PROVISIONING_PASS
