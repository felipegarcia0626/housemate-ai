const assert = require("node:assert/strict");
const { test } = require("node:test");
const { blocks } = require("../scripts/personal-selective-readonly.cjs");
const { types: sql } = require("../scripts/personal-selective-queries.cjs");

// Local declaration from migration 0001. Candidate descriptors are synthetic.
const labels = ["CREATE_EXPENSE", "UPDATE_EXPENSE", "DELETE_EXPENSE", "CREATE_INCOME", "UPDATE_INCOME", "DELETE_INCOME"];
const enumName = "pending_operation_type";
const name = "fn_reject_pending_proposal";
const reference = { schema: "public", name, inputTypes: ["public." + enumName],
  argumentModes: null, returnsSet: false, kind: "f", returnType: "jsonb" };
const referenceType = { identity: "public." + enumName, kind: "e", enumLabels: labels, baseType: null, elementType: null };
const candidate = { namespace: "public", name, input_oids: [1], argument_oids: [1],
  argument_modes: null, returns_set: false, kind: "f", return_oid: 2 };
const candidateType = { oid: 1, namespace: "public", name: enumName, kind: "e",
  enum_labels: labels, base_oid: null, element_oid: null };
const jsonb = { oid: 2, namespace: "pg_catalog", name: "jsonb", kind: "b", base_oid: null, element_oid: null };
const counts = changes => ({ matched: 0, missing: 0, incompatible: 0, unverified: 0, unsupported: 0, additional: 0, ...changes });

async function execute({ type = {}, routine = candidate, local = reference, types = [candidateType, jsonb] } = {}) {
  const seen = [];
  const result = await blocks("Types", async (statement, params) => {
    seen.push(statement);
    assert.equal(params, undefined);
    return statement === sql ? [{ descriptors: { columns: null, routines: routine ? [routine] : null,
      types: types.map(t => t.oid === 1 ? { ...t, ...type } : t) } }] : [];
  }, { referenceCatalog: { routines: local ? [local] : [], types: [referenceType] } });
  assert.deepEqual(seen, ["SET LOCAL search_path = pg_catalog", "SET LOCAL lock_timeout = '2s'", sql]);
  assert.equal(result.state, "SELECTIVE_READONLY_COMPLETE");
  assert.equal(Object.hasOwn(result, "categories"), false);
  return result.types.routines;
}

for (const [label, fixture, expected] of [
  ["pending operation enum matches structurally", {}, { matched: 1 }],
  ["changed enum namespace changes identity", { type: { namespace: "fixture" } }, { missing: 1, additional: 1 }],
  ["changed enum name changes identity", { type: { name: "fixture_enum" } }, { missing: 1, additional: 1 }],
  ["supported class difference", { type: { kind: "b", namespace: "pg_catalog", name: "uuid" } }, { missing: 1, additional: 1 }],
  ["changed enum labels", { type: { enum_labels: ["CREATE_EXPENSE"] } }, { incompatible: 1 }],
  ["changed enum order", { type: { enum_labels: [...labels].reverse() } }, { incompatible: 1 }],
  ["missing enum labels", { type: { enum_labels: null } }, { unverified: 1 }],
  ["unsupported domain", { type: { kind: "d", base_oid: 2 } }, { unsupported: 1 }],
  ["missing input descriptor suppresses false absence", { types: [jsonb] }, { unverified: 1 }],
  ["OUT argument keeps matched input identity",
    { routine: { ...candidate, argument_modes: ["i", "o"], argument_oids: [1, 2] },
      local: { ...reference, argumentModes: ["i", "o"] } }, { unverified: 1 }],
  ["TABLE argument keeps matched input identity",
    { routine: { ...candidate, argument_modes: ["i", "t"], argument_oids: [1, 2], returns_set: true },
      local: { ...reference, argumentModes: ["i", "t"], returnsSet: true } }, { unverified: 1 }],
  ["different input vector", { routine: { ...candidate, input_oids: [2], argument_oids: [2] } },
    { missing: 1, additional: 1 }],
  ["missing routine", { routine: null }, { missing: 1 }],
  ["additional routine", { local: null }, { additional: 1 }],
]) {
  test(label, async () => assert.deepEqual(await execute(fixture), counts(expected)));
}

test("duplicate type OIDs fail closed", async () => {
  await assert.rejects(execute({ types: [candidateType, jsonb, candidateType] }), /TYPE_DESCRIPTOR_INVALID/);
});
