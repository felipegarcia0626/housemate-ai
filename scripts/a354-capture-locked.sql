SELECT current_setting('TimeZone') AS a354_old_timezone, current_setting('DateStyle') AS a354_old_datestyle \gset
SET LOCAL TIME ZONE 'UTC';
SET LOCAL DateStyle TO 'ISO, YMD';
-- The caller supplies a SHA-256 of the preceding separately verified capture.
-- Capture and restore rows never leave this transaction.
CREATE TEMP TABLE a354_identity ON COMMIT DROP AS
SELECT :'personal_id'::uuid AS household_id, :'profile_id'::uuid AS profile_id,
       :'auth_id'::uuid AS auth_id, :'capture_sha256'::text AS sha256;

CREATE TEMP TABLE a354_household ON COMMIT DROP AS
SELECT id, name, created_at FROM public.tb_households WHERE name COLLATE "C" = 'Personal';
CREATE TEMP TABLE a354_members ON COMMIT DROP AS
SELECT id, household_id, user_id, display_name, created_at, role, status
FROM public.tb_household_members WHERE household_id IN (SELECT id FROM a354_household);
CREATE TEMP TABLE a354_profiles ON COMMIT DROP AS
SELECT id, display_name, external_identifier, created_at, auth_user_id
FROM public.tb_users WHERE id IN (SELECT user_id FROM a354_members);

CREATE TEMP TABLE a354_publications ON COMMIT DROP AS
SELECT p.oid, p.pubname, p.pubowner, p.puballtables, p.pubinsert, p.pubupdate,
       p.pubdelete, p.pubtruncate, p.pubviaroot FROM pg_publication p;
CREATE TEMP TABLE a354_publication_members ON COMMIT DROP AS
SELECT p.prpubid, p.prrelid, p.prattrs, p.prqual::text
FROM pg_publication_rel p WHERE p.prrelid <> 'public.tb_notifications'::regclass;
CREATE TEMP TABLE a354_publication_namespaces ON COMMIT DROP AS
SELECT pnpubid, pnnspid FROM pg_publication_namespace;
CREATE TEMP TABLE a354_defaults ON COMMIT DROP AS SELECT * FROM pg_default_acl;

DO $capture$
DECLARE digest text;
BEGIN
    SELECT encode(sha256(convert_to(jsonb_build_array(
        (SELECT jsonb_agg(to_jsonb(h) ORDER BY h.id) FROM a354_household h),
        (SELECT jsonb_agg(to_jsonb(u) ORDER BY u.id) FROM a354_profiles u),
        (SELECT jsonb_agg(to_jsonb(m) ORDER BY m.id) FROM a354_members m)
    )::text, 'UTF8')), 'hex') INTO digest;
    IF (SELECT count(*) FROM a354_household) <> 1
       OR NOT EXISTS (SELECT FROM a354_household h, a354_identity i WHERE h.id=i.household_id)
       OR NOT EXISTS (SELECT FROM a354_profiles u, a354_identity i
                     WHERE u.id=i.profile_id AND u.auth_user_id=i.auth_id)
       OR NOT EXISTS (SELECT FROM a354_members m, a354_identity i
                     WHERE m.user_id=i.profile_id AND m.role='OWNER' AND m.status='ACTIVE')
       OR EXISTS (SELECT FROM a354_profiles p LEFT JOIN auth.users a ON a.id=p.auth_user_id
                  WHERE a.id IS NULL OR a.deleted_at IS NOT NULL OR a.banned_until > now()
                     OR a.email_confirmed_at IS NULL OR coalesce(btrim(a.email),'')='')
       OR digest IS DISTINCT FROM (SELECT sha256 FROM a354_identity)
    THEN RAISE EXCEPTION 'A354 continuity changed' USING ERRCODE='P3542'; END IF;
END
$capture$;
SELECT set_config('TimeZone', :'a354_old_timezone', true) AS tz, set_config('DateStyle', :'a354_old_datestyle', true) AS ds \gset a354_reset_
