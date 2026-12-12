const assert = require("node:assert/strict");
const { withCluster } = require("./personal-continuity.cjs");
const { categories, guard, guardParams, discrepancy } = require("../scripts/personal-selective-queries.cjs");
const { fixture, inventorySQL, changes, cases } = require("./personal-category-structure.cjs");

const rows = async (client, sql, args) => (await client.query(sql, args)).rows;
const emit = record => console.log("LOCK_FIRST_EVIDENCE", JSON.stringify(record));
const names = guardParams[0];
const scanKeys = ["seq_scan", "idx_scan", "seq_tup_read", "idx_tup_fetch"];
const household = "00000000-0000-4000-8000-000000000100";
const read = categories.replaceAll("$1", "'" + household + "'").replaceAll("$2", "'[]'");
const pauseKey = 31822;
const gatedRead = `WITH gate AS MATERIALIZED (SELECT pg_advisory_xact_lock(${pauseKey}))
  SELECT result.* FROM gate CROSS JOIN (${read.trim().replace(/;$/, "")}) AS result`;
const lockTables = (mode, targets = names, suffix = "") =>
  "LOCK TABLE " + targets.map(name => "ONLY public." + name).join(", ") + " IN " + mode + " MODE" + suffix;
const lockCatalog = name => `LOCK TABLE ONLY pg_catalog.${name} IN SHARE MODE`;
const dropUnique = cases.find(([name]) => name === "drop unique")[1];
const ddlSwap = cases.find(([name]) => name === "replace schema name")[1];
const srx = "SHARE ROW EXCLUSIVE";
const sue = "SHARE UPDATE EXCLUSIVE";
const extraCases = [
  ["add unique", "ALTER TABLE public.tb_incomes ADD UNIQUE(household_id,id)"],
  ["drop primary key", "ALTER TABLE public.tb_incomes DROP CONSTRAINT tb_incomes_pkey"],
  ["create primary key", "ALTER TABLE public.tb_incomes DROP CONSTRAINT tb_incomes_pkey, ADD PRIMARY KEY(id)"],
  ["drop default", "ALTER TABLE public.tb_categories ALTER COLUMN is_active DROP DEFAULT",
    { setup: "ALTER TABLE public.tb_categories ALTER COLUMN is_active SET DEFAULT false" }],
  ["add check", "ALTER TABLE public.tb_categories ADD CONSTRAINT probe_check CHECK (is_active) NOT VALID"],
  ["drop check", "ALTER TABLE public.tb_categories DROP CONSTRAINT probe_check",
    { setup: "ALTER TABLE public.tb_categories ADD CONSTRAINT probe_check CHECK (is_active) NOT VALID" }],
];

async function declare(reader, sql) {
  const plans = [];
  const onNotice = notice => {
    if (notice.severity === "LOG" && notice.message === "plan:") plans.push(notice.detail);
  };
  await reader.query("SET LOCAL client_min_messages=log; SET LOCAL debug_print_plan=on");
  reader.on("notice", onNotice);
  try {
    await reader.query("DECLARE lock_first NO SCROLL CURSOR WITHOUT HOLD FOR " + sql);
  } finally {
    reader.off("notice", onNotice);
  }
  await reader.query("SET LOCAL debug_print_plan=off; SET LOCAL client_min_messages=notice");
  assert.equal(plans.length, 1);
  assert.match(plans[0], /^\s*\{PLANNEDSTMT\b/);
  return [...new Set([...plans[0].matchAll(/:rtekind\s+0\s+:relid\s+(\d+)\b/g)]
    .map(match => Number(match[1])))].sort((a, b) => a - b);
}

async function experiment(reader, ddl, observer) {
  for (const client of [reader, ddl, observer]) {
    await client.query("SET statement_timeout='10s'; SET search_path=pg_catalog");
  }
  assert.equal((await rows(observer, "SHOW server_version"))[0].server_version, "18.4");
  assert.equal((await rows(reader, "SHOW track_counts"))[0].track_counts, "on");
  await ddl.query("CREATE ROLE structure_reader");
  const [readerPid, ddlPid, observerPid] = await Promise.all([reader, ddl, observer].map(async client =>
    (await rows(client, "SELECT pg_backend_pid() AS pid"))[0].pid));
  const pids = [readerPid, ddlPid];
  const backend = () => rows(observer, `SELECT pid, state, wait_event, xact_start, backend_xid::text AS xid,
    backend_xmin::text AS xmin FROM pg_stat_activity WHERE pid=ANY($1::int[]) ORDER BY pid`, [pids]);
  const locks = () => rows(observer, `SELECT pid, locktype, relation::int AS oid,
    objid::int, classid::int, virtualtransaction AS vxid, virtualxid, mode, granted FROM pg_locks
    WHERE pid=ANY($1::int[]) ORDER BY pid, locktype, relation, mode`, [pids]);
  const verdict = async client => discrepancy((await rows(client, guard, guardParams))[0]);
  const begin = () => reader.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  const snapshot = async () => (await rows(reader, `SELECT pg_current_snapshot()::text AS snapshot,
    current_setting('transaction_read_only') AS readonly, current_setting('transaction_isolation') AS isolation`))[0];
  const identity = (client, targets = names, ids = []) => rows(client, inventorySQL, [targets, ids]);
  const compact = delta => ({
    added: delta.added, missing: delta.missing,
    modified: delta.modified.map(({ oid, fields }) => ({ oid, fields: Object.keys(fields) })),
  });
  const readerState = async () => (await backend()).find(entry => entry.pid === readerPid);
  const tracked = promise => {
    const track = {};
    track.done = promise.then(() => { track.result = { status: "complete" }; },
      error => { track.result = { status: "error", code: error.code }; });
    return track;
  };
  async function decision(waiter, blocker, operation) {
    const deadline = Date.now() + 4500;
    while (!operation.result) {
      const [result] = await rows(observer, "SELECT pg_blocking_pids($1) AS blockers", [waiter]);
      if (result.blockers.includes(blocker)) {
        const state = await locks();
        if (state.some(lock => lock.pid === waiter && !lock.granted)) return state;
      }
      assert(Date.now() < deadline || operation.result, "Expected lock wait or statement completion");
    }
    return null;
  }
  const clean = async () => {
    assert.deepEqual(await locks(), []);
    assert.deepEqual(await rows(reader, "SELECT name FROM pg_cursors WHERE name='lock_first'"), []);
  };

  await ddl.query(fixture);
  await reader.query("SET ROLE structure_reader");
  for (const [mode, command, error] of [
    ["SELECT only", lockTables(srx), "42501"],
    ["catalog SHARE", lockCatalog("pg_namespace"), "42501"],
  ]) {
    await begin();
    await assert.rejects(reader.query(command), { code: error });
    await reader.query("ROLLBACK");
    await clean();
    emit({ mode, permission: error });
  }
  await ddl.query("GRANT MAINTAIN ON ALL TABLES IN SCHEMA public TO structure_reader");
  await begin();
  await reader.query(lockTables(srx));
  await reader.query("ROLLBACK; RESET ROLE");
  await clean();
  emit({ mode: "SELECT and MAINTAIN", permission: "relation locks acquired" });

  for (const variant of ["previous commit", "waiting for commit", "early SELECT"]) {
    await ddl.query(fixture);
    const before = await identity(observer);
    await ddl.query("BEGIN");
    const [{ xid }] = await rows(ddl, "SELECT pg_current_xact_id()::text AS xid");
    if (variant !== "early SELECT") await ddl.query(dropUnique);
    if (variant === "previous commit") await ddl.query("COMMIT");
    await begin();
    await reader.query("SET LOCAL lock_timeout='6s'");
    await reader.query("SHOW transaction_read_only");
    const afterUtility = await readerState();
    assert.equal(afterUtility.xmin, null);
    let previous;
    if (variant === "early SELECT") {
      previous = await snapshot();
      assert.equal(await verdict(reader), null);
      await ddl.query(dropUnique);
      await ddl.query("COMMIT");
    }
    const firstOid = before.find(row => row.relname === names[0]).oid;
    await reader.query(lockTables(srx, [names[0]]));
    const firstLock = (await locks()).find(lock => lock.pid === readerPid && lock.oid === firstOid && lock.granted);
    assert(firstLock);
    const acquisition = tracked(reader.query(lockTables(srx, names.slice(1))));
    let waiting, whileWaiting;
    if (variant === "waiting for commit") {
      waiting = await decision(readerPid, ddlPid, acquisition);
      assert(waiting);
      // Name resolution can register a catalog snapshot while LOCK is waiting.
      // Only the DDL XID and the guard establish whether the validation snapshot is stale.
      whileWaiting = await readerState();
      await ddl.query("COMMIT");
    }
    await acquisition.done;
    assert.equal(acquisition.result.status, "complete");
    const acquired = (await locks()).filter(lock => lock.pid === readerPid && lock.mode === "ShareRowExclusiveLock");
    assert.deepEqual(acquired.map(lock => lock.oid).sort((a, b) => a - b), before.map(row => row.oid));
    const afterLocks = await readerState();
    const firstValidationSnapshot = await snapshot();
    const afterSnapshot = await readerState();
    assert.notEqual(afterSnapshot.xmin, null);
    const [{ visible }] = await rows(reader, "SELECT pg_visible_in_snapshot($1::xid8,$2::pg_snapshot) AS visible",
      [xid, firstValidationSnapshot.snapshot]);
    const checked = await verdict(reader);
    const freshGuard = await verdict(observer);
    const readerContract = await identity(reader);
    const live = await identity(observer);
    assert.deepEqual(live.map(row => row.oid), before.map(row => row.oid));
    await reader.query("ROLLBACK");
    await clean();
    emit({ variant, readerPid, ddlPid, xid, afterUtility, firstLock, waiting: waiting?.filter(lock => !lock.granted),
      whileWaiting, acquired, afterLocks, firstValidationSnapshot, afterSnapshot, previous, visible, checked, freshGuard,
      readerContract: changes(before, readerContract), live: changes(before, live) });
    const mismatch = ["UNIQUE_CONTRACT_MISMATCH", "tb_expenses"];
    if (previous) assert.equal(firstValidationSnapshot.snapshot, previous.snapshot);
    assert.equal(visible, variant !== "early SELECT");
    assert.deepEqual(checked, variant === "early SELECT" ? null : mismatch);
    assert.deepEqual(freshGuard, mismatch);
  }

  const addFk = cases.find(([name]) => name === "add foreign key");
  const enumLabel = cases.find(([name]) => name === "enum label");
  const matrix = [...cases, ...extraCases].map(test => ({ test, mode: srx, phase: "after DECLARE" }));
  matrix.push(
    { test: ["no DDL", "SELECT 1"], mode: srx, phase: "after guard" },
    { test: ["drop unique", dropUnique], mode: srx, phase: "after locks" },
    { test: ["drop unique", dropUnique], mode: srx, phase: "after guard" },
    { test: ["drop unique", dropUnique], mode: srx, phase: "during FETCH" },
    { test: addFk, mode: sue, phase: "after guard" },
    { test: addFk, mode: "SHARE", phase: "after guard" },
    { test: addFk, mode: "ACCESS SHARE", phase: "after guard" },
    { test: ["replace schema before DECLARE", ddlSwap, { mismatch: true }], mode: srx, phase: "after guard" },
    { test: ["replace schema", ddlSwap], mode: srx, phase: "after guard", catalog: "pg_namespace" },
    { test: ["unrelated schema", "CREATE SCHEMA structure_other_new"], mode: srx, phase: "after guard", catalog: "pg_namespace" },
    { test: ["unrelated table", "ALTER TABLE structure_other.fixture ADD COLUMN changed int"], mode: srx, phase: "after guard", catalog: "pg_namespace" },
    { test: enumLabel, mode: srx, phase: "after guard", catalog: "pg_enum" },
    { test: ["unrelated enum", "ALTER TYPE structure_other.outside_enum ADD VALUE 'second'"], mode: srx, phase: "after guard", catalog: "pg_enum" },
  );

  for (const { test: [name, sql, options = {}], mode, phase, catalog } of matrix) {
    await ddl.query(fixture);
    if (options.mismatch) {
      await ddl.query("DROP TABLE structure_other.tb_categories");
      for (const table of names) {
        await ddl.query(`CREATE TABLE structure_other.${table} (LIKE public.${table})`);
      }
    }
    if (name === "unrelated schema") await ddl.query("DROP SCHEMA IF EXISTS structure_other_new");
    if (options.setup) await ddl.query(options.setup);
    if (options.ordinary && mode !== "ACCESS SHARE") {
      await ddl.query("GRANT MAINTAIN ON ALL TABLES IN SCHEMA public TO structure_reader");
    }
    if (options.ordinary) await reader.query("SET ROLE structure_reader");
    const targets = options.partition ? [...names, "probe_parent", "probe_attached", "probe_partition"] : names;
    const original = await identity(observer, targets);
    const originals = original.map(row => row.oid);
    const alternates = (await rows(observer, `SELECT c.oid::int AS oid FROM pg_class c JOIN pg_namespace n
      ON n.oid=c.relnamespace WHERE n.nspname='structure_other' AND c.relname=ANY($1::text[]) ORDER BY c.oid`,
    [names])).map(row => row.oid);
    const measured = [...originals, ...alternates].sort((a, b) => a - b);
    const expected = original.filter(row => names.includes(row.relname)).map(row => row.oid);
    if (!options.concurrent) await ddl.query("BEGIN");
    const start = Date.now();
    await begin();
    if (catalog) await reader.query(lockCatalog(catalog));
    await reader.query(lockTables(mode, targets));
    if (mode !== "ACCESS SHARE") await reader.query(lockTables("ACCESS SHARE", targets));
    const acquired = (await locks()).filter(lock => lock.pid === readerPid &&
      (originals.includes(lock.oid) || lock.mode === "ShareLock"));
    assert.deepEqual([...new Set(acquired.filter(lock => originals.includes(lock.oid)).map(lock => lock.oid))]
      .sort((a, b) => a - b), originals);
    const beforeSnapshot = await readerState();
    assert.equal(beforeSnapshot.xmin, null);
    const peer = await rows(observer, "SELECT id FROM public.tb_categories");
    assert.equal(peer.length, 1, "The lock sequence must admit a plain reader before DDL queues");
    let operation, contested;
    async function startDdl() {
      operation = tracked(ddl.query(sql));
      contested = await decision(ddlPid, readerPid, operation);
      if (!contested && !options.concurrent) {
        await ddl.query(operation.result.status === "complete" ? "COMMIT" : "ROLLBACK");
      }
    }
    if (phase === "after locks") await startDdl();
    const first = await snapshot();
    assert.equal(first.readonly, "on");
    assert.equal(first.isolation, "repeatable read");
    const inspection = await identity(reader, targets, originals);
    assert.equal(await verdict(reader), null);
    if (phase === "after guard") await startDdl();
    const readStats = () => rows(reader, `SELECT relid::int AS oid, seq_scan::int, coalesce(idx_scan,0)::int AS idx_scan,
      seq_tup_read::int, coalesce(idx_tup_fetch,0)::int AS idx_tup_fetch FROM pg_stat_xact_all_tables
      WHERE relid=ANY($1::oid[]) ORDER BY relid`, [measured]);
    const deltas = (before, after) => after.map((entry, index) => {
      assert.equal(entry.oid, before[index].oid);
      return { oid: entry.oid, ...Object.fromEntries(scanKeys.map(key => [key, entry[key] - before[index][key]])) };
    }).filter(entry => scanKeys.some(key => entry[key] !== 0));
    const prior = await readStats();
    let bound, result, fetchDelta;
    if (options.mismatch) {
      bound = await declare(reader, read);
      assert.deepEqual(bound, alternates);
      assert.notDeepEqual(bound, expected);
      fetchDelta = deltas(prior, await readStats());
      assert.deepEqual(fetchDelta, []);
      result = "aborted before FETCH";
    } else {
      if (phase === "during FETCH") await observer.query("SELECT pg_advisory_lock($1)", [pauseKey]);
      bound = await declare(reader, phase === "during FETCH" ? gatedRead : read);
      assert.deepEqual(bound, expected);
      assert.deepEqual(deltas(prior, await readStats()), []);
      if (phase === "after DECLARE") await startDdl();
      if (phase === "during FETCH") {
        let selected;
        const fetch = tracked(rows(reader, "FETCH ALL FROM lock_first").then(data => { selected = data; }));
        assert(await decision(readerPid, observerPid, fetch));
        await startDdl();
        assert(contested);
        await observer.query("SELECT pg_advisory_unlock($1)", [pauseKey]);
        await fetch.done;
        assert.equal(fetch.result.status, "complete");
        result = selected[0].direct_count;
        fetchDelta = deltas(prior, await readStats());
      }
      // An open cursor can be fetched without resolving its relations again. Avoid auxiliary
      // guard queries while the competing DDL is waiting on this transaction.
      if (phase !== "during FETCH" && (!contested || (name === "drop unique" && phase !== "after DECLARE"))) {
        const resultRows = await rows(reader, "FETCH ALL FROM lock_first").catch(error => [{ error: error.code }]);
        result = resultRows[0]?.error ?? resultRows[0]?.direct_count;
        if (!resultRows[0]?.error) fetchDelta = deltas(prior, await readStats());
      }
      if (fetchDelta) {
        assert(fetchDelta.every(row => expected.includes(row.oid)));
        if (result === "1") {
          assert.deepEqual(fetchDelta.map(row => row.oid), expected);
          assert(fetchDelta.every(row => row.seq_tup_read > 0 || row.idx_tup_fetch > 0));
        }
      }
    }
    const atRead = await identity(observer, targets, originals);
    if (name === "drop unique") {
      assert(contested, "The UNIQUE change must wait through the protected phase");
      if (phase !== "after DECLARE") assert.equal(result, "1");
    }
    if (name === "no DDL") assert.equal(result, "1");
    if (contested) assert.equal(operation.result, undefined);
    await reader.query("ROLLBACK");
    const readerMs = Date.now() - start;
    await operation.done;
    if (contested && !options.concurrent) await ddl.query(operation.result.status === "complete" ? "COMMIT" : "ROLLBACK");
    if (options.ordinary) await reader.query("RESET ROLE");
    const after = await identity(observer, targets, originals);
    await clean();
    const delta = changes(inspection, after);
    emit({ name, phase, mode, catalog, beforeSnapshot, snapshot: first.snapshot, readerPid, ddlPid, originals, acquired,
      ddlWait: contested?.filter(lock => !lock.granted || (lock.pid === ddlPid && lock.oid !== null)),
      ddl: operation.result, bound, result, fetchDelta, readerMs, peerRows: peer.length,
      during: compact(changes(inspection, atRead)), after: compact(delta), freshGuard: await verdict(observer) });
    if (phase !== "after DECLARE" || catalog) emit({ contract: name, phase, mode, catalog, delta });
    assert.notEqual(operation.result.code, "57014", "DDL timed out before release");
    if (options.mismatch) assert(alternates.every(oid => atRead.some(row => row.oid === oid && row.schema === "public")));
  }

  for (const kind of ["timeout", "cancel", "inverse order"]) {
    await ddl.query(fixture);
    await ddl.query("BEGIN; LOCK TABLE public.tb_expenses IN ACCESS EXCLUSIVE MODE");
    await begin();
    if (kind === "inverse order") {
      await reader.query(lockCatalog("pg_namespace"));
      const inverse = tracked(ddl.query("ALTER SCHEMA public RENAME TO structure_saved"));
      const waited = await decision(ddlPid, readerPid, inverse);
      assert(waited);
      await assert.rejects(reader.query(lockTables(srx, ["tb_expenses"], " NOWAIT")), { code: "55P03" });
      await reader.query("ROLLBACK");
      await inverse.done;
      assert.equal(inverse.result.status, "complete");
      await ddl.query("ROLLBACK");
      emit({ kind, code: "55P03", wait: waited.filter(lock => !lock.granted) });
    } else {
      if (kind === "timeout") await reader.query("SET LOCAL lock_timeout='2s'");
      const race = tracked(reader.query(lockTables(srx)));
      const waited = await decision(readerPid, ddlPid, race);
      assert(waited);
      if (kind === "cancel") assert.equal((await rows(observer, "SELECT pg_cancel_backend($1) AS ok", [readerPid]))[0].ok, true);
      await race.done;
      assert.equal(race.result.code, kind === "cancel" ? "57014" : "55P03");
      await assert.rejects(reader.query("SELECT 1"), { code: "25P02" });
      await reader.query("ROLLBACK");
      await ddl.query("ROLLBACK");
      emit({ kind, code: race.result.code, wait: waited.filter(lock => !lock.granted) });
    }
    await clean();
  }
  emit({ readers: [readerPid, ddlPid], observerPid, locksAfterRollback: await locks() });
}

withCluster(async using => {
  await using("postgres", reader => using("postgres", ddl => using("postgres", observer =>
    experiment(reader, ddl, observer))));
  console.log("LOCK_FIRST_EXPERIMENT_COMPLETE");
}).catch(error => { console.error(error); process.exitCode = 1; });
