const assert = require("node:assert/strict");
const { test } = require("node:test");
const { compareTypes } = require("../scripts/personal-selective-readonly.cjs");

function compare({ type = {}, expectedInput = "public.expense_source", labels = ["WEB", "WHATSAPP", "RECEIPT"], modes = null,
  argumentsOids = [1], returnOid = 2 } = {}) {
  const descriptor = {
    columns: [],
    types: [
      { oid: 1, namespace: "public", name: "expense_source", kind: "e",
        base_oid: null, element_oid: null, enum_labels: ["WEB", "WHATSAPP", "RECEIPT"], ...type },
      { oid: 2, namespace: "pg_catalog", name: "jsonb", kind: "b", base_oid: null, element_oid: null },
      { oid: 3, namespace: "pg_catalog", name: "uuid", kind: "b", base_oid: null, element_oid: null },
    ],
    routines: [{ namespace: "public", name: "fn_fixture", input_oids: [1],
      argument_oids: argumentsOids, argument_modes: modes, return_oid: returnOid, kind: "f", returns_set: false }],
  };
  const reference = [{ schema: "public", name: "fn_fixture", inputTypes: [expectedInput],
    returnType: "jsonb", kind: "f", returnsSet: false, argumentModes: modes }];
  return compareTypes(descriptor, { routines: reference, types: [{ identity: expectedInput, kind: "e",
    baseType: null, elementType: null, enumLabels: labels }] }, ["fn_fixture"]).routines;
}

const counters = overrides => ({ matched: 0, missing: 0, incompatible: 0, unverified: 0,
  unsupported: 0, additional: 0, ...overrides });

test("structural match with supported enum", () => assert.deepEqual(compare(), counters({ matched: 1 })));
test("real structural differences in enum order or return type", () => {
  assert.deepEqual(compare({ type: { enum_labels: ["RECEIPT", "WEB", "WHATSAPP"] } }), counters({ incompatible: 1 }));
  assert.deepEqual(compare({ returnOid: 3 }), counters({ incompatible: 1 }));
});
test("incomplete enum metadata is unverified", () =>
  assert.deepEqual(compare({ type: { enum_labels: undefined } }), counters({ unverified: 1 })));
test("dangling return descriptor is unverified", () =>
  assert.deepEqual(compare({ returnOid: 99 }), counters({ unverified: 1 })));
test("matching enum outside the former allowlist is matched", () =>
  assert.deepEqual(compare({ expectedInput: "public.fixture_enum",
    type: { name: "fixture_enum" } }), counters({ matched: 1 })));
test("unqualified user type without provenance is unverified", () =>
  assert.deepEqual(compare({ expectedInput: "expense_source" }), counters({ unverified: 1 })));
test("OUT keeps the input identity and missing A3.6 output types stay unverified", () =>
  assert.deepEqual(compare({ modes: ["i", "o"], argumentsOids: [1, 3] }), counters({ unverified: 1 })));
