-- Reconcile only the two schema contracts from 0050 and the schema portion of
-- 0056. Accept either the pre-contract state or the complete exact 0056 state.
BEGIN;

DO $relations$
BEGIN
  IF pg_catalog.to_regclass('public.tb_users') IS NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = '55000',
      MESSAGE = 'A1.1 0063: required table public.tb_users is missing';
  END IF;

  IF pg_catalog.to_regclass('public.tb_pending_proposals') IS NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = '55000',
      MESSAGE = 'A1.1 0063: required table public.tb_pending_proposals is missing';
  END IF;
END;
$relations$;

LOCK TABLE public.tb_users, public.tb_pending_proposals
  IN ACCESS EXCLUSIVE MODE;

DO $reconcile$
DECLARE
  v_users oid := 'public.tb_users'::regclass::oid;
  v_proposals oid := 'public.tb_pending_proposals'::regclass::oid;
  v_external_attnum smallint;
  v_external_type oid;
  v_external_collation oid;
  v_external_not_null boolean;
  v_external_identity text;
  v_external_generated text;
  v_external_has_default boolean;
  v_unique_named_count integer;
  v_unique_exact_count integer;
  v_version_attnum smallint;
  v_version_count integer;
  v_version_constraint_count integer;
  v_version_function_count integer;
  v_version_trigger_count integer;
  v_version_components integer;
  v_function_oid oid;
  v_function_owner oid;
  v_function_acl_count integer;
  v_function_owner_execute_count integer;
  v_grantee_name text;
  v_function_is_exact boolean;
  v_trigger_type integer;
  v_trigger_enabled text;
  v_trigger_function oid;
  v_trigger_constraint oid;
  v_trigger_argument_count integer;
  v_trigger_arguments bytea;
  v_trigger_when oid;
  v_trigger_update_columns text;
  v_trigger_is_internal boolean;
  v_version_type oid;
  v_version_not_null boolean;
  v_version_identity text;
  v_version_generated text;
  v_version_default text;
  v_version_default_normalized text;
  v_version_comment text;
  v_version_constraint_exact_count integer;
  v_version_function_name_count integer;
  v_version_trigger_exact_count integer;
BEGIN
  IF pg_catalog.to_regrole('postgres') IS NULL
     OR pg_catalog.to_regrole('anon') IS NULL
     OR pg_catalog.to_regrole('authenticated') IS NULL
     OR pg_catalog.to_regrole('service_role') IS NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = '55000',
      MESSAGE = 'A1.1 0063: required PostgreSQL roles are missing';
  END IF;

  SELECT
    a.attnum,
    a.atttypid,
    a.attcollation,
    a.attnotnull,
    a.attidentity::text,
    a.attgenerated::text,
    EXISTS (
      SELECT 1
        FROM pg_catalog.pg_attrdef AS d
       WHERE d.adrelid = a.attrelid
         AND d.adnum = a.attnum
    )
    INTO
      v_external_attnum,
      v_external_type,
      v_external_collation,
      v_external_not_null,
      v_external_identity,
      v_external_generated,
      v_external_has_default
    FROM pg_catalog.pg_attribute AS a
   WHERE a.attrelid = v_users
     AND a.attname = 'external_identifier'
     AND NOT a.attisdropped;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = '55000',
      MESSAGE = 'A1.1 0063: public.tb_users.external_identifier is missing';
  END IF;

  IF v_external_type <> 'pg_catalog.text'::regtype::oid
     OR v_external_identity <> ''
     OR v_external_generated <> ''
     OR v_external_has_default THEN
    RAISE EXCEPTION USING
      ERRCODE = '55000',
      MESSAGE = 'A1.1 0063: public.tb_users.external_identifier has an unexpected definition';
  END IF;

  SELECT
    count(*)::integer,
    count(*) FILTER (
      WHERE c.contype = 'u'
        AND c.conkey = ARRAY[v_external_attnum]::smallint[]
        AND c.convalidated
        AND c.conislocal
        AND c.coninhcount = 0
        AND NOT c.condeferrable
        AND NOT c.condeferred
        AND c.connoinherit
        AND i.indrelid = c.conrelid
        AND i.indisunique
        AND i.indisvalid
        AND i.indisready
        AND i.indislive
        AND i.indnkeyatts = 1
        AND i.indnatts = 1
        AND i.indimmediate
        AND NOT i.indisprimary
        AND i.indkey[0] = v_external_attnum
        AND i.indcollation[0] = v_external_collation
        AND i.indclass[0] = (
          SELECT op.oid
            FROM pg_catalog.pg_opclass AS op
            JOIN pg_catalog.pg_namespace AS opn ON opn.oid = op.opcnamespace
           WHERE opn.nspname = 'pg_catalog'
             AND op.opcname = 'text_ops'
             AND op.opcintype = v_external_type
             AND op.opcdefault
             AND op.opcmethod = am.oid
        )
        AND i.indoption[0] = 0
        AND NOT i.indnullsnotdistinct
        AND i.indpred IS NULL
        AND i.indexprs IS NULL
        AND index_relation.relkind = 'i'
        AND index_relation.relnamespace = c.connamespace
        AND index_relation.relname = c.conname
        AND am.amname = 'btree'
    )::integer
    INTO v_unique_named_count, v_unique_exact_count
    FROM pg_catalog.pg_constraint AS c
    LEFT JOIN pg_catalog.pg_index AS i ON i.indexrelid = c.conindid
    LEFT JOIN pg_catalog.pg_class AS index_relation ON index_relation.oid = i.indexrelid
    LEFT JOIN pg_catalog.pg_am AS am ON am.oid = index_relation.relam
   WHERE c.conrelid = v_users
     AND c.conname = 'uq_tb_users_external_identifier';

  IF v_unique_named_count <> 1 OR v_unique_exact_count <> 1 THEN
    RAISE EXCEPTION USING
      ERRCODE = '55000',
      MESSAGE = 'A1.1 0063: uq_tb_users_external_identifier is missing or divergent';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM pg_catalog.pg_constraint AS c
     WHERE c.conrelid = v_users
       AND c.contype = 'c'
       AND v_external_attnum = ANY (c.conkey)
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '55000',
      MESSAGE = 'A1.1 0063: an unexpected CHECK constraint references external_identifier';
  END IF;

  SELECT count(*)::integer
    INTO v_version_count
    FROM pg_catalog.pg_attribute AS a
   WHERE a.attrelid = v_proposals
     AND a.attname = 'version'
     AND NOT a.attisdropped;

  SELECT count(*)::integer
    INTO v_version_constraint_count
    FROM pg_catalog.pg_constraint AS c
   WHERE c.conrelid = v_proposals
     AND c.conname = 'ck_tb_pending_proposals_version_positive';

  SELECT count(*)::integer
    INTO v_version_function_name_count
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
     AND p.proname = 'fn_set_pending_proposal_version';

  SELECT count(*)::integer
    INTO v_version_trigger_count
    FROM pg_catalog.pg_trigger AS t
   WHERE t.tgrelid = v_proposals
     AND t.tgname = 'trg_tb_pending_proposals_set_monotonic_version';

  v_version_components :=
      CASE WHEN v_version_count > 0 THEN 1 ELSE 0 END
    + CASE WHEN v_version_constraint_count > 0 THEN 1 ELSE 0 END
    + CASE WHEN v_version_function_name_count > 0 THEN 1 ELSE 0 END
    + CASE WHEN v_version_trigger_count > 0 THEN 1 ELSE 0 END;

  IF v_version_function_name_count > 1 THEN
    RAISE EXCEPTION USING
      ERRCODE = '55000',
      MESSAGE = 'A1.1 0063: multiple fn_set_pending_proposal_version overloads exist';
  END IF;

  IF v_version_components NOT IN (0, 4) THEN
    RAISE EXCEPTION USING
      ERRCODE = '55000',
      MESSAGE = 'A1.1 0063: partial 0056 version contract; refusing automatic repair';
  END IF;

  IF v_version_components = 4 THEN
    IF v_version_count <> 1
       OR v_version_constraint_count <> 1
       OR v_version_function_name_count <> 1
       OR v_version_trigger_count <> 1 THEN
      RAISE EXCEPTION USING
        ERRCODE = '55000',
        MESSAGE = 'A1.1 0063: duplicate 0056 version objects exist';
    END IF;

    SELECT
      a.attnum,
      a.atttypid,
      a.attnotnull,
      a.attidentity::text,
      a.attgenerated::text,
      pg_catalog.pg_get_expr(d.adbin, d.adrelid),
      pg_catalog.col_description(a.attrelid, a.attnum)
      INTO
        v_version_attnum,
        v_version_type,
        v_version_not_null,
        v_version_identity,
        v_version_generated,
        v_version_default,
        v_version_comment
      FROM pg_catalog.pg_attribute AS a
      LEFT JOIN pg_catalog.pg_attrdef AS d
        ON d.adrelid = a.attrelid
       AND d.adnum = a.attnum
     WHERE a.attrelid = v_proposals
       AND a.attname = 'version'
       AND NOT a.attisdropped;

    v_version_default_normalized := lower(
      regexp_replace(v_version_default, '[[:space:]()]', '', 'g')
    );

    IF v_version_type <> 'pg_catalog.int8'::regtype::oid
       OR NOT v_version_not_null
       OR v_version_identity <> ''
       OR v_version_generated <> ''
       OR v_version_default IS NULL
       OR v_version_default_normalized NOT IN (
         '1',
         '1::bigint',
         '1::int8',
         '1::pg_catalog.int8',
         '''1''::bigint',
         '''1''::int8',
         '''1''::pg_catalog.int8'
       )
       OR v_version_comment IS DISTINCT FROM
         'Monotonic compare-and-swap token; initialized by trigger and incremented on every row update.' THEN
      RAISE EXCEPTION USING
        ERRCODE = '55000',
        MESSAGE = 'A1.1 0063: tb_pending_proposals.version is missing or divergent';
    END IF;

    SELECT count(*)::integer
      INTO v_version_constraint_exact_count
      FROM pg_catalog.pg_constraint AS c
     WHERE c.conrelid = v_proposals
       AND c.conname = 'ck_tb_pending_proposals_version_positive'
       AND c.contype = 'c'
       AND c.conkey = ARRAY[v_version_attnum]::smallint[]
       AND c.convalidated
       AND c.conislocal
       AND c.coninhcount = 0
       AND NOT c.condeferrable
       AND NOT c.condeferred
       AND NOT c.connoinherit
       AND regexp_replace(
             lower(pg_catalog.pg_get_constraintdef(c.oid, true)),
             '[[:space:]()]',
             '',
             'g'
           ) = 'checkversion>0';

    IF v_version_constraint_exact_count <> 1 THEN
      RAISE EXCEPTION USING
        ERRCODE = '55000',
        MESSAGE = 'A1.1 0063: ck_tb_pending_proposals_version_positive is divergent';
    END IF;

    v_function_oid := pg_catalog.to_regprocedure(
      'public.fn_set_pending_proposal_version()'
    )::oid;

    IF v_function_oid IS NULL THEN
      RAISE EXCEPTION USING
        ERRCODE = '55000',
        MESSAGE = 'A1.1 0063: fn_set_pending_proposal_version() has an unexpected signature';
    END IF;

    SELECT
      p.proowner,
      p.prorettype = 'pg_catalog.trigger'::regtype::oid
        AND p.pronargs = 0
        AND p.provariadic = 0
        AND p.pronargdefaults = 0
        AND p.prokind = 'f'
        AND NOT p.proretset
        AND NOT p.proisstrict
        AND p.provolatile = 'v'
        AND p.proparallel = 'u'
        AND NOT p.proleakproof
        AND NOT p.prosecdef
        AND p.proconfig = ARRAY['search_path=pg_catalog']::text[]
        AND l.lanname = 'plpgsql'
        AND regexp_replace(btrim(p.prosrc), '[[:space:]]+', ' ', 'g') =
          pg_catalog.concat(
            'BEGIN IF TG_OP = ''INSERT'' THEN ',
            'NEW.version := 1; ELSE NEW.version := OLD.version + 1; ',
            'END IF; RETURN NEW; END;'
          )
      INTO v_function_owner, v_function_is_exact
      FROM pg_catalog.pg_proc AS p
      JOIN pg_catalog.pg_language AS l ON l.oid = p.prolang
     WHERE p.oid = v_function_oid;

    IF v_function_owner IS DISTINCT FROM 'postgres'::regrole::oid
       OR v_function_is_exact IS DISTINCT FROM true THEN
      RAISE EXCEPTION USING
        ERRCODE = '55000',
        MESSAGE = 'A1.1 0063: fn_set_pending_proposal_version() has an unexpected definition or owner';
    END IF;

    SELECT
      count(*)::integer,
      count(*) FILTER (
        WHERE acl.grantee = p.proowner
          AND acl.privilege_type = 'EXECUTE'
          AND NOT acl.is_grantable
      )::integer
      INTO v_function_acl_count, v_function_owner_execute_count
      FROM pg_catalog.pg_proc AS p
      CROSS JOIN LATERAL pg_catalog.aclexplode(
        COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))
      ) AS acl
     WHERE p.oid = v_function_oid;

    IF v_function_acl_count <> 1
       OR v_function_owner_execute_count <> 1
       OR pg_catalog.has_function_privilege('anon', v_function_oid, 'EXECUTE')
       OR pg_catalog.has_function_privilege('authenticated', v_function_oid, 'EXECUTE')
       OR pg_catalog.has_function_privilege('service_role', v_function_oid, 'EXECUTE') THEN
      RAISE EXCEPTION USING
        ERRCODE = '55000',
        MESSAGE = 'A1.1 0063: fn_set_pending_proposal_version() ACL is not owner-only';
    END IF;

    SELECT
      t.tgtype::integer,
      t.tgenabled::text,
      t.tgfoid,
      t.tgconstraint,
      t.tgnargs,
      t.tgargs,
      t.tgqual,
      t.tgattr::text,
      t.tgisinternal
      INTO
        v_trigger_type,
        v_trigger_enabled,
        v_trigger_function,
        v_trigger_constraint,
        v_trigger_argument_count,
        v_trigger_arguments,
        v_trigger_when,
        v_trigger_update_columns,
        v_trigger_is_internal
      FROM pg_catalog.pg_trigger AS t
     WHERE t.tgrelid = v_proposals
       AND t.tgname = 'trg_tb_pending_proposals_set_monotonic_version';

    SELECT count(*)::integer
      INTO v_version_trigger_exact_count
      FROM pg_catalog.pg_trigger AS t
     WHERE t.tgrelid = v_proposals
       AND t.tgname = 'trg_tb_pending_proposals_set_monotonic_version'
       AND NOT t.tgisinternal
       AND t.tgtype::integer = 23
       AND t.tgenabled = 'O'
       AND t.tgfoid = v_function_oid
       AND t.tgconstraint = 0
       AND t.tgnargs = 0
       AND t.tgargs = ''::bytea
       AND t.tgqual IS NULL
       AND t.tgattr::text = '';

    IF v_trigger_type IS NULL
       OR v_trigger_enabled <> 'O'
       OR v_trigger_function <> v_function_oid
       OR v_trigger_constraint <> 0
       OR v_trigger_argument_count <> 0
       OR v_trigger_arguments <> ''::bytea
       OR v_trigger_when IS NOT NULL
       OR v_trigger_update_columns <> ''
       OR v_trigger_is_internal
       OR v_version_trigger_exact_count <> 1 THEN
      RAISE EXCEPTION USING
        ERRCODE = '55000',
        MESSAGE = 'A1.1 0063: trg_tb_pending_proposals_set_monotonic_version is divergent';
    END IF;
  ELSE
    EXECUTE 'ALTER TABLE public.tb_pending_proposals ADD COLUMN version bigint NOT NULL DEFAULT 1';

    EXECUTE $constraint$
      ALTER TABLE public.tb_pending_proposals
        ADD CONSTRAINT ck_tb_pending_proposals_version_positive
        CHECK (version > 0)
    $constraint$;

    EXECUTE $comment$
      COMMENT ON COLUMN public.tb_pending_proposals.version IS
        'Monotonic compare-and-swap token; initialized by trigger and incremented on every row update.'
    $comment$;

    EXECUTE $function$
      CREATE FUNCTION public.fn_set_pending_proposal_version()
      RETURNS trigger
      LANGUAGE plpgsql
      SECURITY INVOKER
      SET search_path = pg_catalog
      AS $body$
      BEGIN
        IF TG_OP = 'INSERT' THEN
          NEW.version := 1;
        ELSE
          NEW.version := OLD.version + 1;
        END IF;
        RETURN NEW;
      END;
      $body$
    $function$;

    EXECUTE
      'ALTER FUNCTION public.fn_set_pending_proposal_version() OWNER TO postgres';

    EXECUTE $revoke$
      REVOKE ALL ON FUNCTION public.fn_set_pending_proposal_version()
        FROM PUBLIC, anon, authenticated, service_role
    $revoke$;

    FOR v_grantee_name IN
      SELECT DISTINCT role_record.rolname
        FROM pg_catalog.pg_proc AS p
        CROSS JOIN LATERAL pg_catalog.aclexplode(
          COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))
        ) AS acl
        JOIN pg_catalog.pg_roles AS role_record ON role_record.oid = acl.grantee
       WHERE p.oid = pg_catalog.to_regprocedure(
         'public.fn_set_pending_proposal_version()'
       )::oid
         AND acl.grantee <> p.proowner
    LOOP
      EXECUTE pg_catalog.format(
        'REVOKE ALL ON FUNCTION public.fn_set_pending_proposal_version() FROM %I',
        v_grantee_name
      );
    END LOOP;

    v_function_oid := pg_catalog.to_regprocedure(
      'public.fn_set_pending_proposal_version()'
    )::oid;

    SELECT
      count(*)::integer,
      count(*) FILTER (
        WHERE acl.grantee = p.proowner
          AND acl.privilege_type = 'EXECUTE'
          AND NOT acl.is_grantable
      )::integer
      INTO v_function_acl_count, v_function_owner_execute_count
      FROM pg_catalog.pg_proc AS p
      CROSS JOIN LATERAL pg_catalog.aclexplode(
        COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))
      ) AS acl
     WHERE p.oid = v_function_oid;

    IF v_function_acl_count <> 1
       OR v_function_owner_execute_count <> 1
       OR pg_catalog.has_function_privilege('anon', v_function_oid, 'EXECUTE')
       OR pg_catalog.has_function_privilege('authenticated', v_function_oid, 'EXECUTE')
       OR pg_catalog.has_function_privilege('service_role', v_function_oid, 'EXECUTE') THEN
      RAISE EXCEPTION USING
        ERRCODE = '55000',
        MESSAGE = 'A1.1 0063: created fn_set_pending_proposal_version() ACL is not owner-only';
    END IF;

    EXECUTE $trigger$
      CREATE TRIGGER trg_tb_pending_proposals_set_monotonic_version
      BEFORE INSERT OR UPDATE ON public.tb_pending_proposals
      FOR EACH ROW
      EXECUTE FUNCTION public.fn_set_pending_proposal_version()
    $trigger$;
  END IF;

  IF v_external_not_null THEN
    EXECUTE 'ALTER TABLE public.tb_users ALTER COLUMN external_identifier DROP NOT NULL';
  END IF;
END;
$reconcile$;

COMMIT;
