const { createHash } = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");

const referenceFlag = "--reference-catalog-through-0062";
const startMarker = "[sql-reference-catalog] BEGIN JSON";
const endMarker = "[sql-reference-catalog] END JSON";
const lastVersion = 62;
const collections = [
  "schemas", "roles", "memberships", "routines", "relations", "columns",
  "types", "constraints", "indexes", "sequences", "triggers", "policies",
  "directAcl", "effectiveAcl", "defaultPrivileges", "dependencies", "sharedDependencies",
  "extensions", "publications", "publicationTables",
];

function selectReferenceMigrations(filePaths) {
  const versions = new Map();
  for (const filePath of filePaths) {
    const filename = path.basename(filePath);
    const match = /^(\d{4})(?:_|\.sql$)/.exec(filename);
    if (!match) continue;
    const version = Number(match[1]);
    if (version < 1 || version > lastVersion) continue;
    if (versions.has(version)) {
      throw new Error("Duplicate reference migration " + match[1] + ".");
    }
    versions.set(version, filePath);
  }

  return Array.from({ length: lastVersion }, (_, index) => {
    const version = index + 1;
    const filePath = versions.get(version);
    if (!filePath) {
      throw new Error("Missing reference migration " + String(version).padStart(4, "0") + ".");
    }
    return filePath;
  });
}

async function readReferenceMigration(filePath) {
  const bytes = await fs.readFile(filePath);
  const sql = bytes.toString("utf8");
  // The selected files are standalone. Hash exactly what will be sent to PostgreSQL.
  if (!bytes.equals(Buffer.from(sql, "utf8")) || !sql.trim() || /^\s*\\ir\b/m.test(sql)) {
    throw new Error("Reference migration must contain standalone UTF-8 SQL: " + path.basename(filePath));
  }
  return {
    filePath,
    name: path.basename(filePath),
    sha256: createHash("sha256").update(bytes).digest("hex"),
    sql,
  };
}

function buildReferenceCatalog(catalog, appliedMigrations, authUsersBefore0026) {
  const selected = selectReferenceMigrations(appliedMigrations.map(({ name }) => name));
  if (
    appliedMigrations.length !== lastVersion ||
    !appliedMigrations.every(({ name, sha256 }, index) =>
      name === selected[index] && /^[0-9a-f]{64}$/.test(sha256)) ||
    typeof authUsersBefore0026 !== "boolean" ||
    catalog?.database !== "housemate_test" ||
    typeof catalog.serverVersion !== "string" ||
    typeof catalog.authUsersAtCapture !== "boolean" ||
    !collections.every((key) => Array.isArray(catalog[key])) ||
    !catalog.routines.some(({ schema, name }) =>
      schema === "public" && name === "fn_set_pending_proposal_version") ||
    !catalog.publicationTables.some(({ publication, schema, table }) =>
      publication === "supabase_realtime" && schema === "public" && table === "tb_notifications")
  ) {
    throw new Error("Incomplete reference catalog or migration inventory.");
  }
  return {
    formatVersion: 1,
    profile: {
      name: "housemate-sql-runner",
      cluster: "fresh embedded-postgres",
      authUsersBefore0026,
      authUsersAtCapture: catalog.authUsersAtCapture,
      authProvisionedByRunner: false,
      rolesCreatedByRunner: ["service_role", "anon", "authenticated"],
      publicationsCreatedByRunner: ["supabase_realtime"],
      fixtures: [
        "0030_household_legacy_fixture.sql",
        "0043 financial data and scoped postgres/public default ACL fixture",
        "0054 legacy proposal table ACL fixture",
      ],
      backfillTestClones: false,
      seeds: false,
      suiteTests: false,
    },
    migrations: appliedMigrations.map(({ name, sha256 }) => ({ name, sha256 })),
    catalog,
  };
}

async function captureReferenceCatalog(postgres, appliedMigrations, authUsersBefore0026) {
  const projection = await fs.readFile(path.join(__dirname, "sql-reference-catalog.sql"), "utf8");
  const client = postgres.getPgClient("housemate_test");
  let document;
  let captureError;
  try {
    await client.connect();
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await client.query("SET LOCAL search_path TO pg_catalog");
    const { rows } = await client.query(projection);
    if (rows.length !== 1) throw new Error("Expected one reference catalog result.");
    document = buildReferenceCatalog(rows[0].catalog, appliedMigrations, authUsersBefore0026);
    await client.query("COMMIT");
  } catch (error) {
    captureError = error;
  }
  try {
    // Closing a failed capture session also rolls back any open transaction.
    await client.end();
  } catch (error) {
    if (!captureError) throw error;
    throw new AggregateError(
      [captureError, error],
      `Reference capture failed: ${captureError.message}. Closing the session also failed: ${error.message}`,
      { cause: captureError },
    );
  }
  if (captureError) throw captureError;
  return document;
}

async function emitReferenceCatalog(document, output) {
  // Serialize fully before emitting BEGIN. A failed or partial emission is an error.
  const json = JSON.stringify(document);
  if (typeof json !== "string") throw new Error("Reference catalog is not serializable.");
  await new Promise((resolve, reject) => {
    const onError = (error) => reject(error);
    output.once("error", onError);
    try {
      output.write(`${startMarker}\n${json}\n${endMarker}\n`, (error) => {
        if (error) {
          reject(error);
        } else {
          output.removeListener("error", onError);
          resolve();
        }
      });
    } catch (error) {
      output.removeListener("error", onError);
      reject(error);
    }
  });
}

module.exports = {
  referenceFlag,
  startMarker,
  endMarker,
  selectReferenceMigrations,
  readReferenceMigration,
  buildReferenceCatalog,
  captureReferenceCatalog,
  emitReferenceCatalog,
};
