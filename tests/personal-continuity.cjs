"use strict";

const assert = require("node:assert/strict");
const { randomBytes, randomUUID } = require("node:crypto");
const { createRequire } = require("node:module");
const fs = require("node:fs/promises");
const net = require("node:net");
const path = require("node:path");
const F = require("./personal-continuity-fixture.cjs");
const { sha, json, parse, fingerprints, pack, verify } = require("./personal-continuity-format.cjs");

const tables = F.loadOrder.map((table) => "public." + table).sort();
const utcNow = () => new Date().toISOString().replace(/\.(\d{3})Z$/, (_, millis) => "." + millis + "000Z");
const meta = (runId, started = F.timestamp, finished = F.timestamp) => ({
  run_id: runId, capture_started_at_utc: started, capture_finished_at_utc: finished,
  source: { kind: "local-synthetic", project_ref: null, dataset_id: "personal-fixture-v1" },
  household: { id: F.H, expected_name: "Personal", expected_creation_date: F.date, date_reference_zone: "UTC" }
});

function unit() {
  const cols = [
    { name: "id", pg_type: "uuid", nullable: false },
    { name: "value", pg_type: "text", nullable: true }
  ];
  const rows = [[F.id(1), null], [F.id(2), "é,\n"], [F.id(3), "e\u0301,\n"]];
  const hash = (input) => fingerprints("public.tb_test", cols, input);
  assert.deepEqual(hash(rows), hash(rows.slice().reverse()));
  assert.notEqual(hash(rows).content_sha256, hash([[F.id(1), ""], ...rows.slice(1)]).content_sha256);
  assert.notEqual(hash([rows[1]]).content_sha256, hash([[F.id(2), "e\u0301,\n"]]).content_sha256);
  assert.throws(() => hash([rows[0], rows[0]]), /Duplicate PK/);
  for (const [type, valid, invalid] of [
    ["numeric(5,2)", "1.10", "1.1"], ["numeric(5,2)", "999.99", "1000.00"],
    ["date", "2026-10-16", "2026-02-30"], ["timestamp with time zone", F.timestamp, "2026-10-16T12:00:00Z"],
    ["uuid", F.id(3), "not-a-uuid"], ["boolean", "true", "1"]
  ]) {
    const descriptor = [cols[0], { name: "value", pg_type: type, nullable: false }];
    fingerprints("public.tb_test", descriptor, [[F.id(1), valid]]);
    assert.throws(() => fingerprints("public.tb_test", descriptor, [[F.id(1), invalid]]));
  }
  for (const input of ['{"x":1,"x":1}', '\ufeff{"x":1}', '{"x":9007199254740993}']) {
    assert.throws(() => parse(Buffer.from(input)));
  }
  assert.deepEqual(parse(Buffer.from(json({ x: "é,\n" }))), { x: "é,\n" });
  const result = F.select(F.fixture());
  F.oracle(result);
  const contract = { tables: tables.map((table) => ({
    table, selection: "unit", columns: F.names[table.slice(7)].map((name) => ({ name, pg_type: "text", nullable: true }))
  })) };
  const metadata = meta(F.id(120));
  const bundle = pack(contract, result, metadata, F.oracle);
  verify(bundle, contract, metadata, F.oracle);
  function wrongManifest(change) {
    const manifest = parse(bundle.manifest);
    change(manifest);
    const bytes = Buffer.from(json(manifest));
    assert.throws(() => verify({ ...bundle, manifest: bytes, manifestSha: sha(bytes) }, contract, metadata, F.oracle));
  }
  wrongManifest((m) => { m.state = "INCOMPLETE"; });
  wrongManifest((m) => { m.tables.pop(); });
  wrongManifest((m) => { m.tables[0].checks[0].status = "PENDING"; });
  for (const [table, row] of [["tb_users", 3], ["tb_categories", 0]]) {
    const source = F.fixture();
    source[table].splice(row, 1);
    assert.throws(() => F.select(source), /Missing or duplicate reference/);
  }
  for (const table of ["tb_expense_items", "tb_expense_distributions"]) {
    const source = F.fixture();
    source[table].pop();
    assert.throws(() => F.oracle(F.select(source)), /Independent oracle/);
  }
  const cross = F.fixture();
  cross.tb_expense_distributions[1][2] = F.id(15);
  assert.throws(() => F.select(cross), /Distribution outside Personal/);
  console.log("PASS unit: serialization, PK/hash, manifest, selection, missing references/children and crossed distribution");
}

async function portOnLoopback() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function workerRoot() {
  assert.equal(process.platform, "win32");
  assert.equal(process.env.HOUSEMATE_SQL_TEST_SUPERVISED, "1");
  const root = process.env.HOUSEMATE_SQL_TEST_TMP_ROOT;
  const parent = process.env.HOUSEMATE_SQL_TEST_TMP_PARENT;
  assert(path.isAbsolute(root) && path.isAbsolute(parent));
  assert(/^housemate-ai-sql-supervisor-[0-9a-f]{32}$/i.test(path.basename(root)));
  assert.equal(await fs.realpath(path.dirname(root)), await fs.realpath(parent));
  assert.equal((await fs.realpath(root)).toLowerCase(), path.normalize(root).toLowerCase());
  assert((await fs.lstat(root)).isDirectory());
  return root;
}

async function queryRows(client, table, columns) {
  const projection = columns.map((name) => name.endsWith("_at")
    ? "to_char(" + name + " AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"')"
    : name + "::text");
  return (await client.query({ text: "SELECT " + projection.join(",") + " FROM " + table + " ORDER BY id", rowMode: "array" })).rows;
}

async function allRows(client) {
  const result = {};
  for (const table of F.loadOrder) result[table] = await queryRows(client, "public." + table, F.names[table]);
  return result;
}

async function describe(client) {
  const { rows: columns } = await client.query(`
    SELECT n.nspname || '.' || c.relname AS "table", a.attname AS name,
           format_type(a.atttypid,a.atttypmod) AS pg_type, NOT a.attnotnull AS nullable,
           pg_get_expr(d.adbin,d.adrelid) AS default_value, a.attidentity AS identity_kind,
           a.attgenerated AS generated_kind,
           ARRAY(SELECT enumlabel::text FROM pg_enum WHERE enumtypid=a.atttypid ORDER BY enumsortorder) AS enum_labels
    FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
    WHERE n.nspname || '.' || c.relname = ANY($1) AND a.attnum>0 AND NOT a.attisdropped`, [tables]);
  const { rows: structure } = await client.query(`
    SELECT conrelid::regclass::text AS object, conname AS name, pg_get_constraintdef(oid) AS definition,
           convalidated AS validated
      FROM pg_constraint WHERE conrelid IN (SELECT unnest($1::regclass[]))
         OR confrelid IN (SELECT unnest($1::regclass[]))
    UNION ALL
    SELECT tgrelid::regclass::text,tgname,pg_get_triggerdef(oid) || ' ' || tgenabled::text ||
           ' ' || pg_get_functiondef(tgfoid),true
      FROM pg_trigger WHERE NOT tgisinternal AND tgrelid IN (SELECT unnest($1::regclass[]))
    UNION ALL
    SELECT indrelid::regclass::text,indexrelid::regclass::text,pg_get_indexdef(indexrelid),indisvalid AND indisready
      FROM pg_index WHERE indrelid IN (SELECT unnest($1::regclass[]))
    ORDER BY object,name,definition`, [tables]);
  assert(structure.some((entry) => entry.name === "fk_tb_users_auth_user" && entry.validated));
  return { tables: tables.map((table) => ({ table, selection: F.filters[table.slice(7)],
    columns: F.names[table.slice(7)].map((name) => {
      const { table: _table, enum_labels, ...column } = columns.find((entry) => entry.table === table && entry.name === name);
      return enum_labels.length ? { ...column, enum_labels } : column;
    }) })), structure };
}

async function insert(client, table, rows) {
  const columns = F.names[table];
  for (const row of rows) {
    await client.query("INSERT INTO public." + table + " (" + columns.join(",") + ") VALUES (" +
      columns.map((_, index) => "$" + (index + 1)).join(",") + ")", row);
  }
}

async function outOfScope(client) {
  for (const table of ["tb_receipts", "tb_pending_proposals"]) {
    const { rows } = await client.query("SELECT EXISTS(SELECT 1 FROM public." + table + " WHERE household_id=$1) AS present", [F.H]);
    assert(!rows[0].present, "Unresolved incoming dependent: " + table);
  }
}

async function balance(client) {
  // Independent SQL oracle for the repository's confirmed-only paid minus allocated contract.
  const { rows } = await client.query(`
    SELECT m.id, (COALESCE((SELECT sum(e.total_amount) FROM public.tb_expenses e
      WHERE e.household_id=m.household_id AND e.paid_by=m.id AND e.status='CONFIRMED'),0) -
      COALESCE((SELECT sum(d.amount) FROM public.tb_expense_distributions d JOIN public.tb_expenses e ON e.id=d.expense_id
      WHERE e.household_id=m.household_id AND d.household_member_id=m.id AND e.status='CONFIRMED'),0))::numeric(14,2)::text AS net
    FROM public.tb_household_members m WHERE m.household_id=$1 ORDER BY m.id`, [F.H]);
  assert.deepEqual(rows.map(({ id }) => id), [11,12,13,14].map(F.id));
  assert.deepEqual(rows.map(({ net }) => net), ["20.02","0.00","-20.02","0.00"]);
  return rows.map(({ net }) => net);
}

const migrations = [
  "0001_initial_persistence.sql", "0003_expense_write_access.sql", "0017_pending_proposal_terminal.sql",
  "0022_hierarchical_category_schema.sql", "0025_detach_pending_income_reference.sql", "0026_link_users_to_supabase_auth.sql",
  "0028_create_household_for_authenticated_user.sql", "0029_create_household_invitations.sql",
  "0030_household_membership_lifecycle.sql", "0050_nullable_tb_users_external_identifier.sql"
];

async function bootstrap(client) {
  await client.query("CREATE SCHEMA auth; CREATE TABLE auth.users (id uuid PRIMARY KEY)");
  await client.query("INSERT INTO auth.users VALUES ($1)", [F.authId]);
  for (const file of migrations) {
    try {
      const membershipBackfill = file === "0030_household_membership_lifecycle.sql";
      if (membershipBackfill) {
        for (const table of ["tb_households", "tb_household_members", "tb_users"]) {
          const { rows: [inventory] } = await client.query("SELECT count(*)::text AS count FROM public." + table);
          assert.equal(inventory.count, "0", "Legacy fixture requires an empty synthetic database");
        }
        await client.query(await fs.readFile(path.join(__dirname, "fixtures/0030_household_legacy_fixture.sql"), "utf8"));
      }
      await client.query(await fs.readFile(path.join(__dirname, "../database/migrations", file), "utf8"));
      if (membershipBackfill) {
        // These tables were empty before the backfill fixture, and no other
        // session has access to this newly created database.
        await client.query("BEGIN");
        for (const [table, expected] of [["tb_household_members", 12], ["tb_households", 6], ["tb_users", 12]]) {
          const result = await client.query("DELETE FROM public." + table);
          assert.equal(result.rowCount, expected, "Unexpected legacy fixture inventory: " + table);
        }
        await client.query("COMMIT");
      }
    } catch (error) {
      throw new Error("Synthetic bootstrap failed at " + file + ": " + error.message, { cause: error });
    }
  }
}

async function loadEmbeddedPostgres() {
  const { default: EmbeddedPostgres } = await import("embedded-postgres");
  const requireFromEmbedded = createRequire(require.resolve("embedded-postgres"));
  const hooks = requireFromEmbedded("async-exit-hook");
  const registered = hooks.hookedEvents();
  assert(registered.includes("beforeExit"), "Embedded PostgreSQL exit-hook contract changed");
  for (const event of ["beforeExit", "exit", "message", "SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"]) {
    if (registered.includes(event)) hooks.unhookEvent(event);
  }
  assert(!hooks.hookedEvents().includes("beforeExit"), "Embedded PostgreSQL still owns beforeExit");
  return EmbeddedPostgres;
}

async function withCluster(run) {
  const root = await workerRoot();
  for (const key of Object.keys(process.env)) if (/^PG/i.test(key)) delete process.env[key];
  const data = await fs.mkdtemp(path.join(root, "continuity-pg-"));
  const port = await portOnLoopback();
  const host = "127.0.0.1";
  const EmbeddedPostgres = await loadEmbeddedPostgres();
  let postgresLog = "";
  const postgres = new EmbeddedPostgres({
    databaseDir: data, port, user: "postgres", password: randomBytes(32).toString("hex"),
    authMethod: "password", persistent: true,
    onLog: (message) => { postgresLog = (postgresLog + message).slice(-8192); },
    onError: () => {},
    initdbFlags: ["--locale=C", "--encoding=UTF8"],
    postgresFlags: ["-c", "listen_addresses=" + host, "-c", "unix_socket_directories="]
  });
  const databases = new Set(["postgres"]);
  async function connect(database) {
    assert(databases.has(database), "Unexpected database");
    const child = postgres.process;
    assert(child && child.pid && child.exitCode === null && child.signalCode === null, "Inactive owned postmaster");
    const [pid, dir, , ownPort] = (await fs.readFile(path.join(data, "postmaster.pid"), "utf8")).split(/\r?\n/);
    assert.equal(pid, String(child.pid));
    assert.equal(await fs.realpath(dir), await fs.realpath(data));
    assert.equal(ownPort, String(port));
    const client = postgres.getPgClient(database, host);
    try {
      await client.connect();
      const { rows: [value] } = await client.query(`
        SELECT current_database() AS db, host(inet_server_addr()) AS address,
          inet_server_port() AS port, current_setting('listen_addresses') AS listen,
          current_setting('unix_socket_directories') AS sockets, current_setting('data_directory') AS directory,
          current_setting('server_encoding') AS server_encoding,
          current_setting('client_encoding') AS client_encoding`);
      assert.equal(value.db, database);
      assert.equal(value.address, host);
      assert.equal(value.port, port);
      assert.equal(value.listen, host);
      assert.equal(value.sockets, "");
      assert.equal(await fs.realpath(value.directory), await fs.realpath(data));
      assert.equal(postgres.process, child);
      assert.equal(value.server_encoding, "UTF8", "Synthetic database must use UTF8");
      assert.equal(value.client_encoding, "UTF8", "Synthetic session must use UTF8");
      await client.query("SET search_path=pg_catalog; SET timezone='UTC'; SET DateStyle='ISO, YMD'");
      return client;
    } catch (error) {
      await client.end();
      throw error;
    }
  }
  async function using(database, operation) {
    const client = await connect(database);
    try { return await operation(client); }
    finally { await client.end(); }
  }
  let next = 0;
  try {
    await postgres.initialise();
    await postgres.start();
    await using("postgres", (client) => client.query("CREATE ROLE service_role NOLOGIN"));
    console.log("CONTINUITY_DATABASE_ENCODING server=UTF8 client=UTF8");
    async function newDatabase() {
      const database = "continuity_" + (++next);
      try {
        await using("postgres", (client) => client.query("CREATE DATABASE " + database));
      } catch (error) {
        throw new Error("Synthetic database creation failed for " + database + ": " + error.message, { cause: error });
      }
      databases.add(database);
      await using(database, bootstrap);
      return database;
    }
    async function dropDatabase(database) {
      assert(/^continuity_\d+$/.test(database) && databases.has(database), "Unexpected disposable database");
      await using("postgres", (client) => client.query("DROP DATABASE " + database));
      databases.delete(database);
    }
    await run(using, connect, newDatabase, root, dropDatabase);
  } catch (error) {
    console.error("CONTINUITY_POSTGRES_DIAGNOSTIC", JSON.stringify({
      pid: postgres.process?.pid ?? null,
      exit_code: postgres.process?.exitCode ?? null,
      signal: postgres.process?.signalCode ?? null,
      stderr_tail: postgresLog
    }));
    throw error;
  } finally {
    if (postgres.process && postgres.process.exitCode === null && postgres.process.signalCode === null) await postgres.stop();
  }
}

async function classify(client, contract, bundle, metadata) {
  const { rows: approved } = verify(bundle, contract, metadata, F.oracle);
  if (json(await describe(client)) !== json(contract)) {
    throw new Error("Schema descriptor differs");
  }
  const auth = await client.query("SELECT id FROM auth.users WHERE id=$1", [F.authId]);
  assert.equal(auth.rowCount, 1, "Synthetic Auth identity absent");
  await outOfScope(client);
  const actual = await allRows(client);
  if (actual.tb_households.some(([pk]) => pk === F.H)) {
    const selected = F.select(actual);
    F.oracle(selected);
    for (const { table, columns } of contract.tables) {
      const rows = table === "public.tb_categories" ? selected[table] : actual[table.slice(7)];
      const current = fingerprints(table, columns, rows);
      assert.equal(current.content_sha256, fingerprints(table, columns, approved[table]).content_sha256);
    }
    return "already-applied";
  }
  // Prepared targets are empty except for unrelated, non-colliding global categories.
  for (const table of F.loadOrder) {
    if (table !== "tb_categories") assert.equal(actual[table].length, 0, "Destination contains unexpected " + table);
  }
  const categoryKey = (row) => json(row[4] === null ? ["legacy",row[1]] : [row[4],row[5],row[6],row[1]]);
  for (const category of actual.tb_categories) {
    assert(!approved["public.tb_categories"].some((row) => row[0] === category[0] || categoryKey(row) === categoryKey(category)), "Category collision");
  }
  return "prepared";
}

async function restore(connect, target, contract, bundle, metadata, fault) {
  const client = await connect(target);
  try {
    await client.query("BEGIN");
    const state = await classify(client, contract, bundle, metadata);
    if (state === "already-applied") {
      const { rows: [transaction] } = await client.query("SELECT pg_current_xact_id_if_assigned()::text AS xid");
      assert.equal(transaction.xid, null, "Idempotent retry acquired a write transaction ID");
      await client.query("ROLLBACK");
      return state;
    }
    for (const table of F.loadOrder) {
      const rows = parse(bundle.files.get("public." + table + ".json"));
      if (table === "tb_categories") rows.sort((a, b) => Number(a[6] !== null) - Number(b[6] !== null));
      await insert(client, table, rows);
      if (fault === "before" && table === "tb_household_members") throw new Error("Injected precommit");
    }
    await client.query("SET CONSTRAINTS ALL IMMEDIATE");
    assert.equal(await classify(client, contract, bundle, metadata), "already-applied");
    if (fault !== "not-applied") await client.query("COMMIT");
    // Simulate loss of the commit outcome at the caller boundary. Ending the
    // uncommitted session in the other variant rolls back the real transaction.
    if (fault === "applied" || fault === "not-applied") return "COMMIT_UNKNOWN";
    return "committed";
  } finally {
    await client.end();
  }
}

async function withDiskPackage(root, contract, rows, metadata, interrupt = false) {
  const bundle = pack(contract, rows, metadata, F.oracle);
  const dir = await fs.mkdtemp(path.join(root, "continuity-package-"));
  for (const [name, bytes] of bundle.files) {
    if (interrupt) {
      await fs.writeFile(path.join(dir, name), bytes.subarray(0, 8), { flag: "wx" });
      await assert.rejects(() => fs.readFile(path.join(dir, "manifest.json")), { code: "ENOENT" });
      throw new Error("Injected interrupted capture before manifest publication");
    }
    await fs.writeFile(path.join(dir, name), bytes, { flag: "wx" });
  }
  const files = new Map();
  for (const name of bundle.files.keys()) files.set(name, await fs.readFile(path.join(dir, name)));
  const reread = { ...bundle, files };
  verify(reread, contract, metadata, F.oracle);
  await fs.writeFile(path.join(dir, "manifest.pending"), bundle.manifest, { flag: "wx" });
  await fs.writeFile(path.join(dir, "manifest.sha256"), bundle.manifestSha, { flag: "wx" });
  await fs.rename(path.join(dir, "manifest.pending"), path.join(dir, "manifest.json"));
  return dir;
}

async function readDiskPackage(dir) {
  const manifest = await fs.readFile(path.join(dir, "manifest.json"));
  const manifestSha = await fs.readFile(path.join(dir, "manifest.sha256"), "utf8");
  const files = new Map();
  for (const table of tables) {
    const name = table + ".json";
    files.set(name, await fs.readFile(path.join(dir, name)));
  }
  return { files, manifest, manifestSha };
}

async function integration(using, connect, newDatabase, root, dropDatabase) {
  const origin = await newDatabase();
  const target = await newDatabase();
  await using(origin, async (client) => {
    await client.query("BEGIN");
    const fixture = F.fixture();
    for (const table of F.loadOrder) await insert(client, table, fixture[table]);
    await client.query("COMMIT");
  });
  const started = utcNow();
  const { contract, directory, metadata, originalBalance } = await using(origin, async (client) => {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await outOfScope(client);
    const contract = await describe(client);
    const rows = F.select(await allRows(client));
    const originalBalance = await balance(client);
    const metadata = meta(randomUUID(), started, utcNow());
    await assert.rejects(() => withDiskPackage(root, contract, rows, metadata, true), /Injected interrupted capture/);
    console.log("PASS interrupted capture: no published manifest");
    const directory = await withDiskPackage(root, contract, rows, metadata);
    await client.query("COMMIT");
    return { contract, directory, metadata, originalBalance };
  });
  const bundle = await readDiskPackage(directory);
  await dropDatabase(origin);
  const manifest = parse(bundle.manifest);
  console.log("CONTINUITY_CAPTURE", JSON.stringify({ manifest_sha256: bundle.manifestSha,
    tables: manifest.tables.map(({ table,row_count,pk_sha256,content_sha256 }) => ({ table,row_count,pk_sha256,content_sha256 })) }));
  const classifyTarget = (db) => using(db, async (client) => {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const state = await classify(client, contract, bundle, metadata);
    await client.query("COMMIT");
    return state;
  });
  const apply = async (db, fault) => restore(connect, db, contract, await readDiskPackage(directory), metadata, fault);
  assert.equal(await apply(target), "committed");
  assert.equal(await apply(target), "already-applied");
  assert.deepEqual(await using(target, balance), originalBalance);
  console.log("PASS capture, restore and idempotent replay; balance", originalBalance);

  const altered = { ...bundle, files: new Map(bundle.files) };
  const first = altered.files.keys().next().value;
  altered.files.set(first, Buffer.concat([altered.files.get(first), Buffer.from(" ")]));
  await assert.rejects(() => restore(connect, target, contract, altered, metadata), /File integrity/);
  console.log("PASS altered file rejected");

  async function conflict(label, mutate, error, seeded = false) {
    const db = await newDatabase();
    if (seeded) await apply(db);
    await using(db, mutate);
    const before = await using(db, allRows);
    await assert.rejects(() => apply(db), error);
    assert.deepEqual(await using(db, allRows), before);
    await dropDatabase(db);
    console.log("PASS", label);
  }
  await conflict("extra movement", (c) => insert(c, "tb_expenses", [[F.id(44), ...F.fixture().tb_expenses[1].slice(1)]]), /Independent oracle/, true);
  await conflict("same-PK category", (c) => insert(c, "tb_categories", [[F.id(31), "Other name", ...F.fixture().tb_categories[0].slice(2)]]), /Category collision/);
  await conflict("same-key category", (c) => insert(c, "tb_categories", [[F.id(36), ...F.fixture().tb_categories[0].slice(1)]]), /Category collision/);
  await conflict("different membership state", (c) => c.query("UPDATE public.tb_household_members SET status='LEFT' WHERE id=$1", [F.id(12)]), /Independent oracle/, true);
  await conflict("active OWNER conflict", async (c) => {
    await c.query("UPDATE public.tb_household_members SET role='MEMBER' WHERE id=$1", [F.id(11)]);
    await c.query("UPDATE public.tb_household_members SET role='OWNER' WHERE id=$1", [F.id(12)]);
  }, /Independent oracle/, true);
  await conflict("incoming proposal", (c) => c.query(`
    INSERT INTO public.tb_pending_proposals (id,household_id,conversation_key,operation_type,payload,expense_id,status,resolved_at)
    VALUES ($1,$2,'synthetic','CREATE_EXPENSE','{}',$3,'COMPLETED',$4)`,
  [F.id(91),F.H,F.id(41),F.timestamp]), /incoming dependent/, true);
  await conflict("incoming receipt", (c) => c.query(`
    INSERT INTO public.tb_receipts (id,household_id,conversation_key,expense_id,storage_path,original_filename,mime_type,processing_status)
    VALUES ($1,$2,'synthetic',$3,'synthetic.txt','synthetic.txt','text/plain','PROCESSED')`,
  [F.id(92), F.H, F.id(41)]), /incoming dependent/, true);
  await conflict("precision mismatch", (c) => c.query("ALTER TABLE public.tb_incomes ALTER COLUMN amount TYPE numeric(15,3)"), /Schema descriptor differs/);
  const withUnrelatedCategory = await newDatabase();
  const unrelated = F.fixture().tb_categories[4];
  await using(withUnrelatedCategory, (client) => insert(client, "tb_categories", [unrelated]));
  assert.equal(await apply(withUnrelatedCategory), "committed");
  assert.equal(await apply(withUnrelatedCategory), "already-applied");
  assert.deepEqual((await using(withUnrelatedCategory, allRows)).tb_categories.find(([pk]) => pk === unrelated[0]), unrelated);
  await dropDatabase(withUnrelatedCategory);
  console.log("PASS unrelated global category retained and excluded from Personal");

  for (const fault of ["before", "applied", "not-applied", "functional"]) {
    const db = await newDatabase();
    if (fault === "before") await assert.rejects(() => apply(db, fault), /Injected precommit/);
    else if (fault === "functional") {
      assert.equal(await apply(db), "committed");
      await assert.rejects(async () => {
        await using(db, balance);
        throw new Error("Injected functional acceptance failure after commit");
      }, /functional acceptance failure/);
    } else assert.equal(await apply(db, fault), "COMMIT_UNKNOWN");
    const committed = fault === "applied" || fault === "functional";
    const observed = await classifyTarget(db);
    assert.equal(observed, committed ? "already-applied" : "prepared");
    if (!committed) assert.equal(await apply(db), "committed");
    else if (fault === "applied") await using(db, balance);
    await dropDatabase(db);
    console.log("PASS", fault, "fresh read-only reconciliation:", observed,
      fault === "functional" ? "restoration=REJECTED package=VERIFIED" : "");
  }
  console.log("CONTINUITY_RESTORATION", JSON.stringify({ state: "VERIFIED", source_manifest_sha256: bundle.manifestSha,
    target_identity: target, verified_at_utc: new Date().toISOString(), checks: ["exact_rows", "balance", "idempotence"] }));
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--unit") unit();
  else if (args.length === 1 && args[0] === "--worker") await withCluster(integration);
  else if (args.length === 1 && args[0] === "--failure-probe") {
    await workerRoot();
    await loadEmbeddedPostgres();
    throw new Error("CONTINUITY_FAILURE_PROBE intentional failure after loading embedded-postgres");
  }
  else throw new Error("Use --unit or the supervised PowerShell launcher.");
}

module.exports = { withCluster, workerRoot };
if (require.main === module) {
  main().catch((error) => { console.error(error.stack); process.exitCode = 1; });
}
