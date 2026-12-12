-- Called only by the catalog guard in a pg_catalog search path.
CREATE FUNCTION pg_temp.a354_partition_parts(snapshot jsonb, partition_name text)
RETURNS TABLE(collection text, entry jsonb, normalized jsonb)
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT c.key, e.value,
   regexp_replace(replace(replace(
     (CASE c.key WHEN 'relations' THEN e.value - 'partitionBound'
                WHEN 'indexes' THEN e.value - 'definition' ELSE e.value END)::text,
     partition_name, 'realtime.a354_partition'),
     split_part(partition_name,'.',2)||'_pkey', 'a354_partition_pkey'),
     'toast table pg_toast\.pg_toast_[0-9]+"', 'toast table pg_toast.a354_toast"', 'g')::jsonb
 FROM jsonb_each(snapshot) c
 CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(c.value)='array' THEN c.value ELSE '[]'::jsonb END) e
 WHERE c.key IN ('relations','columns','indexes','constraints','types','directAcl','effectiveAcl','dependencies','sharedDependencies')
   AND e.value::text LIKE '%realtime.messages_%'
   AND position(partition_name IN e.value::text)>0
$$;

CREATE FUNCTION pg_temp.a354_project(snapshot jsonb, reference jsonb, live boolean)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path=pg_catalog AS $$
DECLARE part text;
DECLARE exclusions text[] := ARRAY[]::text[];
BEGIN
 FOR part IN
   SELECT r->>'identity' FROM jsonb_array_elements(snapshot->'relations') r
   WHERE r->>'identity' ~ '^realtime\.messages_[0-9]{4}_[0-9]{2}_[0-9]{2}$'
     AND r->>'owner'='supabase_realtime_admin' AND r->>'kind'='r'
     AND r->>'partitionBound' IS NOT NULL
     AND (snapshot->'dependencies') @> jsonb_build_array(jsonb_build_object(
          'from','table '||(r->>'identity'),'to','table realtime.messages',
          'fromCatalog','pg_class','toCatalog','pg_class','kind','a'))
 LOOP
   IF live AND NOT EXISTS (
       SELECT FROM pg_inherits i JOIN pg_class c ON c.oid=i.inhrelid
       WHERE i.inhparent=to_regclass('realtime.messages') AND i.inhrelid=to_regclass(part)
         AND c.relispartition AND c.relowner::regrole::text='supabase_realtime_admin'
         AND NOT i.inhdetachpending
   ) THEN CONTINUE; END IF;
   -- Compare all incident entries against a sealed representative. This includes
   -- crossing edges to the parent table/indexes, namespace and ACL roles.
   -- Index hashes embed child names. Their attachment edges and other index
   -- properties are checked against the template; PostgreSQL checks definitions
   -- when attaching an index to its parent.
   IF NOT EXISTS (
       (SELECT collection,normalized FROM pg_temp.a354_partition_parts(snapshot,part)
        EXCEPT ALL SELECT collection,normalized FROM pg_temp.a354_partition_parts(reference,'realtime.messages_2026_12_01'))
       UNION ALL
       (SELECT collection,normalized FROM pg_temp.a354_partition_parts(reference,'realtime.messages_2026_12_01')
        EXCEPT ALL SELECT collection,normalized FROM pg_temp.a354_partition_parts(snapshot,part))
   ) THEN exclusions := array_append(exclusions,part); END IF;
 END LOOP;
 RETURN (WITH removed AS MATERIALIZED (
    SELECT x.collection,x.entry FROM unnest(exclusions) p
    CROSS JOIN LATERAL pg_temp.a354_partition_parts(snapshot,p) x
 ) SELECT jsonb_object_agg(c.key, CASE WHEN jsonb_typeof(c.value)='array' THEN
    (SELECT coalesce(jsonb_agg(e.value ORDER BY e.ordinality),'[]'::jsonb)
     FROM jsonb_array_elements(c.value) WITH ORDINALITY e
     WHERE NOT EXISTS (SELECT FROM removed x WHERE x.collection=c.key AND x.entry=e.value))
    ELSE c.value END) FROM jsonb_each(snapshot) c);
END $$;
