const assert = require("node:assert/strict");
const { withCluster } = require("./personal-continuity.cjs");
const { categories, guard, guardParams, discrepancy } = require("../scripts/personal-selective-queries.cjs");

assert(!Object.keys(process.env).some(name =>
  /^(PG|SUPABASE|VERCEL|DATABASE_URL$|POSTGRES|NEXT_PUBLIC_SUPABASE)/i.test(name)));
const household = "00000000-0000-4000-8000-000000000100";
const read = categories.replaceAll("$1", "'" + household + "'").replaceAll("$2", "'[]'");
const begin = "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY";
const relationLocks = `LOCK TABLE ONLY public.tb_categories, ONLY public.tb_expense_items,
  ONLY public.tb_expenses, ONLY public.tb_incomes IN SHARE ROW EXCLUSIVE MODE NOWAIT`;
const namespaceLock = "LOCK TABLE ONLY pg_catalog.pg_namespace IN SHARE MODE NOWAIT";
const addColumn = "ALTER TABLE public.tb_categories ADD COLUMN another text";
const nullability = "ALTER TABLE public.tb_categories ALTER COLUMN is_active DROP NOT NULL";
const dropUnique = "ALTER TABLE public.tb_expenses DROP CONSTRAINT tb_expenses_household_id_id_key";
const enumChange = "ALTER TYPE public.probe_enum ADD VALUE 'second'";
const collationRename = "ALTER COLLATION public.probe_coll RENAME TO probe_renamed";
const schemaRename = "ALTER SCHEMA public RENAME TO structure_saved";
const createConcurrent = "CREATE INDEX CONCURRENTLY probe_new ON public.tb_categories(is_active)";
const dropConcurrent = "DROP INDEX CONCURRENTLY public.probe_idx";
const rows = async (session, sql, args) => (await session.query(sql, args)).rows;
const emit = record => console.log("CATEGORY_STRUCTURE_EVIDENCE", JSON.stringify(record));

const fixture = `
  DROP SCHEMA IF EXISTS structure_saved CASCADE;
  DROP SCHEMA IF EXISTS structure_other CASCADE;
  DROP SCHEMA IF EXISTS public CASCADE;
  CREATE SCHEMA public;
  CREATE SCHEMA structure_other;
  CREATE TABLE structure_other.fixture(id int);
  CREATE TABLE structure_other.tb_categories(id uuid);
  CREATE TYPE structure_other.outside_enum AS ENUM ('first');
  CREATE COLLATION public.probe_coll FROM pg_catalog."C";
  CREATE DOMAIN public.probe_domain AS text;
  CREATE TYPE public.probe_enum AS ENUM ('first');
  CREATE TABLE public.tb_categories(id uuid PRIMARY KEY, name text NOT NULL, movement_type text, level text,
    parent_id uuid, description text, is_active bool NOT NULL, UNIQUE(id, movement_type),
    probe_label varchar(12) COLLATE public.probe_coll, probe_domain public.probe_domain, probe_enum public.probe_enum,
    FOREIGN KEY(parent_id, movement_type) REFERENCES public.tb_categories(id, movement_type) ON DELETE RESTRICT);
  CREATE UNIQUE INDEX uq_tb_categories_legacy_name ON public.tb_categories(name) WHERE movement_type IS NULL;
  CREATE UNIQUE INDEX uq_tb_categories_macro_name ON public.tb_categories(movement_type, name)
    WHERE movement_type IS NOT NULL AND level = 'MACRO';
  CREATE UNIQUE INDEX uq_tb_categories_micro_name ON public.tb_categories(movement_type, parent_id, name)
    WHERE movement_type IS NOT NULL AND level = 'MICRO';
  CREATE INDEX probe_idx ON public.tb_categories(is_active);
  CREATE TABLE public.tb_expenses(id uuid PRIMARY KEY, household_id uuid NOT NULL, category_id uuid
    REFERENCES public.tb_categories ON DELETE SET NULL, UNIQUE(household_id,id));
  CREATE TABLE public.tb_expense_items(id uuid PRIMARY KEY, expense_id uuid NOT NULL
    REFERENCES public.tb_expenses ON DELETE CASCADE, category_id uuid REFERENCES public.tb_categories ON DELETE SET NULL);
  CREATE TABLE public.tb_incomes(id uuid PRIMARY KEY, household_id uuid NOT NULL,
    category_id uuid REFERENCES public.tb_categories ON DELETE SET NULL);
  CREATE TABLE public.probe_child (LIKE public.tb_categories);
  CREATE TABLE public.probe_parent(id int) PARTITION BY RANGE(id);
  CREATE TABLE public.probe_attached PARTITION OF public.probe_parent FOR VALUES FROM (0) TO (5);
  CREATE TABLE public.probe_partition(id int);
  INSERT INTO public.tb_categories(id,name,is_active,probe_label,probe_domain,probe_enum)
    VALUES(gen_random_uuid(),'fixture',true,'fixture','fixture','first');
  INSERT INTO public.tb_expenses SELECT gen_random_uuid(),'${household}',id FROM public.tb_categories;
  INSERT INTO public.tb_expense_items SELECT gen_random_uuid(),id,category_id FROM public.tb_expenses;
  INSERT INTO public.tb_incomes SELECT gen_random_uuid(),'${household}',id FROM public.tb_categories;
  GRANT USAGE ON SCHEMA public TO structure_reader;
  GRANT SELECT ON ALL TABLES IN SCHEMA public TO structure_reader;
`;

const cases = [
  ["add column", addColumn],
  ["drop column", "ALTER TABLE public.tb_categories DROP COLUMN description"],
  ["rename column", "ALTER TABLE public.tb_categories RENAME COLUMN description TO renamed"],
  ["change type", "ALTER TABLE public.tb_categories ALTER COLUMN description TYPE varchar(40)"],
  ["change typmod", "ALTER TABLE public.tb_categories ALTER COLUMN probe_label TYPE varchar(30) COLLATE public.probe_coll"],
  ["drop not null", nullability],
  ["set default", "ALTER TABLE public.tb_categories ALTER COLUMN is_active SET DEFAULT false"],
  ["add foreign key", "ALTER TABLE public.tb_categories ADD CONSTRAINT probe_fk FOREIGN KEY(parent_id) REFERENCES public.tb_categories(id) NOT VALID"],
  ["drop unique", dropUnique],
  ["alter foreign key", "ALTER TABLE public.tb_expenses ALTER CONSTRAINT tb_expenses_category_id_fkey DEFERRABLE"],
  ["create index", "CREATE INDEX probe_new ON public.tb_categories(is_active)"],
  ["drop index", "DROP INDEX public.uq_tb_categories_legacy_name"],
  ["alter index options", "ALTER INDEX public.probe_idx SET (fillfactor=75)"],
  ["create index concurrently", createConcurrent, { concurrent: true }],
  ["drop index concurrently", dropConcurrent, { concurrent: true }],
  ["inheritance", "ALTER TABLE public.probe_child INHERIT public.tb_categories"],
  ["attach partition", "ALTER TABLE public.probe_parent ATTACH PARTITION public.probe_partition FOR VALUES FROM (5) TO (10)", { partition: true }],
  ["detach partition", "ALTER TABLE public.probe_parent DETACH PARTITION public.probe_attached", { partition: true }],
  ["column collation", 'ALTER TABLE public.tb_categories ALTER COLUMN description TYPE text COLLATE pg_catalog."C"'],
  ["collation rename", collationRename],
  ["collation version", "ALTER COLLATION public.probe_coll REFRESH VERSION"],
  ["domain default", "ALTER DOMAIN public.probe_domain SET DEFAULT 'fixture'"],
  ["domain check", "ALTER DOMAIN public.probe_domain ADD CONSTRAINT probe_check CHECK (VALUE <> '') NOT VALID"],
  ["enum label", enumChange],
  ["dependent relation FK", "ALTER TABLE public.tb_expense_items DROP CONSTRAINT tb_expense_items_expense_id_fkey"],
  ["rename relation", "ALTER TABLE public.tb_categories RENAME TO probe_renamed"],
  ["replace relation", "DROP TABLE public.tb_categories CASCADE; CREATE TABLE public.tb_categories(id uuid)"],
  ["rename schema", schemaRename],
  ["replace schema name", "ALTER SCHEMA public RENAME TO structure_saved; ALTER SCHEMA structure_other RENAME TO public"],
  ["owner", "ALTER TABLE public.tb_categories OWNER TO structure_reader"],
  ["revoke select", "REVOKE SELECT ON public.tb_categories FROM structure_reader", { ordinary: true }],
  ["enable row security", "ALTER TABLE public.tb_categories ENABLE ROW LEVEL SECURITY", { ordinary: true }],
];
const byName = name => cases.find(test => test[0] === name);
const prelockCases = [
  ["before DECLARE", byName("drop not null")],
  ["before DECLARE", byName("drop unique")],
  ["relations", byName("add foreign key")],
  ["relations", byName("create index concurrently")],
  ["relations", byName("drop index concurrently")],
  ["relations", byName("inheritance")],
  ["relations", byName("enum label")],
  ["relations", byName("domain default")],
  ["relations", byName("collation rename")],
  ["relations", byName("rename schema")],
  ["catalogs and relations", byName("replace schema name")],
  ["catalogs and relations", ["unrelated create schema", "CREATE SCHEMA structure_new"]],
  ["catalogs and relations", ["unrelated alter table", "ALTER TABLE structure_other.fixture ADD COLUMN changed int"]],
  ["catalogs and relations", byName("enum label")],
  ["dependency catalog", ["enum label", enumChange, { catalog: "pg_enum" }]],
  ["dependency catalog", ["unrelated enum label", "ALTER TYPE structure_other.outside_enum ADD VALUE 'second'", { catalog: "pg_enum" }]],
  ["dependency catalog", ["domain default", byName("domain default")[1], { catalog: "pg_type" }]],
  ["dependency catalog", ["domain check", byName("domain check")[1], { catalog: "pg_constraint" }]],
  ["dependency catalog", ["collation rename", collationRename, { catalog: "pg_collation" }]],
];

// Read catalog fields directly. Deparsing expressions can lock the table behind waiting DDL.
const inventorySQL = `SELECT c.oid::int AS oid, n.oid::int AS namespace_oid, n.nspname AS schema, c.relname,
  c.relkind, c.relispartition, c.relrowsecurity, c.relowner::regrole::text AS owner, c.relacl::text AS acl,
  (SELECT jsonb_agg(jsonb_build_array(a.attname,a.atttypid,a.atttypmod,a.attnotnull,a.attcollation,
     d.adbin::text,t.typname,t.typdefaultbin::text,t.typnotnull,co.collname,co.collversion,co.collprovider,
     (SELECT jsonb_agg(e.enumlabel ORDER BY e.enumsortorder) FROM pg_enum e WHERE e.enumtypid=t.oid),
     (SELECT jsonb_agg(jsonb_build_array(dc.oid,dc.contype,dc.convalidated,dc.conbin::text) ORDER BY dc.oid)
      FROM pg_constraint dc WHERE dc.contypid=t.oid))
     ORDER BY a.attnum)
   FROM pg_attribute a JOIN pg_type t ON t.oid=a.atttypid
   LEFT JOIN pg_collation co ON co.oid=a.attcollation
   LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
   WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped) AS columns,
  (SELECT jsonb_agg(jsonb_build_array(k.oid,k.conrelid,k.confrelid,k.conname,k.contype,k.conkey,k.confkey,k.conindid,
      k.convalidated,k.condeferrable,k.condeferred,k.conenforced,k.confupdtype,k.confdeltype,k.confmatchtype,k.conbin::text)
      ORDER BY k.oid)
   FROM pg_constraint k WHERE k.conrelid=c.oid OR k.confrelid=c.oid) AS constraints,
  (SELECT jsonb_agg(jsonb_build_array(i.indexrelid,ic.relname,ic.relam,ic.reloptions,i.indisready,i.indisvalid,i.indislive,
      i.indisunique,i.indimmediate,i.indkey::text,i.indclass::text,i.indcollation::text,i.indexprs::text,i.indpred::text)
      ORDER BY i.indexrelid)
   FROM pg_index i JOIN pg_class ic ON ic.oid=i.indexrelid WHERE i.indrelid=c.oid) AS indexes,
  (SELECT jsonb_agg(jsonb_build_array(h.inhrelid,h.inhparent,h.inhdetachpending) ORDER BY h.inhrelid,h.inhparent)
   FROM pg_inherits h WHERE h.inhrelid=c.oid OR h.inhparent=c.oid) AS inheritance
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE (n.nspname='public' AND c.relname=ANY($1::text[])) OR c.oid=ANY($2::oid[])
  ORDER BY c.oid`;

function changes(before, after) {
  const byOid = new Map(before.map(row => [row.oid, row]));
  return {
    missing: before.filter(row => !after.some(current => current.oid === row.oid)).map(row => row.oid),
    added: after.filter(row => !byOid.has(row.oid)).map(row => ({ oid: row.oid, name: row.relname, schema: row.schema })),
    modified: after.filter(row => byOid.has(row.oid)).flatMap(row => {
      const prior = byOid.get(row.oid);
      const fields = Object.keys(row).filter(key => JSON.stringify(row[key]) !== JSON.stringify(prior[key]));
      return fields.length ? [{ oid: row.oid, fields: Object.fromEntries(fields.map(key =>
        [key, { before: prior[key], after: row[key] }])) }] : [];
    }),
  };
}

async function experiment(reader, ddl, observer) {
  for (const client of [reader, ddl, observer]) await client.query("SET statement_timeout='8s'");
  assert.equal((await rows(observer, "SHOW server_version"))[0].server_version, "18.4");
  await ddl.query("CREATE ROLE structure_reader");
  const [readerPid, ddlPid] = await Promise.all([reader, ddl].map(async session =>
    (await rows(session, "SELECT pg_backend_pid() AS pid"))[0].pid));
  const locks = () => rows(observer, `SELECT pid,locktype,relation::int AS oid,classid::int,objid::int,
    virtualxid,mode,granted FROM pg_locks WHERE pid=ANY($1::int[])
    AND locktype IN ('relation','object','virtualxid','transactionid')
    ORDER BY pid,granted,locktype,relation,mode`, [[readerPid, ddlPid]]);
  const guardResult = async session => discrepancy((await rows(session, guard, guardParams))[0]);
  const snapshot = () => rows(reader, `SELECT pg_current_snapshot()::text AS snapshot,
    current_setting('transaction_read_only') AS read_only, current_setting('transaction_isolation') AS isolation`);

  await ddl.query(fixture);
  await reader.query("SET ROLE structure_reader");
  for (const [name, sql] of [
    ["user context and SET LOCAL", "SET LOCAL debug_print_plan=on; SET LOCAL debug_print_plan=off"],
    ["relation locks", relationLocks],
    ["catalog lock", namespaceLock],
  ]) {
    await reader.query(begin);
    const result = await reader.query(sql).then(() => "OK", error => error.code);
    await reader.query("ROLLBACK");
    emit({ name, result });
  }
  emit({ setting: (await rows(reader, "SELECT name,context,setting FROM pg_settings WHERE name='debug_print_plan'"))[0] });
  await reader.query("RESET ROLE");

  for (const [mode, [name, sql, options = {}]] of [
    ...cases.map(test => ["cursor", test]), ...prelockCases,
  ]) {
    await ddl.query(fixture);
    if (options.ordinary) await reader.query("SET ROLE structure_reader");
    const start = Date.now();
    await reader.query(begin);
    await reader.query("SET LOCAL search_path=pg_catalog");
    if (mode === "catalogs and relations") await reader.query(namespaceLock);
    if (options.catalog) await reader.query(`LOCK TABLE ONLY pg_catalog.${options.catalog} IN SHARE MODE NOWAIT`);
    if (["relations", "catalogs and relations", "dependency catalog"].includes(mode)) await reader.query(relationLocks);
    const names = options.partition ? [...guardParams[0], "probe_parent", "probe_attached", "probe_partition"] : guardParams[0];
    const before = await rows(reader, inventorySQL, [names, []]);
    assert.equal(await guardResult(reader), null);
    const [initialSnapshot] = await snapshot();
    assert.equal(initialSnapshot.read_only, "on");
    assert.equal(initialSnapshot.isolation, "repeatable read");
    const knownOids = before.map(row => row.oid);
    const declare = () => reader.query("DECLARE category_structure NO SCROLL CURSOR FOR " + read);
    if (mode !== "before DECLARE") await declare();
    if (options.partition) await reader.query("DECLARE topology_structure NO SCROLL CURSOR FOR SELECT * FROM public.probe_parent");

    if (!options.concurrent) await ddl.query("BEGIN");
    let outcome;
    const pending = ddl.query(sql).then(
      () => { outcome = { result: "completed" }; },
      error => { outcome = { result: "failed", code: error.code }; },
    );
    let contested;
    const deadline = Date.now() + 4800;
    while (!outcome && !contested) {
      const [blocking] = await rows(observer, "SELECT pg_blocking_pids($1) AS blockers", [ddlPid]);
      if (blocking.blockers.includes(readerPid)) {
        const current = await locks();
        if (current.some(lock => lock.pid === ddlPid && !lock.granted)) contested = current;
      }
      assert(Date.now() < deadline || outcome || contested, "DDL did not complete or show an observable lock wait");
    }
    const atDecision = contested ?? await locks();
    if (!contested && !options.concurrent) await ddl.query(outcome.result === "completed" ? "COMMIT" : "ROLLBACK");
    // The observer captures committed intermediate catalog state of multi-transaction index DDL.
    const liveDuring = await rows(observer, inventorySQL, [names, knownOids]);
    if (contested) assert.equal(outcome, undefined, "DDL stopped waiting before the reader released its locks");
    let readerDuring;
    let fetch;
    if (!contested) {
      readerDuring = {
        changes: changes(before, await rows(reader, inventorySQL, [names, knownOids])),
        guard: await guardResult(reader),
        snapshot: (await snapshot())[0],
      };
      await reader.query("SAVEPOINT inspect_fetch");
      try {
        if (mode === "before DECLARE") await declare();
        const [result] = await rows(reader, "FETCH ALL FROM category_structure");
        fetch = { directCount: result.direct_count };
        await reader.query("CLOSE category_structure");
      } catch (error) {
        fetch = { error: error.code };
        await reader.query("ROLLBACK TO SAVEPOINT inspect_fetch");
      }
      if (options.partition) await reader.query("CLOSE topology_structure");
    }
    // Rollback closes any remaining cursor and lets the observed DDL waiter proceed.
    await reader.query("ROLLBACK");
    const readerMilliseconds = Date.now() - start;
    await pending;
    if (contested && !options.concurrent) await ddl.query(outcome.result === "completed" ? "COMMIT" : "ROLLBACK");
    if (options.ordinary) await reader.query("RESET ROLE");
    const liveAfter = await rows(observer, inventorySQL, [names, knownOids]);
    const afterGuard = await guardResult(observer);
    const remaining = await locks();
    assert.deepEqual(remaining, []);
    assert.deepEqual(await rows(reader, "SELECT name FROM pg_cursors WHERE name IN ('category_structure','topology_structure')"), []);
    if (mode === "before DECLARE") {
      assert.equal(outcome.result, "completed");
      assert.deepEqual(liveAfter.map(row => row.oid), knownOids);
      assert(afterGuard, "Fresh catalog snapshot must reject the changed contract");
      assert.equal(readerDuring.guard, null, "Previous snapshot must still show the validated contract");
      assert.equal(fetch.directCount, "1");
    }
    emit({ name, mode, initialSnapshot, baseline: before.map(({ oid, namespace_oid, relname }) =>
      ({ oid, namespace_oid, relname })), readerPid, ddlPid, atDecision, blocked: Boolean(contested), outcome,
    liveDuring: changes(before, liveDuring), readerDuring, fetch, liveAfter: changes(before, liveAfter),
    afterGuard, remaining, readerMilliseconds });
    assert.notEqual(outcome.code, "57014", "DDL timed out before completing the scenario");
    if (name === "unrelated create schema") await ddl.query("DROP SCHEMA IF EXISTS structure_new");
  }
}

module.exports = { fixture, inventorySQL, changes, cases };

if (require.main === module) {
  withCluster(async using => {
    await using("postgres", reader => using("postgres", ddl => using("postgres", observer =>
      experiment(reader, ddl, observer))));
    console.log("CATEGORY_STRUCTURE_EXPERIMENT_COMPLETE");
  }).catch(error => { console.error(error); process.exitCode = 1; });
}
