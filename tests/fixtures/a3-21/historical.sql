DO $$
BEGIN
  IF (SELECT count(*) FROM public.tb_households) <> 6 OR
     (SELECT count(*) FROM public.tb_household_members) <> 12 OR
     (SELECT count(*) FROM public.tb_household_members WHERE role='MEMBER' AND status='ACTIVE') <> 6
  THEN RAISE EXCEPTION 'Unexpected historical household or active member counts'; END IF;
  IF EXISTS (
       SELECT FROM (VALUES
         ('00000000-0000-4000-8000-000000000021'::uuid),
         ('180d3596-f601-4844-9683-e46b0c21da28'),
         ('9f70aaf7-2140-49d4-8bb9-acb3ddde4422'),
         ('11c9d7e3-b9ef-4b29-b484-7fbb664b8634'),
         ('56fe1eba-505f-4ca4-8f43-a7c74ff5eb21'),
         ('b95b73cc-7112-495e-a09a-6ceb8cf9f661')
       ) AS expected(member_id)
       LEFT JOIN public.tb_household_members m ON m.id=expected.member_id
       WHERE m.role IS DISTINCT FROM 'OWNER' OR m.status IS DISTINCT FROM 'ACTIVE'
     )
  THEN RAISE EXCEPTION 'Unexpected historical OWNER assignments'; END IF;
  IF NOT EXISTS (
       SELECT FROM pg_index WHERE indexrelid='public.uq_tb_household_members_active_owner'::regclass
         AND indisunique AND indisvalid AND indpred IS NOT NULL
     )
  THEN RAISE EXCEPTION 'Missing valid partial index for the active OWNER'; END IF;
END;
$$;
\echo A321_HISTORICAL_PASS
