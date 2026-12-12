const assert = require("node:assert/strict");
const { performance } = require("node:perf_hooks");
const { withCluster } = require("./personal-continuity.cjs");
const { fixture, inventorySQL } = require("./personal-category-structure.cjs");
const { categories, guard, guardParams, discrepancy } = require("../scripts/personal-selective-queries.cjs");

const [names, qualifiedColumns] = guardParams;
const household = "00000000-0000-4000-8000-000000000100";
const query = categories.replace(/\bpublic\.(tb_\w+)/g, "view_probe.$1")
  .replaceAll("$1", "'" + household + "'").replaceAll("$2", "'[]'");
const targets = [...names].sort().map(name => "view_probe." + name).join(", ");
const requiredIndex = "uq_tb_categories_legacy_name";
const renamedIndex = "probe_legacy_renamed";
const rename = `ALTER INDEX public.${requiredIndex} RENAME TO ${renamedIndex}`;
const revokeBase = "REVOKE SELECT ON public.tb_categories FROM view_probe_reader";
const revokeView = "REVOKE SELECT ON view_probe.tb_categories FROM view_probe_reader";
const revokeOwner = "REVOKE SELECT ON public.tb_categories FROM view_probe_owner";
const resultOf = error => ({ code: error.code ?? null, message: error.message });
const rows = async (client, sql, parameters) => (await client.query(sql, parameters)).rows;
const one = async (client, sql, parameters) => (await rows(client, sql, parameters))[0];
const emit = (tag, value) => console.log(tag, JSON.stringify(value));
const now = () => Math.round(performance.now());

async function setup(admin, mode) {
  await admin.query("DROP SCHEMA IF EXISTS view_probe CASCADE");
  await admin.query(fixture);
  await admin.query(`
    ALTER SCHEMA public OWNER TO view_probe_base;
    CREATE SCHEMA view_probe AUTHORIZATION view_probe_owner;
    GRANT USAGE ON SCHEMA public TO view_probe_reader, view_probe_owner;
    GRANT USAGE ON SCHEMA view_probe TO view_probe_reader;
    ALTER TABLE public.tb_categories OWNER TO view_probe_base;
    ALTER TABLE public.tb_expenses OWNER TO view_probe_base;
    ALTER TABLE public.tb_expense_items OWNER TO view_probe_base;
    ALTER TABLE public.tb_incomes OWNER TO view_probe_base;
    REVOKE SELECT ON ALL TABLES IN SCHEMA public FROM structure_reader;
    GRANT SELECT, MAINTAIN ON ALL TABLES IN SCHEMA public TO view_probe_reader, view_probe_owner;
  `);
  const projections = names.map(name => {
    const columns = qualifiedColumns.filter(value => value.startsWith(name + ".")).map(value => value.split(".")[1]);
    return `CREATE VIEW view_probe.${name} WITH (security_invoker=${mode === "invoker"})
      AS SELECT ${columns.join(", ")} FROM public.${name}`;
  });
  await admin.query("BEGIN");
  try {
    await admin.query("SET LOCAL ROLE view_probe_owner");
    await admin.query(projections.join("; "));
    await admin.query("GRANT SELECT, MAINTAIN ON ALL TABLES IN SCHEMA view_probe TO view_probe_reader");
    await admin.query("COMMIT");
  } catch (error) {
    await admin.query("ROLLBACK");
    throw error;
  }
}

async function describe(client) {
  const structure = await rows(client, inventorySQL, [names, []]);
  const views = await rows(client, `SELECT c.relname AS name,c.oid::int AS oid,
    n.oid::int AS namespace_oid,r.oid::int AS rewrite_oid,c.relowner::regrole::text AS owner,
    c.relacl::text AS acl,c.reloptions AS options,
    pg_get_viewdef(c.oid) AS definition,
    (SELECT jsonb_agg(jsonb_build_array(d.refobjid::int,d.refobjsubid,d.deptype)
      ORDER BY d.refobjid,d.refobjsubid,d.deptype) FROM pg_depend d
      WHERE d.classid='pg_rewrite'::regclass AND d.objid=r.oid AND d.refclassid='pg_class'::regclass)
      AS dependencies,
    has_table_privilege('view_probe_reader',c.oid,'SELECT') AS reader_select,
    has_table_privilege('view_probe_reader',c.oid,'MAINTAIN') AS reader_maintain
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    JOIN pg_rewrite r ON r.ev_class=c.oid AND r.rulename='_RETURN'
    WHERE n.nspname='view_probe' ORDER BY name`);
  const permissions = await rows(client, `SELECT c.relname AS name,
    has_table_privilege('view_probe_reader',c.oid,'SELECT') AS reader_select,
    has_table_privilege('view_probe_owner',c.oid,'SELECT') AS owner_select,
    has_table_privilege('view_probe_reader',c.oid,'MAINTAIN') AS reader_maintain,
    has_table_privilege('view_probe_owner',c.oid,'MAINTAIN') AS owner_maintain
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname=ANY($1::text[]) ORDER BY name`, [names]);
  return { structure, views, permissions };
}

const checkGuard = async client => discrepancy(await one(client, guard, guardParams));
const partialIndexes = state => state.structure.find(table => table.relname === "tb_categories").indexes
  .filter(([, name]) => name.startsWith("uq_tb_categories_") || name === renamedIndex);
const baseOids = state => state.structure.map(table => table.oid).sort((a, b) => a - b);
const stats = (client, oids) => rows(client, `SELECT relid::int AS oid,seq_scan::int,seq_tup_read::int,
  coalesce(idx_scan,0)::int AS idx_scan,coalesce(idx_tup_fetch,0)::int AS idx_tup_fetch
  FROM pg_stat_xact_all_tables WHERE relid=ANY($1::oid[]) ORDER BY relid`, [oids]);

async function read(reader, before, update) {
  const baseline = await stats(reader, baseOids(before));
  const plans = [];
  const listener = notice => {
    if (notice.severity === "LOG" && notice.message === "plan:") plans.push(notice.detail);
  };
  await reader.query("SET LOCAL client_min_messages=log; SET LOCAL debug_print_plan=on");
  reader.on("notice", listener);
  try {
    await reader.query("DECLARE view_probe_cursor NO SCROLL CURSOR WITHOUT HOLD FOR " + query);
    update.planned = now();
  } catch (error) {
    update.declareError = resultOf(error);
    return;
  } finally {
    reader.off("notice", listener);
  }
  await reader.query("SET LOCAL debug_print_plan=off; SET LOCAL client_min_messages=notice");
  assert.equal(plans.length, 1);
  assert.match(plans[0], /^\s*\{PLANNEDSTMT\b/);
  update.planRelations = [...new Set([...plans[0].matchAll(/:rtekind\s+0\s+:relid\s+(\d+)\b/g)]
    .map(match => Number(match[1])))].sort((a, b) => a - b);
  const boundBases = update.planRelations.filter(oid => baseOids(before).includes(oid));
  assert.deepEqual(boundBases, baseOids(before));
  assert(update.planRelations.every(oid => boundBases.includes(oid) || before.views.some(view => view.oid === oid)));
  assert.deepEqual(await stats(reader, baseOids(before)), baseline);
  update.beforeScans = baseline;
}

const cases = ["invoker", "owner"].flatMap(mode => [
  { mode, name: "baseline" },
  ...[["base", revokeBase], ["view", revokeView], ...(mode === "owner" ? [["view owner", revokeOwner]] : [])]
    .flatMap(([name, sql]) => ["before locks", "after guard", "after declare", "after fetch"].map(phase =>
      ({ mode, name: "revoke " + name, phase, sql, actor: name === "view" ? "view_probe_owner" : "view_probe_base" }))),
]).concat(["before locks", "before snapshot", "after guard", "after declare", "after fetch"].map(phase =>
  ({ mode: "invoker", name: "rename index", phase, sql: rename, actor: "view_probe_base" })), [
  { mode: "invoker", name: "unrelated schema and first temp", phase: "after declare",
    sql: "CREATE SCHEMA view_probe_outside; CREATE TEMP TABLE view_probe_temp(id int)", actor: "postgres" },
  { mode: "invoker", name: "disconnect with waiting DDL" },
]);

async function scenario(admin, connect, using, test) {
  const database = "postgres";
  await setup(admin, test.mode);
  return using(database, writer => using(database, observer => runScenario(writer, observer, connect, test)));
}

async function runScenario(writer, observer, connect, test) {
  const reader = await connect("postgres");
  const evidence = { name: test.name, mode: test.mode, phase: test.phase, actor: test.actor };
  reader.on("error", error => { evidence.disconnectError = resultOf(error); });
  const readerEnded = new Promise(resolve => reader.once("end", resolve));
  let terminated = false;
  try {
    for (const client of [reader, writer, observer]) {
      await client.query("SET statement_timeout='8s'; SET lock_timeout='4s'");
    }
    await reader.query("SET ROLE view_probe_reader");
    await writer.query("SET ROLE " + (test.actor ?? "view_probe_base"));
    const identity = client => one(client, `SELECT pg_backend_pid() AS pid,session_user AS login,current_user AS role,
      r.rolsuper AS superuser,r.rolbypassrls AS bypassrls,
      has_table_privilege('pg_namespace','MAINTAIN') AS namespace_maintain
      FROM pg_roles r WHERE r.rolname=current_user`);
    evidence.roles = { reader: await identity(reader), writer: await identity(writer), observer: await identity(observer) };
    const readerPid = evidence.roles.reader.pid;
    const writerPid = evidence.roles.writer.pid;
    assert.equal(evidence.roles.reader.superuser, false);
    assert.equal(evidence.roles.reader.bypassrls, false);
    assert.equal(evidence.roles.reader.namespace_maintain, false);
    const pids = [readerPid, writerPid];
    const backend = pid => one(observer, `SELECT pid,state,backend_xid::text AS xid,backend_xmin::text AS xmin,wait_event
      FROM pg_stat_activity WHERE pid=$1`, [pid]);
    evidence.before = await describe(observer);
    assert.equal(evidence.before.views.length, 4);
    assert.equal(partialIndexes(evidence.before).length, 3);
    for (const view of evidence.before.views) {
      const table = evidence.before.structure.find(value => value.relname === view.name);
      const relationDependencies = [...new Set(view.dependencies.map(([oid]) => oid))].filter(oid => oid !== view.oid);
      assert.deepEqual(relationDependencies, [table.oid]);
    }
    const tracked = [...baseOids(evidence.before), ...evidence.before.views.map(view => view.oid),
      ...partialIndexes(evidence.before).map(([oid]) => Number(oid))];
    const locks = () => rows(observer, `SELECT pid,locktype,relation::int AS oid,classid::int,objid::int,
      transactionid::text,virtualtransaction,mode,granted
      FROM pg_locks WHERE pid=ANY($1::int[]) AND
      (relation=ANY($2::oid[]) OR relation='pg_namespace'::regclass OR relation='pg_class'::regclass OR
       NOT granted OR locktype<>'relation')
      ORDER BY pid,relation,mode`, [pids, tracked]);
    assert.equal((await one(reader, "SELECT count(*) FROM view_probe.tb_categories")).count, "1");
    evidence.initialGuard = await checkGuard(reader);
    assert.equal(evidence.initialGuard, null);

    async function change(phase) {
      if (test.phase !== phase) return;
      const operation = { phase, started: now() };
      evidence.ddl = operation;
      await writer.query("BEGIN");
      const submitted = writer.query(test.sql).then(result => { operation.command = result; },
        error => { operation.error = resultOf(error); });
      try {
        while (!operation.command && !operation.error) {
          const [status] = await rows(observer, "SELECT pg_blocking_pids($1) AS blockers", [writerPid]);
          if (status.blockers.includes(readerPid)) {
            operation.waiting = await locks();
            break;
          }
        }
        await submitted;
        operation.statementAt = now();
        operation.beforeCommit = await locks();
        operation.backend = await backend(writerPid);
        if (operation.error) {
          await writer.query("ROLLBACK");
        } else {
          operation.command = [operation.command].flat().map(item => item.command);
          await writer.query("COMMIT");
          operation.committed = now();
        }
      } finally {
        await writer.query("ROLLBACK");
      }
    }

    await change("before locks");
    await reader.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await reader.query("LOCK TABLE " + targets + " IN SHARE ROW EXCLUSIVE MODE");
    evidence.lockedAt = now();
    evidence.locks = await locks();
    assert.deepEqual(evidence.locks.filter(lock => lock.pid === readerPid && lock.granted &&
      lock.mode === "ShareRowExclusiveLock").map(lock => lock.oid).sort((a, b) => a - b),
    [...baseOids(evidence.before), ...evidence.before.views.map(view => view.oid)].sort((a, b) => a - b));
    assert(!evidence.locks.some(lock => lock.pid === readerPid && lock.mode === "ShareLock"));
    await change("before snapshot");
    evidence.beforeSnapshot = await backend(readerPid);
    assert.equal(evidence.beforeSnapshot.xmin, null);
    evidence.snapshot = await one(reader, `SELECT pg_current_snapshot()::text AS value,
      current_setting('transaction_read_only') AS read_only,current_setting('transaction_isolation') AS isolation`);
    assert.equal(evidence.snapshot.read_only, "on");
    assert.equal(evidence.snapshot.isolation, "repeatable read");
    evidence.snapshotAt = now();
    evidence.afterSnapshot = await backend(readerPid);
    assert.notEqual(evidence.afterSnapshot.xmin, null);
    if (test.phase === "before snapshot" && evidence.ddl.committed) {
      const ddlXid = evidence.ddl.backend.xid;
      assert(ddlXid);
      evidence.priorDdlVisible = (await one(reader,
        "SELECT pg_visible_in_snapshot($1::xid8,$2::pg_snapshot) AS visible",
        [ddlXid, evidence.snapshot.value])).visible;
      assert.equal(evidence.priorDdlVisible, true);
    }
    evidence.guard = await checkGuard(reader);
    evidence.guardAt = now();
    evidence.viewAcl = await one(reader, "SELECT has_table_privilege('view_probe.tb_categories','SELECT') AS readable");
    await change("after guard");
    if (!evidence.guard && evidence.viewAcl.readable) {
      await read(reader, evidence.before, evidence);
      await change("after declare");
      if (evidence.planned && test.name !== "disconnect with waiting DDL") {
        try {
          evidence.fetchStarted = now();
          evidence.result = await one(reader, "FETCH ALL FROM view_probe_cursor");
          evidence.fetchFinished = now();
          evidence.afterScans = await stats(reader, baseOids(evidence.before));
          evidence.scanDeltas = evidence.afterScans.map((row, index) => Object.fromEntries(
            Object.entries(row).map(([key, value]) => [key, key === "oid" ? value : value - evidence.beforeScans[index][key]])));
          assert(evidence.scanDeltas.every(row => row.seq_scan + row.idx_scan > 0));
          assert.equal(evidence.result.direct_count, "1");
          assert.equal(evidence.result.closure_count, "1");
          await reader.query("CLOSE view_probe_cursor");
        } catch (error) {
          if (!error.code || error.code === "ERR_ASSERTION") throw error;
          evidence.fetchError = resultOf(error);
        }
      }
    }

    if (test.name === "disconnect with waiting DDL") {
      assert(evidence.planned);
      const pending = writer.query("ALTER TABLE public.tb_categories ADD COLUMN disconnect_probe int")
        .then(() => ({ completed: true }), error => resultOf(error));
      const deadline = now() + 3500;
      while (now() < deadline) {
        if ((await one(observer, "SELECT pg_blocking_pids($1) AS blockers", [writerPid])).blockers.includes(readerPid)) {
          evidence.disconnectWait = await locks();
          break;
        }
      }
      assert(evidence.disconnectWait?.some(lock => lock.pid === writerPid && !lock.granted));
      assert.equal((await one(observer, "SELECT pg_terminate_backend($1, 5000) AS stopped", [readerPid])).stopped, true);
      await readerEnded;
      terminated = true;
      assert.equal(await backend(readerPid), undefined);
      evidence.ddlAfterDisconnect = await pending;
      assert.equal(evidence.ddlAfterDisconnect.completed, true);
    } else {
      if (evidence.result && evidence.ddl?.committed) {
        evidence.guardSameSnapshotAfterFetch = await checkGuard(reader);
      }
      await reader.query("ROLLBACK");
      evidence.rollbackAt = now();
      assert.deepEqual(await rows(reader, "SELECT name FROM pg_cursors WHERE name='view_probe_cursor'"), []);
      await change("after fetch");
      evidence.freshGuard = await checkGuard(reader);
      try { evidence.freshView = await one(reader, "SELECT count(*) FROM view_probe.tb_categories"); }
      catch (error) { evidence.freshViewError = resultOf(error); }
      assert.equal((await backend(readerPid)).state, "idle");
    }
    evidence.after = await describe(observer);
    assert.deepEqual(baseOids(evidence.after), baseOids(evidence.before));
    assert.deepEqual(evidence.after.views.map(view => [view.oid, view.rewrite_oid, view.dependencies]),
      evidence.before.views.map(view => [view.oid, view.rewrite_oid, view.dependencies]));
    if (test.name === "rename index" && evidence.ddl.committed) {
      assert.deepEqual(partialIndexes(evidence.after).find(([, name]) => name === renamedIndex),
        partialIndexes(evidence.before).find(([, name]) => name === requiredIndex).map((value, i) => i === 1 ? renamedIndex : value));
      assert.deepEqual(evidence.freshGuard, ["CATEGORY_INDEX_MISMATCH", "tb_categories"]);
    }
    if (test.name === "baseline" || test.name === "unrelated schema and first temp") assert(evidence.result);
    if (test.phase === "before locks" && evidence.ddl.committed) assert(!evidence.result);
    evidence.remaining = await locks();
    assert.deepEqual(evidence.remaining, []);
    assert.equal((await backend(writerPid)).state, "idle");
    return evidence;
  } catch (error) {
    emit("VIEWS_PARTIAL_EVIDENCE", { ...evidence, failure: resultOf(error) });
    throw error;
  } finally {
    if (!terminated) await reader.end();
  }
}

async function main(using, connect) {
  await using("postgres", async admin => {
    const server = await one(admin, `SELECT current_setting('server_version') AS version,
      host(inet_server_addr()) AS host, current_setting('track_counts') AS track_counts`);
    assert.deepEqual(server, { version: "18.4", host: "127.0.0.1", track_counts: "on" });
    await admin.query(`CREATE ROLE structure_reader NOLOGIN;
      CREATE ROLE view_probe_base NOLOGIN NOSUPERUSER NOBYPASSRLS;
      CREATE ROLE view_probe_owner NOLOGIN NOSUPERUSER NOBYPASSRLS;
      CREATE ROLE view_probe_reader NOLOGIN NOSUPERUSER NOBYPASSRLS`);
    emit("VIEWS_SERVER", server);
    let counterexamples = 0;
    let unknown = 0;
    for (const test of cases) {
      const evidence = await scenario(admin, connect, using, test);
      const contractInvalid = Boolean(evidence.freshGuard ||
        evidence.freshViewError?.code === "42501");
      const counterexample = Boolean(test.phase !== "after fetch" && evidence.ddl?.committed &&
        evidence.result && contractInvalid);
      const expectedDenied = test.name.startsWith("revoke ") && evidence.ddl?.committed;
      const readError = evidence.declareError ?? evidence.fetchError;
      const expectedWait = test.name !== "unrelated schema and first temp" &&
        ["before snapshot", "after guard", "after declare"].includes(test.phase) &&
        evidence.ddl?.error?.code === "55P03" && evidence.ddl?.waiting?.some(lock => !lock.granted);
      const inconclusive = Boolean((readError && !(expectedDenied && readError.code === "42501")) ||
        (test.sql && !evidence.ddl?.committed && !expectedWait));
      counterexamples += Number(counterexample);
      unknown += Number(inconclusive);
      emit("VIEWS_EVIDENCE", evidence);
      emit("VIEWS_CASE", { name: test.name, mode: test.mode, phase: test.phase, counterexample, inconclusive,
        guard: evidence.guard, freshGuard: evidence.freshGuard, ddl: evidence.ddl?.committed ? "committed" : evidence.ddl?.error,
        fetch: evidence.result?.direct_count ?? evidence.fetchError ?? evidence.declareError ?? null,
        freshView: evidence.freshView?.count ?? evidence.freshViewError ?? null });
    }
    const verdict = counterexamples ? "CANDIDATE_REJECTED" : unknown ? "TEST_INCOMPLETE" : "CANDIDATE_SURVIVES_INITIAL_TESTS";
    await admin.query(`DROP SCHEMA view_probe CASCADE;
      DROP SCHEMA IF EXISTS view_probe_outside CASCADE;
      DROP SCHEMA public CASCADE;
      DROP SCHEMA structure_other CASCADE;
      DROP ROLE view_probe_reader, view_probe_owner, view_probe_base, structure_reader`);
    assert.deepEqual(await rows(admin, `SELECT nspname FROM pg_namespace
      WHERE nspname IN ('public','view_probe','view_probe_outside','structure_other')`), []);
    assert.deepEqual(await rows(admin, "SELECT oid FROM pg_roles WHERE rolname LIKE 'view_probe_%' OR rolname='structure_reader'"), []);
    assert.deepEqual(await rows(admin, "SELECT pid FROM pg_stat_activity WHERE backend_type='client backend' AND pid<>pg_backend_pid()"), []);
    emit("VIEWS_VERDICT", { cases: cases.length, counterexamples, unknown, verdict });
  });
}

withCluster(main).then(() => console.log("PERSISTENT_VIEWS_EXPERIMENT_COMPLETE")).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
