-- Catalog metadata only. The caller sets a pg_catalog search path in a read-only snapshot.
WITH
schemas AS (
  SELECT * FROM pg_namespace
  WHERE nspname NOT LIKE 'pg\_%' AND nspname <> 'information_schema'
),
relations AS (
  SELECT c.*, format('%I.%I', n.nspname, c.relname) AS identity
  FROM pg_class c JOIN schemas n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S', 'c')
),
columns AS (
  SELECT a.*, c.identity, d.oid AS default_oid, d.adbin
  FROM pg_attribute a
  JOIN relations c ON c.oid = a.attrelid
  LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
  WHERE a.attnum > 0 AND NOT a.attisdropped
),
routines AS (
  SELECT p.*, n.nspname, p.oid::regprocedure::text AS identity
  FROM pg_proc p JOIN schemas n ON n.oid = p.pronamespace
  WHERE p.prokind <> 'a'
),
types AS (
  SELECT t.*, format_type(t.oid, NULL) AS identity
  FROM pg_type t JOIN schemas n ON n.oid = t.typnamespace
),
constraints AS (
  SELECT c.* FROM pg_constraint c
  WHERE c.connamespace IN (SELECT oid FROM schemas)
),
indexes AS (
  SELECT i.* FROM pg_index i JOIN relations r ON r.oid = i.indrelid
),
triggers AS (
  SELECT t.*, CASE WHEN t.tgisinternal AND c.oid IS NOT NULL THEN
    format('constraint trigger on %s for %s (%s, type %s)', r.identity,
      pg_describe_object('pg_constraint'::regclass, c.oid, 0), t.tgfoid::regprocedure, t.tgtype)
    ELSE pg_describe_object('pg_trigger'::regclass, t.oid, 0) END AS identity
  FROM pg_trigger t
  JOIN relations r ON r.oid = t.tgrelid
  LEFT JOIN pg_constraint c ON c.oid = t.tgconstraint
),
policies AS (
  SELECT p.* FROM pg_policy p JOIN relations r ON r.oid = p.polrelid
),
defaults AS (
  SELECT d.* FROM pg_default_acl d
  WHERE defaclnamespace = 0 OR defaclnamespace IN (SELECT oid FROM schemas)
),
publications AS (
  SELECT * FROM pg_publication WHERE pubname = 'supabase_realtime'
),
roots(classid, objid) AS (
  SELECT 'pg_namespace'::regclass, oid FROM schemas
  UNION ALL SELECT 'pg_class'::regclass, oid FROM relations
  UNION ALL SELECT 'pg_class'::regclass, indexrelid FROM indexes
  UNION ALL SELECT 'pg_attrdef'::regclass, default_oid FROM columns WHERE default_oid IS NOT NULL
  UNION ALL SELECT 'pg_proc'::regclass, oid FROM routines
  UNION ALL SELECT 'pg_type'::regclass, oid FROM types
  UNION ALL SELECT 'pg_constraint'::regclass, oid FROM constraints
  UNION ALL SELECT 'pg_trigger'::regclass, oid FROM triggers
  UNION ALL SELECT 'pg_policy'::regclass, oid FROM policies
  UNION ALL SELECT 'pg_rewrite'::regclass, oid FROM pg_rewrite WHERE ev_class IN (SELECT oid FROM relations)
  UNION ALL SELECT 'pg_default_acl'::regclass, oid FROM defaults
  UNION ALL SELECT 'pg_extension'::regclass, oid FROM pg_extension
  UNION ALL SELECT 'pg_publication'::regclass, oid FROM publications
  UNION ALL SELECT 'pg_publication_rel'::regclass, oid FROM pg_publication_rel
    WHERE prpubid IN (SELECT oid FROM publications)
),
acl_sources(kind, identity, column_position, acl) AS (
  SELECT 'schema', quote_ident(nspname), NULL::int, nspacl FROM schemas
  UNION ALL SELECT 'relation', identity, NULL, relacl FROM relations
  UNION ALL SELECT 'column', identity, attnum, attacl FROM columns
  UNION ALL SELECT 'routine', identity, NULL, proacl FROM routines
  UNION ALL SELECT 'type', identity, NULL, typacl FROM types
),
entries(collection, item) AS (
  SELECT 'schemas', jsonb_build_object('name', nspname, 'owner', nspowner::regrole::text)
  FROM schemas
  UNION ALL
  SELECT 'roles', jsonb_build_object(
    'name', rolname, 'superuser', rolsuper, 'inherit', rolinherit,
    'createRole', rolcreaterole, 'createDb', rolcreatedb, 'login', rolcanlogin,
    'replication', rolreplication, 'bypassRls', rolbypassrls)
  FROM pg_roles
  UNION ALL
  SELECT 'memberships', jsonb_build_object(
    'role', roleid::regrole::text, 'member', member::regrole::text,
    'grantor', grantor::regrole::text, 'admin', admin_option,
    'inherit', inherit_option, 'set', set_option)
  FROM pg_auth_members
  UNION ALL
  SELECT 'routines', jsonb_build_object(
    'schema', nspname, 'name', proname, 'identity', identity, 'kind', prokind,
    'identityArguments', pg_get_function_identity_arguments(p.oid),
    'inputTypes', ARRAY(SELECT format_type(a.type_oid, NULL)
      FROM unnest(p.proargtypes::oid[]) WITH ORDINALITY a(type_oid, ordinal) ORDER BY ordinal),
    'arguments', pg_get_function_arguments(p.oid), 'defaultCount', pronargdefaults,
    'argumentModes', proargmodes, 'returnType', pg_get_function_result(p.oid),
    'definition', pg_get_functiondef(p.oid), 'language', l.lanname, 'volatility', provolatile,
    'securityDefiner', prosecdef, 'configuration', proconfig, 'owner', proowner::regrole::text,
    'returnsSet', proretset, 'strict', proisstrict, 'leakproof', proleakproof,
    'parallel', proparallel, 'cost', procost, 'rows', prorows,
    'executeEffective', (SELECT jsonb_object_agg(role_name, has_function_privilege(role_name, p.oid, 'EXECUTE'))
      FROM unnest(ARRAY['public', 'anon', 'authenticated', 'service_role']) AS roles(role_name)))
  FROM routines p JOIN pg_language l ON l.oid = p.prolang
  UNION ALL
  SELECT 'relations', jsonb_build_object(
    'identity', identity, 'kind', relkind, 'owner', relowner::regrole::text,
    'rls', relrowsecurity, 'forceRls', relforcerowsecurity, 'persistence', relpersistence,
    'replicaIdentity', relreplident, 'options', reloptions,
    'viewDefinition', CASE WHEN relkind IN ('v', 'm') THEN pg_get_viewdef(oid) END,
    'partitionKey', CASE WHEN relkind = 'p' THEN pg_get_partkeydef(oid) END,
    'partitionBound', pg_get_expr(relpartbound, oid))
  FROM relations
  UNION ALL
  SELECT 'columns', jsonb_build_object(
    'relation', identity, 'position', attnum, 'name', attname,
    'type', format_type(atttypid, atttypmod), 'notNull', attnotnull,
    'default', pg_get_expr(adbin, attrelid), 'identityKind', attidentity,
    'generated', attgenerated, 'collation', NULLIF(attcollation, 0)::regcollation::text)
  FROM columns
  UNION ALL
  SELECT 'types', jsonb_build_object(
    'identity', identity, 'kind', typtype, 'category', typcategory, 'owner', typowner::regrole::text,
    'baseType', format_type(NULLIF(typbasetype, 0), typtypmod),
    'elementType', format_type(NULLIF(typelem, 0), NULL),
    'relation', NULLIF(typrelid, 0)::regclass::text, 'notNull', typnotnull,
    'default', typdefault, 'collation', NULLIF(typcollation, 0)::regcollation::text,
    'enumLabels', (SELECT jsonb_agg(enumlabel ORDER BY enumsortorder) FROM pg_enum WHERE enumtypid = t.oid))
  FROM types t
  UNION ALL
  SELECT 'constraints', jsonb_build_object(
    'name', conname, 'kind', contype, 'schema', connamespace::regnamespace::text,
    'relation', NULLIF(conrelid, 0)::regclass::text, 'domain', format_type(NULLIF(contypid, 0), NULL),
    'definition', pg_get_constraintdef(oid), 'validated', convalidated, 'deferrable', condeferrable,
    'initiallyDeferred', condeferred, 'local', conislocal, 'ancestors', coninhcount,
    'noInherit', connoinherit, 'referencedRelation', NULLIF(confrelid, 0)::regclass::text,
    'index', NULLIF(conindid, 0)::regclass::text)
  FROM constraints
  UNION ALL
  SELECT 'indexes', jsonb_build_object(
    'identity', indexrelid::regclass::text, 'relation', indrelid::regclass::text,
    'definition', pg_get_indexdef(indexrelid), 'unique', indisunique, 'primary', indisprimary,
    'valid', indisvalid, 'ready', indisready, 'live', indislive,
    'immediate', indimmediate, 'nullsNotDistinct', indnullsnotdistinct)
  FROM indexes
  UNION ALL
  SELECT 'sequences', jsonb_build_object(
    'identity', seqrelid::regclass::text, 'type', format_type(seqtypid, NULL),
    'start', seqstart::text, 'increment', seqincrement::text,
    'max', seqmax::text, 'min', seqmin::text, 'cache', seqcache::text, 'cycle', seqcycle,
    'ownedBy', (SELECT jsonb_agg(jsonb_build_object(
      'relation', d.refobjid::regclass::text, 'column', a.attname, 'dependencyKind', d.deptype)
      ORDER BY d.refobjid::regclass::text COLLATE "C", a.attname COLLATE "C", d.deptype)
      FROM pg_depend d JOIN pg_attribute a ON a.attrelid = d.refobjid AND a.attnum = d.refobjsubid
      WHERE d.classid = 'pg_class'::regclass AND d.objid = s.seqrelid
        AND d.refclassid = 'pg_class'::regclass AND d.deptype IN ('a', 'i')))
  FROM pg_sequence s JOIN relations r ON r.oid = s.seqrelid
  UNION ALL
  SELECT 'triggers', jsonb_build_object(
    'identity', identity, 'relation', tgrelid::regclass::text,
    'name', CASE WHEN NOT tgisinternal OR tgconstraint = 0 THEN tgname END,
    'function', tgfoid::regprocedure::text, 'type', tgtype, 'enabled', tgenabled,
    'internal', tgisinternal, 'definition',
    CASE WHEN tgisinternal AND tgconstraint <> 0 THEN
      regexp_replace(pg_get_triggerdef(oid), '^CREATE (CONSTRAINT )?TRIGGER [^ ]+',
        'CREATE \1TRIGGER <internal>')
    ELSE pg_get_triggerdef(oid) END)
  FROM triggers
  UNION ALL
  SELECT 'policies', jsonb_build_object(
    'relation', polrelid::regclass::text, 'name', polname, 'command', polcmd, 'permissive', polpermissive,
    'roles', ARRAY(SELECT role_name FROM (
      SELECT CASE WHEN role_oid = 0 THEN 'PUBLIC' ELSE role_oid::regrole::text END AS role_name
      FROM unnest(polroles) AS roles(role_oid)) resolved ORDER BY role_name COLLATE "C"),
    'using', pg_get_expr(polqual, polrelid), 'withCheck', pg_get_expr(polwithcheck, polrelid))
  FROM policies
  UNION ALL
  SELECT 'directAcl', jsonb_build_object(
    'kind', kind, 'identity', identity, 'columnPosition', column_position, 'isNull', acl IS NULL,
    'entries', (SELECT coalesce(jsonb_agg(grant_record ORDER BY grant_record::text COLLATE "C"), '[]'::jsonb)
      FROM (SELECT jsonb_build_object(
        'grantor', a.grantor::regrole::text,
        'grantee', CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END,
        'privilege', a.privilege_type, 'grantOption', a.is_grantable) AS grant_record
        FROM aclexplode(acl) a) grants))
  FROM acl_sources
  UNION ALL
  SELECT 'effectiveAcl', jsonb_build_object(
    'kind', 'schema', 'identity', quote_ident(nspname), 'role', role_name, 'privileges',
    ARRAY(SELECT privilege FROM unnest(ARRAY['CREATE', 'USAGE']) a(privilege)
      WHERE has_schema_privilege(role_name, n.oid, privilege) ORDER BY privilege COLLATE "C"))
  FROM schemas n CROSS JOIN unnest(ARRAY['public', 'anon', 'authenticated', 'service_role']) roles(role_name)
  UNION ALL
  SELECT 'effectiveAcl', jsonb_build_object(
    'kind', 'relation', 'identity', identity, 'role', role_name, 'privileges',
    CASE WHEN relkind = 'S' THEN ARRAY(
      SELECT privilege FROM unnest(ARRAY['SELECT', 'UPDATE', 'USAGE']) a(privilege)
      WHERE has_sequence_privilege(role_name, r.oid, privilege) ORDER BY privilege COLLATE "C")
    ELSE ARRAY(
      SELECT privilege FROM unnest(ARRAY[
        'SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN'
      ]) a(privilege)
      WHERE has_table_privilege(role_name, r.oid, privilege) ORDER BY privilege COLLATE "C") END)
  FROM relations r CROSS JOIN unnest(ARRAY['public', 'anon', 'authenticated', 'service_role']) roles(role_name)
  WHERE relkind <> 'c'
  UNION ALL
  SELECT 'effectiveAcl', jsonb_build_object(
    'kind', 'column', 'identity', a.identity, 'columnPosition', attnum, 'role', role_name, 'privileges',
    ARRAY(SELECT privilege FROM unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) p(privilege)
      WHERE has_column_privilege(role_name, attrelid, attnum, privilege) ORDER BY privilege COLLATE "C"))
  FROM columns a JOIN relations r ON r.oid = a.attrelid
  CROSS JOIN unnest(ARRAY['public', 'anon', 'authenticated', 'service_role']) roles(role_name)
  WHERE r.relkind NOT IN ('S', 'c')
  UNION ALL
  SELECT 'effectiveAcl', jsonb_build_object(
    'kind', 'type', 'identity', identity, 'role', role_name, 'privileges',
    CASE WHEN has_type_privilege(role_name, t.oid, 'USAGE') THEN ARRAY['USAGE'] ELSE ARRAY[]::text[] END)
  FROM types t CROSS JOIN unnest(ARRAY['public', 'anon', 'authenticated', 'service_role']) roles(role_name)
  UNION ALL
  SELECT 'defaultPrivileges', jsonb_build_object(
    'creator', defaclrole::regrole::text, 'schema', NULLIF(defaclnamespace, 0)::regnamespace::text,
    'kind', defaclobjtype, 'acl', ARRAY(SELECT entry::text FROM unnest(defaclacl) AS acl(entry)
      ORDER BY entry::text COLLATE "C"))
  FROM defaults
  UNION ALL
  SELECT 'dependencies', jsonb_build_object(
    'from', coalesce(source_trigger.identity, pg_describe_object(classid, objid, objsubid)),
    'to', coalesce(target_trigger.identity, pg_describe_object(refclassid, refobjid, refobjsubid)),
    'fromCatalog', classid::regclass::text, 'toCatalog', refclassid::regclass::text, 'kind', deptype)
  FROM pg_depend d
  LEFT JOIN triggers source_trigger ON d.classid = 'pg_trigger'::regclass AND d.objid = source_trigger.oid
  LEFT JOIN triggers target_trigger ON d.refclassid = 'pg_trigger'::regclass AND d.refobjid = target_trigger.oid
  WHERE EXISTS (SELECT 1 FROM roots r
    WHERE (r.classid, r.objid) IN ((d.classid, d.objid), (d.refclassid, d.refobjid)))
  UNION ALL
  SELECT 'sharedDependencies', jsonb_build_object(
    'from', pg_describe_object(classid, objid, objsubid),
    'to', pg_describe_object(refclassid, refobjid, 0),
    'fromCatalog', classid::regclass::text, 'toCatalog', refclassid::regclass::text, 'kind', deptype)
  FROM pg_shdepend d
  WHERE d.dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
    AND EXISTS (SELECT 1 FROM roots r WHERE (r.classid, r.objid) = (d.classid, d.objid))
  UNION ALL
  SELECT 'extensions', jsonb_build_object(
    'name', extname, 'schema', extnamespace::regnamespace::text, 'owner', extowner::regrole::text,
    'version', extversion)
  FROM pg_extension
  UNION ALL
  SELECT 'publications', jsonb_build_object(
    'name', pubname, 'owner', pubowner::regrole::text, 'allTables', puballtables,
    'insert', pubinsert, 'update', pubupdate, 'delete', pubdelete,
    'truncate', pubtruncate, 'viaRoot', pubviaroot)
  FROM publications
  UNION ALL
  SELECT 'publicationTables', jsonb_build_object(
    'publication', pubname, 'schema', schemaname, 'table', tablename,
    'columns', attnames, 'rowFilter', rowfilter)
  FROM pg_publication_tables WHERE pubname IN (SELECT pubname FROM publications)
),
collections(name) AS (
  VALUES ('schemas'), ('roles'), ('memberships'), ('routines'), ('relations'), ('columns'),
    ('types'), ('constraints'), ('indexes'), ('sequences'), ('triggers'), ('policies'),
    ('directAcl'), ('effectiveAcl'), ('defaultPrivileges'), ('dependencies'), ('sharedDependencies'),
    ('extensions'), ('publications'), ('publicationTables')
)
SELECT jsonb_build_object(
  'database', current_database(), 'serverVersion', current_setting('server_version'),
  'sessionUser', session_user, 'currentUser', current_user,
  'authUsersAtCapture', to_regclass('auth.users') IS NOT NULL,
  'authUserForeignKey', EXISTS (
    SELECT 1 FROM constraints
    WHERE conrelid = to_regclass('public.tb_users') AND confrelid = to_regclass('auth.users')
      AND contype = 'f')
) || (SELECT jsonb_object_agg(name, items)
      FROM (SELECT c.name, coalesce(jsonb_agg(item ORDER BY item::text COLLATE "C")
          FILTER (WHERE item IS NOT NULL), '[]'::jsonb) AS items
        FROM collections c LEFT JOIN entries e ON e.collection = c.name GROUP BY c.name) aggregated) AS catalog;
