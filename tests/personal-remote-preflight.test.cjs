"use strict";

const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { test } = require("node:test");
const { endpoint, validateCa, run, evaluate } = require("../scripts/personal-remote-preflight.cjs");
const { household, queries, tables, catalog } = require("../scripts/personal-remote-preflight-queries.cjs");

const host = "aws-0-us-east-1.pooler.supabase.com";
const url = "postgresql://postgres.ikrnstbdpthdejiqrzoz:literal%252F%40@" + host + ":5432/postgres";
const tx = { db: "postgres", session_role: "postgres", effective_role: "postgres", pid: 123,
  read_only: "on", isolation: "repeatable read", version: "17.6", tx: "fixed", active_xact: "fixed",
  bypassrls: true, admin: true, catalog_first: true };
const injected = () => new Error("synthetic secret must never appear in output");

test("endpoint is exact and credentials decode once", () => {
  assert.equal(endpoint(url).password, "literal%2F@");
  for (const raw of [undefined, "", "invalid", url.replace(host, "other.invalid"),
    url.replace("5432", "6543"), url.replace("/postgres", "/other"),
    url.replace("ikrnstbdpthdejiqrzoz", "other"), url + "?sslmode=disable", url.replace("literal%252F%40", "")]) {
    assert.throws(() => endpoint(raw));
  }
  assert.throws(() => validateCa(Buffer.from("invalid CA"), "incorrect"), /CA_FINGERPRINT_MISMATCH/);
});

test("business statements are fixed, bound, scoped and contain no storage access", () => {
  assert.equal(tables.length, 19);
  assert.match(catalog, /c\.relname=ANY\(\$1/);
  for (const [id, requirements, sql] of queries) {
    assert.match(sql.trim(), /^(SELECT|WITH)\b/, id);
    assert.match(sql, /\$1::uuid/, id);
    assert.match(sql, /count\(/i, id);
    assert(!/;|storage\.objects|\bSELECT\s+\*|\b(COPY|UPDATE|INSERT|DELETE|CALL|ALTER|DROP|CREATE|COMMIT)\b/i.test(sql), id);
    assert(requirements.includes(":"));
  }
});

for (const [label, identity, accepted] of [
  ["different date", { total: "1", name_matches: "1", bogota_date_matches: "0", utc_date_matches: "0",
    created_at_utc: "2026-10-12T12:00:00.123456Z", created_date_bogota: "2026-10-12" }, true],
  ["UTC and Bogotá differ", { total: "1", name_matches: "1", bogota_date_matches: "0", utc_date_matches: "1",
    created_at_utc: "2026-10-16T02:00:00.123456Z", created_date_bogota: "2026-10-15" }, true],
  ["NULL date", { total: "1", name_matches: "1", bogota_date_matches: "0", utc_date_matches: "0",
    created_at_utc: null, created_date_bogota: null }, true],
  ["wrong name", { total: "1", name_matches: "0" }, false],
  ["missing UUID", { total: "0", name_matches: "0" }, false],
  ["duplicate UUID", { total: "2", name_matches: "2" }, false]
]) {
  test("household identity: " + label, async () => {
    const inventory = Object.entries({
      tb_households: ["id", "name", "created_at"],
      tb_notifications: ["household_id"]
    }).map(([name, columns]) => ({ name, kind: "r", can_read: true,
      columns: columns.map((name) => ({ name, base_type: true, rls_active: false })) }));
    const seen = [];
    const result = await evaluate(async (sql, args) => {
      if (sql === catalog) return inventory;
      assert.deepEqual(args, [household]);
      seen.push(sql);
      return seen.length === 1 ? [identity] : [{ total: "0" }];
    });
    assert.equal(result.state, accepted ? "PERSONAL_PREFLIGHT_COMPLETE_WITH_GAPS" : "PERSONAL_SCOPE_MISMATCH");
    assert.equal(seen.length, accepted ? 2 : 1);
    assert.deepEqual(result.aggregates["6.1_household"], [identity]);
  });
}

function fixture(fault) {
  const c = new EventEmitter();
  const commands = [];
  let connections = 0;
  let identities = 0;
  const stream = { encrypted: true, authorized: fault !== "certificate",
    servername: fault === "hostname" ? "wrong.invalid" : host, getProtocol: () => "TLSv1.3", destroyed: false };
  c.connection = { stream };
  c.connect = async () => {
    connections++;
    if (fault === "connect") throw injected();
  };
  c.query = async (sql) => {
    commands.push(sql);
    if (sql.startsWith("BEGIN") && fault === "begin") throw injected();
    if (sql.includes("pg_backend_pid()")) {
      identities++;
      return { rows: [{ ...tx, read_only: fault === "readwrite" ? "off" : "on",
        pid: fault === "pid" && identities > 1 ? 456 : 123 }] };
    }
    if (sql === "ROLLBACK") {
      if (fault === "rollback") throw injected();
      return { command: "ROLLBACK" };
    }
    if (sql === "SELECT 1" && fault === "query") throw injected();
    if (sql === "SELECT 1" && fault === "disconnect") c.emit("end");
    return { rows: [] };
  };
  c.end = async () => {
    if (fault === "close") throw injected();
    stream.destroyed = true;
  };
  return { c, commands, connections: () => connections };
}

for (const fault of ["none", "certificate", "hostname", "connect", "begin", "readwrite", "pid",
  "query", "disconnect", "rollback", "close"]) {
  test("session lifecycle without network: " + fault, async () => {
    const f = fixture(fault);
    let clients = 0;
    const result = await run(async () => { clients++; return f.c; }, async (query) => {
      await query("SELECT 1");
      return { state: "PERSONAL_PREFLIGHT_COMPLETE_WITH_GAPS" };
    });
    assert.equal(clients, 1);
    assert.equal(f.connections(), 1);
    assert.equal(JSON.stringify(result).includes("synthetic secret"), false);
    assert.equal(result.state, fault === "none" ? "PERSONAL_PREFLIGHT_COMPLETE_WITH_GAPS" : "PERSONAL_PREFLIGHT_BLOCKED");
    assert.equal("data" in result, fault === "none");
    if (["connect", "certificate", "hostname"].includes(fault)) assert.deepEqual(f.commands, []);
    if (["readwrite", "pid"].includes(fault)) assert(!f.commands.includes("SELECT 1"));
    if (["readwrite", "pid", "query", "none"].includes(fault)) assert.equal(f.commands.at(-1), "ROLLBACK");
    if (fault === "disconnect") assert(!f.commands.includes("ROLLBACK"));
    if (fault === "close") assert.equal(result.closed, false);
    if (fault === "rollback") assert.equal(result.rollback, false);
  });
}
