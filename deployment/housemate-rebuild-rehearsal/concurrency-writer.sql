DO $$
BEGIN
  SET LOCAL lock_timeout='400ms';
  BEGIN
    ALTER TABLE public.tb_categories ADD COLUMN a353_race int;
    RAISE EXCEPTION 'Concurrent DDL unexpectedly succeeded';
  EXCEPTION WHEN lock_not_available THEN
    RAISE NOTICE 'Concurrent DDL rejected with SQLSTATE 55P03';
  END;
END;
$$;
