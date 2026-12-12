const assert = require("node:assert/strict");
const { withCluster } = require("./personal-continuity.cjs");

assert(!Object.keys(process.env).some(name =>
  /^(PG|SUPABASE|VERCEL|DATABASE_URL$|POSTGRES|NEXT_PUBLIC_SUPABASE)/i.test(name)));
const begin = "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY";
const namespaceLock = "LOCK TABLE ONLY pg_catalog.pg_namespace IN SHARE MODE";
const targets = `LOCK TABLE ONLY public.tb_categories, ONLY public.tb_expense_items,
  ONLY public.tb_expenses, ONLY public.tb_incomes IN SHARE ROW EXCLUSIVE MODE`;
const catalogs = `LOCK TABLE ONLY pg_catalog.pg_namespace, ONLY pg_catalog.pg_class,
  ONLY pg_catalog.pg_attribute, ONLY pg_catalog.pg_constraint, ONLY pg_catalog.pg_index,
  ONLY pg_catalog.pg_inherits, ONLY pg_catalog.pg_collation, ONLY pg_catalog.pg_database IN SHARE MODE`;
const identitySql = `SELECT n.oid::int AS namespace, c.relname AS name, c.oid::int AS oid,
  c.relkind AS kind, c.relispartition AS partition,
  EXISTS(SELECT FROM pg_catalog.pg_inherits h WHERE c.oid IN (h.inhrelid,h.inhparent)) AS inherits
  FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relname IN ('tb_categories','tb_expense_items','tb_expenses','tb_incomes')
  ORDER BY c.relname`;
const mono = () => Number(process.hrtime.bigint() / 1000000n);
const tracked = promise => promise.then(result => ({ result }), error => ({ error }));
const rows = async (client, sql, args) => (await client.query(sql, args)).rows;
const emit = (scenario, evidence) => console.log("NAMESPACE_EVIDENCE", JSON.stringify({ scenario, ...evidence }));

async function experiment(observer, reader, ddl) {
  for (const client of [reader, ddl, observer]) await client.query("SET statement_timeout = '7s'");
  const pid = async client => (await rows(client, "SELECT pg_backend_pid() AS pid"))[0].pid;
  const readerPid = await pid(reader);
  const ddlPid = await pid(ddl);
  const lockRows = () => rows(observer, `SELECT pid, locktype, relation::regclass::text AS relation, mode, granted
    FROM pg_locks WHERE pid IN ($1,$2) AND locktype IN ('relation','object')
    ORDER BY pid, granted, relation, mode`, [readerPid, ddlPid]);

  async function waitForLock(waiter, blocker) {
    const deadline = mono() + 3500;
    do {
      const [{ blockers }] = await rows(observer, "SELECT pg_blocking_pids($1) AS blockers", [waiter]);
      if (blockers.includes(blocker)) {
        const locks = await lockRows();
        if (locks.some(lock => lock.pid === waiter && !lock.granted)) return locks;
      }
    } while (mono() < deadline);
    throw Error("Expected lock wait was not observed");
  }
  const identities = client => rows(client, identitySql);
  const snapshot = async () => (await rows(reader,
    "SELECT pg_current_snapshot()::text AS snapshot, current_setting('transaction_read_only') AS readonly"))[0];
  const read = async () => (await rows(reader, "SELECT tableoid::int AS oid, id FROM public.tb_categories"))[0];

  await observer.query(`
    CREATE TABLE public.tb_categories(id int PRIMARY KEY);
    INSERT INTO public.tb_categories VALUES (1);
    CREATE INDEX namespace_probe_drop ON public.tb_categories(id);
    CREATE TABLE public.tb_expense_items(id int);
    CREATE TABLE public.tb_expenses(id int);
    CREATE TABLE public.tb_incomes(id int);
    CREATE TABLE public.unrelated(id int);
    CREATE TABLE public.child(id int NOT NULL);
    CREATE SCHEMA foreign_scope;
    CREATE TABLE foreign_scope.unrelated(id int);
    CREATE SCHEMA probe_replacement;
    CREATE TABLE probe_replacement.tb_categories(id int);
    INSERT INTO probe_replacement.tb_categories VALUES (2);
    CREATE TABLE foreign_scope.partitioned(id int) PARTITION BY RANGE (id);
    CREATE TABLE foreign_scope.partition_child(id int)
  `);

  // No reader SELECT is issued between BEGIN and the catalog lock attempt.
  const before = await identities(observer);
  await ddl.query("BEGIN; ALTER SCHEMA public RENAME TO probe_saved; CREATE SCHEMA public");
  await ddl.query("CREATE TABLE public.tb_categories(id int); INSERT INTO public.tb_categories VALUES (2)");
  await reader.query(begin);
  const acquiring = tracked(reader.query(namespaceLock));
  const priorWait = await waitForLock(readerPid, ddlPid);
  await ddl.query("COMMIT");
  assert.ifError((await acquiring).error);
  const acquiredAfterCommit = await identities(reader);
  const firstSnapshot = await snapshot();
  assert.equal(firstSnapshot.readonly, "on");
  assert.equal(acquiredAfterCommit.length, 1);
  assert.notEqual(acquiredAfterCommit[0].namespace, before[0].namespace);
  emit("schema rename before acquisition", { priorWait, before, after: acquiredAfterCommit,
    firstSnapshot, read: "skipped because the inventory changed", ddlCommittedBeforeRead: true });
  await reader.query("ROLLBACK");
  await observer.query("DROP SCHEMA public CASCADE; ALTER SCHEMA probe_saved RENAME TO public");

  // A counterexample to relation locks alone, with two distinguishable rows.
  await reader.query(begin);
  await reader.query(targets);
  const validated = await identities(reader);
  const initialSnapshot = await snapshot();
  await ddl.query(`BEGIN; ALTER SCHEMA public RENAME TO probe_saved;
    ALTER SCHEMA probe_replacement RENAME TO public; COMMIT`);
  const actual = await read();
  const live = await identities(observer);
  const stale = await identities(reader);
  assert.notEqual(actual.oid, validated.find(t => t.name === "tb_categories").oid);
  assert.equal(actual.id, 2);
  assert.deepEqual(stale, validated);
  emit("rename after validation with table locks alone", { validated, live, stale, initialSnapshot,
    finalSnapshot: await snapshot(), actual, locks: await lockRows(), ddlCommittedBeforeRead: true });
  await reader.query("ROLLBACK");
  await observer.query("DROP SCHEMA public CASCADE; ALTER SCHEMA probe_saved RENAME TO public");

  await reader.query(begin);
  await reader.query(namespaceLock);
  await reader.query(targets);
  const control = await identities(reader);
  const controlSnapshot = await snapshot();
  await ddl.query("ALTER TABLE foreign_scope.unrelated ADD COLUMN control_column int");
  const controlRead = await read();
  assert.equal(controlRead.oid, control.find(t => t.name === "tb_categories").oid);
  emit("unrelated table with narrow protection", { before: control, after: await identities(reader),
    snapshot: controlSnapshot, actual: controlRead, ddlCommittedBeforeRead: true });
  await reader.query("ROLLBACK");

  for (const [scenario, protection, statement] of [
    ["schema rename after validation", namespaceLock, "ALTER SCHEMA public RENAME TO probe_saved"],
    ["unrelated schema create", namespaceLock, "CREATE SCHEMA unrelated_new"],
    ["unrelated schema drop", namespaceLock, "DROP SCHEMA foreign_scope CASCADE"],
    ["target column", targets, "ALTER TABLE public.tb_categories ADD COLUMN description text"],
    ["target constraint", targets, "ALTER TABLE public.tb_categories ADD UNIQUE (id)"],
    ["target rename", targets, "ALTER TABLE public.tb_categories RENAME TO probe_renamed"],
    ["target drop", targets, "DROP TABLE public.tb_categories"],
    ["target create index concurrently", targets, "CREATE INDEX CONCURRENTLY namespace_probe_new ON public.tb_categories(id)"],
    ["target drop index concurrently", targets, "DROP INDEX CONCURRENTLY public.namespace_probe_drop"],
    ["target inheritance", targets, "ALTER TABLE public.child INHERIT public.tb_categories"],
    ["unrelated table in scope schema", catalogs, "ALTER TABLE public.unrelated ADD COLUMN description text"],
    ["unrelated table in other schema", catalogs, "ALTER TABLE foreign_scope.unrelated ADD COLUMN description text"],
    ["unrelated partition attach", catalogs, "ALTER TABLE foreign_scope.partitioned ATTACH PARTITION foreign_scope.partition_child FOR VALUES FROM (0) TO (10)"],
    ["collation catalog", catalogs, "CREATE COLLATION foreign_scope.probe_collation FROM pg_catalog.\"C\""],
  ]) {
    const started = mono();
    const concurrent = statement.includes("CONCURRENTLY");
    await reader.query(begin);
    await reader.query(protection);
    const fixed = await identities(reader);
    const snap = await snapshot();
    if (!concurrent) await ddl.query("BEGIN");
    const pending = tracked(ddl.query(statement));
    const locks = await waitForLock(ddlPid, readerPid);
    const actual = await read();
    assert.equal(actual.oid, fixed.find(t => t.name === "tb_categories").oid);
    assert.equal(actual.id, 1);
    assert.deepEqual(await identities(reader), fixed);
    const readerMilliseconds = mono() - started;
    await reader.query("ROLLBACK");
    assert.ifError((await pending).error);
    if (!concurrent) await ddl.query("ROLLBACK");
    emit(scenario, { locks, snap, before: fixed, after: await identities(observer), actual,
      ddlCommittedBeforeRead: false, readerMilliseconds });
  }

  // Resolve before a concurrent replacement, then validate which OID was locked.
  await observer.query("CREATE TABLE public.probe_new(id int); INSERT INTO public.probe_new VALUES (3)");
  await reader.query(begin);
  const resolved = await identities(reader);
  await ddl.query(`BEGIN; ALTER TABLE public.tb_categories RENAME TO probe_old;
    ALTER TABLE public.probe_new RENAME TO tb_categories; COMMIT`);
  await reader.query(targets);
  const current = await identities(observer);
  const locked = await lockRows();
  assert.notDeepEqual(current, resolved);
  assert.deepEqual(await identities(reader), resolved);
  assert.equal((await read()).oid, current.find(t => t.name === "tb_categories").oid);
  emit("replacement between lookup and lock", { resolved, current, locked, snapshot: await snapshot(),
    ddlCommittedBeforeRead: true, actual: await read() });
  await reader.query("ROLLBACK");
  await observer.query("DROP TABLE public.tb_categories; ALTER TABLE public.probe_old RENAME TO tb_categories");

  for (const [scenario, code] of [["timeout", "55P03"], ["cancel", "57014"]]) {
    await ddl.query("BEGIN; LOCK TABLE public.tb_incomes IN ACCESS EXCLUSIVE MODE");
    await reader.query(begin);
    await reader.query("LOCK TABLE ONLY public.tb_categories IN SHARE MODE");
    if (scenario === "timeout") await reader.query("SET LOCAL lock_timeout = '2s'");
    const pending = tracked(reader.query(targets));
    const locks = await waitForLock(readerPid, ddlPid);
    if (scenario === "cancel") assert.equal((await rows(observer, "SELECT pg_cancel_backend($1) AS ok", [readerPid]))[0].ok, true);
    assert.equal((await pending).error?.code, code);
    await assert.rejects(reader.query("SELECT 1 FROM public.tb_categories"), { code: "25P02" });
    await reader.query("ROLLBACK");
    await ddl.query("ROLLBACK");
    const remaining = await lockRows();
    assert.equal(remaining.length, 0);
    emit(scenario, { locks, code, read: "blocked by aborted transaction", remaining });
  }

  await observer.query("CREATE ROLE namespace_probe_reader NOLOGIN");
  await reader.query("SET ROLE namespace_probe_reader");
  await reader.query(begin);
  await assert.rejects(reader.query(namespaceLock), { code: "42501" });
  await reader.query("ROLLBACK");
  await reader.query("RESET ROLE");
  emit("ordinary role cannot take catalog SHARE", { code: "42501" });

  await reader.query(begin);
  await reader.query(targets);
  await reader.end();
  await ddl.query("BEGIN; LOCK TABLE public.tb_categories IN ACCESS EXCLUSIVE MODE NOWAIT; ROLLBACK");
  emit("disconnect releases locks", { remaining: await lockRows() });
}

withCluster(async (using, connect) => {
  const reader = await connect("postgres");
  const ddl = await connect("postgres");
  try {
    await using("postgres", async observer => {
      const version = (await rows(observer, "SHOW server_version"))[0].server_version;
      assert.equal(version, "18.4");
      console.log("NAMESPACE_POSTGRES_VERSION", version);
      await experiment(observer, reader, ddl);
    });
    console.log("NAMESPACE_EXPERIMENT_COMPLETE");
  } finally {
    await Promise.allSettled([reader.connection.stream.destroyed ? undefined : reader.end(), ddl.end()]);
  }
}).catch(error => { console.error(error); process.exitCode = 1; });
