const assert = require("node:assert/strict");
const { withCluster } = require("./personal-continuity.cjs");
const { categories, guard, guardParams, discrepancy } = require("../scripts/personal-selective-queries.cjs");

assert(!Object.keys(process.env).some(name =>
  /^(PG|SUPABASE|VERCEL|DATABASE_URL$|POSTGRES|NEXT_PUBLIC_SUPABASE)/i.test(name)));
const begin = "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY";
const household = "00000000-0000-4000-8000-000000000100";
const args = [household, "[]"];
const literal = categories.replaceAll("$1", "'" + household + "'").replaceAll("$2", "'[]'");
const targets = `LOCK TABLE ONLY public.tb_categories, ONLY public.tb_expense_items,
  ONLY public.tb_expenses, ONLY public.tb_incomes IN SHARE ROW EXCLUSIVE MODE`;
const namespace = "LOCK TABLE ONLY pg_catalog.pg_namespace IN SHARE MODE";
const swap = "BEGIN; ALTER SCHEMA public RENAME TO saved; ALTER SCHEMA replacement RENAME TO public; COMMIT";
const restore = "BEGIN; ALTER SCHEMA public RENAME TO replacement; ALTER SCHEMA saved RENAME TO public; COMMIT";
const rows = async (client, sql, bindings) => (await client.query(sql, bindings)).rows;
const tracked = promise => promise.then(value => ({ value }), error => ({ error }));
const clock = () => Number(process.hrtime.bigint() / 1000000n);
const evidence = (scenario, result) => console.log("OID_READ_EVIDENCE", JSON.stringify({ scenario, ...result }));

function fixture(schema, seedIds) {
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
      FROM generate_series(1,${seedIds}) i;
    INSERT INTO ${schema}.tb_expenses SELECT gen_random_uuid(), '${household}', id FROM ${schema}.tb_categories;
    INSERT INTO ${schema}.tb_expense_items SELECT gen_random_uuid(), id, category_id FROM ${schema}.tb_expenses;
    INSERT INTO ${schema}.tb_incomes SELECT gen_random_uuid(), '${household}', id FROM ${schema}.tb_categories;
  `;
}

async function experiment(observer, reader, ddl) {
  for (const client of [observer, reader, ddl]) await client.query("SET statement_timeout='7s'");
  assert.equal((await rows(observer, "SHOW server_version"))[0].server_version, "18.4");
  console.log("OID_READ_POSTGRES_VERSION 18.4");
  await ddl.query("CREATE SCHEMA replacement; CREATE SCHEMA unrelated");
  await ddl.query(fixture("public", 1) + fixture("replacement", 2));
  await ddl.query("CREATE TABLE unrelated.fixture(id int)");
  const pid = async c => (await rows(c, "SELECT pg_backend_pid() AS pid"))[0].pid;
  const [readerPid, ddlPid] = [await pid(reader), await pid(ddl)];
  const locks = () => rows(observer, `SELECT pid, locktype, relation::int AS oid, classid::int, objid::int, mode, granted
    FROM pg_locks WHERE pid IN ($1,$2) AND locktype IN ('relation','object')
    ORDER BY pid, granted, relation, mode`, [readerPid, ddlPid]);
  async function waitFor(waiter, blocker) {
    const deadline = clock() + 3500;
    do {
      if ((await rows(observer, "SELECT pg_blocking_pids($1) AS blockers", [waiter]))[0].blockers.includes(blocker)) {
        const current = await locks();
        if (current.some(l => l.pid === waiter && !l.granted)) return current;
      }
    } while (clock() < deadline);
    throw Error("Expected relation or object wait was not observed");
  }
  const identity = (client, schema = "public") => rows(client, `SELECT c.oid::int AS oid, n.oid::int AS namespace,
    c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname=$1 AND c.relname=ANY($2::text[]) ORDER BY c.relname`, [schema, guardParams[0]]);
  const oidList = tableRows => tableRows.map(t => t.oid).sort((a, b) => a - b);
  const baseline = await identity(observer);
  const alternate = await identity(observer, "replacement");
  const fixtureOids = [...oidList(baseline), ...oidList(alternate)];
  const scans = () => rows(reader, `SELECT relid::int AS oid, seq_scan::int, idx_scan::int
    FROM pg_stat_xact_user_tables WHERE relid=ANY($1::oid[]) AND (seq_scan>0 OR idx_scan>0) ORDER BY relid`, [fixtureOids]);
  function scanDelta(before, after) {
    const baseline = new Map(before.map(row => [row.oid, row]));
    return after.map(row => ({
      oid: row.oid,
      seq_scan: row.seq_scan - (baseline.get(row.oid)?.seq_scan ?? 0),
      idx_scan: row.idx_scan - (baseline.get(row.oid)?.idx_scan ?? 0),
    })).filter(row => row.seq_scan !== 0 || row.idx_scan !== 0);
  }
  async function validate() {
    const found = await identity(reader);
    assert.equal(found.length, 4);
    assert.equal(discrepancy((await rows(reader, guard, guardParams))[0]), null);
    return { found, snap: (await rows(reader, `SELECT pg_current_snapshot()::text AS snapshot,
      current_setting('transaction_read_only') AS readonly, current_setting('search_path') AS search_path`))[0] };
  }
  async function outcome(scenario, validated, result, beforeRead, details = {}) {
    const afterRead = await scans();
    const scanned = scanDelta(beforeRead, afterRead);
    assert(scanned.every(row => row.seq_scan >= 0 && row.idx_scan >= 0), "Scan counters regressed during reading");
    const scannedOids = oidList(scanned);
    const validatedOids = oidList(validated.found);
    const group = [baseline, alternate].find(t => JSON.stringify(oidList(t)) === JSON.stringify(scannedOids));
    evidence(scenario, { validated, live: await identity(observer), beforeRead, afterRead, scanned, validatedOids,
      sameOids: JSON.stringify(scannedOids) === JSON.stringify(validatedOids), result, ...details });
    assert(group, "All and only the four relations of one fixture must have been scanned");
    assert.equal(result.length, 1);
    assert.equal(result[0].direct_count, group === baseline ? "1" : "2");
    return JSON.stringify(scannedOids) === JSON.stringify(validatedOids);
  }

  // Commit before the reader's first snapshot: the replacement is the valid target.
  await ddl.query(swap);
  await reader.query(begin);
  let validated = await validate();
  assert.deepEqual(validated.found, alternate);
  let beforeRead = await scans();
  assert(await outcome("DDL before validation", validated, await rows(reader, categories, args), beforeRead));
  await reader.query("ROLLBACK");
  await ddl.query(restore);

  for (const [method, swapBeforeBind, forceReparse] of [
    ["cursor", true, false], ["cursor", false, false],
    ["prepared", true, false], ["prepared", false, false], ["prepared", false, true],
  ]) {
    await reader.query(begin);
    validated = await validate();
    if (swapBeforeBind) await ddl.query(swap);
    const beforeBind = await scans();
    if (method === "cursor") await reader.query("DECLARE oid_probe NO SCROLL CURSOR FOR " + literal);
    else await reader.query("PREPARE oid_probe(uuid,jsonb) AS " + categories);
    const boundLocks = await locks();
    if (!swapBeforeBind) await ddl.query(swap);
    if (forceReparse) await reader.query("SET LOCAL search_path = pg_catalog, unrelated");
    beforeRead = await scans();
    assert.deepEqual(scanDelta(beforeBind, beforeRead), [], "Binding must not add fixture scans");
    const statement = method === "cursor" ? "FETCH ALL FROM oid_probe" : `EXECUTE oid_probe('${household}', '[]')`;
    const result = await rows(reader, statement);
    let nextPlan;
    if (method === "prepared") {
      // Capture scan evidence first; EXPLAIN itself may trigger a new plan.
      const scannedBeforeExplain = await scans();
      nextPlan = (await rows(reader, "EXPLAIN (VERBOSE, FORMAT JSON) " + statement))[0]["QUERY PLAN"];
      assert.deepEqual(await scans(), scannedBeforeExplain);
    }
    const same = await outcome(method + (swapBeforeBind ? " swap before binding" : " swap after binding") +
      (forceReparse ? " and search_path invalidation" : ""), validated, result, beforeRead,
    { boundLocks, afterExecutionLocks: await locks(), nextPlan, ddlCommittedBeforeRead: true });
    if (swapBeforeBind || forceReparse) assert.equal(same, false);
    if (method === "cursor" && !swapBeforeBind) assert.equal(same, true);
    await reader.query("ROLLBACK");
    if (method === "prepared") await reader.query("DEALLOCATE oid_probe");
    await ddl.query(restore);
  }

  for (const method of ["cursor", "prepared"]) {
    await reader.query(begin);
    validated = await validate();
    if (method === "cursor") await reader.query("DECLARE oid_probe NO SCROLL CURSOR FOR " + literal);
    else await reader.query("PREPARE oid_probe(uuid,jsonb) AS " + categories);
    const boundLocks = await locks();
    const lockedOids = new Set(boundLocks.filter(l => l.pid === readerPid && l.granted).map(l => l.oid));
    assert(oidList(validated.found).every(oid => lockedOids.has(oid)));
    await ddl.query("BEGIN");
    const pending = tracked(ddl.query("ALTER TABLE public.tb_categories RENAME TO held_target"));
    const observedLocks = await waitFor(ddlPid, readerPid);
    beforeRead = await scans();
    const result = await rows(reader, method === "cursor" ? "FETCH ALL FROM oid_probe" :
      `EXECUTE oid_probe('${household}', '[]')`);
    assert(await outcome(method + " original relation rename", validated, result, beforeRead,
      { boundLocks, observedLocks, ddlCommittedBeforeRead: false }));
    await reader.query("ROLLBACK");
    if (method === "prepared") await reader.query("DEALLOCATE oid_probe");
    assert.ifError((await pending).error);
    await ddl.query("ROLLBACK");
  }

  // Exercise the combined locks against full Categories and independent DDL.
  for (const [label, statement, blocks] of [
    ["rename namespace", "ALTER SCHEMA public RENAME TO saved", true],
    ["alter target", "ALTER TABLE public.tb_categories ADD COLUMN probe text", true],
    ["create schema outside scope", "CREATE SCHEMA unrelated_new", true],
    ["alter table outside scope", "ALTER TABLE unrelated.fixture ADD COLUMN probe text", false],
  ]) {
    const start = clock();
    await reader.query(begin);
    await reader.query(namespace);
    await reader.query(targets);
    validated = await validate();
    await ddl.query("BEGIN");
    const pending = tracked(ddl.query(statement));
    let observedLocks;
    if (blocks) observedLocks = await waitFor(ddlPid, readerPid);
    else { assert.ifError((await pending).error); await ddl.query("COMMIT"); }
    beforeRead = await scans();
    assert(await outcome("combined " + label, validated, await rows(reader, categories, args), beforeRead,
      { observedLocks, ddlCommittedBeforeRead: !blocks, readerMilliseconds: clock() - start }));
    await reader.query("ROLLBACK");
    if (blocks) { assert.ifError((await pending).error); await ddl.query("ROLLBACK"); }
    assert.deepEqual(await locks(), []);
  }

  // DDL takes the target first, then waits on the catalog. Fail without waiting for a deadlock.
  await ddl.query("BEGIN; LOCK TABLE public.tb_incomes IN ACCESS EXCLUSIVE MODE");
  await reader.query(begin);
  await reader.query(namespace);
  const competing = tracked(ddl.query("CREATE SCHEMA unrelated_pending"));
  const competingLocks = await waitFor(ddlPid, readerPid);
  await assert.rejects(reader.query(targets + " NOWAIT"), { code: "55P03" });
  await assert.rejects(reader.query(categories, args), { code: "25P02" });
  await reader.query("ROLLBACK");
  assert.ifError((await competing).error);
  await ddl.query("ROLLBACK");
  evidence("combined inverted acquisition", { competingLocks, code: "55P03", remaining: await locks() });

  for (const [label, code] of [["timeout", "55P03"], ["cancel", "57014"]]) {
    await ddl.query("BEGIN; ALTER SCHEMA public RENAME TO saved");
    await reader.query(begin);
    if (label === "timeout") await reader.query("SET LOCAL lock_timeout='2s'");
    const pending = tracked(reader.query(namespace));
    const observedLocks = await waitFor(readerPid, ddlPid);
    if (label === "cancel") assert.equal((await rows(observer, "SELECT pg_cancel_backend($1) AS ok", [readerPid]))[0].ok, true);
    assert.equal((await pending).error?.code, code);
    await assert.rejects(reader.query(categories, args), { code: "25P02" });
    await reader.query("ROLLBACK");
    await ddl.query("ROLLBACK");
    assert.deepEqual(await locks(), []);
    evidence(label, { observedLocks, code, remaining: [] });
  }

  await ddl.query("CREATE ROLE oid_probe_reader; GRANT USAGE ON SCHEMA public TO oid_probe_reader; GRANT SELECT ON ALL TABLES IN SCHEMA public TO oid_probe_reader");
  await reader.query("SET ROLE oid_probe_reader");
  await reader.query(begin);
  await reader.query("DECLARE oid_probe NO SCROLL CURSOR FOR " + literal);
  assert.equal((await rows(reader, "FETCH ALL FROM oid_probe"))[0].direct_count, "1");
  await assert.rejects(reader.query(namespace), { code: "42501" });
  await reader.query("ROLLBACK");
  await reader.query("RESET ROLE");
  evidence("ordinary SELECT role", { cursor: "PASS", catalogShare: "42501" });

  await reader.query(begin);
  await reader.query(namespace);
  await reader.query(targets);
  validated = await validate();
  beforeRead = await scans();
  assert(await outcome("combined before disconnect", validated, await rows(reader, categories, args), beforeRead));
  const pendingRename = tracked(ddl.query("ALTER SCHEMA public RENAME TO saved"));
  const observedLocks = await waitFor(ddlPid, readerPid);
  await reader.end();
  assert.ifError((await pendingRename).error);
  assert.deepEqual(await locks(), []);
  evidence("combined disconnect", { observedLocks, remaining: [] });
}

withCluster(async (using, connect) => {
  const reader = await connect("postgres");
  try {
    const ddl = await connect("postgres");
    try { await using("postgres", observer => experiment(observer, reader, ddl)); }
    finally { await ddl.end(); }
  } finally {
    if (!reader.connection.stream.destroyed) await reader.end();
  }
  console.log("OID_READ_EXPERIMENT_COMPLETE");
}).catch(error => { console.error(error); process.exitCode = 1; });
