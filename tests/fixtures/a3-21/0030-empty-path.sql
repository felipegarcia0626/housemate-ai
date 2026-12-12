  -- A3.21 rehearsal variant. Leave the historical backfill below intact.
  IF NOT EXISTS (SELECT FROM public.tb_households)
     AND NOT EXISTS (SELECT FROM public.tb_household_members) THEN
    RETURN;
  END IF;
