// Opt-in synthetic provider compatibility check. No application services or writes.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { performance } = require("node:perf_hooks");
if (!process.argv.includes("--live") || !process.env.OPENAI_API_KEY)
  throw new Error("Live check requires explicit --live and configured API key");
const root = path.resolve(__dirname, "..");
const cache = new Map();
function load(relative) {
  const filename = path.resolve(root, relative);
  if (cache.has(filename)) return cache.get(filename);
  const moduleRecord = { exports: {} };
  const source = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const scopedRequire = (name) =>
    name.startsWith("@/") ? load(name.slice(2) + ".ts") : require(name);
  new Function("require", "module", "exports", source)(
    scopedRequire,
    moduleRecord,
    moduleRecord.exports,
  );
  cache.set(filename, moduleRecord.exports);
  return moduleRecord.exports;
}
const adapter = load("infrastructure/openai/openai.adapter.ts");
const nativeFetch = global.fetch;
let baseline = false;
const metrics = [];
global.fetch = async (url, init) => {
  assert.equal(url, "https://api.openai.com/v1/responses");
  const body = JSON.parse(init.body);
  if (baseline) {
    body.model = "gpt-4o-mini";
    delete body.reasoning;
  } else assert.equal(body.model, "gpt-6-luna");
  const start = performance.now();
  const response = await nativeFetch(url, {
    ...init,
    body: JSON.stringify(body),
  });
  const result = await response.clone().json();
  const usage = result.usage ?? {};
  metrics.push({
    model: body.model,
    ms: Math.round(performance.now() - start),
    status: response.status,
    input: usage.input_tokens ?? null,
    output: usage.output_tokens ?? null,
    cached: usage.input_tokens_details?.cached_tokens ?? 0,
  });
  return response;
};
const cases = [
  [
    "expense",
    "Gasté 35000 pesos en transporte el 21/12/2026.",
    true,
    (value) =>
      value.kind === "CREATE_EXPENSE" &&
      value.totalAmount?.replace(/[^0-9]/g, "") === "35000" &&
      value.expenseDate === "2026-12-21",
  ],
  [
    "income",
    "Recibí 500000 pesos de salario el 21/12/2026.",
    true,
    (value) =>
      value.kind === "CREATE_INCOME" &&
      value.amount?.replace(/[^0-9]/g, "") === "500000" &&
      value.incomeDate === "2026-12-21",
  ],
  [
    "origin",
    "¿Cuánto he gastado este mes en el hogar Prueba?",
    true,
    (value) =>
      [
        "GET_EXPENSES",
        "GET_PERIOD_FINANCIAL_SUMMARY_TOOL_CALL",
        "GET_PERIOD_EXPENSE_CATEGORY_SUMMARY_TOOL_CALL",
      ].includes(value.kind) &&
      (
        value.filters?.originName ?? value.arguments?.originName
      )?.toLowerCase() === "prueba",
  ],
  [
    "category",
    "¿Cuánto gasté este mes en alimentación?",
    false,
    (value) =>
      [
        "GET_EXPENSES",
        "GET_PERIOD_FINANCIAL_SUMMARY_TOOL_CALL",
        "GET_PERIOD_EXPENSE_CATEGORY_SUMMARY_TOOL_CALL",
      ].includes(value.kind) &&
      (value.filters?.categoryName ?? value.arguments?.categoryName)
        ?.normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase() === "alimentacion",
  ],
  [
    "summary",
    "Resume ingresos, gastos y balance económico de noviembre de 2026.",
    false,
    (value) =>
      value.kind === "GET_PERIOD_FINANCIAL_SUMMARY_TOOL_CALL" &&
      value.arguments?.from === "2026-11-01" &&
      value.arguments?.to === "2026-11-30",
  ],
  [
    "ambiguous",
    "Registra 85000 pesos.",
    true,
    (value) => value.kind === "AMBIGUOUS_MOVEMENT",
  ],
];
const editOnly = process.argv.includes("--h014");
const editCases = [
  ["multiple-fields", "Cambiar monto a 20000 y descripción a Almuerzo.", false, v => v.kind === "CORRECTION" && v.changes?.some(c => c.field === "amount" && c.value.replace(/\D/g, "") === "20000") && v.changes?.some(c => c.field === "description" && c.value.toLowerCase().includes("almuerzo"))],
  ["natural-amount", "Me equivoqué, eran 20.000.", false, v => v.kind === "CORRECTION" && v.changes?.some(c => c.field === "amount" && c.value.replace(/\D/g, "") === "20000")],
  ["distribution", "Cambiar distribución a 50/50.", false, v => v.kind === "CORRECTION" && v.changes?.some(c => c.field === "distribution" && c.value.includes("50/50"))],
  ["date", "Cambiar fecha a ayer.", true, v => v.kind === "CORRECTION" && v.changes?.some(c => c.field === "date" && c.value.toLowerCase() === "ayer")],
  ["remove-description", "Elimina la descripción.", true, v => v.kind === "CORRECTION" && v.changes?.some(c => c.field === "description" && c.value === "")],
];
const conceptOnly = process.argv.includes("--h011-concept");
const captureOnly = process.argv.includes("--h011") || conceptOnly || editOnly;
const captureCases = [
  ["ambiguous-payment", "Quiero registrar un gasto de 50.000 en alimentación, pagado 50/50", false, value => value.kind === "CREATE_EXPENSE" && value.splitRequested === true && value.totalAmount?.replace(/[^0-9]/g, "") === "50000"],
  ["equal-ratio", "Quiero registrar un gasto de 50.000 en alimentación, reparto 50/50", false, value => value.kind === "CREATE_EXPENSE" && value.splitRequested === true && value.totalAmount?.replace(/[^0-9]/g, "") === "50000"],
  ["macro-no-date", "Quiero registrar un gasto de 50.000 en alimentación", false, value => value.kind === "CREATE_EXPENSE" && value.expenseDate === null && value.categoryName?.toLowerCase() === "alimentación"],
  ["named-split", "Gasté 50000 en supermercado, pagó Ana, reparto yo 70% y Ana 30%", false, value => value.kind === "CREATE_EXPENSE" && value.paidByMemberName?.toLowerCase() === "ana" && value.splitRequested && value.splitInstructions?.length === 2],
  ["income-no-date", "Recibí 500000 pesos de salario", true, value => value.kind === "CREATE_INCOME" && value.incomeDate === null && value.amount?.replace(/[^0-9]/g, "") === "500000"],
  ["income-explicit-concept", "Recibí un ingreso de 100.000 por concepto de salario", false, value => value.kind === "CREATE_INCOME" && value.description?.toLowerCase() === "salario" && value.categoryName?.toLowerCase() === "salario"],
];
(async () => {
  let failures = 0;
  for (const useBaseline of captureOnly ? [false] : [false, true]) {
    baseline = useBaseline;
    for (const [label, message, personal, check] of editOnly ? editCases : conceptOnly ? captureCases.filter(([label]) => label === "income-explicit-concept") : captureOnly ? captureCases : cases) {
      try {
        const result = await adapter.interpretExpenseMessage(message, personal);
        const pass = Boolean(check(result));
        console.log(
          JSON.stringify({
            model: baseline ? "gpt-4o-mini" : "gpt-6-luna",
            case: label,
            kind: result.kind,
            pass,
          }),
        );
        if (!pass && !baseline) failures++;
        if (
          label === "summary" &&
          result.kind === "GET_PERIOD_FINANCIAL_SUMMARY_TOOL_CALL"
        ) {
          const observation = await adapter.explainPeriodFinancialSummary(
            result,
            {
              from: "2026-11-01",
              to: "2026-11-30",
              complete: true,
              totalIncome: 500000,
              totalSpent: 100000,
              netAmount: 400000,
              movementCount: 2,
            },
          );
          const correct =
            typeof observation === "string" &&
            /ingresos/i.test(observation) &&
            /gastos/i.test(observation);
          console.log(
            JSON.stringify({
              model: baseline ? "gpt-4o-mini" : "gpt-6-luna",
              case: "summary_observation",
              pass: correct,
            }),
          );
          if (!correct && !baseline) failures++;
        }
      } catch (error) {
        console.log(
          JSON.stringify({
            model: baseline ? "gpt-4o-mini" : "gpt-6-luna",
            case: label,
            error: error.name,
            pass: false,
          }),
        );
        if (!baseline) failures++;
      }
    }
  }
  for (const model of ["gpt-6-luna", "gpt-4o-mini"]) {
    const rows = metrics.filter((m) => m.model === model);
    const input = rows.reduce((sum, m) => sum + (m.input ?? 0), 0),
      output = rows.reduce((sum, m) => sum + (m.output ?? 0), 0),
      cached = rows.reduce((sum, m) => sum + m.cached, 0);
    const rates =
      model === "gpt-6-luna" ? [0.1, 0.01, 0.5] : [0.15, 0.075, 0.6];
    console.log(
      JSON.stringify({
        model,
        requests: rows.length,
        httpStatuses: rows.map((m) => m.status),
        meanMs: Math.round(
          rows.reduce((sum, m) => sum + m.ms, 0) / Math.max(rows.length, 1),
        ),
        input,
        output,
        cached,
        estimatedUSD:
          ((input - cached) * rates[0] +
            cached * rates[1] +
            output * rates[2]) /
          1e6,
      }),
    );
  }
  assert.equal(failures, 0, "Candidate live model failed synthetic cases");
})()
  .catch((error) => {
    console.log(error.message);
    process.exitCode = 1;
  })
  .finally(() => {
    global.fetch = nativeFetch;
  });
