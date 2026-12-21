const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");
const local = process.argv.includes("--local-sql");
const id = (n) => `69000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const fixture = fs.readFileSync(path.join(__dirname, "personal-finance-consolidation.sql"), "utf8")
  .split("SET LOCAL request.jwt.claim.sub")[0];
const base = "http://localhost/api/personal-finances?from=2026-12-01&to=2026-12-31";
let actor = id(1);
let revoked = false;
let fail = false;
let ineligible = false;
const calls = [];

function literal(value) {
  if (value === null) return "NULL";
  return "'" + String(typeof value === "object" ? JSON.stringify(value) : value).replaceAll("'", "''") + "'";
}

function sql(name, args = {}) {
  assert.ok(["fn_personal_finance_summary", "fn_personal_finance_detail", "fn_personal_finance_filter_options", "fn_delete_personal_finance_history"].includes(name));
  const parameters = Object.entries(args).map(([key, value]) => {
    assert.match(key, /^p_[a-z_]+$/);
    return `${key} => ${literal(value)}`;
  });
  const change = revoked ? "UPDATE public.tb_household_members SET status='REMOVED' WHERE id=pg_temp.fixture(33);" : "";
  const output = execFileSync("docker", [
    "exec", "-i", "supabase_db_housemate-jwt-local-nomigrations-2026110",
    "psql", "-XqAt", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "housemate_c1_0069",
  ], { encoding: "utf8", input: `${fixture}
    ${change}
    SET LOCAL request.jwt.claim.sub = ${literal(actor)};
    SET LOCAL request.jwt.claim.role = 'authenticated';
    SET LOCAL ROLE authenticated;
    SELECT coalesce(to_jsonb(public.${name}(${parameters.join(",")})), 'null'::jsonb);
    ROLLBACK;` });
  return JSON.parse(output.trim());
}

const auth = {
  createSupabaseAuthServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: actor ? { id: actor } : null }, error: null }) },
    rpc: async (name, args) => {
      calls.push(name);
      if (fail || ineligible) {
        return { error: { code: ineligible ? "42501" : "XX000", message: "private diagnostic" } };
      }
      if (local) return { data: sql(name, args) };
      return { data: name === "fn_personal_finance_filter_options"
        ? { households: [], categories: [], uncategorized: false }
        : { income: "3500000.00", expense: "600000.00", result: "2900000.00",
            by_household: [], by_category: [], items: [], next_cursor: null } };
    },
  }),
};

const cache = new Map();
function load(file) {
  if (file.endsWith("infrastructure/auth/supabase-server.client.ts")) return auth;
  if (cache.has(file)) return cache.get(file).exports;
  const mod = { exports: {} };
  cache.set(file, mod);
  const js = ts.transpileModule(fs.readFileSync(path.join(root, file), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const resolve = (name) => {
    if (name.startsWith("@/")) return load(name.slice(2) + ".ts");
    if (name.startsWith(".")) return load(path.posix.normalize(path.posix.join(path.posix.dirname(file), name)) + ".ts");
    return require(name);
  };
  new Function("require", "module", "exports", js)(resolve, mod, mod.exports);
  return mod.exports;
}

const listing = load("app/api/personal-finances/route.ts");
const detail = load("app/api/personal-finances/movements/[kind]/[id]/route.ts");
async function list(suffix = "", status = 200) {
  const response = await listing.GET(new Request(base + suffix));
  const body = await response.json();
  assert.equal(response.status, status, JSON.stringify(body));
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  return body;
}
async function movement(kind, n, status = 200) {
  const response = await detail.GET(new Request(base.split("?")[0] + "/movements/" + kind + "/" + id(n)), {
    params: Promise.resolve({ kind, id: id(n) }),
  });
  assert.equal(response.status, status);
  return response.json();
}

(async () => {
  actor = null;
  await list("", 401);
  assert.equal(calls.length, 0);
  actor = id(1);
  for (const suffix of ["&from=2026-12-01", "&user_id=x", "&limit=101", "&cursor=AAA", "&order=other"]) {
    await list(suffix, 400);
  }
  ineligible = true;
  await list("", 403);
  ineligible = false;
  fail = true;
  assert.deepEqual(await list("", 500), { error: { code: "PERSISTENCE_ERROR" } });
  fail = false;
  const first = await list("&limit=1");
  assert.equal(first.expense, "600000.00");
  assert.equal(first.income, "3500000.00");
  assert.equal(first.result, "2900000.00");
  if (local) {
    assert.equal(first.options.households.length, 3);
    assert.equal(first.by_day.filter((row) => row.kind === "expense").reduce((sum,row) => sum + row.count, 0), 3);
    assert.ok(first.options.categories.some((c) => c.id === id(72) && !c.is_active));
    assert.ok(first.options.uncategorized);
    const next = await list("&cursor=" + first.next_cursor);
    assert.equal(next.expense, first.expense);
    assert.notEqual(next.items[0].id, first.items[0].id);
    await list("&order=asc&cursor=" + first.next_cursor, 400);
    const macro = await list("&category=" + id(71));
    assert.equal(macro.expense, "400000.00");
    assert.deepEqual(macro.options, first.options);
    assert.equal((await list("&category=" + id(72))).expense, "100000.00");
    assert.equal((await list("&category=uncategorized")).expense, "200000.00");
    assert.equal((await list("&household=" + id(99))).items.length, 0);
    const expense = await movement("expense", 43);
    assert.equal(expense.amount, first.items[0].amount);
    assert.equal(expense.original_amount, "400000.00");
    assert.equal(expense.user_id, undefined);
    assert.equal(expense.distributions, undefined);
    assert.equal((await movement("income", 52)).amount, "500000.00");
    assert.deepEqual(await movement("income", 53, 404), await movement("income", 99, 404));
    revoked = true;
    assert.equal((await movement("expense", 43)).historical, true);
    assert.equal((await list()).options.households.length, 3);
    const remove = (n) => detail.DELETE(new Request(base.split("?")[0] + "/movements/expense/" + id(n), { method: "DELETE" }), {
      params: Promise.resolve({ kind: "expense", id: id(n) }),
    });
    assert.equal((await remove(43)).status, 200);
    assert.equal((await remove(41)).status, 404);
    revoked = false;
    actor = id(2);
    await list("&cursor=" + first.next_cursor, 400);
    const single = await list();
    assert.equal(single.options.households.length, 1);
    assert.equal(single.expense, "300100.00");
    assert.ok(!single.options.categories.some((c) => c.id === id(72)));
    await movement("expense", 43, 404);
  }
  assert.ok(calls.every((name) => name.startsWith("fn_personal_finance_") || name === "fn_delete_personal_finance_history"));
  console.log(local ? "PASS HTTP handlers through repository and real local SQL (session transport stub)" : "PASS HTTP handlers with simulated session and RPC");
})().catch((error) => { console.error(error); process.exitCode = 1; });
