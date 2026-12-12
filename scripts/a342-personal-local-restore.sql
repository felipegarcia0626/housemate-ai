-- Consumed only after the runner proves this is the isolated PostgreSQL 17.12 cluster.
BEGIN;
SET LOCAL TIME ZONE 'UTC';
SET LOCAL statement_timeout = '30s';
SET CONSTRAINTS ALL IMMEDIATE;
__STAGING__

INSERT INTO public.tb_households (id, name, created_at)
SELECT r.* FROM expected_households, jsonb_to_recordset(data)
    AS r(id uuid, name text, created_at timestamptz);

-- Synthetic local FK parents. No Auth data is read from the source.
INSERT INTO auth.users (id, email)
SELECT DISTINCT r.auth_user_id, r.auth_user_id::text || '@example.invalid'
FROM expected_profiles, jsonb_to_recordset(data) AS r(auth_user_id uuid)
WHERE r.auth_user_id IS NOT NULL ON CONFLICT (id) DO NOTHING;

INSERT INTO public.tb_users (id, display_name, external_identifier, created_at, auth_user_id)
SELECT r.* FROM expected_profiles, jsonb_to_recordset(data)
    AS r(id uuid, display_name text, external_identifier text, created_at timestamptz, auth_user_id uuid);

INSERT INTO public.tb_household_members (id, household_id, user_id, display_name, created_at, role, status)
SELECT r.* FROM expected_memberships, jsonb_to_recordset(data)
    AS r(id uuid, household_id uuid, user_id uuid, display_name text, created_at timestamptz, role text, status text);

CREATE TEMP VIEW a342_restore_proof AS
WITH actual AS (
    SELECT
        (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.id),'[]') FROM public.tb_households t) AS h,
        (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.id),'[]') FROM public.tb_users t) AS u,
        (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.id),'[]') FROM public.tb_household_members t) AS m
)
SELECT 'A342_PROOF ' || jsonb_build_object(
    'one_personal', (SELECT count(*) = 1 AND bool_and(name COLLATE "C" = 'Personal') FROM public.tb_households),
    'household_original_uuid', (SELECT count(*) = 1 FROM public.tb_households WHERE id = '__PERSONAL__'),
    'household_exact_fields', h = (SELECT data FROM expected_households),
    'profiles_original_uuids_and_fields', u = (SELECT data FROM expected_profiles),
    'profiles_unique', (SELECT count(*) = count(DISTINCT id) FROM public.tb_users),
    'memberships_original_uuids_roles_states_and_fields', m = (SELECT data FROM expected_memberships),
    'membership_relationships', NOT EXISTS (
        SELECT 1 FROM public.tb_household_members m
        LEFT JOIN public.tb_households h ON h.id = m.household_id
        LEFT JOIN public.tb_users u ON u.id = m.user_id WHERE h.id IS NULL OR u.id IS NULL),
    'auth_links_local_fixture', NOT EXISTS (
        SELECT 1 FROM public.tb_users u LEFT JOIN auth.users a ON a.id = u.auth_user_id
        WHERE u.auth_user_id IS NOT NULL AND a.id IS NULL),
    'no_out_of_scope_memberships', NOT EXISTS (
        SELECT 1 FROM public.tb_household_members WHERE household_id <> '__PERSONAL__'),
    'notifications_empty', NOT EXISTS (SELECT 1 FROM public.tb_notifications),
    'constraints_and_indexes_valid', NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE NOT convalidated AND conrelid IN
          ('public.tb_households'::regclass, 'public.tb_users'::regclass, 'public.tb_household_members'::regclass)
    ) AND NOT EXISTS (
        SELECT 1 FROM pg_index WHERE (NOT indisvalid OR NOT indisready) AND indrelid IN
          ('public.tb_households'::regclass, 'public.tb_users'::regclass, 'public.tb_household_members'::regclass)
    ),
    'households', jsonb_array_length(h), 'profiles', jsonb_array_length(u), 'memberships', jsonb_array_length(m)
)::text AS result FROM actual;

SELECT result FROM a342_restore_proof;
SELECT result FROM a342_restore_proof;
ROLLBACK;
\echo A342_LOCAL_ROLLBACK_COMPLETE
