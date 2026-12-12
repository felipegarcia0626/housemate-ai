\echo A345_SESSION_OPEN
\set VERBOSITY sqlstate
BEGIN READ ONLY;
-- Keep this session alive on a query error long enough to roll back explicitly.
\set ON_ERROR_STOP off
SET TRANSACTION ISOLATION LEVEL REPEATABLE READ;
\if :ERROR
\echo A345_SQL_ERROR :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK;
\echo A345_ROLLBACK_COMPLETE
\quit
\endif
SET LOCAL statement_timeout = '15s';
\if :ERROR
\echo A345_SQL_ERROR :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK;
\echo A345_ROLLBACK_COMPLETE
\quit
\endif
SET LOCAL idle_in_transaction_session_timeout = '30s';
\if :ERROR
\echo A345_SQL_ERROR :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK;
\echo A345_ROLLBACK_COMPLETE
\quit
\endif
SET LOCAL search_path = pg_catalog;
\if :ERROR
\echo A345_SQL_ERROR :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK;
\echo A345_ROLLBACK_COMPLETE
\quit
\endif
SET LOCAL row_security = off;
\if :ERROR
\echo A345_SQL_ERROR :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK;
\echo A345_ROLLBACK_COMPLETE
\quit
\endif

SELECT current_setting('transaction_read_only')='on' AS read_only_active \gset
\if :ERROR
\echo A345_SQL_ERROR :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK;
\echo A345_ROLLBACK_COMPLETE
\quit
\endif
\if :read_only_active
SELECT current_database()='postgres' AND current_user='postgres' AND session_user='postgres'
  AND inet_server_addr() IS NOT NULL AND inet_server_port()=5432 AND NOT pg_is_in_recovery()
  AND current_setting('server_version_num')::int BETWEEN 170000 AND 179999
  AND current_setting('transaction_read_only')='on'
  AND current_setting('transaction_isolation')='repeatable read' AS approved
  \gset
\if :ERROR
\echo A345_SQL_ERROR :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK;
\echo A345_ROLLBACK_COMPLETE
\quit
\endif
SELECT 'A345_IDENTITY ' || jsonb_build_object(
  'approved', :'approved'::boolean, 'readOnly', current_setting('transaction_read_only')='on',
  'serverVersionNumber', current_setting('server_version_num')::int)::text;
\if :ERROR
\echo A345_SQL_ERROR :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK;
\echo A345_ROLLBACK_COMPLETE
\quit
\endif
\if :approved
WITH required(rel, col, typ) AS (VALUES
  ('auth.users','id','uuid'), ('auth.users','email','varchar'),
  ('auth.users','email_confirmed_at','timestamptz'),
  ('public.tb_users','id','uuid'), ('public.tb_users','auth_user_id','uuid'),
  ('public.tb_households','id','uuid'), ('public.tb_households','name','text'),
  ('public.tb_household_members','id','uuid'), ('public.tb_household_members','household_id','uuid'),
  ('public.tb_household_members','user_id','uuid'), ('public.tb_household_members','role','text'),
  ('public.tb_household_members','status','text')
), optional AS (
  SELECT attname, atttypid FROM pg_attribute
  WHERE attrelid=to_regclass('auth.users') AND attnum>0 AND NOT attisdropped
    AND attname IN ('deleted_at','banned_until')
)
SELECT NOT EXISTS (
  SELECT FROM required r WHERE NOT EXISTS (
    SELECT FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid
    WHERE a.attrelid=to_regclass(r.rel) AND c.relkind='r' AND a.attname=r.col
      AND a.attnum>0 AND NOT a.attisdropped
      AND (a.atttypid=to_regtype(r.typ) OR
        (r.rel='auth.users' AND r.col='email' AND a.atttypid='text'::regtype))
  )
) AND NOT EXISTS (SELECT FROM optional WHERE atttypid <> 'timestamptz'::regtype) AS schema_ok,
  EXISTS (SELECT FROM optional WHERE attname='deleted_at') AS has_deleted,
  EXISTS (SELECT FROM optional WHERE attname='banned_until') AS has_banned,
  CASE WHEN EXISTS (SELECT FROM optional WHERE attname='deleted_at')
       THEN 'deleted_at IS NULL' ELSE 'NULL::boolean' END AS deletion_check,
  CASE WHEN EXISTS (SELECT FROM optional WHERE attname='banned_until')
       THEN 'banned_until IS NULL OR banned_until <= transaction_timestamp()' ELSE 'NULL::boolean' END AS ban_check
  \gset
\if :ERROR
\echo A345_SQL_ERROR :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK;
\echo A345_ROLLBACK_COMPLETE
\quit
\endif
\if :schema_ok
SELECT count(*)=1 AS auth_found,
  coalesce(bool_and(email_confirmed_at IS NOT NULL),false) AS confirmed,
  coalesce(bool_and(nullif(btrim(email),'') IS NOT NULL),false) AS email_present,
  coalesce(bool_and(:deletion_check), NOT :'has_deleted'::boolean) AS not_deleted,
  coalesce(bool_and(:ban_check), NOT :'has_banned'::boolean) AS not_banned,
  count(*) AS auth_count
FROM auth.users WHERE id='__AUTH__'::uuid
\gset
\if :ERROR
\echo A345_SQL_ERROR :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK;
\echo A345_ROLLBACK_COMPLETE
\quit
\endif
SELECT 'A345_AUTH ' || jsonb_build_object(
  'count', :auth_count, 'matchesCapture', :'auth_found'::boolean,
  'emailConfirmed', :'confirmed'::boolean, 'emailPresent', :'email_present'::boolean,
  'deletedAtAvailable', :'has_deleted'::boolean, 'bannedUntilAvailable', :'has_banned'::boolean,
  'notDeleted', CASE WHEN :'has_deleted'::boolean THEN :'not_deleted'::boolean END,
  'notBanned', CASE WHEN :'has_banned'::boolean THEN :'not_banned'::boolean END,
  'eligible', :'auth_found'::boolean AND :'confirmed'::boolean AND :'email_present'::boolean
             AND :'not_deleted'::boolean AND :'not_banned'::boolean)::text;
\if :ERROR
\echo A345_SQL_ERROR :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK;
\echo A345_ROLLBACK_COMPLETE
\quit
\endif
SELECT :'auth_found'::boolean AND :'confirmed'::boolean AND :'email_present'::boolean
  AND :'not_deleted'::boolean AND :'not_banned'::boolean AS eligible \gset
\if :ERROR
\echo A345_SQL_ERROR :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK;
\echo A345_ROLLBACK_COMPLETE
\quit
\endif
\if :eligible
SELECT count(*) FILTER (WHERE id='__PROFILE__'::uuid)=1 AS profile_exists,
  count(*) FILTER (WHERE auth_user_id='__AUTH__'::uuid)=1 AS auth_unique,
  count(*) FILTER (WHERE id='__PROFILE__'::uuid AND auth_user_id='__AUTH__'::uuid)=1 AS profile_matches
FROM public.tb_users WHERE id='__PROFILE__'::uuid OR auth_user_id='__AUTH__'::uuid
\gset
\if :ERROR
\echo A345_SQL_ERROR :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK;
\echo A345_ROLLBACK_COMPLETE
\quit
\endif
SELECT 'A345_PROFILE ' || jsonb_build_object('exists', :'profile_exists'::boolean,
  'authUnique', :'auth_unique'::boolean, 'matchesCapture', :'profile_matches'::boolean)::text;
\if :ERROR
\echo A345_SQL_ERROR :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK;
\echo A345_ROLLBACK_COMPLETE
\quit
\endif
SELECT :'profile_exists'::boolean AND :'auth_unique'::boolean AND :'profile_matches'::boolean AS profile_ok \gset
\if :ERROR
\echo A345_SQL_ERROR :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK;
\echo A345_ROLLBACK_COMPLETE
\quit
\endif
\if :profile_ok
WITH h AS (
  SELECT count(*) FILTER (WHERE name COLLATE "C"='Personal')=1 AS unique_name,
    count(*) FILTER (WHERE name COLLATE "C"='Personal' AND id='__HOUSEHOLD__'::uuid)=1 AS matches
  FROM public.tb_households WHERE name COLLATE "C"='Personal' OR id='__HOUSEHOLD__'::uuid
), m AS (
  SELECT count(*) FILTER (WHERE role='OWNER' AND status='ACTIVE')=1 AS unique_owner,
    count(*) FILTER (WHERE user_id='__PROFILE__'::uuid)=1 AS unique_profile_membership,
    count(*) FILTER (WHERE id='__MEMBER__'::uuid AND user_id='__PROFILE__'::uuid
      AND role='OWNER' AND status='ACTIVE')=1 AS matches
  FROM public.tb_household_members WHERE household_id='__HOUSEHOLD__'::uuid
)
SELECT 'A345_PERSONAL ' || jsonb_build_object('uniqueName', h.unique_name, 'householdMatches', h.matches,
  'uniqueActiveOwner', m.unique_owner, 'uniqueProfileMembership', m.unique_profile_membership,
  'membershipMatches', m.matches)::text FROM h CROSS JOIN m;
\if :ERROR
\echo A345_SQL_ERROR :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK;
\echo A345_ROLLBACK_COMPLETE
\quit
\endif
\endif
\endif
\else
\echo A345_SCHEMA_UNEXPECTED
\endif
\endif
\else
\echo A345_READ_ONLY_REJECTED
\endif
\set ON_ERROR_STOP on
ROLLBACK;
\echo A345_ROLLBACK_COMPLETE
