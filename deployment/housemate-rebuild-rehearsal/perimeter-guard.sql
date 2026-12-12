-- Synthetic rehearsal catalog. Expected hosted metadata is stored separately.
CREATE FUNCTION a320_fixture.describe_endpoint(class_id oid, object_id oid, sub_id integer)
RETURNS text LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT CASE WHEN t.tgisinternal AND t.tgconstraint<>0
   THEN format('RI trigger %s / %s / %s / %s', t.tgrelid::regclass,
     pg_describe_object('pg_constraint'::regclass,t.tgconstraint,0),t.tgfoid::regprocedure,t.tgtype)
   ELSE pg_describe_object(class_id,object_id,sub_id) END
 FROM (SELECT 1) AS singleton
 LEFT JOIN pg_trigger t ON class_id='pg_trigger'::regclass AND t.oid=object_id;
$$;

CREATE VIEW a320_fixture.perimeter_projection AS
WITH table_roots AS (
 SELECT c.* FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND c.relkind='r'
), object_ids AS (
 SELECT 'pg_class'::regclass AS classid,oid AS objid FROM table_roots
 UNION SELECT 'pg_proc'::regclass,oid FROM pg_proc WHERE pronamespace='public'::regnamespace
 UNION SELECT 'pg_type'::regclass,oid FROM pg_type WHERE typnamespace='public'::regnamespace
 UNION SELECT 'pg_constraint'::regclass,oid FROM pg_constraint WHERE connamespace='public'::regnamespace
 UNION SELECT 'pg_trigger'::regclass,oid FROM pg_trigger WHERE tgrelid IN (SELECT oid FROM table_roots)
 UNION SELECT 'pg_policy'::regclass,oid FROM pg_policy WHERE polrelid IN (SELECT oid FROM table_roots)
 UNION SELECT 'pg_class'::regclass,indexrelid FROM pg_index WHERE indrelid IN (SELECT oid FROM table_roots)
 UNION SELECT 'pg_attrdef'::regclass,oid FROM pg_attrdef WHERE adrelid IN (SELECT oid FROM table_roots)
), inventory AS (
 SELECT 'root' AS kind,jsonb_build_array(kind,identity) AS value FROM a320_fixture.public_roots
 UNION ALL SELECT 'public-object',jsonb_build_array(c.oid::regclass,c.relkind,c.relowner::regrole)
   FROM pg_class c WHERE c.relnamespace='public'::regnamespace
 UNION ALL SELECT 'relation',jsonb_build_array(c.oid::regclass,c.relowner::regrole,c.relkind,c.relrowsecurity,
   c.relforcerowsecurity,c.relpersistence,c.relreplident,c.relacl,c.reloptions) FROM table_roots c
 UNION ALL SELECT 'column',jsonb_build_array(c.oid::regclass,a.attnum,a.attname,format_type(a.atttypid,a.atttypmod),
   a.attnotnull,a.attidentity,a.attgenerated,a.attacl,a.attcollation::regcollation,pg_get_expr(f.adbin,f.adrelid,false))
   FROM table_roots c JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
   LEFT JOIN pg_attrdef f ON f.adrelid=a.attrelid AND f.adnum=a.attnum
 UNION ALL SELECT 'routine',jsonb_build_array(p.oid::regprocedure,p.proowner::regrole,p.proacl,pg_get_functiondef(p.oid))
   FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.prokind IN ('f','p','w')
 UNION ALL SELECT 'enum',jsonb_build_array(t.oid::regtype,t.typowner::regrole,t.typacl,
   (SELECT jsonb_agg(enumlabel ORDER BY enumsortorder) FROM pg_enum WHERE enumtypid=t.oid))
   FROM pg_type t WHERE t.typnamespace='public'::regnamespace AND t.typtype='e'
 UNION ALL SELECT 'constraint',jsonb_build_array(pg_describe_object('pg_constraint'::regclass,k.oid,0),
   pg_get_constraintdef(k.oid,false),k.convalidated) FROM pg_constraint k WHERE k.connamespace='public'::regnamespace
 UNION ALL SELECT 'index',jsonb_build_array(pg_get_indexdef(i.indexrelid),i.indisvalid,i.indisready)
   FROM pg_index i WHERE i.indrelid IN (SELECT oid FROM table_roots)
 UNION ALL SELECT 'policy',jsonb_build_array(p.polrelid::regclass,p.polname,p.polcmd,p.polpermissive,
   ARRAY(SELECT CASE WHEN r=0 THEN 'PUBLIC' ELSE r::regrole::text END FROM unnest(p.polroles) r ORDER BY 1),
   pg_get_expr(p.polqual,p.polrelid),pg_get_expr(p.polwithcheck,p.polrelid))
   FROM pg_policy p WHERE p.polrelid IN (SELECT oid FROM table_roots)
 UNION ALL SELECT 'trigger',jsonb_build_array(a320_fixture.describe_endpoint('pg_trigger'::regclass,t.oid,0),
   t.tgenabled,CASE WHEN NOT t.tgisinternal THEN pg_get_triggerdef(t.oid,false) END)
   FROM pg_trigger t WHERE t.tgrelid IN (SELECT oid FROM table_roots)
 UNION ALL SELECT 'dependency',jsonb_build_array(d.deptype,
   a320_fixture.describe_endpoint(d.classid,d.objid,d.objsubid),
   a320_fixture.describe_endpoint(d.refclassid,d.refobjid,d.refobjsubid))
   FROM pg_depend d WHERE EXISTS (SELECT FROM object_ids o
     WHERE (o.classid,o.objid) IN ((d.classid,d.objid),(d.refclassid,d.refobjid)))
 UNION ALL SELECT 'publication',jsonb_build_array(p.pubname,p.pubowner::regrole,p.puballtables,
   p.pubviaroot,p.pubinsert,p.pubupdate,p.pubdelete,p.pubtruncate,r.prrelid::regclass,
   r.prattrs,pg_get_expr(r.prqual,r.prrelid))
   FROM pg_publication p LEFT JOIN pg_publication_rel r ON r.prpubid=p.oid
)
SELECT kind,value FROM inventory;

CREATE FUNCTION a320_fixture.guard_perimeter()
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF EXISTS (TABLE a320_fixture.perimeter_projection EXCEPT ALL TABLE a320_fixture.expected_perimeter)
 OR EXISTS (TABLE a320_fixture.expected_perimeter EXCEPT ALL TABLE a320_fixture.perimeter_projection)
 THEN RAISE EXCEPTION 'A353 perimeter mismatch' USING ERRCODE='P3501'; END IF;
END;
$$;
