const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");

const values = new Map();
const writes = [];
let session = "first";
let ensures = 0;
const mod = { exports: {} };
const source = fs.readFileSync("modules/households/individual-household.service.ts", "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const dependencies = {
  "next/headers": { cookies: async () => ({
    get: (name) => values.has(name) ? { value: values.get(name) } : undefined,
    set: (name, value) => values.set(name, value),
  }) },
  "@/infrastructure/auth/supabase-server.client": {
    SupabaseAuthError: class extends Error {},
    createSupabaseAuthServerClient: async () => ({
      auth: { getClaims: async () => ({ data: { claims: { sub: "user", session_id: session } } }) },
      rpc: async () => { ensures++; return { data: "individual" }; },
    }),
  },
  "@/infrastructure/auth/web-household-selection": {
    setSelectedWebHouseholdId: async (value) => writes.push(value),
  },
};
new Function("require", "module", "exports", outputText)((id) => dependencies[id], mod, mod.exports);

(async () => {
  const initialize = mod.exports.initializeIndividualHousehold;
  assert.equal(await initialize("user", "shared"), "individual");
  assert.equal(await initialize("user", "shared"), "shared");
  assert.equal(await initialize("user", "shared"), "shared");
  assert.equal(ensures, 1);
  session = "second";
  assert.equal(await initialize("user", "shared"), "individual");
  await assert.rejects(initialize("another-user", "shared"));
  assert.deepEqual(writes, ["individual", "individual"]);
  console.log("PASS individual selection on new session and preservation on renewed/same session (mock claims and cookies)");
})().catch((error) => { console.error(error); process.exitCode = 1; });
