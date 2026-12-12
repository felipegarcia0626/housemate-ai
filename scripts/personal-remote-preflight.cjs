"use strict";

const fs = require("node:fs/promises");
const { createHash, X509Certificate } = require("node:crypto");
const { household, tables, catalog, queries } = require("./personal-remote-preflight-queries.cjs");

const host = "aws-0-us-east-1.pooler.supabase.com";
const project = "ikrnstbdpthdejiqrzoz";
const referenceFile = "C:/Users/user/AppData/Local/Temp/housemate-reference-2d41262e6b094fbb91b97ac039d85ab8/stdout.log";
const referenceHash = "a81d1afedcc07c5e49c45c7d8576b93b933458e970b15340c23400f154c498cc";
const begin = "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY";
const session = `SELECT pg_catalog.current_database() AS db, current_user AS effective_role, session_user AS session_role,
 pg_catalog.pg_backend_pid() AS pid,pg_catalog.transaction_timestamp()::text AS tx,
 pg_catalog.current_setting('transaction_read_only') AS read_only,
 pg_catalog.current_setting('default_transaction_read_only') AS default_read_only,
 pg_catalog.current_setting('transaction_isolation') AS isolation,pg_catalog.current_setting('server_version') AS version,
 pg_catalog.current_setting('application_name') AS app,
 (pg_catalog.current_schemas(true))[1]='pg_catalog' AS catalog_first,
 (SELECT xact_start::text FROM pg_catalog.pg_stat_activity WHERE pid=pg_catalog.pg_backend_pid()) AS active_xact,
 (SELECT rolbypassrls FROM pg_catalog.pg_roles WHERE rolname=current_user) AS bypassrls,
 (SELECT rolcreaterole AND rolcreatedb FROM pg_catalog.pg_roles WHERE rolname=current_user) AS admin,
 pg_catalog.pg_has_role('pg_read_all_data','USAGE') AS read_all_data`;

function endpoint(raw) {
  if (!raw || raw !== raw.trim() || /[\r\n\t]/.test(raw)) throw Error("INVALID_DATABASE_URL");
  const u = new URL(raw);
  const user = decodeURIComponent(u.username);
  const password = decodeURIComponent(u.password);
  if (!["postgres:", "postgresql:"].includes(u.protocol) || u.hostname !== host || u.port !== "5432" ||
      u.pathname !== "/postgres" || u.search || u.hash || user !== "postgres." + project || !password) {
    throw Error("INVALID_ENDPOINT_OR_CREDENTIALS");
  }
  return { host, port: 5432, database: "postgres", user, password };
}

function validateCa(bytes, fingerprint, now = Date.now()) {
  if (createHash("sha256").update(bytes).digest("hex") !== fingerprint) throw Error("CA_FINGERPRINT_MISMATCH");
  const ca = new X509Certificate(bytes);
  if (!ca.ca || !ca.verify(ca.publicKey) || !(Date.parse(ca.validFrom) <= now && now < Date.parse(ca.validTo))) {
    throw Error("CA_INVALID");
  }
}

function tlsEvidence(stream) {
  const protocol = stream?.getProtocol?.();
  if (!stream?.encrypted || !stream.authorized || stream.servername !== host ||
      !["TLSv1.2", "TLSv1.3"].includes(protocol)) throw Error("TLS_NOT_VERIFIED");
  return { authorized: true, hostname_verified: true, sni: host, protocol };
}

function assertSession(row, first) {
  if (row?.db !== "postgres" || row.session_role !== "postgres" || row.effective_role !== "postgres" ||
      row.read_only !== "on" || row.isolation !== "repeatable read" || !row.bypassrls || !row.admin || !row.catalog_first ||
      !Number.isInteger(row.pid) || !row.tx || (row.active_xact && row.active_xact !== row.tx) ||
      (first && (row.pid !== first.pid || row.tx !== first.tx || row.version !== first.version))) {
    throw Error("SESSION_GUARD_FAILED");
  }
}

function eligible(inventory, requirements) {
  return requirements.split(";").every((item) => {
    const [name, columns] = item.split(":");
    const table = inventory.get(name);
    return table?.kind === "r" && table.can_read && columns.split(",").every((name) =>
      table.columns?.some((column) => column.name === name && column.base_type && !column.rls_active));
  });
}

const sharedRequirements = "tb_household_members:id,household_id,user_id,status,role;" +
  "tb_expenses:id,household_id,created_by,paid_by,category_id,status,currency,total_amount;" +
  "tb_incomes:id,household_id,created_by,member_id,category_id,amount;" +
  "tb_expense_items:expense_id,category_id,total_amount,quantity,unit_price;" +
  "tb_expense_distributions:expense_id,household_member_id,amount,percentage";

const safeCodes = /^(?:[0-9A-Z]{5}|EPERM|EACCES|ENOENT|EAI_AGAIN|ENOTFOUND|ETIMEDOUT|ECONNRESET|ECONNREFUSED|ERR_TLS_CERT_ALTNAME_INVALID|UNABLE_TO_VERIFY_LEAF_SIGNATURE|UNABLE_TO_GET_ISSUER_CERT_LOCALLY|CERT_HAS_EXPIRED|SELF_SIGNED_CERT_IN_CHAIN)$/;
const ownErrors = new Set(["INVALID_DATABASE_URL", "INVALID_ENDPOINT_OR_CREDENTIALS", "CA_FINGERPRINT_MISMATCH",
  "CA_INVALID", "TLS_NOT_VERIFIED", "SESSION_GUARD_FAILED", "CLIENT_DISCONNECTED", "CATALOG_SCOPE_UNSAFE"]);
const errorCode = (error) => safeCodes.test(error?.code ?? "") ? error.code :
  ownErrors.has(error?.message) ? error.message : "UNSPECIFIED_ERROR";

async function run(makeClient, work) {
  const result = { started_utc: new Date().toISOString(), state: "PERSONAL_PREFLIGHT_BLOCKED",
    endpoint_validated: false, attempted: false, rollback: false, closed: false };
  let client;
  let began = false;
  let disconnected = false;
  let phase = "prepare";
  try {
    client = await makeClient();
    result.endpoint_validated = true;
    client.on("error", () => { disconnected = true; });
    client.on("end", () => { disconnected = true; });
    phase = "connect";
    result.attempted = true;
    await client.connect();
    result.tls = tlsEvidence(client.connection.stream);
    phase = "begin";
    await client.query(begin);
    began = true;
    const guarded = async (first) => {
      if (disconnected) throw Error("CLIENT_DISCONNECTED");
      const row = (await client.query(session)).rows[0];
      assertSession(row, first);
      return row;
    };
    phase = "identity";
    const first = await guarded();
    result.session = first;
    phase = "catalog_and_aggregates";
    const data = await work(async (sql, args) => {
      await guarded(first);
      return (await client.query(sql, args)).rows;
    });
    await guarded(first);
    result.stable = true;
    result.data = data;
  } catch (error) {
    result.failure = { phase, code: errorCode(error) };
  } finally {
    if (began && !disconnected) {
      try { result.rollback = (await client.query("ROLLBACK")).command === "ROLLBACK" && !disconnected; }
      catch (error) { result.rollback_error = errorCode(error); }
    }
    if (client) {
      try {
        await client.end();
        result.closed = client.connection.stream.destroyed === true;
      } catch (error) { result.close_error = errorCode(error); }
    }
  }
  if (!result.failure && result.rollback && result.closed && result.stable) result.state = result.data.state;
  else delete result.data;
  return result;
}

async function localReference() {
  try {
    const bytes = await fs.readFile(referenceFile);
    if (createHash("sha256").update(bytes).digest("hex") !== referenceHash) return null;
    const capture = /\[sql-reference-catalog\] BEGIN JSON\r?\n(.*?)^\[sql-reference-catalog\] END JSON/ms.exec(bytes.toString("utf8"));
    return capture ? JSON.parse(capture[1]).catalog.columns : null;
  } catch { return null; }
}

function compareColumns(inventory, reference) {
  if (!reference) return { state: "NOT_RUN_LOCAL_REFERENCE_UNAVAILABLE" };
  const differences = [];
  for (const name of tables.slice(0, 8)) {
    const actual = inventory.get(name);
    if (!actual) { differences.push({ table: name, state: "ABSENT_REMOTE" }); continue; }
    const expected = reference.filter((column) => column.relation === "public." + name);
    for (const column of expected) {
      const remote = actual.columns?.find((item) => item.name === column.name);
      if (!remote || remote.type !== column.type || remote.nullable === column.notNull) {
        differences.push({ table: name, column: column.name,
          expected: { type: column.type, nullable: !column.notNull },
          observed: remote ? { type: remote.type, nullable: remote.nullable } : null });
      }
    }
    for (const column of actual.columns ?? []) {
      if (!expected.some((item) => item.name === column.name)) differences.push({ table: name, column: column.name, state: "REMOTE_ONLY_COLUMN" });
    }
  }
  return { state: "COMPARED_TYPES_AND_NULLABILITY", differences };
}

async function evaluate(query, reference) {
  const objects = await query(catalog, [tables]);
  const inventory = new Map(objects.map((table) => [table.name, table]));
  const columns = compareColumns(inventory, reference);
  const agreements = {};
  const omitted = {
    storage_objects: "NOT_RUN_OUT_OF_SCOPE",
    seed_category_collisions: "NOT_RUN_REQUIRES_APPROVED_SEED_COMPARISON",
    external_identifier_collisions_outside_selection: "NOT_RUN_SAFETY",
    unscoped_events_and_retries: "NOT_RUN_SAFETY_NO_HOUSEHOLD_KEY",
    external_consumers: "X1_X8_NOT_CONFIRMED"
  };
  for (const [id, requirements, sql] of queries) {
    const localRequirements = requirements.replace(/;auth\.users:id$/, "");
    const used = sql.startsWith("WITH RECURSIVE\n") ? sharedRequirements + ";" + localRequirements : localRequirements;
    if (!eligible(inventory, used)) {
      if (id === "6.1_household") throw Error("CATALOG_SCOPE_UNSAFE");
      omitted[id] = "NOT_RUN_SAFETY_SCHEMA_OR_VISIBILITY";
      continue;
    }
    if (id === "6.2_auth") {
      const visible = await query(`SELECT EXISTS(SELECT 1 FROM pg_catalog.pg_class c
        JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace JOIN pg_catalog.pg_attribute a ON a.attrelid=c.oid
        WHERE n.nspname='auth' AND c.relname='users' AND c.relkind='r' AND a.attname='id' AND a.atttypid=2950
          AND has_column_privilege(c.oid,a.attnum,'SELECT') AND NOT row_security_active(c.oid)) AS ok`);
      if (!visible[0]?.ok) { omitted[id] = "NOT_RUN_SAFETY_AUTH_VISIBILITY"; continue; }
    }
    agreements[id] = await query(sql, [household]);
    if (id === "6.1_household") {
      const r = agreements[id][0];
      if (r?.total !== "1" || r.name_matches !== "1") {
        return { state: "PERSONAL_SCOPE_MISMATCH", catalog: objects, column_comparison: columns, aggregates: agreements, omitted };
      }
    }
  }
  return { state: "PERSONAL_PREFLIGHT_COMPLETE_WITH_GAPS", catalog: objects, column_comparison: columns, aggregates: agreements, omitted };
}

async function main() {
  if (process.argv.length !== 3 || process.argv[2] !== "--remote-preflight") throw Error("EXPLICIT_REMOTE_MODE_REQUIRED");
  const reference = await localReference();
  const result = await run(async () => {
    const options = endpoint(process.env.DATABASE_URL);
    const { strictTls, caFile, caHash } = require("../tests/postgres-strict-tls.cjs");
    const ca = await fs.readFile(caFile);
    validateCa(ca, caHash);
    const { Client } = require("pg");
    return new Client({ ...options, ssl: { ...strictTls(ca), minVersion: "TLSv1.2" },
      sslnegotiation: "postgres", application_name: "housemate-a3186",
      connectionTimeoutMillis: 10000, query_timeout: 12000, statement_timeout: 10000,
      idle_in_transaction_session_timeout: 20000 });
  }, (query) => evaluate(query, reference));
  console.log("PERSONAL_PREFLIGHT " + JSON.stringify(result));
  if (result.state === "PERSONAL_PREFLIGHT_BLOCKED") process.exitCode = 1;
  if (result.state === "PERSONAL_SCOPE_MISMATCH") process.exitCode = 2;
}

module.exports = { endpoint, validateCa, tlsEvidence, assertSession, run, evaluate };
if (require.main === module) main().catch(() => { console.error("PERSONAL_PREFLIGHT_INVALID_INVOCATION"); process.exitCode = 1; });
