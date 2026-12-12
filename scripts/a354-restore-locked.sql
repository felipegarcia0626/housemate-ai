INSERT INTO public.tb_households(id,name,created_at) SELECT * FROM a354_household;
INSERT INTO public.tb_users(id,display_name,external_identifier,created_at,auth_user_id) SELECT * FROM a354_profiles;
INSERT INTO public.tb_household_members(id,household_id,user_id,display_name,created_at,role,status) SELECT * FROM a354_members;

DO $verify$
BEGIN
    IF (SELECT count(*) FROM public.tb_categories) <> 134
       OR EXISTS (SELECT FROM public.tb_expenses)
       OR EXISTS (SELECT FROM public.tb_incomes)
       OR EXISTS (SELECT FROM public.tb_receipts)
       OR EXISTS (SELECT FROM public.tb_notifications)
    THEN RAISE EXCEPTION 'A354 rebuild invariant failed' USING ERRCODE='P3543'; END IF;
    IF EXISTS (TABLE a354_household EXCEPT ALL SELECT id,name,created_at FROM public.tb_households)
       OR EXISTS (TABLE a354_profiles EXCEPT ALL SELECT id,display_name,external_identifier,created_at,auth_user_id FROM public.tb_users)
       OR EXISTS (TABLE a354_members EXCEPT ALL SELECT id,household_id,user_id,display_name,created_at,role,status FROM public.tb_household_members)
       OR (SELECT count(*) FROM public.tb_households) <> (SELECT count(*) FROM a354_household)
       OR (SELECT count(*) FROM public.tb_users) <> (SELECT count(*) FROM a354_profiles)
       OR (SELECT count(*) FROM public.tb_household_members) <> (SELECT count(*) FROM a354_members)
       OR EXISTS (SELECT FROM a354_profiles p LEFT JOIN auth.users a ON a.id=p.auth_user_id
                  WHERE a.id IS NULL OR a.deleted_at IS NOT NULL OR a.banned_until > now()
                     OR a.email_confirmed_at IS NULL OR coalesce(btrim(a.email),'')='')
       OR NOT EXISTS (SELECT FROM pg_publication_rel r JOIN pg_publication p ON p.oid=r.prpubid
                      WHERE p.pubname='supabase_realtime' AND r.prrelid='public.tb_notifications'::regclass
                        AND r.prattrs IS NULL AND r.prqual IS NULL)
       OR (SELECT count(*) FROM pg_publication_rel WHERE prrelid='public.tb_notifications'::regclass) <> 1
       OR EXISTS (TABLE a354_publications EXCEPT ALL SELECT oid,pubname,pubowner,puballtables,pubinsert,pubupdate,pubdelete,pubtruncate,pubviaroot FROM pg_publication)
       OR (SELECT count(*) FROM pg_publication) <> (SELECT count(*) FROM a354_publications)
       OR EXISTS (TABLE a354_publication_members EXCEPT ALL SELECT prpubid,prrelid,prattrs,prqual::text FROM pg_publication_rel)
       OR (SELECT count(*) FROM pg_publication_rel) <> (1 + (SELECT count(*) FROM a354_publication_members))
       OR EXISTS (TABLE a354_publication_namespaces EXCEPT ALL SELECT pnpubid,pnnspid FROM pg_publication_namespace)
       OR (SELECT count(*) FROM pg_publication_namespace) <> (SELECT count(*) FROM a354_publication_namespaces)
       OR EXISTS (TABLE a354_defaults EXCEPT ALL TABLE pg_default_acl)
       OR EXISTS (TABLE pg_default_acl EXCEPT ALL TABLE a354_defaults)
       OR has_table_privilege('anon','public.tb_notifications','TRUNCATE')
       OR has_table_privilege('authenticated','public.tb_notifications','TRUNCATE')
       OR NOT has_column_privilege('authenticated','public.tb_notifications','read_at','UPDATE')
       OR EXISTS (SELECT FROM pg_attribute a
                  WHERE a.attrelid='public.tb_notifications'::regclass AND a.attnum>0
                    AND NOT a.attisdropped AND a.attname<>'read_at'
                    AND has_column_privilege('authenticated',a.attrelid,a.attnum,'UPDATE'))
    THEN RAISE EXCEPTION 'A354 restoration or protection invariant failed' USING ERRCODE='P3543'; END IF;
END
$verify$;
