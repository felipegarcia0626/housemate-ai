const assert = require("node:assert/strict");
const { test } = require("node:test");
const { compareRoutineSignatures, fromReferenceCatalog } = require("../scripts/postgres-signature-comparator.cjs");

const labels = ["CREATE_EXPENSE", "UPDATE_EXPENSE", "DELETE_EXPENSE", "CREATE_INCOME", "UPDATE_INCOME", "DELETE_INCOME"];
function fixture({ enumName = "pending_operation_type", enumChange = {}, shift = 0,
  outputMode, outputType = 2, returnType = 2, inputType = 1, builtinName = "int8" } = {}) {
  const type = (oid, namespace, name, kind, extra = {}) =>
    ({ oid: oid + shift, namespace, name, kind, base_oid: null, element_oid: null, ...extra });
  return {
    types: [
      type(1, "public", enumName, "e", { enum_labels: labels, ...enumChange }),
      type(2, "pg_catalog", "jsonb", "b"),
      type(3, "pg_catalog", builtinName, "b"),
      type(4, "pg_catalog", "record", "p"),
    ],
    routine: { namespace: "public", name: "fn_fixture", kind: "f", returns_set: outputMode === "t",
      input_oids: [inputType + shift],
      argument_oids: outputMode ? [inputType + shift, outputType + shift] : [inputType + shift],
      argument_modes: outputMode ? ["i", outputMode] : null,
      return_oid: returnType + shift },
  };
}

const compare = (left, right) => compareRoutineSignatures(left.types, left.routine, right.types, right.routine);
for (const [label, left, right, status, reason] of [
  ["same enum from the original family", fixture({ enumName: "expense_source" }),
    fixture({ enumName: "expense_source", shift: 20 }), "MATCH", "STRUCTURE_EQUIVALENT"],
  ["pending_operation_type matches without an exception", fixture(), fixture({ shift: 30 }), "MATCH", "STRUCTURE_EQUIVALENT"],
  ["arbitrary enum also matches", fixture({ enumName: "fixture_enum" }),
    fixture({ enumName: "fixture_enum" }), "MATCH", "STRUCTURE_EQUIVALENT"],
  ["enum order differs", fixture(), fixture({ enumChange: { enum_labels: [...labels].reverse() } }),
    "INCOMPATIBLE", "ARGUMENT_STRUCTURE_DIFFERS"],
  ["enum labels differ", fixture(), fixture({ enumChange: { enum_labels: ["DIFFERENT"] } }),
    "INCOMPATIBLE", "ARGUMENT_STRUCTURE_DIFFERS"],
  ["enum namespace differs", fixture(), fixture({ enumChange: { namespace: "alternate" } }),
    "INCOMPATIBLE", "INPUT_IDENTITY_DIFFERS"],
  ["incomplete metadata", fixture(), fixture({ enumChange: { enum_labels: null } }),
    "UNVERIFIED", "ENUM_DESCRIPTOR_INCOMPLETE"],
  ["unsupported domain", fixture(), fixture({ enumChange: { kind: "d", base_oid: 2 } }),
    "UNSUPPORTED", "TYPE_STRUCTURE_UNSUPPORTED"],
  ["missing descriptor", fixture(), fixture({ returnType: 99 }),
    "UNVERIFIED", "TYPE_DESCRIPTOR_MISSING_OR_AMBIGUOUS"],
  ["return differs", fixture(), fixture({ returnType: 3 }), "INCOMPATIBLE", "RETURN_TYPE_DIFFERS"],
  ["OUT does not enter the input identity", fixture({ outputMode: "o" }), fixture({ outputMode: "o", shift: 5 }),
    "MATCH", "STRUCTURE_EQUIVALENT"],
  ["TABLE argument descriptor matches", fixture({ outputMode: "t", returnType: 4 }),
    fixture({ outputMode: "t", returnType: 4, shift: 5 }), "MATCH", "STRUCTURE_EQUIVALENT"],
  ["OUT difference preserves the input identity", fixture({ outputMode: "o" }),
    fixture({ outputMode: "o", outputType: 3 }), "INCOMPATIBLE", "ARGUMENT_STRUCTURE_DIFFERS"],
  ["input identity differs", fixture(), fixture({ inputType: 3 }), "INCOMPATIBLE", "INPUT_IDENTITY_DIFFERS"],
  ["canonical builtin aliases match", fixture({ inputType: 3 }), fixture({ inputType: 3, builtinName: "bigint" }),
    "MATCH", "STRUCTURE_EQUIVALENT"],
]) {
  test(label, () => assert.deepEqual(compare(left, right), { status, reason }));
}

test("null modes and explicit all-IN modes are equivalent", () => {
  const right = fixture();
  right.routine.argument_modes = ["i"];
  assert.equal(compare(fixture(), right).status, "MATCH");
});

test("OUT cannot be declared part of the PostgreSQL input vector", () => {
  const right = fixture({ outputMode: "o" });
  right.routine.input_oids.push(2);
  assert.deepEqual(compare(fixture(), right), { status: "UNVERIFIED", reason: "INPUT_IDENTITY_INCONSISTENT" });
});

test("A3.6 input-only artifact resolves qualified enum and builtin return", () => {
  const catalog = { types: [{ identity: "public.pending_operation_type", kind: "e",
    baseType: null, elementType: null, enumLabels: labels }] };
  const routine = { schema: "public", name: "fn_fixture", kind: "f", returnsSet: false,
    inputTypes: ["public.pending_operation_type"], returnType: "jsonb", argumentModes: null };
  assert.equal(compare(fromReferenceCatalog(catalog, routine), fixture()).status, "MATCH");
  assert.equal(compare(fromReferenceCatalog(catalog, { ...routine, argumentModes: ["i", "o"] }),
    fixture()).status, "UNVERIFIED");
});
