const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

const archiveSeal = "A5508B5963AE20917A93A32FF6C70A0372BE5233CA6987A4EF1E92C9FC516EEE";
const perimeterSeal = "C4B9C5485BD683C3B413240AB379E83AA9D86F36A1C6D1E097D9F2F28867C5A5";
const edgeSeal = "F5E1AF7885D1F5FAE727ED94375D39539051FF4F6E2F1DF4382C9533F4B1FC66";

function sealed(path, expected) {
  const bytes = readFileSync(path);
  if (createHash("sha256").update(bytes).digest("hex").toUpperCase() !== expected) {
    throw new Error("evidence_seal");
  }
  return bytes.toString("utf8");
}

function parseCapture(raw) {
  const lines = raw.trim().split(/\r?\n/);
  if (lines.length !== 2) throw new Error("catalog_protocol");
  return lines.map(JSON.parse);
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
}

function projection(value) {
  // A3.49 collections are multisets. Nested arrays can encode order (columns, enum labels, etc.).
  if (!Array.isArray(value)) return JSON.stringify(canonical(value));
  return JSON.stringify(value.map((entry) => JSON.stringify(canonical(entry))).sort());
}

function main(archive, decisions, observed) {
  const expected = parseCapture(sealed(archive, archiveSeal));
  const perimeter = JSON.parse(sealed(
    join(__dirname, "../deployment/housemate-rebuild-rehearsal/perimeter-hosted.json"),
    perimeterSeal,
  ));
  const identities = new Set();
  for (const root of perimeter.roots) {
    const key = JSON.stringify([root.collection, root.identity]);
    const record = expected[0][root.collection]?.[root.ordinal - perimeter.ordinalBase];
    if (identities.has(key) || !record || record.identity !== root.identity ||
        record.owner !== root.owner || record.kind !== root.kind ||
        (record.definitionSha256 ?? null) !== root.definitionSha256) {
      throw new Error("root_reference");
    }
    identities.add(key);
  }
  if (identities.size !== 74) throw new Error("root_count");

  const rows = sealed(decisions, edgeSeal).trim().split(/\r?\n/).slice(1);
  const edgeKeys = new Set();
  for (const row of rows) {
    const fields = [...row.matchAll(/"((?:[^"]|"")*)"(?:,|$)/g)]
      .map((match) => match[1].replaceAll('""', '"'));
    const [reference, dependent, referenced, kind, decision] = fields;
    const ordinal = /^A349\.(dependencies|sharedDependencies)\[(\d+)\]$/.exec(reference);
    const edge = ordinal && expected[0][ordinal[1]][Number(ordinal[2]) - 1];
    if (fields.length !== 6 || !decision || edgeKeys.has(reference) ||
        !edge || edge.from !== dependent || edge.to !== referenced || edge.kind !== kind) {
      throw new Error("edge_reference");
    }
    edgeKeys.add(reference);
  }
  if (edgeKeys.size !== 1071) throw new Error("edge_count");

  const current = parseCapture(readFileSync(observed, "utf8"));
  const differentCollections = [];
  expected.forEach((record, index) => {
    const fields = new Set([...Object.keys(record), ...Object.keys(current[index])]);
    for (const field of fields) {
      if (projection(record[field]) !== projection(current[index][field])) {
        differentCollections.push(field);
      }
    }
  });
  console.log(JSON.stringify({
    verdict: differentCollections.length ? "BLOCKED_CUTOVER_PERIMETER_MISMATCH" : "A349_CATALOG_COMPARISON_MATCH",
    roots: identities.size,
    adjudicatedEdges: edgeKeys.size,
    differentCollections,
    retirementEnabled: false,
  }));
  process.exitCode = differentCollections.length ? 1 : 0;
}

try {
  main(...process.argv.slice(2));
} catch (error) {
  const stages = ["evidence_seal", "catalog_protocol", "root_reference", "root_count", "edge_reference", "edge_count"];
  console.error(JSON.stringify({
    verdict: "BLOCKED_REMOTE_EXECUTOR",
    stage: stages.includes(error.message) ? error.message : "catalog_input",
    retirementEnabled: false,
  }));
  process.exitCode = 2;
}
