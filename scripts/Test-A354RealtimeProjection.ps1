param([string]$OutputPath)
$ErrorActionPreference='Stop'
$root=Join-Path $env:LOCALAPPDATA 'HouseMateBackups'
$archive=Join-Path $root 'A349-Catalog/catalog.jsonl'
$delta=Join-Path $root 'A354-catalog-diff-ca37da3777164cb987be52107dee5b3a.jsonl'
if ((Get-FileHash $archive).Hash -cne 'A5508B5963AE20917A93A32FF6C70A0372BE5233CA6987A4EF1E92C9FC516EEE' -or
    (Get-FileHash $delta).Hash -cne '21E92F5A92E5A984C0581A0C946FB3E2054D00AA1B9121D6A03ED3C5F80E66CF') { throw 'Fixture seal mismatch.' }
$utf8=[Text.UTF8Encoding]::new($false)
$expected=[Convert]::ToBase64String($utf8.GetBytes([IO.File]::ReadAllLines($archive)[0]))
$diff=[Convert]::ToBase64String($utf8.GetBytes([IO.File]::ReadAllLines($delta)[1]))
$sql=@"
BEGIN;
SET LOCAL search_path TO pg_catalog;
CREATE SCHEMA realtime;
CREATE ROLE supabase_realtime_admin NOLOGIN;
CREATE TABLE realtime.messages (seq integer) PARTITION BY LIST (seq);
SELECT 1 AS bootstrap_temp \gset
CREATE TEMP TABLE a354_probe_init (value int);
$([IO.File]::ReadAllText((Join-Path $PSScriptRoot 'a354-realtime-projection.sql')))
CREATE TEMP TABLE a354_evidence AS
SELECT convert_from(decode('$expected','base64'),'UTF8')::jsonb AS expected,
       convert_from(decode('$diff','base64'),'UTF8')::jsonb AS delta;
"@
$sql+=@'

DO $test$
DECLARE ref jsonb;
DECLARE change jsonb;
DECLARE observed jsonb;
DECLARE normalized jsonb;
DECLARE altered jsonb;
DECLARE part text;
DECLARE seq integer := 0;
BEGIN
 SELECT expected,delta INTO STRICT ref,change FROM a354_evidence;
 IF (SELECT count(*) FROM jsonb_array_elements(change->'differences') d WHERE d->>'side'='expected_only')<>665
 OR (SELECT count(*) FROM jsonb_array_elements(change->'differences') d WHERE d->>'side'='observed_only')<>665
 THEN RAISE EXCEPTION 'unexpected fixture difference count'; END IF;
 SELECT jsonb_object_agg(c.key,CASE WHEN jsonb_typeof(c.value)='array' THEN
   (SELECT coalesce(jsonb_agg(entries.value ORDER BY entries.value),'[]'::jsonb) FROM (
     (SELECT value FROM jsonb_array_elements(c.value)
      EXCEPT ALL SELECT d->'entry' FROM jsonb_array_elements(change->'differences') d
      WHERE d->>'collection'=c.key AND d->>'side'='expected_only')
     UNION ALL SELECT d->'entry' FROM jsonb_array_elements(change->'differences') d
     WHERE d->>'collection'=c.key AND d->>'side'='observed_only'
   ) entries) ELSE c.value END) INTO observed FROM jsonb_each(ref) c;
 -- Live authority check uses pg_inherits and owner, even when projection records are fixtures.
 FOR part IN SELECT r->>'identity' FROM jsonb_array_elements(observed->'relations') r
 WHERE r->>'identity' ~ '^realtime\.messages_[0-9]{4}_[0-9]{2}_[0-9]{2}$' LOOP
   seq:=seq+1;
   EXECUTE format('CREATE TABLE %s PARTITION OF realtime.messages FOR VALUES IN (%s)',part,seq);
   EXECUTE format('ALTER TABLE %s OWNER TO supabase_realtime_admin',part);
 END LOOP;
 normalized:=pg_temp.a354_project(observed,ref,true);
 -- Top-level collection ordering is immaterial, exactly as in the shipped guard.
 IF EXISTS (SELECT 1 FROM jsonb_each(normalized) a JOIN jsonb_each(pg_temp.a354_project(ref,ref,false)) b USING(key)
            WHERE CASE WHEN jsonb_typeof(a.value)='array' THEN
              (SELECT jsonb_agg(value ORDER BY value) FROM jsonb_array_elements(a.value)) IS DISTINCT FROM
              (SELECT jsonb_agg(value ORDER BY value) FROM jsonb_array_elements(b.value))
              ELSE a.value IS DISTINCT FROM b.value END)
 THEN RAISE EXCEPTION 'Observed rotation was not reconciled'; END IF;
 ALTER TABLE realtime.messages_2026_12_12 RENAME TO messages_2026_12_13;
 altered:=replace(observed::text,'messages_2026_12_12','messages_2026_12_13')::jsonb;
 IF pg_temp.a354_project(altered,ref,true) IS DISTINCT FROM normalized THEN
   RAISE EXCEPTION 'Equivalent future rotation was not reconciled';
 END IF;
 ALTER TABLE realtime.messages_2026_12_13 RENAME TO messages_2026_12_12;
 ALTER TABLE realtime.messages DETACH PARTITION realtime.messages_2026_12_08;
 IF pg_temp.a354_project(observed,ref,true)=normalized THEN RAISE EXCEPTION 'Name imitator excluded'; END IF;
 ALTER TABLE realtime.messages ATTACH PARTITION realtime.messages_2026_12_08 FOR VALUES IN (999);
 altered:=jsonb_set(observed,'{dependencies}',(observed->'dependencies') ||
   '[{"from":"table realtime.messages_2026_12_08","to":"table public.tb_categories","kind":"n","fromCatalog":"pg_class","toCatalog":"pg_class"}]'::jsonb);
 IF pg_temp.a354_project(altered,ref,true)=normalized THEN RAISE EXCEPTION 'Crossing dependency hidden'; END IF;
 altered:=jsonb_set(observed,'{dependencies}',(observed->'dependencies') ||
   '[{"to":"table realtime.messages_2026_12_08","from":"table public.tb_categories","kind":"n","fromCatalog":"pg_class","toCatalog":"pg_class"}]'::jsonb);
 IF pg_temp.a354_project(altered,ref,true)=normalized THEN RAISE EXCEPTION 'Incoming crossing dependency hidden'; END IF;
 altered:=jsonb_set(observed,'{publications}',(observed->'publications') || '[{"name":"unexpected_publication"}]'::jsonb);
 IF pg_temp.a354_project(altered,ref,true)=normalized THEN RAISE EXCEPTION 'Publication change hidden'; END IF;
 altered:=jsonb_set(observed,'{relations}',(observed->'relations') || '[{"identity":"public.unexpected_housemate_relation"}]'::jsonb);
 IF pg_temp.a354_project(altered,ref,true)=normalized THEN RAISE EXCEPTION 'HouseMate change hidden'; END IF;
END $test$;
ROLLBACK;
'@
[IO.File]::WriteAllText($OutputPath,$sql,$utf8)
