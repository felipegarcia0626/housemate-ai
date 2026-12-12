// Offline comparison of catalog descriptors. OIDs are local to each snapshot.
const inputModes = new Set(["i", "b", "v"]);
const modes = new Set([...inputModes, "o", "t"]);
const aliases = new Map([
  ["boolean", "bool"], ["bigint", "int8"], ["integer", "int4"], ["smallint", "int2"],
  ["timestamp with time zone", "timestamptz"], ["timestamp without time zone", "timestamp"],
  ["character varying", "varchar"], ["double precision", "float8"], ["real", "float4"],
]);
// A3.6 does not export pg_catalog type rows. Only adapt known scalar spellings.
const builtinKinds = new Map([
  ...["uuid", "text", "jsonb", "numeric", "date", "bool", "int2", "int4", "int8",
    "timestamptz", "timestamp", "varchar", "float8", "float4"].map(name => [name, "b"]),
  ["void", "p"], ["record", "p"],
]);
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const present = value => typeof value === "string" && value.length > 0;
const outcome = (status, reason) => ({ status, reason });
const canonicalName = (namespace, name) => namespace === "pg_catalog" ? aliases.get(name) ?? name : name;

function routineInputKey(catalog, routine) {
  if (!Array.isArray(routine.input_oids)) return null;
  const inputs = routine.input_oids.map(oid => {
    const matches = catalog.filter(t => t.oid === oid);
    if (oid == null || matches.length !== 1) return null;
    const { namespace, name } = matches[0];
    return present(namespace) && present(name) ? [namespace, canonicalName(namespace, name)] : null;
  });
  return inputs.includes(null) ? null : JSON.stringify(inputs);
}

function typeEvidence(catalog, oid) {
  const matches = catalog.filter(t => t.oid === oid);
  if (oid == null || matches.length !== 1) return outcome("UNVERIFIED", "TYPE_DESCRIPTOR_MISSING_OR_AMBIGUOUS");
  const t = matches[0];
  if (![t.namespace, t.name, t.kind].every(present))
    return outcome("UNVERIFIED", "TYPE_IDENTITY_INCOMPLETE");
  const name = canonicalName(t.namespace, t.name);
  if (t.kind === "e") {
    if (!Array.isArray(t.enum_labels) || !t.enum_labels.every(label => typeof label === "string") ||
        new Set(t.enum_labels).size !== t.enum_labels.length || t.base_oid !== null || t.element_oid !== null)
      return outcome("UNVERIFIED", "ENUM_DESCRIPTOR_INCOMPLETE");
    return { value: [t.namespace, name, t.kind, t.enum_labels] };
  }
  if (t.namespace === "pg_catalog" && ["b", "p"].includes(t.kind) &&
      t.element_oid === null && t.base_oid === null)
    return { value: [t.namespace, name, t.kind] };
  if (t.namespace === "pg_catalog" && ["b", "p"].includes(t.kind) &&
      (t.element_oid === undefined || t.base_oid === undefined))
    return outcome("UNVERIFIED", "TYPE_LINKS_INCOMPLETE");
  return outcome("UNSUPPORTED", "TYPE_STRUCTURE_UNSUPPORTED");
}

function signatureEvidence(catalog, routine) {
  if (!Array.isArray(catalog) || !routine ||
      ![routine.namespace, routine.name, routine.kind].every(present) ||
      typeof routine.returns_set !== "boolean")
    return outcome("UNVERIFIED", "ROUTINE_DESCRIPTOR_INCOMPLETE");
  if (!["f", "p", "w"].includes(routine.kind))
    return outcome("UNSUPPORTED", "ROUTINE_KIND_UNSUPPORTED");

  const { input_oids: inputs, argument_oids: args, argument_modes: catalogModes, return_oid: returns } = routine;
  if (!Array.isArray(inputs) || !Array.isArray(args) ||
      (catalogModes !== null && !Array.isArray(catalogModes)))
    return outcome("UNVERIFIED", "ARGUMENT_METADATA_INCOMPLETE");
  const argModes = catalogModes ?? args.map(() => "i");
  if (argModes.length !== args.length)
    return outcome("UNVERIFIED", "ARGUMENT_METADATA_INCONSISTENT");
  if (argModes.some(mode => !modes.has(mode)))
    return outcome("UNSUPPORTED", "ARGUMENT_MODE_UNSUPPORTED");
  if (!same(inputs, args.filter((_, index) => inputModes.has(argModes[index]))))
    return outcome("UNVERIFIED", "INPUT_IDENTITY_INCONSISTENT");

  const evidence = [...args, returns].map(oid => typeEvidence(catalog, oid));
  const problem = evidence.find(e => e.status === "UNVERIFIED") ?? evidence.find(e => e.status);
  if (problem) return problem;
  const returnType = evidence.pop().value;
  const argumentsByPosition = evidence.map((e, index) => [argModes[index], e.value]);
  return { value: {
    identity: [routine.namespace, routine.name,
      argumentsByPosition.filter(([mode]) => inputModes.has(mode)).map(([, type]) => type.slice(0, 2))],
    kind: routine.kind,
    returnsSet: routine.returns_set,
    returnType,
    argumentsByPosition,
  } };
}

function compareRoutineSignatures(referenceTypes, referenceRoutine, candidateTypes, candidateRoutine) {
  const left = signatureEvidence(referenceTypes, referenceRoutine);
  const right = signatureEvidence(candidateTypes, candidateRoutine);
  const problem = [left, right].find(e => e.status === "UNVERIFIED") ?? [left, right].find(e => e.status);
  if (problem) return problem;
  for (const [field, reason] of [
    ["identity", "INPUT_IDENTITY_DIFFERS"], ["kind", "ROUTINE_KIND_DIFFERS"],
    ["returnsSet", "RETURN_CARDINALITY_DIFFERS"], ["returnType", "RETURN_TYPE_DIFFERS"],
    ["argumentsByPosition", "ARGUMENT_STRUCTURE_DIFFERS"],
  ]) {
    if (!same(left.value[field], right.value[field])) return outcome("INCOMPATIBLE", reason);
  }
  return outcome("MATCH", "STRUCTURE_EQUIVALENT");
}

// A3.6 supplies structured input types and modes, but not an all-argument OID
// vector. Adapt its input-only routines without parsing free-form declarations.
function fromReferenceCatalog(catalog, routine) {
  const types = [];
  const ids = new Map();
  const lookup = name => {
    if (ids.has(name)) return ids.get(name);
    if (!present(name)) return undefined;
    const matches = catalog.types.filter(t => t.identity === name);
    let descriptor;
    if (matches.length === 1 && /^[a-z_][a-z0-9_$]*\.[a-z_][a-z0-9_$]*$/.test(name)) {
      const [namespace, typeName] = name.split(".");
      const t = matches[0];
      descriptor = { namespace, name: typeName, kind: t.kind, enum_labels: t.enumLabels,
        base_oid: t.baseType === null ? null : undefined, element_oid: t.elementType === null ? null : undefined };
    } else if (matches.length === 0) {
      const spelling = name.replace(/^pg_catalog\./, "");
      const canonical = aliases.get(spelling) ?? spelling;
      if (builtinKinds.has(canonical))
        descriptor = { namespace: "pg_catalog", name: canonical, kind: builtinKinds.get(canonical),
          base_oid: null, element_oid: null };
    }
    if (!descriptor) return undefined;
    const oid = types.length;
    types.push({ ...descriptor, oid });
    ids.set(name, oid);
    return oid;
  };
  const inputs = routine.inputTypes?.map(lookup);
  const args = routine.argumentModes === null ? inputs : undefined;
  return { types, routine: { namespace: routine.schema, name: routine.name, kind: routine.kind,
    returns_set: routine.returnsSet, input_oids: inputs, argument_oids: args,
    argument_modes: routine.argumentModes, return_oid: lookup(routine.returnType) } };
}

module.exports = { compareRoutineSignatures, fromReferenceCatalog, routineInputKey };
