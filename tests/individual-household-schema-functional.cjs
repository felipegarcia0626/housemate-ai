const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const authId = "72000000-0000-4000-8000-000000000001";
const container = "supabase_db_housemate-jwt-local-nomigrations-2026110";
const root = path.join(__dirname, "..");
let database = "postgres";
let selected;
let bootstrapped;
let observedState;
const cookie = new Map();

function psql(sql) {
  return execFileSync("docker", ["exec", "-i", container, "psql", "-XqAt",
    "-U", "postgres", "-d", database, "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose"], {
    encoding: "utf8",
    input: sql,
    stdio: ["pipe", "pipe", "pipe"],
  }).trim();
}

const authModule = {
  SupabaseAuthError: class extends Error {},
  getAuthenticatedAuthUser: async () => ({ id: authId }),
  createSupabaseAuthServerClient: async () => ({
    auth: { getClaims: async () => ({ data: { claims: { sub: authId, session_id: "fixture-session" } } }) },
    rpc: async (name) => {
      assert.equal(name, "fn_ensure_individual_household");
      try {
        bootstrapped = JSON.parse(psql(`
          BEGIN;
          INSERT INTO auth.users (id,email,email_confirmed_at)
          VALUES ('${authId}','c34-fixture@example.test',now());
          SET LOCAL request.jwt.claim.sub = '${authId}';
          SET LOCAL request.jwt.claim.role = 'authenticated';
          SET LOCAL ROLE authenticated;
          SELECT public.fn_ensure_individual_household() AS household_id \\gset
          RESET ROLE;
          SELECT jsonb_build_object('householdId',h.id,'householdName',h.name,'individual',h.individual_owner_user_id=u.id,'userId',u.id,'memberId',m.id)
          FROM public.tb_households h JOIN public.tb_users u ON u.id=h.individual_owner_user_id JOIN public.tb_household_members m ON m.household_id=h.id AND m.user_id=u.id
          WHERE h.id=:'household_id' AND u.auth_user_id='${authId}';
          ROLLBACK;
        `));
        return { data: bootstrapped.householdId };
      } catch (error) {
        observedState = /ERROR:\s+([0-9A-Z]{5}):/.exec(String(error.stderr))?.[1];
        if (observedState !== "42883") throw error;
        return { error: { code: "PGRST202" } };
      }
    },
  }),
};

const modules = new Map();
function load(file) {
  if (file === "infrastructure/auth/supabase-server.client.ts") return authModule;
  if (file === "next/headers") return { cookies: async () => ({
    get: (key) => ({ value: cookie.get(key) }),
    set: (key, value) => cookie.set(key, value),
  }) };
  if (file === "infrastructure/auth/web-household-selection.ts") return {
    getSelectedWebHouseholdId: async () => selected,
    setSelectedWebHouseholdId: async (value) => { selected = value; },
  };
  if (file === "modules/context/authenticated-context.repository.ts") return {
    AuthenticatedContextRepositoryError: Error,
    findApplicationUserByAuthUserId: async () => ({ id: bootstrapped.userId }),
    findSelectableHouseholdsByUserId: async () => [bootstrapped],
  };
  if (file === "modules/households/household.service.ts") return {};
  if (modules.has(file)) return modules.get(file).exports;
  const mod = { exports: {} };
  modules.set(file, mod);
  const js = ts.transpileModule(fs.readFileSync(path.join(root, file), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function("require", "module", "exports", js)(
    (name) => name.startsWith("@/") ? load(name.slice(2) + ".ts") : load(name), mod, mod.exports,
  );
  return mod.exports;
}

(async () => {
  const { GET } = load("app/api/auth/households/route.ts");
  const broken = await GET();
  assert.equal(observedState, "42883");
  assert.equal(broken.status, 500);
  assert.equal((await broken.json()).error.code, "INTERNAL_ERROR");
  assert.equal(selected, undefined);
  database = "housemate_c1_0069";
  const compatible = await GET();
  assert.equal(compatible.status, 200);
  assert.deepEqual((await compatible.json()).data, [
    { householdId: selected, householdName: "Mis finanzas", individual: true, memberId: bootstrapped.memberId, selected: true },
  ]);
  console.log("PASS local schema A/B: SQLSTATE 42883 and GET 500 before 0071; real authenticated PostgreSQL RPC and GET 200 with 0071 (session and HTTP transport adapters)");
})().catch((error) => { console.error(error); process.exitCode = 1; });
