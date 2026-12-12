SELECT jsonb_build_object(
  'expectedLedgerPresent', to_regclass('supabase_migrations.schema_migrations') IS NOT NULL,
  'ledgerCandidates', (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'schema', n.nspname, 'name', c.relname, 'owner', c.relowner::regrole::text,
      'kind', c.relkind, 'columns', (SELECT jsonb_agg(jsonb_build_object(
        'name', a.attname, 'type', format_type(a.atttypid,a.atttypmod),
        'notNull', a.attnotnull) ORDER BY a.attnum)
        FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped)
    ) ORDER BY n.nspname,c.relname), '[]'::jsonb)
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE c.relkind IN ('r','p','v','m','f')
      AND n.nspname !~ '^pg_' AND n.nspname NOT IN ('information_schema','portfolio')
      AND (n.nspname='supabase_migrations' OR c.relname ~* '(migrat|schema_history|schema_version)')
  ),
  'explicitPublicationTables', (
    SELECT coalesce(jsonb_agg(jsonb_build_object('publication', p.pubname,
      'table', m.prrelid::regclass::text)), '[]'::jsonb)
    FROM pg_publication_rel m JOIN pg_publication p ON p.oid=m.prpubid
  ),
  'publicationSchemas', (
    SELECT coalesce(jsonb_agg(jsonb_build_object('publication', p.pubname,
      'schema', m.pnnspid::regnamespace::text)), '[]'::jsonb)
    FROM pg_publication_namespace m JOIN pg_publication p ON p.oid=m.pnpubid
  ),
  'subscriptions', (
    SELECT coalesce(jsonb_agg(jsonb_build_object('name', s.subname,
      'owner', s.subowner::regrole::text, 'enabled', s.subenabled, 'publications', s.subpublications,
      'relations', (SELECT coalesce(jsonb_agg(jsonb_build_object('table', r.srrelid::regclass::text,
        'state', r.srsubstate)), '[]'::jsonb) FROM pg_subscription_rel r WHERE r.srsubid=s.oid))),
      '[]'::jsonb)
    FROM pg_subscription s WHERE s.subdbid=(SELECT oid FROM pg_database WHERE datname=current_database())
  ),
  'notificationsUpdatePolicy', (
    SELECT jsonb_build_object('command', p.polcmd, 'helperDependency', EXISTS (
      SELECT FROM pg_depend d WHERE d.classid='pg_policy'::regclass AND d.objid=p.oid
        AND d.refclassid='pg_proc'::regclass
        AND d.refobjid=to_regprocedure('public.fn_notifications_current_user_id()')
    ))
    FROM pg_policy p WHERE p.polrelid=to_regclass('public.tb_notifications')
      AND p.polname='tb_notifications_update_read_at_own'
  )
);
