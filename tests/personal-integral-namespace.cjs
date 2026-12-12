const assert = require("node:assert/strict");
const { performance } = require("node:perf_hooks");
const { withCluster } = require("./personal-continuity.cjs");
const { categories, guard, guardParams, discrepancy } = require("../scripts/personal-selective-queries.cjs");
const { fixture, inventorySQL, changes } = require("./personal-category-structure.cjs");

const names = guardParams[0];
const begin = "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY";
const namespaceLock = "LOCK TABLE ONLY pg_catalog.pg_namespace IN SHARE MODE";
const relationTargets = names.map(name => "ONLY public." + name).join(", ");
const relationLock = "LOCK TABLE " + relationTargets + " IN SHARE ROW EXCLUSIVE MODE";
const readLock = "LOCK TABLE " + relationTargets + " IN ACCESS SHARE MODE";
const household = "00000000-0000-4000-8000-000000000100";
const query = categories.replaceAll("$1", "'" + household + "'").replaceAll("$2", "'[]'");
const rename = "ALTER SCHEMA public RENAME TO structure_saved";
const replaceSchema = rename + "; CREATE SCHEMA public; " +
  names.map(name => `CREATE TABLE public.${name} (LIKE structure_saved.${name})`).join("; ");
const rows = async (client, sql, args) => (await client.query(sql, args)).rows;
const emit = record => console.log("INTEGRAL_NAMESPACE_EVIDENCE", JSON.stringify(record));
const now = () => Math.round(performance.now());

function launch(client, sql) {
  const operation = { started: now() };
  operation.done = client.query(sql).then(
    () => { operation.result = { status: "complete", at: now() }; },
    error => { operation.result = { status: "error", code: error.code, at: now() }; },
  );
  return operation;
}

async function cursorOids(reader) {
  const plans = [];
  const noticeHandler = notice => {
    if (notice.severity === "LOG" && notice.message === "plan:") plans.push(notice.detail);
  };
  await reader.query("SET LOCAL client_min_messages=log; SET LOCAL debug_print_plan=on");
  reader.on("notice", noticeHandler);
  try {
    await reader.query("DECLARE integral_read NO SCROLL CURSOR WITHOUT HOLD FOR " + query);
  } finally {
    reader.off("notice", noticeHandler);
  }
  await reader.query("SET LOCAL debug_print_plan=off; SET LOCAL client_min_messages=notice");
  assert.equal(plans.length, 1);
  assert.match(plans[0], /^\s*\{PLANNEDSTMT\b/);
  return [...new Set([...plans[0].matchAll(/:rtekind\s+0\s+:relid\s+(\d+)\b/g)]
    .map(match => Number(match[1])))].sort((a, b) => a - b);
}

async function experiment(reader, ddl, observer, queued, connect) {
  async function configure(client) {
    await client.query("SET statement_timeout='10s'; SET search_path=pg_catalog");
    return (await rows(client, "SELECT pg_backend_pid() AS pid"))[0].pid;
  }
  const [readerPid, ddlPid, observerPid, ...queuedPids] = await Promise.all(
    [reader, ddl, observer, ...queued].map(configure),
  );
  assert.equal((await rows(observer, "SHOW server_version"))[0].server_version, "18.4");
  assert.equal((await rows(reader, "SHOW track_counts"))[0].track_counts, "on");
  const pids = [readerPid, ddlPid, ...queuedPids];
  const locks = (selected = pids) => rows(observer, `SELECT pid,locktype,relation::int AS oid,mode,granted,
    virtualtransaction AS vxid FROM pg_locks WHERE pid=ANY($1::int[]) ORDER BY pid,relation,mode`, [selected]);
  const backend = async pid => (await rows(observer, `SELECT pid,wait_event,state,backend_xmin::text AS xmin,
    backend_xid::text AS xid,xact_start FROM pg_stat_activity WHERE pid=$1`, [pid]))[0];
  const guardResult = async client => discrepancy((await rows(client, guard, guardParams))[0]);
  const inventory = (client, oids = []) => rows(client, inventorySQL, [names, oids]);
  const snapshot = async () => (await rows(reader, `SELECT pg_current_snapshot()::text AS snapshot,
    current_setting('transaction_read_only') AS readonly, current_setting('transaction_isolation') AS isolation`))[0];
  const reset = () => ddl.query(fixture);
  const clean = async () => {
    assert.deepEqual(await locks(), []);
    assert.deepEqual(await rows(reader, "SELECT name FROM pg_cursors WHERE name='integral_read'"), []);
  };
  const wait = async (pid, blocker, operation) => {
    const deadline = now() + 4500;
    while (!operation.result) {
      const [check] = await rows(observer, "SELECT pg_blocking_pids($1) AS blockers", [pid]);
      if (check.blockers.includes(blocker)) {
        const state = await locks([...new Set([...pids, pid, blocker])]);
        if (state.some(lock => lock.pid === pid && !lock.granted)) return { observedAt: now(), blockers: check.blockers, locks: state };
      }
      assert(now() < deadline || operation.result, "Expected lock wait or completion");
    }
    return null;
  };
  const relevant = (state, blocker) => state.filter(lock =>
    !lock.granted || lock.pid === blocker && lock.locktype === "relation" && lock.mode !== "AccessShareLock");
  const stats = oids => rows(reader, `SELECT relid::int AS oid,seq_scan::int,seq_tup_read::int,
      coalesce(idx_scan,0)::int AS idx_scan,coalesce(idx_tup_fetch,0)::int AS idx_tup_fetch
    FROM pg_stat_xact_all_tables WHERE relid=ANY($1::oid[]) ORDER BY relid`, [oids]);
  const deltas = (before, after) => {
    assert.deepEqual(after.map(row => row.oid), before.map(row => row.oid));
    return after.map((row, index) => ({ oid: row.oid, seq_scan: row.seq_scan - before[index].seq_scan,
      seq_tup_read: row.seq_tup_read - before[index].seq_tup_read, idx_scan: row.idx_scan - before[index].idx_scan,
      idx_tup_fetch: row.idx_tup_fetch - before[index].idx_tup_fetch }))
      .filter(row => row.seq_scan || row.seq_tup_read || row.idx_scan || row.idx_tup_fetch);
  };

  await ddl.query("CREATE ROLE structure_reader");
  await reset();
  const roleInfo = () => rows(reader, `SELECT current_user AS role,session_user AS session_role,r.rolsuper,r.rolbypassrls,
      pg_get_userbyid(c.relowner) AS catalog_owner,
      has_table_privilege(c.oid,'MAINTAIN') AS catalog_maintain
    FROM pg_roles r CROSS JOIN pg_class c WHERE r.rolname=current_user AND c.oid='pg_namespace'::regclass`);
  emit({ control: "local role", role: (await roleInfo())[0] });
  await reader.query(begin);
  await reader.query(namespaceLock);
  const nsOid = (await locks()).find(lock => lock.pid === readerPid && lock.mode === "ShareLock").oid;
  await reader.query("ROLLBACK; SET ROLE structure_reader");
  emit({ control: "ordinary role", role: (await roleInfo())[0] });
  for (const [command, code] of [[namespaceLock, "42501"], [relationLock, "42501"]]) {
    await reader.query(begin);
    await assert.rejects(reader.query(command), { code });
    await reader.query("ROLLBACK");
    emit({ control: "ordinary permission", command, code });
  }
  await ddl.query("GRANT MAINTAIN ON ALL TABLES IN SCHEMA public TO structure_reader");
  await reader.query(begin);
  await reader.query(relationLock);
  await reader.query("ROLLBACK");
  await reader.query(begin);
  await assert.rejects(reader.query(namespaceLock), { code: "42501" });
  await reader.query("ROLLBACK; RESET ROLE");
  emit({ control: "ordinary role with table MAINTAIN", relations: "acquired", catalog: "42501" });
  await reader.query(begin);
  await assert.rejects(reader.query("LOCK SCHEMA public IN SHARE MODE"), { code: "42601" });
  await reader.query("ROLLBACK");
  await reader.query(begin);
  await assert.rejects(reader.query("SELECT oid FROM pg_namespace WHERE nspname='public' FOR UPDATE"), { code: "25006" });
  await reader.query("ROLLBACK");
  emit({ control: "SQL object and catalog row", lockSchema: "42601", rowForUpdate: "25006" });
  await clean();

  async function protect(prior) {
    const started = now();
    await reader.query(begin);
    await reader.query("SET LOCAL lock_timeout='6s'");
    const catalog = launch(reader, namespaceLock);
    let catalogWait;
    if (prior) {
      catalogWait = await wait(readerPid, ddlPid, catalog);
      assert(catalogWait);
      prior.waiting = await backend(readerPid);
      await ddl.query("COMMIT");
      prior.committed = now();
    }
    await catalog.done;
    assert.equal(catalog.result.status, "complete");
    const afterCatalog = await backend(readerPid);
    await reader.query(relationLock);
    await reader.query(readLock);
    const relationsAt = now();
    const beforeSnapshot = await backend(readerPid);
    assert.equal(beforeSnapshot.xmin, null);
    const held = relevant(await locks(), readerPid);
    const first = await snapshot();
    assert.equal(first.readonly, "on");
    assert.equal(first.isolation, "repeatable read");
    const afterSnapshot = await backend(readerPid);
    assert.notEqual(afterSnapshot.xmin, null);
    if (prior) {
      const [visibility] = await rows(reader, "SELECT pg_visible_in_snapshot($1::xid8,$2::pg_snapshot) AS visible",
        [prior.xid, first.snapshot]);
      assert.equal(visibility.visible, true);
    }
    const structures = await inventory(reader);
    const oids = structures.map(row => row.oid);
    assert.equal(oids.length, 4);
    assert.deepEqual(held.filter(lock => lock.mode === "ShareRowExclusiveLock").map(lock => lock.oid), oids);
    assert(held.some(lock => lock.oid === nsOid && lock.mode === "ShareLock" && lock.granted));
    assert.equal(await guardResult(reader), null);
    const guardAt = now();
    const beforeRead = await stats(oids);
    const bound = await cursorOids(reader);
    const boundAt = now();
    assert.deepEqual(bound, oids);
    assert.deepEqual(deltas(beforeRead, await stats(oids)), []);
    return { structures, oids, beforeRead, bound, boundAt, guardAt, relationsAt, started,
      catalogAt: catalog.result.at, beforeSnapshot, afterCatalog, first, afterSnapshot,
      held, prior, catalogWait: catalogWait && relevant(catalogWait.locks, ddlPid) };
  }

  async function fetchAndClose(run) {
    const before = now();
    const [result] = await rows(reader, "FETCH ALL FROM integral_read");
    const fetchedAt = now();
    assert.equal(result.direct_count, "1");
    const delta = deltas(run.beforeRead, await stats(run.oids));
    assert.deepEqual(delta.map(row => row.oid), run.oids);
    assert(delta.every(row => row.seq_tup_read > 0 || row.idx_tup_fetch > 0));
    await reader.query("CLOSE integral_read");
    assert((await locks()).some(lock =>
      lock.pid === readerPid && lock.oid === nsOid && lock.mode === "ShareLock" && lock.granted));
    return { fetchStartedAt: before, fetchedAt, closedAt: now(), directCount: result.direct_count, delta };
  }

  await ddl.query("BEGIN; ALTER SCHEMA structure_other RENAME TO integral_prior");
  const [prior] = await rows(ddl, "SELECT pg_current_xact_id()::text AS xid");
  let run = await protect(prior);
  const priorRead = await fetchAndClose(run);
  await reader.query("ROLLBACK");
  await clean();
  emit({ control: "DDL before namespace lock", ...run, structures: undefined, beforeRead: undefined, ...priorRead });
  await ddl.query("DROP SCHEMA integral_prior CASCADE");

  // NamespaceCreate releases its catalog lock before commit. Observe that distinction.
  await reset();
  await ddl.query("BEGIN; CREATE SCHEMA integral_created_prior");
  run = await protect();
  const beforeCreateCommit = await rows(observer, "SELECT oid FROM pg_namespace WHERE nspname='integral_created_prior'");
  assert.deepEqual(beforeCreateCommit, []);
  await ddl.query("COMMIT");
  const created = await rows(observer, "SELECT oid FROM pg_namespace WHERE nspname='integral_created_prior'");
  assert.equal(created.length, 1);
  const creationRead = await fetchAndClose(run);
  await reader.query("ROLLBACK");
  await clean();
  emit({ control: "schema insert before lock, commit during protection", schemaOid: created[0].oid,
    expected: run.oids, bound: run.bound, first: run.first, ...creationRead });
  await ddl.query("DROP SCHEMA integral_created_prior");

  const matrix = [
    ["rename public", rename, nsOid],
    ["new public and four substitutes", replaceSchema, nsOid],
    ["rename target", "ALTER TABLE public.tb_categories RENAME TO probe_renamed", "tb_categories"],
    ["replace target", "DROP TABLE public.tb_categories CASCADE; CREATE TABLE public.tb_categories(id uuid)", "tb_categories"],
    ["required target structure", "ALTER TABLE public.tb_expenses DROP CONSTRAINT tb_expenses_household_id_id_key", "tb_expenses"],
    ["create unrelated schema", "CREATE SCHEMA integral_unrelated", nsOid],
    ["drop unrelated schema", "DROP SCHEMA structure_other CASCADE", nsOid],
    ["rename unrelated schema", "ALTER SCHEMA structure_other RENAME TO integral_renamed", nsOid],
    ["alter unrelated table", "ALTER TABLE structure_other.fixture ADD COLUMN changed int", null],
    ["create table in unrelated schema", "CREATE TABLE structure_other.created(id int)", null],
    ["first temporary table in session", "CREATE TEMP TABLE integral_temp(id int)", nsOid],
    ["rename auxiliary collation", "ALTER COLLATION public.probe_coll RENAME TO integral_coll", null],
    ["change auxiliary enum", "ALTER TYPE public.probe_enum ADD VALUE 'second'", null],
  ];
  for (const [name, sql, expectedWait] of matrix) {
    await reset();
    await ddl.query("DROP SCHEMA IF EXISTS integral_unrelated CASCADE; DROP SCHEMA IF EXISTS integral_renamed CASCADE");
    run = await protect();
    const operation = launch(ddl, sql);
    const waiting = await wait(ddlPid, readerPid, operation);
    assert.equal(Boolean(waiting), expectedWait !== null, name);
    if (waiting) {
      const oid = typeof expectedWait === "string" ? run.structures.find(row => row.relname === expectedWait).oid : expectedWait;
      const mode = oid === nsOid ? "RowExclusiveLock" : "AccessExclusiveLock";
      assert(waiting.locks.some(lock => lock.pid === ddlPid && lock.oid === oid && lock.mode === mode && !lock.granted));
    } else assert.equal(operation.result.status, "complete");
    const during = changes(run.structures, await inventory(observer, run.oids));
    if (waiting) assert.deepEqual(during, { missing: [], added: [], modified: [] });
    const reading = await fetchAndClose(run);
    if (waiting) assert.equal(operation.result, undefined, "DDL must wait after FETCH and CLOSE");
    await reader.query("ROLLBACK");
    const releasedAt = now();
    await operation.done;
    assert.equal(operation.result.status, "complete");
    const afterRollback = changes(run.structures, await inventory(observer, run.oids));
    await clean();
    emit({ name, readerPid, ddlPid, observerPid, expected: run.oids, bound: run.bound,
      catalogAt: run.catalogAt, relationsAt: run.relationsAt, beforeSnapshot: run.beforeSnapshot,
      first: run.first, afterSnapshot: run.afterSnapshot, guardAt: run.guardAt, boundAt: run.boundAt,
      held: run.held, wait: waiting && relevant(waiting.locks, readerPid), reading, during, afterRollback,
      guardAfter: await guardResult(observer), heldMs: releasedAt - run.catalogAt,
      waitObservedMs: waiting && releasedAt - waiting.observedAt, ddlMs: operation.result.at - operation.started });
  }

  await reset();
  run = await protect();
  const queueClients = [ddl, ...queued];
  const queuePids = [ddlPid, ...queuedPids];
  const operations = queueClients.map((client, index) => launch(client, "CREATE SCHEMA integral_queue_" + index));
  const waiters = await Promise.all(operations.map((operation, index) => wait(queuePids[index], readerPid, operation)));
  assert(waiters.every(Boolean));
  const simultaneous = (await locks()).filter(lock =>
    queuePids.includes(lock.pid) && lock.oid === nsOid && !lock.granted);
  assert.equal(simultaneous.length, operations.length);
  await fetchAndClose(run);
  assert(operations.every(operation => !operation.result));
  await reader.query("ROLLBACK");
  const queueRelease = now();
  await Promise.all(operations.map(operation => operation.done));
  assert(operations.every(operation => operation.result.status === "complete"));
  await clean();
  emit({ control: "simultaneous unrelated DDL", count: simultaneous.length, simultaneous,
    heldMs: queueRelease - run.catalogAt,
    observedMs: waiters.map(waiter => queueRelease - waiter.observedAt),
    ddlMs: operations.map(operation => operation.result.at - operation.started) });

  for (const kind of ["timeout", "cancel", "catalog first inversion", "relations first inversion"]) {
    await reset();
    const forward = kind === "catalog first inversion";
    const inverse = kind === "relations first inversion";
    await ddl.query("BEGIN");
    await ddl.query(forward ? relationLock : "ALTER SCHEMA structure_other RENAME TO integral_pending");
    await reader.query(begin);
    if (forward || inverse) {
      await reader.query(forward ? namespaceLock : relationLock);
      const opposing = launch(ddl, forward ? rename : relationLock);
      const observed = await wait(ddlPid, readerPid, opposing);
      assert(observed);
      await assert.rejects(reader.query((forward ? relationLock : namespaceLock) + " NOWAIT"), { code: "55P03" });
      await reader.query("ROLLBACK");
      await opposing.done;
      assert.equal(opposing.result.status, "complete");
      await ddl.query("ROLLBACK");
      emit({ control: kind, code: "55P03", locks: relevant(observed.locks, readerPid) });
    } else {
      if (kind === "timeout") await reader.query("SET LOCAL lock_timeout='3s'");
      const pending = launch(reader, namespaceLock);
      const observed = await wait(readerPid, ddlPid, pending);
      assert(observed);
      if (kind === "cancel") {
        assert.equal((await rows(observer, "SELECT pg_cancel_backend($1) AS ok", [readerPid]))[0].ok, true);
      }
      await pending.done;
      assert.equal(pending.result.code, kind === "timeout" ? "55P03" : "57014");
      await assert.rejects(reader.query("SELECT 1"), { code: "25P02" });
      await reader.query("ROLLBACK");
      await ddl.query("ROLLBACK");
      emit({ control: kind, code: pending.result.code, locks: relevant(observed.locks, ddlPid) });
    }
    await clean();
  }

  const disconnected = await connect("postgres");
  let ended = false;
  try {
    const pid = await configure(disconnected);
    await disconnected.query(begin);
    await disconnected.query(namespaceLock);
    await disconnected.query(relationLock);
    const pending = launch(ddl, "CREATE SCHEMA integral_disconnect");
    const observed = await wait(ddlPid, pid, pending);
    assert(observed);
    await disconnected.end();
    ended = true;
    await pending.done;
    assert.equal(pending.result.status, "complete");
    assert.deepEqual(await locks([...pids, pid]), []);
    emit({ control: "disconnect releases locks", pid, locks: relevant(observed.locks, pid) });
  } finally {
    if (!ended) await disconnected.end();
  }
  await clean();
}

withCluster(async (using, connect) => {
  await using("postgres", reader => using("postgres", ddl => using("postgres", observer =>
    using("postgres", first => using("postgres", second =>
      experiment(reader, ddl, observer, [first, second], connect))))));
  console.log("INTEGRAL_NAMESPACE_EXPERIMENT_COMPLETE");
}).catch(error => { console.error(error); process.exitCode = 1; });
