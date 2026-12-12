const assert = require("node:assert/strict");
const { withCluster } = require("./personal-continuity.cjs");
const { categories, guard, guardParams, discrepancy } = require("../scripts/personal-selective-queries.cjs");

assert(!Object.keys(process.env).some(name =>
  /^(PG|SUPABASE|VERCEL|DATABASE_URL$|POSTGRES|NEXT_PUBLIC_SUPABASE)/i.test(name)));
const household = "00000000-0000-4000-8000-000000000100";
const query = categories.replaceAll("$1", "'" + household + "'").replaceAll("$2", "'[]'");
const swap = "BEGIN; ALTER SCHEMA public RENAME TO saved; ALTER SCHEMA replacement RENAME TO public; COMMIT";
const restore = "BEGIN; ALTER SCHEMA public RENAME TO replacement; ALTER SCHEMA saved RENAME TO public; COMMIT";
const rows = async (client, sql, params) => (await client.query(sql, params)).rows;
const oids = values => [...new Set(values)].sort((a, b) => a - b);
const equal = (a, b) => a.length === b.length && a.every((value, index) => value === b[index]);
const metrics = ["seq_scan", "seq_tup_read", "idx_scan", "idx_tup_fetch"];
const evidence = (step, value) => console.log("CURSOR_OID_EVIDENCE", JSON.stringify({ step, ...value }));

function fixture(schema, count) {
  return `
    CREATE TABLE ${schema}.tb_categories(id uuid PRIMARY KEY, name text NOT NULL, movement_type text,
      level text, parent_id uuid, description text, is_active bool NOT NULL, UNIQUE(id, movement_type),
      FOREIGN KEY(parent_id, movement_type) REFERENCES ${schema}.tb_categories(id, movement_type) ON DELETE RESTRICT);
    CREATE UNIQUE INDEX uq_tb_categories_legacy_name ON ${schema}.tb_categories(name) WHERE movement_type IS NULL;
    CREATE UNIQUE INDEX uq_tb_categories_macro_name ON ${schema}.tb_categories(movement_type, name)
      WHERE movement_type IS NOT NULL AND level = 'MACRO';
    CREATE UNIQUE INDEX uq_tb_categories_micro_name ON ${schema}.tb_categories(movement_type, parent_id, name)
      WHERE movement_type IS NOT NULL AND level = 'MICRO';
    CREATE TABLE ${schema}.tb_expenses(id uuid PRIMARY KEY, household_id uuid NOT NULL, category_id uuid
      REFERENCES ${schema}.tb_categories ON DELETE SET NULL, UNIQUE(household_id,id));
    CREATE TABLE ${schema}.tb_expense_items(id uuid PRIMARY KEY, expense_id uuid NOT NULL
      REFERENCES ${schema}.tb_expenses ON DELETE CASCADE, category_id uuid REFERENCES ${schema}.tb_categories ON DELETE SET NULL);
    CREATE TABLE ${schema}.tb_incomes(id uuid PRIMARY KEY, household_id uuid NOT NULL,
      category_id uuid REFERENCES ${schema}.tb_categories ON DELETE SET NULL);
    INSERT INTO ${schema}.tb_categories(id,name,is_active) SELECT gen_random_uuid(), 'fixture '||i, true
      FROM generate_series(1,${count}) i;
    INSERT INTO ${schema}.tb_expenses SELECT gen_random_uuid(), '${household}', id FROM ${schema}.tb_categories;
    INSERT INTO ${schema}.tb_expense_items SELECT gen_random_uuid(), id, category_id FROM ${schema}.tb_expenses;
    INSERT INTO ${schema}.tb_incomes SELECT gen_random_uuid(), '${household}', id FROM ${schema}.tb_categories;
  `;
}

async function declare(reader) {
  const plans = [];
  const handleNotice = notice => {
    if (notice.severity === "LOG" && notice.message === "plan:") plans.push(notice.detail);
  };
  await reader.query("SET LOCAL client_min_messages = log; SET LOCAL debug_print_plan = on");
  reader.on("notice", handleNotice);
  try {
    await reader.query("DECLARE category_probe NO SCROLL CURSOR WITHOUT HOLD FOR " + query);
  } finally {
    reader.off("notice", handleNotice);
  }
  await reader.query("SET LOCAL debug_print_plan = off; SET LOCAL client_min_messages = notice");
  assert.equal(plans.length, 1, "DECLARE must emit one attributable plan");
  assert.match(plans[0], /^\s*\{PLANNEDSTMT\b/);
  const entries = [...plans[0].matchAll(/:rtekind\s+0\s+:relid\s+(\d+)\b/g)];
  return oids(entries.map(entry => Number(entry[1])));
}

async function experiment(reader, ddl, observer) {
  for (const session of [reader, ddl, observer]) await session.query("SET statement_timeout = '8s'");
  assert.equal((await rows(observer, "SHOW server_version"))[0].server_version, "18.4");
  assert.equal((await rows(reader, "SHOW track_counts"))[0].track_counts, "on");
  await ddl.query("CREATE SCHEMA replacement; CREATE SCHEMA unrelated; CREATE TABLE unrelated.fixture(id int)");
  await ddl.query(fixture("public", 1) + fixture("replacement", 2));
  const identity = (session, schema) => rows(session, `SELECT c.oid::int AS oid, n.oid::int AS namespace, c.relname
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = $1 AND c.relname = ANY($2::text[]) ORDER BY c.relname`, [schema, guardParams[0]]);
  const originals = await identity(observer, "public");
  const replacements = await identity(observer, "replacement");
  const expected = oids(originals.map(row => row.oid));
  const alternate = oids(replacements.map(row => row.oid));
  const business = oids([...expected, ...alternate]);
  const [readerPid, ddlPid] = await Promise.all([reader, ddl].map(async session =>
    (await rows(session, "SELECT pg_backend_pid() AS pid"))[0].pid));
  const locks = () => rows(observer, `SELECT pid, relation::int AS oid, mode, granted FROM pg_locks
    WHERE pid = ANY($1::int[]) AND relation = ANY($2::oid[]) ORDER BY pid, relation, mode`,
  [[readerPid, ddlPid], business]);
  const stats = cumulative => rows(cumulative ? observer : reader, `SELECT relid::int AS oid,
    seq_scan::int, seq_tup_read::int, coalesce(idx_scan, 0)::int AS idx_scan,
    coalesce(idx_tup_fetch, 0)::int AS idx_tup_fetch
    FROM pg_catalog.${cumulative ? "pg_stat_all_tables" : "pg_stat_xact_all_tables"}
    WHERE relid = ANY($1::oid[]) ORDER BY relid`, [business]);
  const delta = (before, after) => {
    assert.deepEqual(before.map(row => row.oid), business);
    assert.deepEqual(after.map(row => row.oid), business);
    return after.map((row, index) => ({
      oid: row.oid, ...Object.fromEntries(metrics.map(key => [key, row[key] - before[index][key]])),
    }));
  };
  const unchanged = (before, after) => assert(delta(before, after).every(row =>
    metrics.every(key => row[key] === 0)), "Fixture access before the accepted FETCH");
  const flush = async session => {
    await session.query("SELECT pg_stat_force_next_flush()");
    await session.query("SELECT 1");
  };
  await flush(ddl);
  evidence("fixtures", { version: "18.4", originals, replacements, readerPid, ddlPid });

  for (const scenario of ["A/C before DECLARE", "B/E after DECLARE", "D/E no DDL", "E unrelated DDL"]) {
    await flush(reader);
    const cumulativeBefore = await stats(true);
    await reader.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SET LOCAL search_path = pg_catalog");
    const beforeGuard = await stats(false);
    assert.deepEqual(await identity(reader, "public"), originals);
    assert.equal(discrepancy((await rows(reader, guard, guardParams))[0]), null);
    const [snapshot] = await rows(reader, `SELECT pg_current_snapshot()::text AS snapshot,
      current_setting('transaction_isolation') AS isolation, current_setting('transaction_read_only') AS readonly`);
    assert.equal(snapshot.isolation, "repeatable read");
    assert.equal(snapshot.readonly, "on");
    if (scenario.startsWith("A/")) await ddl.query(swap);
    const beforeDeclare = await stats(false);
    unchanged(beforeGuard, beforeDeclare);
    const bound = await declare(reader);
    const afterDeclare = await stats(false);
    unchanged(beforeDeclare, afterDeclare);
    const declaredLocks = await locks();
    assert(bound.every(oid => declaredLocks.some(lock =>
      lock.pid === readerPid && lock.oid === oid && lock.mode === "AccessShareLock" && lock.granted)));
    if (scenario.startsWith("B/")) await ddl.query(swap);
    if (scenario.startsWith("E ")) await ddl.query("ALTER TABLE unrelated.fixture ADD COLUMN changed int");
    const live = await identity(observer, "public");
    evidence(scenario, { snapshot, expected, bound, live, declaredLocks, inspectionLocks: await locks(),
      guardDelta: delta(beforeGuard, beforeDeclare), declareDelta: delta(beforeDeclare, afterDeclare) });

    const inspect = async (label, operation) => {
      const before = await stats(false);
      const result = await operation();
      const after = await stats(false);
      unchanged(before, after);
      evidence(label, { scenario, result, delta: delta(before, after) });
    };
    await inspect("pg_cursors", async () => {
      const [cursor] = await rows(reader, "SELECT * FROM pg_cursors WHERE name='category_probe'");
      assert(cursor.statement.includes("DECLARE category_probe"));
      return Object.keys(cursor);
    });
    await inspect("pg_prepared_statements", async () => {
      const prepared = await rows(reader, "SELECT name FROM pg_prepared_statements WHERE name='category_probe'");
      assert.deepEqual(prepared, []);
      return prepared;
    });
    await inspect("pg_locks", locks);

    if (!equal(bound, expected)) {
      assert(scenario.startsWith("A/"));
      assert.deepEqual(bound, alternate);
      const beforeRollback = await stats(false);
      unchanged(beforeGuard, beforeRollback);
      await reader.query("ROLLBACK");
      await flush(reader);
      const afterRollback = await stats(true);
      unchanged(cumulativeBefore, afterRollback);
      assert.deepEqual(await locks(), []);
      assert.deepEqual(await rows(reader, "SELECT name FROM pg_cursors WHERE name='category_probe'"), []);
      evidence("C aborted without FETCH", {
        xactDelta: delta(beforeGuard, beforeRollback), cumulativeDelta: delta(cumulativeBefore, afterRollback),
        remainingLocks: [], portalClosed: true,
      });
      await ddl.query(restore);
      continue;
    }

    assert(!scenario.startsWith("A/"));
    await inspect("FETCH 0 before first row", async () => {
      const result = await rows(reader, "FETCH 0 FROM category_probe");
      assert.deepEqual(result, []);
      return { rowCount: result.length };
    });
    for (const options of ["FORMAT JSON", "VERBOSE, FORMAT JSON"]) {
      await inspect("independent EXPLAIN " + options, async () => {
        const [{ "QUERY PLAN": [result] }] = await rows(reader, "EXPLAIN (" + options + ") " + query);
        const relations = [];
        function visit(node) {
          if (node["Relation Name"]) relations.push([node.Schema ?? null, node["Relation Name"]]);
          for (const child of node.Plans ?? []) visit(child);
        }
        visit(result.Plan);
        assert.deepEqual([...new Set(relations.map(([, name]) => name))].sort(), [...guardParams[0]].sort());
        if (options.startsWith("VERBOSE")) assert(relations.every(([schema]) => schema === "public"));
        return relations;
      });
    }
    let pending;
    if (scenario.startsWith("B/")) {
      pending = ddl.query("ALTER TABLE saved.tb_categories RENAME TO blocked_fixture")
        .then(() => null, error => error);
      const deadline = Date.now() + 4500;
      for (;;) {
        const [result] = await rows(observer, "SELECT pg_blocking_pids($1) AS blockers", [ddlPid]);
        if (result.blockers.includes(readerPid)) break;
        assert(Date.now() < deadline, "Target rename did not wait on the reader");
      }
      const waiting = await locks();
      assert(waiting.some(lock => lock.pid === ddlPid && lock.oid === originals.find(row =>
        row.relname === "tb_categories").oid && lock.mode === "AccessExclusiveLock" && !lock.granted));
      evidence("B original table rename waiting", { waiting });
    }
    const beforeFetch = await stats(false);
    unchanged(beforeGuard, beforeFetch);
    const [result] = await rows(reader, "FETCH ALL FROM category_probe");
    assert.equal(result.direct_count, "1");
    const fetchDelta = delta(beforeFetch, await stats(false));
    assert.deepEqual(fetchDelta.filter(row => row.seq_scan > 0 || row.idx_scan > 0).map(row => row.oid), expected);
    assert.deepEqual(fetchDelta.filter(row => row.seq_tup_read > 0 || row.idx_tup_fetch > 0).map(row => row.oid), expected);
    evidence("accepted FETCH", { scenario, bound, fetchDelta, directCount: result.direct_count });
    await reader.query("ROLLBACK");
    if (pending) {
      assert.ifError(await pending);
      await ddl.query("ALTER TABLE saved.blocked_fixture RENAME TO tb_categories");
      await ddl.query(restore);
    }
    assert.deepEqual(await locks(), []);
    evidence("rollback", { scenario, remainingLocks: [] });
  }
}

withCluster(async using => {
  await using("postgres", reader => using("postgres", ddl => using("postgres", observer =>
    experiment(reader, ddl, observer))));
  console.log("CURSOR_OID_EXPERIMENT_COMPLETE");
}).catch(error => { console.error(error); process.exitCode = 1; });
