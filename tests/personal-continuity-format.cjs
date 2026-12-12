"use strict";

const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { TextDecoder } = require("node:util");

const format = "housemate.continuity-manifest/v1";
const rowsVersion = "housemate-rows/v1";
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function json(value) {
  if (Array.isArray(value)) return "[" + value.map(json).join(",") + "]";
  if (value !== null && typeof value === "object") {
    return "{" + Object.keys(value).sort().map((key) => json(key) + ":" + json(value[key])).join(",") + "}";
  }
  assert(value === null || typeof value === "boolean" || typeof value === "string" || Number.isSafeInteger(value));
  if (typeof value === "string") assert.equal(utf8.decode(Buffer.from(value)), value, "Invalid Unicode");
  return JSON.stringify(value);
}

function parse(bytes) {
  const source = utf8.decode(bytes);
  const value = JSON.parse(source);
  // A second spelling, duplicate key, BOM or unsafe integer cannot round-trip.
  assert.equal(json(value) === source, true, "Noncanonical JSON");
  return value;
}

function word(value) {
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64BE(BigInt(value));
  return bytes;
}

function frame(value) {
  if (value === null) return Buffer.from([0]);
  const bytes = Buffer.from(value);
  return Buffer.concat([Buffer.from([1]), word(bytes.length), bytes]);
}

function validateValue(value, column) {
  if (value === null) {
    assert(column.nullable, "Unexpected NULL: " + column.name);
    return;
  }
  assert.equal(typeof value, "string");
  assert.equal(utf8.decode(Buffer.from(value)), value, "Invalid Unicode");
  assert(!value.includes("\0"), "NUL is not PostgreSQL text");
  const type = column.pg_type;
  if (type === "uuid") assert(uuid.test(value), "Invalid UUID");
  if (type === "boolean") assert(["true", "false"].includes(value), "Invalid boolean");
  if (type === "date" || type === "timestamp with time zone") {
    const date = value.slice(0, 10);
    assert(/^\d{4}-\d{2}-\d{2}$/.test(date) && !date.startsWith("0000"));
    assert.equal(new Date(date + "T00:00:00Z").toISOString().slice(0, 10), date);
    if (type === "date") assert.equal(date, value);
    else assert(/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\.\d{6}Z$/.test(value));
  }
  const numeric = /^numeric\((\d+),(\d+)\)$/.exec(type);
  if (numeric) {
    const [precision, scale] = numeric.slice(1).map(Number);
    const parts = /^(-?)(0|[1-9]\d*)\.(\d+)$/.exec(value);
    assert(parts && parts[3].length === scale &&
      (parts[2] === "0" ? 0 : parts[2].length) <= precision - scale &&
      !(parts[1] && /^0\.0+$/.test(value.slice(1))), "Invalid numeric precision or scale");
  }
  if (column.enum_labels) assert(column.enum_labels.includes(value), "Invalid enum value");
}

function fingerprints(table, columns, rows) {
  assert(Array.isArray(rows));
  assert.equal(columns[0].name, "id");
  for (const row of rows) {
    assert(Array.isArray(row) && row.length === columns.length, "Invalid row shape");
    columns.forEach((column, index) => validateValue(row[index], column));
  }
  const sorted = rows.slice().sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
  const distinct = new Set(sorted.map((row) => row[0])).size;
  assert.equal(distinct, sorted.length, "Duplicate PK");
  const descriptor = sha(json(columns));
  function digest(purpose) {
    const hash = createHash("sha256");
    for (const part of [rowsVersion, purpose, table, descriptor]) hash.update(frame(part));
    hash.update(word(sorted.length));
    for (const row of sorted) {
      for (const value of purpose === "PK" ? row.slice(0, 1) : row) hash.update(frame(value));
    }
    return hash.digest("hex");
  }
  return { rows: sorted, row_count: sorted.length, distinct_pk_count: distinct, pk_sha256: digest("PK"), content_sha256: digest("CONTENT") };
}

function pack(contract, rows, meta, verifySelection) {
  const references = verifySelection(rows);
  const files = new Map();
  const tables = contract.tables.map(({ table, columns, selection }) => {
    const { rows: sorted, ...counts } = fingerprints(table, columns, rows[table]);
    const file = table + ".json";
    const bytes = Buffer.from(json(sorted));
    files.set(file, bytes);
    return { table, columns, selection, ...counts, artifact: { file, bytes: bytes.length, file_sha256: sha(bytes) },
      references: references[table], checks: [{ id: "selection", status: "PASS", count: counts.row_count }], capture_state: "VERIFIED" };
  });
  const manifest = Buffer.from(json({
    format_version: format, canonicalization: rowsVersion, state: "VERIFIED",
    ...meta, schema_contract_sha256: sha(json(contract)), tables,
    restoration: { state: "NOT_STARTED", target_identity: null, source_manifest_sha256: null, verified_at_utc: null, checks: [] }
  }));
  return { manifest, manifestSha: sha(manifest), files };
}

function verify(packageData, contract, meta, verifySelection) {
  assert.equal(sha(packageData.manifest), packageData.manifestSha, "Manifest hash mismatch");
  const manifest = parse(packageData.manifest);
  assert.equal(manifest.state, "VERIFIED", "Capture not VERIFIED");
  assert(Array.isArray(manifest.tables) && manifest.tables.length === contract.tables.length, "Incomplete manifest");
  assert.equal(packageData.files.size, contract.tables.length, "Incomplete file set");
  const rows = {};
  for (const [index, { table }] of contract.tables.entries()) {
    const entry = manifest.tables[index];
    const file = table + ".json";
    assert.equal(entry.table, table);
    assert.equal(entry.artifact.file, file);
    const bytes = packageData.files.get(file);
    assert(Buffer.isBuffer(bytes) && bytes.length === entry.artifact.bytes && sha(bytes) === entry.artifact.file_sha256, "File integrity failure");
    rows[table] = parse(bytes);
  }
  const rebuilt = pack(contract, rows, meta, verifySelection);
  assert(packageData.manifest.equals(rebuilt.manifest), "Manifest or logical fingerprints mismatch");
  for (const [name, bytes] of rebuilt.files) assert(bytes.equals(packageData.files.get(name)), "Invalid row order");
  return { rows, manifest };
}

module.exports = { sha, json, parse, uuid, fingerprints, pack, verify };
