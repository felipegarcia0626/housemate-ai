const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { existsSync } = require("node:fs");
const path = require("node:path");
const { Writable } = require("node:stream");
const test = require("node:test");
const {
  assertWorkerMode,
  parseRunnerArguments,
  runSqlSuite,
} = require("../scripts/run-sql-tests.cjs");
const {
  referenceFlag,
  startMarker,
  endMarker,
  selectReferenceMigrations,
  buildReferenceCatalog,
  emitReferenceCatalog,
} = require("../scripts/sql-reference-catalog.cjs");

const runner = path.resolve(__dirname, "../scripts/run-sql-tests.cjs");
const catalogCollections = [
  "schemas", "roles", "memberships", "routines", "relations", "columns",
  "types", "constraints", "indexes", "sequences", "triggers", "policies",
  "directAcl", "effectiveAcl", "defaultPrivileges", "dependencies",
  "sharedDependencies", "extensions", "publications", "publicationTables",
];
const checkpoints = {
  30: "household_membership_lifecycle",
  43: "whatsapp_linking_persistence",
  54: "web_pending_proposal_jwt",
  59: "whatsapp_ambiguous_receipt_evidence",
  60: "whatsapp_legacy_identity_retirement",
};
const files = Array.from({ length: 62 }, (_, index) => {
  const version = index + 1;
  return String(version).padStart(4, "0") + "_" + (checkpoints[version] ?? "probe") + ".sql";
});
const migrations = files.map((name, index) => ({
  name,
  filePath: name,
  sha256: (index + 1).toString(16).padStart(64, "0"),
  sql: "REFERENCE_MIGRATION_" + (index + 1),
}));

function fakeCatalog() {
  const catalog = {
    database: "housemate_test",
    serverVersion: "18.4",
    authUsersAtCapture: false,
  };
  for (const key of catalogCollections) catalog[key] = [];
  catalog.routines.push({ schema: "public", name: "fn_set_pending_proposal_version" });
  catalog.publicationTables.push({
    publication: "supabase_realtime",
    schema: "public",
    table: "tb_notifications",
  });
  return catalog;
}

function captureOutput() {
  let text = "";
  const stream = new Writable({
    write(chunk, encoding, callback) {
      text += chunk.toString();
      callback();
    },
  });
  return { stream, get text() { return text; } };
}

test("the public parser and supervised parser agree on reference mode", () => {
  assert.deepEqual(parseRunnerArguments([]), { worker: false, mode: "suite", probe: "none" });
  assert.deepEqual(parseRunnerArguments([referenceFlag]), {
    worker: false, mode: "reference", probe: "none",
  });
  assert.deepEqual(parseRunnerArguments(["--supervised-worker", referenceFlag]), {
    worker: true, mode: "reference", probe: "none",
  });
  for (const args of [
    ["--typo"],
    [referenceFlag, referenceFlag],
    [referenceFlag, "--client-identity-self-test"],
    ["--supervised-worker", "--client-identity-self-test"],
    [referenceFlag, "--supervisor-probe-ok"],
  ]) {
    assert.throws(() => parseRunnerArguments(args));
  }
});

test("worker configuration must match both the launch mode and probe choice", () => {
  assert.doesNotThrow(() => assertWorkerMode("reference", "reference", "none", "none"));
  assert.throws(() => assertWorkerMode("reference", "suite", "none", "none"), /mode does not match/);
  assert.throws(() => assertWorkerMode("reference", undefined, "none", "none"), /mode does not match/);
  assert.throws(() => assertWorkerMode("reference", "reference", "success", "none"), /mode does not match/);
});

test("selects exactly 0001–0062 in order and refuses missing or duplicate versions", () => {
  assert.deepEqual(selectReferenceMigrations(["0063_not_in_reference.sql", ...files.toReversed()]), files);
  assert.throws(() => selectReferenceMigrations(files.slice(1)), /Missing reference migration 0001/);
  assert.throws(() => selectReferenceMigrations([...files, "0062_duplicate.sql"]), /Duplicate reference migration 0062/);
});

test("reference control flow runs the selected SQL once, captures before closing, and skips the remaining suite", async (t) => {
  t.mock.method(console, "log", () => {});
  const calls = [];
  const executed = [];
  const postgres = {
    getPgClient(database) {
      // The normal paths for 0059/0060 would request a maintenance or clone client.
      assert.equal(database, "housemate_test");
      return {
        async connect() {},
        async query(sql) {
          sql = sql.trim();
          calls.push(sql);
          if (sql.startsWith("REFERENCE_MIGRATION_")) executed.push(sql);
          if (sql.startsWith("SELECT pg_catalog.to_regclass")) return { rows: [{ present: false }] };
          if (sql.includes("AS role_count")) return { rows: [{ role_count: 3 }] };
          if (sql.includes("AS table_grantee_count")) {
            return { rows: [{ table_grantee_count: 3, function_grantee_count: 3 }] };
          }
          if (sql.includes("AS table_access_remains")) {
            return { rows: [{ table_access_remains: false, function_access_unexpected: false }] };
          }
          if (sql.includes("AS expense_id")) return { rows: [{ expense_id: "expense-probe" }] };
          if (sql.startsWith("INSERT INTO public.tb_incomes")) return { rows: [{ id: "income-probe" }] };
          if (sql.includes("AS digest")) return { rows: [{ digest: "same" }] };
          if (sql.startsWith("-- Catalog metadata only.")) return { rows: [{ catalog: fakeCatalog() }] };
          return { rows: [] };
        },
        async end() { calls.push("client-end"); },
      };
    },
  };
  const output = captureOutput();
  const lifecycle = {};
  await runSqlSuite(postgres, lifecycle, migrations, output.stream);
  assert.deepEqual(executed, migrations.map(({ sql }) => sql));
  assert.equal(lifecycle.stage, "capture-reference-catalog");
  assert.deepEqual(calls.slice(calls.indexOf("REFERENCE_MIGRATION_62") + 1).map((sql) =>
    sql.startsWith("-- Catalog metadata only.") ? "catalog-select" : sql), [
    "client-end",
    "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
    "SET LOCAL search_path TO pg_catalog",
    "catalog-select",
    "COMMIT",
    "client-end",
  ]);
  const [, json] = output.text.split("\n");
  assert.deepEqual(JSON.parse(json).migrations, migrations.map(({ name, sha256 }) => ({ name, sha256 })));
});

test("the framed JSON is reproducible and incomplete or unencodable captures fail", async () => {
  const output = captureOutput();
  await emitReferenceCatalog(buildReferenceCatalog(fakeCatalog(), migrations, false), output.stream);
  const [start, json, end, trailing] = output.text.split("\n");
  assert.equal(start, startMarker);
  assert.equal(end, endMarker);
  assert.equal(trailing, "");
  assert.equal(JSON.parse(json).formatVersion, 1);
  const repeatedOutput = captureOutput();
  await emitReferenceCatalog(buildReferenceCatalog(fakeCatalog(), migrations, false), repeatedOutput.stream);
  assert.equal(repeatedOutput.text, output.text);
  const broken = captureOutput();
  await assert.rejects(emitReferenceCatalog({ bigint: 1n }, broken.stream), TypeError);
  assert.equal(broken.text, "");
  assert.throws(() => buildReferenceCatalog(fakeCatalog(), migrations.slice(0, 61), false), /Missing/);
  const incomplete = fakeCatalog();
  delete incomplete.policies;
  assert.throws(() => buildReferenceCatalog(incomplete, migrations, false), /Incomplete/);
});

function runProbe(probe) {
  const source = [
    "const { runWindowsSqlLauncher, reportFailure } = require(process.argv[1]);",
    "runWindowsSqlLauncher('reference', process.argv[2]).catch(reportFailure);",
  ].join("\n");
  const child = spawnSync(process.execPath, ["-e", source, runner, probe], {
    encoding: "utf8",
    timeout: 90_000,
  });
  if (child.error) throw child.error;
  return { status: child.status, output: child.stdout + child.stderr };
}

test("Windows forwards the reference mode and worker success through the real Job", {
  skip: process.platform !== "win32",
}, () => {
  const { status, output } = runProbe("success");
  assert.equal(status, 0, output);
  assert.match(output, /\[sql-runner-probe\] mode=reference probe=success/);
  assert.match(output, /root-exited pid=\d+ code=0\b/);
  assert.match(output, /PASS npm run test:sql completed under Windows Job Object/);
});

test("Windows returns the real worker failure and removes its root after an empty Job", {
  skip: process.platform !== "win32",
}, () => {
  const { status, output } = runProbe("capture-failure");
  assert.equal(status, 37, output);
  assert.match(output, /\[sql-runner-probe\] mode=reference probe=capture-failure/);
  assert.match(output, /Injected reference catalog serialization failure/);
  assert.match(output, /root-exited pid=\d+ code=37\b/);
  assert.match(output, /active-processes=0[\s\S]*temp-root-removed/);
  assert.doesNotMatch(output, /PASS npm run test:sql completed under Windows Job Object/);
  assert.doesNotMatch(output, /\[sql-reference-catalog\] BEGIN JSON/);
  const root = output.match(/^\[sql-supervisor\] temp-root=(.+)\r?$/m)?.[1].trim();
  assert.ok(root, output);
  assert.equal(existsSync(root), false);
});
