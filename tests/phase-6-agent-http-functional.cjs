const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");
const routeModule = path.join(root, "app", "api", "agent", "route.ts");
const authServiceModule = path.join(
  root,
  "modules",
  "context",
  "authenticated-context.service.ts",
);
const authTypesModule = path.join(
  root,
  "modules",
  "context",
  "authenticated-context.types.ts",
);
const conversationModule = path.join(
  root,
  "modules",
  "agent",
  "conversation.service.ts",
);
const context = {
  authUserId: "67000000-0000-4000-8000-000000000001",
  householdId: "57000000-0000-4000-8000-000000000001",
  actorMemberId: "57000000-0000-4000-8000-000000000011",
  conversationKey: "web:57000000-0000-4000-8000-000000000001:57000000-0000-4000-8000-000000000011",
  source: "WEB",
  personal: false, householdName: "Casa",
};
const calls = [];
let conversationResult = {
  type: "READ_RESULT",
  operation: "GET_EXPENSES",
  data: [],
};
let conversationError = null;
let personalPerspective = false;
let authError = null;
let authenticated = {
  authUserId: "67000000-0000-4000-8000-000000000001",
  userId: "67000000-0000-4000-8000-000000000002",
  householdId: context.householdId,
  memberId: context.actorMemberId,
  source: "web",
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

const overrides = new Map([
  [
    path.resolve(authTypesModule),
    {
      AuthenticatedContextError: class AuthenticatedContextError extends Error {
        constructor(code) {
          super(code);
          this.code = code;
        }
      },
    },
  ],
  [
    path.resolve(authServiceModule),
    {
      resolveAgentWebPerspective: async () => ({ personal: personalPerspective, householdName: personalPerspective ? "Mis finanzas" : "Casa" }),
      resolveAuthenticatedContext: async () => {
        if (authError) throw authError;
        return authenticated;
      },
    },
  ],
  [
    path.resolve(conversationModule),
    {
      processAgentMessage: async (receivedContext, input) => {
        calls.push({ context: receivedContext, input });
        if (conversationError) throw conversationError;
        return conversationResult;
      },
    },
  ],
]);

function jsonRequest(body) {
  return new Request("http://localhost/api/agent", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
}

async function json(response) {
  assert.equal(response.headers.get("content-type"), "application/json");
  return response.json();
}

async function main() {
  const source = fs.readFileSync(routeModule, "utf8");
  for (const forbidden of [
    "getSupabaseAdminClient",
    "database/client",
    "repository",
    "receipt-ocr",
    "openai",
    "pending-proposal",
    ".from(",
    ".rpc(",
  ]) {
    assert.equal(
      source.includes(forbidden),
      false,
      "Route contains " + forbidden,
    );
  }

  const route = loader(overrides)(routeModule);
  assert.deepEqual(Object.keys(route), ["POST"]);

  calls.length = 0;
  const valid = await route.POST(
    jsonRequest(JSON.stringify({ message: "¿Cuánto gastamos?" })),
  );
  assert.equal(valid.status, 200);
  assert.deepEqual(await json(valid), { data: conversationResult });
  assert.deepEqual(calls[0], {
    context: {
      authUserId: authenticated.authUserId,
      householdId: context.householdId,
      actorMemberId: context.actorMemberId,
      conversationKey: context.conversationKey,
      source: "WEB",
  personal: false, householdName: "Casa",
    },
    input: { message: "¿Cuánto gastamos?", proposalVersion: null, presentedProposalId: null },
  });
  console.log(
    "PASS valid request delegates to Conversation Service with controlled context",
  );

  conversationResult = { type: "CLARIFICATION_REQUIRED", missingFields: [], message: "No tienes ninguna operación pendiente por cancelar." };
  const cancel = await route.POST(jsonRequest(JSON.stringify({ message: "Cancelar" })));
  assert.equal(cancel.status, 200);
  assert.deepEqual(await json(cancel), { data: conversationResult });
  assert.deepEqual(calls.at(-1).input, { message: "Cancelar", proposalVersion: null, presentedProposalId: null });
  assert.equal(calls.at(-1).context.householdId, context.householdId);
  conversationResult = { type: "CLARIFICATION_REQUIRED", missingFields: ["splits"], message: "**👥 ¿Cómo quieres distribuir el gasto?**\n\n💰 Monto: $ 50.000\n\n**Integrantes del hogar:**\n• Felipe\n• Luis" };
  const split = await route.POST(jsonRequest(JSON.stringify({ message: "Gasté 50.000" })));
  assert.equal(split.status, 200);
  assert.deepEqual(await json(split), { data: conversationResult });
  console.log("PASS H0.1.2 HTTP preserves controlled context and Web formatted messages");

  for (const outcome of [
    { type: "CLARIFICATION_REQUIRED", missingFields: [], message: "No tienes ninguna operación pendiente por confirmar." },
    { type: "CONFIRMED", proposalId: "proposal-1", status: "CONFIRMED", expenseId: "expense-1", expense: {}, message: "✅ Este gasto ya fue registrado correctamente. No necesitas confirmarlo de nuevo." },
    { type: "CONFIRMED", proposalId: "proposal-2", status: "CONFIRMED", incomeId: "income-1", income: {}, message: "✅ Este ingreso ya fue registrado correctamente. No necesitas confirmarlo de nuevo." },
    { type: "REJECTED", proposalId: "proposal-3", status: "REJECTED", message: "Esta operación fue cancelada y ya no puede confirmarse." },
  ]) {
    conversationResult = outcome;
    const result = await route.POST(jsonRequest(JSON.stringify({ message: "Sí" })));
    assert.equal(result.status, 200);
    assert.deepEqual((await json(result)).data, outcome.type === "CONFIRMED" ? { ...outcome, destinationHousehold: "Casa" } : outcome);
    assert.equal(calls.at(-1).context.householdId, context.householdId);
  }
  console.log("PASS H0.1.3 HTTP preserves confirmation-specific messages and controlled context");
  const presentedProposalId = "76000000-0000-4000-8000-000000000001";
  const updated = await route.POST(jsonRequest(JSON.stringify({message:"Sí",proposalVersion:"8",presentedProposalId})));
  assert.equal(updated.status,200);
  assert.deepEqual(calls.at(-1).input,{message:"Sí",proposalVersion:"8",presentedProposalId});
  const malformed = await route.POST(jsonRequest(JSON.stringify({message:"Sí",proposalVersion:8})));
  assert.equal(malformed.status,400);
  console.log("PASS H0.1.4 validates and forwards the presented proposal version only as a comparison");

  conversationResult = {
    type: "READ_RESULT",
    operation: "GET_CATEGORIES",
    data: [],
    message: "Catálogo textual de respaldo",
    categoryCatalog: [{ id: "macro", name: "Alimentación", movementType: "EXPENSE", micros: [{ id: "micro", name: "Cafeterías" }] }],
  };
  const catalog = await route.POST(jsonRequest(JSON.stringify({ message: "Ver catálogo completo", proposalVersion: "8", presentedProposalId })));
  assert.equal(catalog.status, 200);
  assert.deepEqual(await json(catalog), { data: conversationResult });
  assert.equal(calls.at(-1).context.householdId, context.householdId);
  assert.equal(calls.at(-1).input.proposalVersion, "8");
  console.log("PASS H0.1.6 HTTP retains structured catalog, textual fallback and proposal version");

  for (const request of [
    jsonRequest("{"),
    jsonRequest(""),
    jsonRequest(JSON.stringify({})),
    jsonRequest(JSON.stringify({ message: "" })),
    jsonRequest(JSON.stringify({ message: 123 })),
  ]) {
    const invalid = await route.POST(request);
    assert.equal(invalid.status, 400);
    assert.deepEqual(await json(invalid), {
      error: { code: "VALIDATION_ERROR", message: "Solicitud inválida." },
    });
  }
  console.log("PASS invalid JSON and message inputs return sanitized 400");

  calls.length = 0;
  conversationResult = {
    type: "PROPOSAL_CREATED",
    proposalId: "proposal-1",
    status: "AWAITING_CONFIRMATION",
  };
  const proposal = await route.POST(
    jsonRequest(
      JSON.stringify({
        message: "Registra 50000 de supermercado",
        householdId: "attacker-household",
        actorMemberId: "attacker-member",
        source: "ATTACKER",
        conversationKey: "attacker-conversation",
      }),
    ),
  );
  assert.equal(proposal.status, 200);
  assert.deepEqual((await json(proposal)).data, { ...conversationResult, destinationHousehold: "Casa" });
  assert.deepEqual(calls[0].context, context);
  assert.deepEqual(calls[0].input, {
    message: "Registra 50000 de supermercado",
    proposalVersion: null, presentedProposalId: null,
  });
  console.log("PASS client context fields are ignored");
  const previousResult = conversationResult;
  conversationResult = { type:"READ_RESULT", operation:"GET_BUDGET", message:"Presupuesto global", data:[], budgetCard:{kind:"summary",scope:"Mis finanzas",title:"Resumen presupuestal",status:"ACTIVE",month:"2026-12",rows:[{label:"Global",limit:"100000.00",spent:"0",available:"100000.00",percent:"0",state:"AVAILABLE"}]} };
  const budgetResponse=await route.POST(jsonRequest(JSON.stringify({message:"Ver presupuesto", householdId:"other"})));
  assert.equal(budgetResponse.status,200);
  assert.deepEqual((await json(budgetResponse)).data,conversationResult);
  assert.deepEqual(calls.at(-1).context,context);
  conversationResult=previousResult;
  console.log("PASS P4 Web controlled budget result");
  personalPerspective = true;
  const personalProposal = await route.POST(jsonRequest(JSON.stringify({message:"Registra",personal:false,householdName:"Otro"})));
  assert.equal(personalProposal.status,200);
  assert.equal(calls.at(-1).context.personal,true);
  assert.equal((await json(personalProposal)).data.destinationHousehold,"Mis finanzas");
  personalPerspective = false;

  const repeated = await route.POST(
    jsonRequest(JSON.stringify({ message: "Otra consulta" })),
  );
  assert.equal(repeated.status, 200);
  assert.equal(calls.at(-1).context.conversationKey, context.conversationKey);
  console.log("PASS same authenticated member and household reuse the Web conversation key");

  authenticated = {
    ...authenticated,
    memberId: "57000000-0000-4000-8000-000000000012",
  };
  await route.POST(jsonRequest(JSON.stringify({ message: "Otro miembro" })));
  assert.notEqual(calls.at(-1).context.conversationKey, context.conversationKey);
  assert.equal(
    calls.at(-1).context.conversationKey,
    `web:${context.householdId}:57000000-0000-4000-8000-000000000012`,
  );
  authenticated = { ...authenticated, householdId: "57000000-0000-4000-8000-000000000099" };
  await route.POST(jsonRequest(JSON.stringify({ message: "Otro hogar" })));
  assert.equal(
    calls.at(-1).context.conversationKey,
    "web:57000000-0000-4000-8000-000000000099:57000000-0000-4000-8000-000000000012",
  );
  console.log("PASS Web conversation keys isolate members and households");

  authenticated = {
    ...authenticated,
    householdId: context.householdId,
    memberId: context.actorMemberId,
  };
  for (const [code, status] of [
    ["UNAUTHENTICATED", 401],
    ["AUTH_PROVIDER_ERROR", 500],
    ["APPLICATION_USER_NOT_FOUND", 403],
    ["NO_ACTIVE_MEMBERSHIP", 403],
    ["HOUSEHOLD_SELECTION_REQUIRED", 409],
    ["PERSISTENCE_ERROR", 500],
  ]) {
    calls.length = 0;
    authError = new (overrides.get(path.resolve(authTypesModule)).AuthenticatedContextError)(code);
    const response = await route.POST(
      jsonRequest(JSON.stringify({ message: "No debe procesarse" })),
    );
    assert.equal(response.status, status);
    assert.equal(calls.length, 0);
  }
  authError = null;
  console.log("PASS authenticated context errors are mapped and stop Agent processing");

  conversationResult = {
    type: "CONFIRMED",
    proposalId: "proposal-1",
    status: "CONFIRMED",
    expenseId: "expense-1",
  };
  const confirmation = await route.POST(
    jsonRequest(JSON.stringify({ message: "Sí, confirmar" })),
  );
  assert.equal(confirmation.status, 200);
  assert.equal((await json(confirmation)).data.type, "CONFIRMED");
  assert.deepEqual(calls.at(-1).input, { message: "Sí, confirmar", proposalVersion: null, presentedProposalId: null });
  console.log(
    "PASS textual confirmation is delegated without direct proposal access",
  );

  const {AgentDomainError}=loader(overrides)(path.join(root,"modules/agent/agent.types.ts"));
  // Use the same module identity as the route loader through an explicit override.
  const eligibilityLoader=loader(new Map([...overrides,[path.join(root,"modules/agent/agent.types.ts"),{AgentDomainError}]]));
  const eligibilityRoute=eligibilityLoader(routeModule);
  conversationError=new AgentDomainError("ACCOUNT_NOT_ELIGIBLE","Financial access is unavailable.");
  const denied=await eligibilityRoute.POST(jsonRequest(JSON.stringify({message:"si"})));
  assert.equal(denied.status,403);
  assert.equal((await json(denied)).error.code,"ACCOUNT_NOT_ELIGIBLE");
  console.log("PASS Agent HTTP maps transactional eligibility to sanitized 403");
  conversationError = new Error("internal OpenAI or SQL detail");
  const failed = await route.POST(
    jsonRequest(JSON.stringify({ message: "test" })),
  );
  assert.equal(failed.status, 500);
  assert.deepEqual(await json(failed), {
    error: {
      code: "INTERNAL_ERROR",
      message: "No fue posible completar la operación.",
    },
  });
  console.log("PASS Agent errors are sanitized");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
