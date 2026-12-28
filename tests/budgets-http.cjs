// Only the SQL supervisor supplies the disposable local client. No provider URL.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const root = path.resolve(__dirname, "..");
const id = (n) => "77000000-0000-4000-8000-" + String(n).padStart(12, "0");
const line = (n, value, kind = "FIXED") => ({
  category_id: id(n),
  value: String(value),
  kind,
});
const free = {
  method: "FREE",
  status: "ACTIVE",
  allocations: [],
  base: null,
  saving: null,
};
const config = {
  method: "MANUAL",
  status: "ACTIVE",
  base: "4000000",
  saving: { kind: "PERCENT", value: "15" },
  allocations: [
    line(71, 20, "PERCENT"),
    line(72, 150000),
    line(73, 100000),
    line(80, 400000),
    line(82, 200000),
  ],
};
function loader(overrides = new Map()) {
  const cache = new Map();
  function load(filename) {
    const resolved = path.resolve(filename);
    if (overrides.has(resolved)) return overrides.get(resolved);
    if (cache.has(resolved)) return cache.get(resolved).exports;
    const loadedModule = { exports: {} };
    cache.set(resolved, loadedModule);
    const output = ts.transpileModule(fs.readFileSync(resolved, "utf8"), {
      compilerOptions: {
        esModuleInterop: true,
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
      },
      fileName: resolved,
    }).outputText;
    const localRequire = (specifier) => {
      if (specifier.startsWith("@/"))
        return load(path.join(root, specifier.slice(2) + ".ts"));
      if (specifier.startsWith("."))
        return load(path.resolve(path.dirname(resolved), specifier + ".ts"));
      return require(specifier);
    };
    new Function("require", "module", "exports", output)(
      localRequire,
      loadedModule,
      loadedModule.exports,
    );
    return loadedModule.exports;
  }
  return load;
}

module.exports = async function budgetsHttp(postgres) {
  const pg = postgres.getPgClient("housemate_test");
  await pg.connect();
  try {
    const fixture = fs.readFileSync(
      path.join(__dirname, "monthly-budgets.sql"),
      "utf8",
    );
    const boundary = fixture.indexOf("DO $$");
    assert.ok(boundary > 0 && fixture.startsWith("BEGIN;"));
    await pg.query(fixture.slice(0, boundary));
    const month = (
      await pg.query("select to_char(pg_temp.month_key(0),'YYYY-MM') as m")
    ).rows[0].m;
    const next = (
      await pg.query("select to_char(pg_temp.month_key(1),'YYYY-MM') as m")
    ).rows[0].m;
    const past = (
      await pg.query("select to_char(pg_temp.month_key(-1),'YYYY-MM') as m")
    ).rows[0].m;
    let actor = 1,
      household = 21,
      member = 31,
      owner = true;
    const auth = {
      resolveAuthenticatedContext: async () => {
        if (!actor)
          throw new types.AuthenticatedContextError("UNAUTHENTICATED", "Test");
        return {
          authUserId: id(actor),
          userId: id(actor + 10),
          memberId: id(member),
          householdId: id(household),
          source: "web",
        };
      },
    };
    const client = {
      auth: {
        getUser: async () => ({
          data: { user: { id: id(actor) } },
          error: null,
        }),
      },
      async rpc(name, args) {
        const {
          p_household: h,
          p_month: d,
          p_version: v,
          p_config: cfg,
        } = args;
        assert.equal(h, id(household));
        assert.ok(
          ["fn_budget_read", "fn_budget_save", "fn_budget_history"].includes(
            name,
          ),
        );
        await pg.query("SAVEPOINT http_rpc");
        try {
          const data = (
            await pg.query(
              name === "fn_budget_history"
                ? "SELECT public.fn_budget_history($1,$2,$3,$4) AS doc"
                : name === "fn_budget_read"
                  ? "SELECT public.fn_budget_read($1,$2) AS doc"
                  : "SELECT public.fn_budget_save($1,$2,$3,$4) AS doc",
              name === "fn_budget_history"
                ? [h, d, args.p_window, args.p_excluded]
                : name === "fn_budget_read"
                  ? [h, d]
                  : [h, d, v, cfg],
            )
          ).rows[0].doc;
          await pg.query("RELEASE SAVEPOINT http_rpc");
          return { data, error: null };
        } catch (e) {
          await pg.query("ROLLBACK TO SAVEPOINT http_rpc");
          await pg.query("RELEASE SAVEPOINT http_rpc");
          return {
            data: null,
            error: { code: e.code, message: "private " + e.message },
          };
        }
      },
    };
    const roleAdapter = {
      getSupabaseAdminClient: () => ({
        from(name) {
          assert.equal(name, "tb_household_members");
          const matches = {};
          return {
            select(fields) {
              assert.equal(fields, "role");
              return this;
            },
            eq(k, v) {
              matches[k] = v;
              return this;
            },
            async maybeSingle() {
              assert.deepEqual(matches, {
                id: id(member),
                user_id: id(actor + 10),
                household_id: id(household),
                status: "ACTIVE",
              });
              return {
                data: { role: owner ? "OWNER" : "MEMBER" },
                error: null,
              };
            },
          };
        },
      }),
    };
    const stub = (mod) => path.join(root, mod + ".ts");
    const load = loader(
      new Map([
        [stub("modules/context/authenticated-context.service"), auth],
        [
          stub("infrastructure/auth/supabase-server.client"),
          { createSupabaseAuthServerClient: async () => client },
        ],
        [stub("infrastructure/database/client"), roleAdapter],
        [
          stub("modules/categories/category.service"),
          {
            listActiveCategoryMacros: async () => [{ id: id(71) }],
            listHierarchicalCategories: async () => [
              { id: id(72), macroId: id(71) },
            ],
          },
        ],
      ]),
    );
    const types = load(stub("modules/context/authenticated-context.types"));
    const route = load(stub("app/api/budgets/route"));
    async function request(period, body, expected = 200, guard = household) {
      const method = body === undefined ? "GET" : "POST";
      const req = new Request("http://localhost/api/budgets?period=" + period, {
        method,
        headers: {
          "Content-Type": "application/json",
          "X-HouseMate-Expected-Household": id(guard),
        },
        body: JSON.stringify(body),
      });
      const res = await route[method](req);
      const dto = await res.json();
      assert.equal(
        res.status,
        expected,
        JSON.stringify([period, expected, res.status, dto.error]),
      );
      if (expected !== 200)
        assert.doesNotMatch(
          JSON.stringify(dto),
          /private|tb_|postgres|stack|P1 actor/i,
        );
      return dto.data ?? dto.error;
    }
    actor = null;
    await request(month, undefined, 401);
    actor = 1;
    await request("current", undefined, 409, 22);
    await request("2026-13", undefined, 422);
    await request(month + "&user_id=" + id(2), undefined, 422);
    await request(month, { version: "0", config: free, user_id: id(1) }, 422);
    await request(
      month,
      { version: "0", config: { ...free, allocations: [line(84, 1)] } },
      422,
    );
    const history = month + "&action=history";
    assert.equal(
      (await request(history, { window: 6, excluded: [] })).count,
      0,
    );
    await request(history, { window: 4, excluded: [] }, 422);
    await request(history, { window: 3, excluded: [], user_id: id(2) }, 422);
    const empty = await request("current");
    assert.equal(empty.plan.status, "NONE");
    assert.equal(empty.plan.scope, "PERSONAL");
    assert.equal(empty.template, null);
    assert.equal(empty.canEdit, true);
    assert.equal(
      (
        await request(month, {
          version: "0",
          config: { ...config, status: "DRAFT" },
        })
      ).status,
      "DRAFT",
    );
    const before = await request(month);
    assert.equal(before.plan.categories.filter((c) => c.kind).length, 5);
    const active = await request(month, { version: "1", config });
    assert.equal(active.version, "2");
    const { plan } = await request(month);
    for (const [key, value] of Object.entries({
      expected_income: 4000000,
      actual_income: 3500000,
      assigned: 1400000,
      unassigned: 2000000,
      planned_saving: 600000,
      covered: 520000,
      uncovered: 0,
      actual_expense: 520000,
    }))
      assert.equal(Number(plan[key]), value, key);
    assert.equal(Number(plan.global.available), 880000);
    assert.equal(
      Number(plan.categories.find((c) => c.id === id(72)).available),
      -15000,
    );
    assert.equal(
      (await request(month, { version: "1", config: free }, 409)).code,
      "BUDGET_CONFLICT",
    );
    await request(
      month,
      { version: "2", config: { ...config, base: "1000" } },
      422,
    );
    assert.equal((await request(month)).plan.version, "2");
    await request(month, {
      version: "2",
      config: { ...free, allocations: [line(71, 0)] },
    });
    assert.equal(
      (await request(month)).plan.categories.filter((c) => c.kind).length,
      1,
    );
    await request(month, { version: "3", config: free });
    assert.equal(
      (await request(month)).plan.categories.filter((c) => c.kind).length,
      0,
    );
    await request("template", {
      version: "0",
      config: { ...config, status: "TEMPLATE" },
    });
    await request(next, { version: "0", materialize: true });
    assert.equal((await request(next)).plan.status, "DRAFT");
    await request(next, { version: "0", materialize: true }, 409);
    await request("template", {
      version: "1",
      config: { ...free, status: "TEMPLATE" },
    });
    assert.equal(Number((await request(next)).plan.assigned), 1400000);
    assert.equal((await request(past)).canEdit, false);
    await request(past, { version: "0", config: free }, 422);
    household = 22;
    member = 32;
    owner = false;
    assert.equal((await request(month)).plan.scope, "COLLECTIVE");
    assert.equal((await request(month)).canEdit, false);
    await request(month, { version: "0", config: free }, 403);
    actor = 2;
    member = 33;
    owner = true;
    await pg.query("select set_config('request.jwt.claim.sub',$1,true)", [
      id(2),
    ]);
    await request(month, { version: "0", config: free });
    assert.equal(Number((await request(month)).plan.actual_income), 1300000);
    household = 21;
    member = 31;
    await request(month, undefined, 403);
    await request(month, { version: "4", config: free }, 403);
    household = 22;
    member = 32;
    actor = 1;
    await pg.query(
      "RESET ROLE; SELECT public.fn_leave_household(pg_temp.bid(1),pg_temp.bid(22)); SET LOCAL ROLE authenticated",
    );
    await pg.query("select set_config('request.jwt.claim.sub',$1,true)", [
      id(1),
    ]);
    await request(month, undefined, 403);
    await request(month, { version: "1", config: free }, 403);
    console.log(
      "PASS P2 authenticated SQL role through real budget HTTP handlers: scope, planning, totals, template, conflict, eligibility and revocation (simulated Web identity and RPC transport)",
    );
  } finally {
    await pg.query("ROLLBACK");
    await pg.end();
  }
};
