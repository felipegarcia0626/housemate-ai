ALTER TABLE auth.users ADD COLUMN email_confirmed_at timestamptz;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT TRUNCATE ON TABLES TO anon, authenticated;

CREATE VIEW a320_fixture.public_roots AS
SELECT 'table'::text AS kind, c.oid, format('%I.%I', n.nspname,c.relname) AS identity
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relkind='r'
UNION ALL
SELECT 'function',p.oid,format('%I.%I(%s)',n.nspname,p.proname,pg_get_function_identity_arguments(p.oid))
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.prokind='f'
UNION ALL
SELECT 'type',t.oid,format('%I.%I',n.nspname,t.typname)
FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace
WHERE n.nspname='public' AND t.typtype='e';

CREATE TABLE a320_fixture.protected_roots AS TABLE a320_fixture.public_roots;
CREATE VIEW a320_fixture.protected_state AS SELECT
  (SELECT jsonb_agg(to_jsonb(u) ORDER BY id) FROM auth.users u) AS auth_rows,
  (SELECT jsonb_agg(to_jsonb(s) ORDER BY id) FROM storage.objects s) AS storage_rows,
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.a320_unrelated t) AS unrelated_rows,
  (SELECT jsonb_agg(to_jsonb(p) ORDER BY oid) FROM pg_publication p) AS publications,
  (SELECT jsonb_agg(to_jsonb(r) ORDER BY r.oid) FROM pg_publication_rel r
   WHERE r.prrelid='public.a320_unrelated'::regclass) AS other_members,
  (SELECT jsonb_agg(to_jsonb(d) ORDER BY oid) FROM pg_default_acl d) AS defaults,
  'auth.users'::regclass::oid AS auth_oid,
  'storage.objects'::regclass::oid AS storage_oid,
  'public.a320_unrelated'::regclass::oid AS unrelated_oid;
CREATE TABLE a320_fixture.original_protected_state AS TABLE a320_fixture.protected_state;
