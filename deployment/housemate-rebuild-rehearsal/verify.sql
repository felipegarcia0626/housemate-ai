BEGIN;
INSERT INTO public.tb_households(id,name,created_at) SELECT * FROM a320_fixture.personal;
INSERT INTO public.tb_users(id,display_name,external_identifier,created_at,auth_user_id) SELECT * FROM a320_fixture.profile;
INSERT INTO public.tb_household_members(id,household_id,user_id,display_name,created_at,role,status) SELECT * FROM a320_fixture.member;
DO $$
DECLARE candidate text;
BEGIN
  IF EXISTS (TABLE a320_fixture.protected_state EXCEPT TABLE a320_fixture.original_protected_state)
    OR (SELECT count(*) FROM public.tb_categories)<>134
    OR EXISTS (SELECT FROM public.tb_expenses)
    OR EXISTS (SELECT FROM public.tb_incomes)
    OR EXISTS (SELECT FROM public.tb_receipts)
    OR EXISTS (SELECT FROM public.tb_notifications)
    OR (SELECT count(*) FROM public.tb_households WHERE name='Personal')<>1
    OR EXISTS (TABLE a320_fixture.personal EXCEPT SELECT id,name,created_at FROM public.tb_households)
    OR EXISTS (TABLE a320_fixture.profile EXCEPT SELECT id,display_name,external_identifier,created_at,auth_user_id FROM public.tb_users)
    OR EXISTS (TABLE a320_fixture.member EXCEPT SELECT id,household_id,user_id,display_name,created_at,role,status FROM public.tb_household_members)
    OR (SELECT count(*) FROM public.tb_household_members)<>1
    OR (SELECT count(*) FROM pg_publication_rel r JOIN pg_publication p ON p.oid=r.prpubid
         WHERE p.pubname='supabase_realtime' AND prrelid='public.tb_notifications'::regclass
           AND prattrs IS NULL AND prqual IS NULL)<>1
    OR has_table_privilege('anon','public.tb_notifications','TRUNCATE')
    OR has_table_privilege('authenticated','public.tb_notifications','TRUNCATE')
    OR NOT has_column_privilege('authenticated','public.tb_notifications','read_at','UPDATE')
  THEN RAISE EXCEPTION 'Integrated rebuild invariant failed'; END IF;
  FOREACH candidate IN ARRAY ARRAY[
   'tb_whatsapp_links','tb_whatsapp_link_challenges','tb_whatsapp_link_events','tb_whatsapp_link_attempt_buckets',
   'tb_whatsapp_event_receipts','tb_whatsapp_admission_gate','tb_whatsapp_event_forensic_evidence',
   'tb_whatsapp_event_forensic_proposal_refs','tb_whatsapp_legacy_identity_retirements']
  LOOP
    IF to_regclass('public.'||candidate) IS NULL THEN RAISE EXCEPTION 'Candidate missing: %', candidate; END IF;
  END LOOP;
END$$;
COMMIT;
