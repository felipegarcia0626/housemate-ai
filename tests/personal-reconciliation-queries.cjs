const assert = require("node:assert/strict");
const { createHash, randomUUID } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { withCluster } = require("./personal-continuity.cjs");

const docs = path.join(__dirname, "../docs/architecture");
const report = fs.readFileSync(path.join(docs, "a3-18-8-category-and-type-reconciliation.md"), "utf8");
const queries = [...report.matchAll(/```sql\r?\n([\s\S]*?)```/g)].map(match => match[1]);
assert.equal(queries.length, 2);
for (const sql of queries) {
  assert.match(sql, /^WITH RECURSIVE/);
  assert.doesNotMatch(sql, /;|\b(?:insert|update|delete|alter|create|drop|copy|call|truncate|merge)\b/i);
}
const manifest = fs.readFileSync(path.join(docs, "a3-18-8-category-seeds.v1.json"));
assert.equal(createHash("sha256").update(manifest).digest("hex"),
  "c3dc69102e9f668d1e2e5efd76ee2bf9fc97fd2585ea2d7e97bfeb7a5ddac35b");
const seeds = JSON.parse(manifest).categories;
assert.equal(seeds.length, 134);
assert(!Object.keys(process.env).some(name =>
  /^(PG|SUPABASE|VERCEL|DATABASE_URL$|POSTGRES|NEXT_PUBLIC_SUPABASE)/i.test(name)));

async function readOnly(client, query, params = []) {
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  try {
    const { rows } = await client.query(query, params);
    assert.equal(rows.length, 1);
    return rows[0];
  } finally {
    await client.query("ROLLBACK");
  }
}

const legacy = seeds.find(row => row.level === null);
const macro = seeds.find(row => row.level === "MACRO");
const micro = seeds.find(row => row.parent_id === macro.id);
const custom = name => ({ id: randomUUID(), name, is_active: true });
const orphan = { ...micro, id: randomUUID(), parent_id: randomUUID() };
const wrongParent = { ...macro, movement_type: "INCOME" };
const loopA = custom("synthetic cycle A");
const loopB = custom("synthetic cycle B");
loopA.parent_id = loopB.id;
loopB.parent_id = loopA.id;
const valid = [macro, micro];
const wrongType = { ...macro, movement_type: "INCOME" };
const duplicateKey = { ...legacy, id: randomUUID() };
const personal = { ...custom("synthetic custom"), movement_type: "EXPENSE", level: "MACRO" };
const otherParent = { ...macro, id: randomUUID() };
const otherMicro = { ...micro, id: randomUUID(), parent_id: otherParent.id };

const categoryCases = [
  ["same UUID", [legacy], [legacy], { exact_seed_candidates: 1 }],
  ["incompatible UUID", [{ ...legacy, name: "synthetic changed" }], [legacy], { uuid_conflicts: 1 }],
  ["duplicate key", [duplicateKey], [duplicateKey], { unique_key_conflicts: 1 }],
  ["custom", [personal], [personal], { without_seed_candidate: 1 }],
  ["wrong type", [wrongType], [wrongType], { uuid_conflicts: 1, movement_type_conflicts: 1 }],
  ["missing parent", [orphan], [orphan], { closure_count: 2, missing_nodes: 1, missing_parents: 1, without_seed_candidate: 1 }],
  ["wrong parent type", [wrongParent, micro], [micro], { closure_count: 2, uuid_conflicts: 1, movement_type_conflicts: 1, incompatible_parents: 1, exact_seed_candidates: 1 }],
  ["cycle", [loopA, loopB], [loopA], { closure_count: 2, cycle_nodes: 1, without_seed_candidate: 2 }],
  ["valid hierarchy", valid, [micro], { closure_count: 2, exact_seed_candidates: 2 }],
  ["simultaneous", [...valid, legacy, duplicateKey, personal, otherParent, otherMicro],
    [micro, legacy, duplicateKey, personal, otherMicro], { closure_count: 7, exact_seed_candidates: 3,
      unique_key_conflicts: 2, micro_conflicts_if_parents_reconciled: 1, without_seed_candidate: 1 }],
];

async function categories(client) {
  await client.query(`
    CREATE TABLE public.tb_categories (id uuid PRIMARY KEY, name text NOT NULL, movement_type text,
      level text, parent_id uuid, description text, is_active boolean NOT NULL);
    CREATE TABLE public.tb_expenses (id uuid PRIMARY KEY, household_id uuid, category_id uuid);
    CREATE TABLE public.tb_expense_items (expense_id uuid, category_id uuid);
    CREATE TABLE public.tb_incomes (household_id uuid, category_id uuid)
  `);
  const household = randomUUID();
  for (const [label, rows, direct, overrides] of categoryCases) {
    await client.query("TRUNCATE public.tb_categories, public.tb_expenses, public.tb_expense_items, public.tb_incomes");
    await client.query(`INSERT INTO public.tb_categories
      SELECT * FROM jsonb_to_recordset($1::jsonb) AS c(id uuid, name text, movement_type text,
        level text, parent_id uuid, description text, is_active boolean)`, [JSON.stringify(rows)]);
    const expense = randomUUID();
    const outside = randomUUID();
    const foreignCategory = randomUUID();
    await client.query("INSERT INTO public.tb_expenses VALUES ($1,$2,$3),($4,$5,$6)",
      [expense, household, direct[0].id, randomUUID(), outside, foreignCategory]);
    await client.query("INSERT INTO public.tb_expense_items VALUES ($1,$2)", [expense, direct[1]?.id ?? direct[0].id]);
    await client.query("INSERT INTO public.tb_incomes SELECT $1::uuid, unnest($2::uuid[])", [household, direct.slice(2).map(row => row.id)]);
    const expected = {
      direct_count: direct.length, closure_count: direct.length, missing_nodes: 0, cycle_nodes: 0,
      uuid_conflicts: 0, movement_type_conflicts: 0, seed_hierarchy_conflicts: 0,
      attribute_differences: 0, unique_key_conflicts: 0, micro_conflicts_if_parents_reconciled: 0,
      missing_parents: 0, incompatible_parents: 0, without_seed_candidate: 0, exact_seed_candidates: 0,
      ...overrides,
    };
    const raw = await readOnly(client, queries[0], [household, JSON.stringify(seeds)]);
    assert(Object.values(raw).every(value => typeof value === "string" && /^\d+$/.test(value)));
    const observed = Object.fromEntries(Object.entries(raw).map(([key, value]) => [key, Number(value)]));
    assert.deepEqual(observed, expected, label);
    console.log("CATEGORY_PASS", label, JSON.stringify(observed));
  }
  await client.query("DROP TABLE public.tb_expenses");
}

function describe(result, oid, ancestors = []) {
  if (oid === null) return null;
  const type = result.types.find(row => row.oid === oid);
  assert(type, "missing type descriptor");
  const { oid: ignored, base_oid, element_oid, composite_attributes, ...properties } = type;
  if (ancestors.includes(oid)) return { namespace: type.namespace, name: type.name, recursive: true };
  const describeChild = child => describe(result, child, [...ancestors, oid]);
  return {
    ...properties, base: describeChild(base_oid), element: describeChild(element_oid),
    attributes: composite_attributes?.map(({ type_oid, ...field }) => ({ ...field, type: describeChild(type_oid) })),
  };
}

function semantic(result) {
  return {
    columns: result.columns.map(({ type_oid, ...column }) => ({ ...column, type: describe(result, type_oid) })),
    routines: result.routines.map(({ oid, return_oid, input_oids, argument_oids, ...routine }) => ({
      ...routine,
      inputs: input_oids.map(oid => describe(result, oid)),
      arguments: argument_oids.map(oid => describe(result, oid)),
      returns: describe(result, return_oid),
    })),
  };
}

async function types(client) {
  await client.query("CREATE SCHEMA alternate");
  async function snapshot(definition, type, input = type, returns = "integer", qualified = false, ns = "public") {
    if (qualified) await client.query("SET search_path = pg_catalog, public");
    const columnType = qualified ? "expense_status" : type;
    await client.query(`
      ${definition};
      CREATE TABLE public.tb_expenses (status ${columnType} NOT NULL, source text);
      CREATE FUNCTION public.fn_create_expense(value ${input}) RETURNS ${returns}
        LANGUAGE sql AS 'SELECT NULL::${returns}'
    `);
    const observed = (await readOnly(client, queries[1])).descriptors;
    assert.deepEqual(Object.keys(observed).sort(), ["columns", "routines", "types"]);
    assert.equal(observed.columns.length, 2);
    assert.equal(observed.routines.length, 1);
    await client.query("DROP TABLE public.tb_expenses; DROP FUNCTION public.fn_create_expense(" + input + ")");
    const kind = definition.split(" ")[1];
    await client.query("DROP " + kind + " " + ns + ".expense_status");
    if (qualified) await client.query("SET search_path = pg_catalog");
    return observed;
  }
  const publicType = "public.expense_status";
  const enumSql = labels => "CREATE TYPE public.expense_status AS ENUM (" + labels + ")";
  const canonical = enumSql("'PENDING','CONFIRMED'");
  const first = await snapshot(canonical, publicType);
  const firstOid = first.columns.find(c => c.name === "status").type_oid;
  const fixtures = [
    ["enum equal and qualification", first, canonical, publicType, undefined, undefined, true, "public", []],
    ["enum different labels", first, enumSql("'PENDING','CANCELLED'"), publicType, undefined, undefined, false, "public", ["columns", "routines"]],
    ["enum reordered", first, enumSql("'CONFIRMED','PENDING'"), publicType, undefined, undefined, false, "public", ["columns", "routines"]],
    ["enum other namespace", first, "CREATE TYPE alternate.expense_status AS ENUM ('PENDING','CONFIRMED')", "alternate.expense_status", undefined, undefined, false, "alternate", ["columns", "routines"]],
    ["domain replaces enum", first, "CREATE DOMAIN public.expense_status AS text", publicType, undefined, undefined, false, "public", ["columns", "routines"]],
    ["arguments differ", first, canonical, publicType, "text", undefined, false, "public", ["routines"]],
    ["return differs", first, canonical, publicType, undefined, "bigint", false, "public", ["routines"]],
    ["column differs", first, canonical, "text", publicType, undefined, false, "public", ["columns"]],
  ];
  const domain = await snapshot("CREATE DOMAIN public.expense_status AS text", publicType);
  fixtures.push(["domain base differs", domain, "CREATE DOMAIN public.expense_status AS integer", publicType,
    undefined, undefined, false, "public", ["columns", "routines"]]);
  const compositeSql = "CREATE TYPE public.expense_status AS (label text)";
  const composite = await snapshot(compositeSql, publicType);
  fixtures.push(["composite equivalent with qualification", composite, compositeSql, publicType,
    undefined, undefined, true, "public", []]);
  fixtures.push(["composite replaces enum", first, compositeSql, publicType,
    undefined, undefined, false, "public", ["columns", "routines"]]);
  fixtures.push(["composite attribute differs", composite, "CREATE TYPE public.expense_status AS (label bigint)",
    publicType, undefined, undefined, false, "public", ["columns", "routines"]]);
  for (const [label, baseline, definition, type, input, returns, qualified, ns, expected] of fixtures) {
    const observed = await snapshot(definition, type, input, returns, qualified, ns);
    assert.notEqual(observed.columns.find(c => c.name === "status").type_oid, firstOid);
    const a = semantic(baseline);
    const b = semantic(observed);
    const differences = Object.keys(a).filter(key => JSON.stringify(a[key]) !== JSON.stringify(b[key]));
    assert.deepEqual(differences, expected, label);
    console.log("TYPE_PASS", label, JSON.stringify(differences));
  }
}

const block = process.argv[2];
assert([undefined, "categories", "types"].includes(block));
withCluster(using => using("postgres", async client => {
  const { rows: [identity] } = await client.query(`
    SELECT current_setting('server_version') AS version, inet_server_addr()::text AS address,
      inet_server_port() AS port, current_setting('listen_addresses') AS listen,
      current_setting('data_directory') AS directory`);
  console.log("RECONCILIATION_LOCAL", JSON.stringify(identity));
  if (block !== "types") await categories(client);
  if (block !== "categories") await types(client);
})).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
