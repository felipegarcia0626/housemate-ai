const fs = require("node:fs");
const path = require("node:path");
const { endpoint, validateCa, run } = require("./personal-remote-preflight.cjs");
const { household } = require("./personal-remote-preflight-queries.cjs");
const { categories, types, guard, guardParams, discrepancy, digest, docs } = require("./personal-selective-queries.cjs");
const { compareRoutineSignatures, fromReferenceCatalog, routineInputKey } = require("./postgres-signature-comparator.cjs");

const choices = new Set(["Categories", "Types", "Both"]);
const counterNames = ("direct_count closure_count missing_nodes cycle_nodes uuid_conflicts movement_type_conflicts " +
  "seed_hierarchy_conflicts attribute_differences unique_key_conflicts micro_conflicts_if_parents_reconciled " +
  "missing_parents incompatible_parents without_seed_candidate exact_seed_candidates").split(" ");
const confirm = "--confirm-authorized-readonly";
const expectedEnums = {
  status: ["public.expense_status", ["PENDING", "CONFIRMED", "CANCELLED"]],
  source: ["public.expense_source", ["WEB", "WHATSAPP", "RECEIPT"]],
};

function prepare(selection, confirmation) {
  if (!choices.has(selection) || confirmation !== confirm) throw Error("EXPLICIT_SELECTION_AND_CONFIRMATION_REQUIRED");
  const inputs = {};
  if (selection !== "Types") {
    const bytes = fs.readFileSync(path.join(docs, "a3-18-8-category-seeds.v1.json"));
    if (digest(bytes) !== "c3dc69102e9f668d1e2e5efd76ee2bf9fc97fd2585ea2d7e97bfeb7a5ddac35b")
      throw Error("LOCAL_INPUT_INVALID");
    const seed = JSON.parse(bytes).categories;
    if (seed.length !== 134) throw Error("LOCAL_INPUT_INVALID");
    inputs.seeds = JSON.stringify(seed);
  }
  if (selection !== "Categories") {
    const bytes = fs.readFileSync("C:/Users/user/AppData/Local/Temp/housemate-reference-2d41262e6b094fbb91b97ac039d85ab8/stdout.log");
    if (digest(bytes) !== "a81d1afedcc07c5e49c45c7d8576b93b933458e970b15340c23400f154c498cc")
      throw Error("LOCAL_INPUT_INVALID");
    const match = /\[sql-reference-catalog\] BEGIN JSON\r?\n([\s\S]*?)^\[sql-reference-catalog\] END JSON/ms
      .exec(bytes.toString("utf8"));
    const { routines, types } = JSON.parse(match[1]).catalog;
    if (!Array.isArray(routines) || !Array.isArray(types)) throw Error("LOCAL_INPUT_INVALID");
    inputs.referenceCatalog = { routines, types };
  }
  return inputs;
}

function compareTypes(result, referenceCatalog, names) {
  if (!Array.isArray(result.types)) throw Error("TYPE_DESCRIPTOR_INVALID");
  const byOid = new Map(result.types.map(t => [t.oid, t]));
  if (byOid.size !== result.types.length) throw Error("TYPE_DESCRIPTOR_INVALID");
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const columns = {};
  for (const [column, [identity, labels]] of Object.entries(expectedEnums)) {
    const matches = (result.columns ?? []).filter(c => c.name === column);
    if (matches.length > 1) throw Error("TYPE_DESCRIPTOR_INVALID");
    const c = matches[0];
    if (!c) { columns[column] = { present: false }; continue; }
    const t = byOid.get(c.type_oid);
    if (!t) throw Error("TYPE_DESCRIPTOR_INVALID");
    columns[column] = {
      present: true, identity_matches: `${t.namespace}.${t.name}` === identity && t.element_oid === null,
      enum_class_matches: t.kind === "e" && t.base_oid === null && t.element_oid === null,
      enum_order_matches: same(t.enum_labels, labels), column_contract_matches: c.typmod === -1 && c.not_null === true,
    };
  }
  const routines = compareRoutineInventory(result, referenceCatalog, names);
  return { columns, routines };
}

function compareRoutineInventory(result, referenceCatalog, names) {
  const statuses = { MATCH: "matched", INCOMPATIBLE: "incompatible", UNVERIFIED: "unverified", UNSUPPORTED: "unsupported" };
  const counts = { matched: 0, missing: 0, incompatible: 0, unverified: 0, unsupported: 0, additional: 0 };
  const observed = result.routines === null ? [] : result.routines;
  if (!Array.isArray(observed) || observed.some(r => r?.namespace !== "public" || !names.includes(r.name)))
    throw Error("TYPE_DESCRIPTOR_INVALID");

  function index(entries) {
    const known = new Map();
    let unknown = 0;
    for (const entry of entries) {
      const key = routineInputKey(entry.types, entry.routine);
      if (key === null) { unknown++; continue; }
      if (known.has(key)) throw Error("TYPE_DESCRIPTOR_INVALID");
      known.set(key, entry);
    }
    return { known, unknown };
  }

  for (const name of names) {
    const expected = index(referenceCatalog.routines.filter(r => r.schema === "public" && r.name === name)
      .map(r => fromReferenceCatalog(referenceCatalog, r)));
    const candidate = index(observed.filter(r => r.name === name).map(routine => ({ types: result.types, routine })));
    for (const [key, left] of expected.known) {
      const right = candidate.known.get(key);
      if (!right) continue;
      const { status } = compareRoutineSignatures(left.types, left.routine, right.types, right.routine);
      counts[statuses[status]]++;
      expected.known.delete(key);
      candidate.known.delete(key);
    }
    if (expected.unknown || candidate.unknown) {
      // A missing identity can hide a counterpart. Do not guess which overload is missing.
      counts.unverified += Math.max(expected.known.size + expected.unknown, candidate.known.size + candidate.unknown);
    } else {
      counts.missing += expected.known.size;
      counts.additional += candidate.known.size;
    }
  }
  return counts;
}

async function blocks(selection, query, inputs) {
  if (!choices.has(selection)) throw Error("EXPLICIT_SELECTION_AND_CONFIRMATION_REQUIRED");
  const output = { state: "SELECTIVE_READONLY_COMPLETE" };
  await query("SET LOCAL search_path = pg_catalog");
  await query("SET LOCAL lock_timeout = '2s'");
  if (selection !== "Types") {
    const [structure] = await query(guard, guardParams);
    const mismatch = discrepancy(structure);
    if (mismatch) return { state: "SELECTIVE_STRUCTURE_BLOCKED", code: mismatch[0], object: mismatch[1] };
    const rows = await query(categories, [household, inputs.seeds]);
    if (rows.length !== 1 || Object.keys(rows[0]).length !== counterNames.length ||
        !counterNames.every(key => typeof rows[0][key] === "string" && /^\d+$/.test(rows[0][key])))
      throw Error("CATEGORY_RESULT_INVALID");
    output.categories = rows[0];
  }
  if (selection !== "Categories") {
    const rows = await query(types);
    if (rows.length !== 1 || !rows[0].descriptors) throw Error("TYPE_DESCRIPTOR_INVALID");
    const names = /p\.proname IN \(([\s\S]*?)\)/.exec(types)[1];
    output.types = compareTypes(rows[0].descriptors, inputs.referenceCatalog, [...names.matchAll(/'([^']+)'/g)].map(m => m[1]));
  }
  return output;
}

async function main() {
  if (process.argv.length !== 4) throw Error("EXPLICIT_SELECTION_AND_CONFIRMATION_REQUIRED");
  const [selection, confirmation] = process.argv.slice(2);
  const inputs = prepare(selection, confirmation);
  const options = endpoint(process.env.DATABASE_URL);
  const { strictTls, caFile, caHash } = require("../tests/postgres-strict-tls.cjs");
  const ca = fs.readFileSync(caFile);
  validateCa(ca, caHash);
  const { Client } = require("pg");
  const result = await run(() => new Client({ ...options,
    ssl: { ...strictTls(ca), minVersion: "TLSv1.2" }, sslnegotiation: "postgres",
    connectionTimeoutMillis: 10000, statement_timeout: 10000, query_timeout: 12000,
    idle_in_transaction_session_timeout: 20000, application_name: "housemate-a31811",
  }), query => blocks(selection, query, inputs));
  const { state, tls, stable, rollback, closed, failure, rollback_error, close_error, data } = result;
  console.log(JSON.stringify({ state, tls, stable, rollback, closed, failure, rollback_error, close_error, data }));
  if (state !== "SELECTIVE_READONLY_COMPLETE") process.exitCode = 1;
}

module.exports = { prepare, blocks, compareTypes };
if (require.main === module) main().catch(error => {
  const safe = ["EXPLICIT_SELECTION_AND_CONFIRMATION_REQUIRED", "LOCAL_INPUT_INVALID"].includes(error.message);
  console.error(safe ? error.message : "SELECTIVE_LOCAL_PREPARATION_FAILED");
  process.exitCode = 1;
});
