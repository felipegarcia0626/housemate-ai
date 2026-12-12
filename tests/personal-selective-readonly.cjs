const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const fs = require("node:fs/promises");
const path = require("node:path");
const { withCluster } = require("./personal-continuity.cjs");
const { run } = require("../scripts/personal-remote-preflight.cjs");
const { blocks, prepare } = require("../scripts/personal-selective-readonly.cjs");
const { guard, guardParams, discrepancy, categories, types } = require("../scripts/personal-selective-queries.cjs");

assert(!Object.keys(process.env).some(name => /^(PG|SUPABASE|VERCEL|DATABASE_URL$|POSTGRES|NEXT_PUBLIC_SUPABASE)/i.test(name)));
for (const value of [undefined, "", "both", " Types", "Other"]) {
  assert.throws(() => prepare(value, "--confirm-authorized-readonly"), /EXPLICIT_SELECTION/);
}
assert.throws(() => prepare("Both"), /EXPLICIT_SELECTION/);

const fixtures = [
  ["missing", "DROP TABLE public.tb_expense_items", "RELATION_CONTRACT_MISMATCH"],
  ["view", "DROP TABLE public.tb_expense_items; CREATE VIEW public.tb_expense_items AS SELECT 1 AS id", "RELATION_CONTRACT_MISMATCH"],
  ["materialized", "DROP TABLE public.tb_expense_items; CREATE MATERIALIZED VIEW public.tb_expense_items AS SELECT 1 AS id", "RELATION_CONTRACT_MISMATCH"],
  ["foreign", "DROP TABLE public.tb_expense_items; CREATE FOREIGN DATA WRAPPER fake; CREATE SERVER fake FOREIGN DATA WRAPPER fake; CREATE FOREIGN TABLE public.tb_expense_items(id uuid) SERVER fake", "RELATION_CONTRACT_MISMATCH"],
  ["partition root", "DROP TABLE public.tb_expense_items; CREATE TABLE public.tb_expense_items(id uuid) PARTITION BY HASH(id)", "RELATION_CONTRACT_MISMATCH"],
  ["partition child", "DROP TABLE public.tb_expense_items; CREATE TABLE public.fixture_parent(id uuid) PARTITION BY HASH(id); CREATE TABLE public.tb_expense_items PARTITION OF public.fixture_parent FOR VALUES WITH (MODULUS 1, REMAINDER 0)", "RELATION_CONTRACT_MISMATCH"],
  ["inheritance", "CREATE TABLE public.fixture_child() INHERITS (public.tb_expense_items)", "RELATION_CONTRACT_MISMATCH"],
  ["missing column", "ALTER TABLE public.tb_expense_items DROP COLUMN category_id", "COLUMN_CONTRACT_MISMATCH"],
  ["type", "ALTER TABLE public.tb_categories ALTER COLUMN description TYPE bytea USING NULL", "COLUMN_CONTRACT_MISMATCH"],
  ["typmod", "ALTER TABLE public.tb_categories ALTER COLUMN description TYPE varchar(80)", "COLUMN_CONTRACT_MISMATCH"],
  ["nullability", "ALTER TABLE public.tb_categories ALTER COLUMN description SET NOT NULL", "COLUMN_CONTRACT_MISMATCH"],
  ["collation", 'ALTER TABLE public.tb_categories ALTER COLUMN description TYPE text COLLATE "C"', "COLUMN_CONTRACT_MISMATCH"],
  ["primary key", "ALTER TABLE public.tb_expense_items DROP CONSTRAINT pk_tb_expense_items", "PRIMARY_KEY_MISMATCH"],
  ["unique", "ALTER TABLE public.tb_expenses DROP CONSTRAINT uq_tb_expenses_household_id CASCADE", "UNIQUE_CONTRACT_MISMATCH"],
  ["foreign key", "ALTER TABLE public.tb_expense_items DROP CONSTRAINT fk_tb_expense_items_expense", "FOREIGN_KEY_MISMATCH"],
  ["partial unique", "DROP INDEX public.uq_tb_categories_legacy_name", "CATEGORY_INDEX_MISMATCH"],
];

async function exercise(client) {
  await client.query("CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY)");
  for (const name of ["0001_initial_persistence.sql", "0022_hierarchical_category_schema.sql"]) {
    await client.query(await fs.readFile(path.join(__dirname, "../database/migrations", name), "utf8"));
  }
  const query = async (sql, bindings) => (await client.query(sql, bindings)).rows;
  assert.equal(discrepancy((await query(guard, guardParams))[0]), null);
  const inputs = { seeds: "[]", referenceCatalog: { routines: [], types: [] } };
  for (const [label, ddl, expected] of fixtures) {
    await client.query("BEGIN");
    try {
      await client.query(ddl);
      const seen = [];
      const result = await blocks("Both", (sql, params) => { seen.push(sql); return query(sql, params); }, inputs);
      assert.equal(result.code, expected, label);
      assert(!seen.includes(categories) && !seen.includes(types), label);
    } finally { await client.query("ROLLBACK"); }
    console.log("SELECTIVE_GUARD_PASS", label);
  }
  await client.query(`CREATE DOMAIN public.fixture AS text DEFAULT 'SYNTHETIC_PRIVATE' CHECK (VALUE <> 'SYNTHETIC_CHECK');
    DROP TRIGGER trg_tb_expenses_validate_distributions ON public.tb_expenses;
    ALTER TABLE public.tb_expenses ALTER COLUMN status DROP DEFAULT;
    ALTER TABLE public.tb_expenses ALTER COLUMN status TYPE public.fixture USING NULL`);
  for (const selection of ["Categories", "Types", "Both"]) {
    const seen = [];
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    try {
      const result = await blocks(selection, async (sql, params) => {
        seen.push(sql);
        const rows = await query(sql, params);
        if (sql === types) assert.doesNotMatch(JSON.stringify(rows), /SYNTHETIC_PRIVATE|SYNTHETIC_CHECK|domain_default|domain_constraints/);
        return rows;
      }, inputs);
      assert.deepEqual(seen.slice(2), selection === "Categories" ? [guard, categories] :
        selection === "Types" ? [types] : [guard, categories, types]);
      assert.equal(result.state, "SELECTIVE_READONLY_COMPLETE");
      if (selection !== "Categories") assert.equal(result.types.columns.status.enum_class_matches, false);
    } finally { await client.query("ROLLBACK"); }
    console.log("SELECTIVE_SELECTION_PASS", selection);
  }
}

async function lifecycle() {
  for (const fault of ["none", "tls", "readwrite"]) {
    const client = new EventEmitter();
    const commands = [];
    let connects = 0;
    const stream = { encrypted: true, authorized: fault !== "tls", servername: "aws-0-us-east-1.pooler.supabase.com",
      getProtocol: () => "TLSv1.3", destroyed: false };
    client.connection = { stream };
    client.connect = async () => { connects++; };
    client.end = async () => { stream.destroyed = true; };
    client.query = async sql => {
      commands.push(sql);
      if (sql.includes("pg_backend_pid()")) return { rows: [{ db: "postgres", session_role: "postgres",
        effective_role: "postgres", pid: 22, tx: "fixed", active_xact: "fixed",
        isolation: "repeatable read", read_only: fault === "readwrite" ? "off" : "on", version: "fixture",
        bypassrls: true, admin: true, catalog_first: true }] };
      return { command: sql === "ROLLBACK" ? "ROLLBACK" : null, rows: [] };
    };
    const result = await run(() => client, async query => {
      await query("SELECT 1");
      await query("SELECT 2");
      return { state: "SELECTIVE_READONLY_COMPLETE" };
    });
    assert.equal(connects, 1);
    assert.equal(commands.filter(sql => sql.startsWith("BEGIN")).length, fault === "tls" ? 0 : 1);
    assert.equal(commands.filter(sql => sql === "SELECT 1" || sql === "SELECT 2").length, fault === "none" ? 2 : 0);
    assert.equal(result.rollback, fault !== "tls");
    assert(result.closed);
    console.log("SELECTIVE_LIFECYCLE_PASS", fault);
  }
}

async function main() {
  await lifecycle();
  await withCluster(using => using("postgres", async client => {
    if (process.argv[2] === "--fail-after-cluster-start") throw Error("SELECTIVE_EXPECTED_CLEANUP_FAILURE");
    await exercise(client);
    console.log("SELECTIVE_LOCAL_VERSION", (await client.query("SHOW server_version")).rows[0].server_version);
  }));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
