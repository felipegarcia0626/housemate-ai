CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email text NOT NULL);
INSERT INTO auth.users VALUES
  ('00000000-0000-4000-8000-000000000101', 'a@example.invalid'),
  ('00000000-0000-4000-8000-000000000102', 'b@example.invalid');
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE
AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE
AS $$ SELECT NULLIF(current_setting('request.jwt.claim.role', true), '') $$;
CREATE SCHEMA storage;
CREATE TABLE storage.objects (id integer PRIMARY KEY);
INSERT INTO storage.objects VALUES (1);
CREATE SCHEMA a320_fixture;
CREATE TABLE public.a320_unrelated (id integer PRIMARY KEY);
INSERT INTO public.a320_unrelated VALUES (1);
CREATE PUBLICATION supabase_realtime FOR TABLE public.a320_unrelated;

-- This procedure is installed only in the disposable cluster. The input contains
-- the exact OIDs captured after the first clean replay, never a production scope.
CREATE TABLE a320_fixture.retirement_scope (
  kind text NOT NULL CHECK (kind IN ('table', 'function', 'type')),
  oid oid NOT NULL,
  identity text NOT NULL,
  PRIMARY KEY (kind, oid)
);

CREATE FUNCTION a320_fixture.retire_housemate() RETURNS void LANGUAGE plpgsql AS $$
DECLARE item record;
DECLARE identities text;
BEGIN
  IF NOT EXISTS (
    SELECT FROM pg_publication p JOIN pg_publication_rel m ON m.prpubid = p.oid
    JOIN a320_fixture.retirement_scope s ON s.kind = 'table' AND s.oid = m.prrelid
    WHERE p.pubname = 'supabase_realtime' AND NOT p.puballtables
      AND s.identity = 'public.tb_notifications'
  ) THEN RAISE EXCEPTION 'Notifications is not an explicit HouseMate publication member'; END IF;

  ALTER PUBLICATION supabase_realtime DROP TABLE public.tb_notifications;
  FOR item IN
    SELECT p.polname AS name, s.identity FROM pg_policy p
    JOIN a320_fixture.retirement_scope s ON s.kind = 'table' AND s.oid = p.polrelid
    ORDER BY s.identity, p.polname
  LOOP
    EXECUTE format('DROP POLICY %I ON %s RESTRICT', item.name, item.identity);
  END LOOP;
  FOR item IN
    SELECT t.tgname AS name, s.identity FROM pg_trigger t
    JOIN a320_fixture.retirement_scope s ON s.kind = 'table' AND s.oid = t.tgrelid
    WHERE NOT t.tgisinternal
    ORDER BY s.identity, t.tgname
  LOOP
    EXECUTE format('DROP TRIGGER %I ON %s RESTRICT', item.name, item.identity);
  END LOOP;

  SELECT string_agg(identity, ', ' ORDER BY identity) INTO STRICT identities
  FROM a320_fixture.retirement_scope WHERE kind = 'function';
  EXECUTE 'DROP FUNCTION ' || identities || ' RESTRICT';

  -- One explicitly scoped group permits internal and self-referencing FK edges.
  -- RESTRICT rejects incoming dependencies from outside the approved group.
  SELECT string_agg(identity, ', ' ORDER BY identity) INTO STRICT identities
  FROM a320_fixture.retirement_scope WHERE kind = 'table';
  EXECUTE 'DROP TABLE ' || identities || ' RESTRICT';

  SELECT string_agg(identity, ', ' ORDER BY identity) INTO STRICT identities
  FROM a320_fixture.retirement_scope WHERE kind = 'type';
  EXECUTE 'DROP TYPE ' || identities || ' RESTRICT';
END;
$$;
