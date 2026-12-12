const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const path = require("node:path");

const digest = value => createHash("sha256").update(value).digest("hex");
const docs = path.join(__dirname, "../docs/architecture");
const report = readFileSync(path.join(docs, "a3-18-8-category-and-type-reconciliation.md"), "utf8");
const [categories, originalTypes] = [...report.matchAll(/```sql\r?\n([\s\S]*?)```/g)]
  .map(match => match[1].replace(/\r\n/g, "\n"));
assert.equal(digest(categories), "10f4d62a3d1b1f39f321d9bbcd9416ad4c160fa553ee3f43af688dfa91d69b10");
assert.equal(digest(originalTypes), "a1070abd4e2a8545c472d1592cfd67b18d12959162633668cbccad85db72e5bc");
const types = originalTypes
  .replace(", p.proargnames AS argument_names,\n         p.pronargdefaults AS default_count", "")
  .replace("t.typtypmod AS typmod, t.typnotnull AS not_null, t.typdefault AS domain_default,", "t.typtypmod AS typmod, t.typnotnull AS not_null,")
  .replace(/         \(SELECT jsonb_agg\(pg_catalog\.pg_get_constraintdef[\s\S]*?AS domain_constraints,\n/, "")
  .replace("'typmod', a.atttypmod) ORDER BY a.attnum)", "'typmod', a.atttypmod, 'position', a.attnum,\n                                             'not_null', a.attnotnull) ORDER BY a.attnum)");
assert.doesNotMatch(types, /default|constraintdef|pg_constraint|prosrc/i);
assert.equal(digest(types), "c041db258896e7d3910be6c1c36f7c576f4c848273cf3dce7220e579b3a640bd");

const guard = `WITH relations AS (
  SELECT c.* FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relname=ANY($1::text[])
), attrs AS (
  SELECT a.*, r.relname FROM relations r JOIN pg_catalog.pg_attribute a ON a.attrelid=r.oid
  WHERE a.attnum>0 AND NOT a.attisdropped
)
SELECT
 (SELECT coalesce(jsonb_agg(jsonb_build_object('name',r.relname,'kind',r.relkind,'partition',r.relispartition,
    'rules',r.relhasrules,'inherits',EXISTS(SELECT FROM pg_catalog.pg_inherits h
       WHERE h.inhrelid=r.oid OR h.inhparent=r.oid))), '[]'::jsonb) FROM relations r) AS relations,
 (SELECT coalesce(jsonb_agg(jsonb_build_object('table',a.relname,'name',a.attname,
    'type',CASE a.atttypid WHEN 'pg_catalog.uuid'::regtype THEN 'uuid' WHEN 'pg_catalog.text'::regtype THEN 'text'
      WHEN 'pg_catalog.bool'::regtype THEN 'bool' ELSE 'other' END,
    'typmod',a.atttypmod,'required',a.attnotnull,'collation',CASE a.attcollation
      WHEN 0 THEN 'none' WHEN 'pg_catalog."default"'::regcollation THEN 'default' ELSE 'other' END,
    'readable',pg_catalog.has_column_privilege(a.attrelid,a.attnum,'SELECT'))), '[]'::jsonb)
  FROM attrs a WHERE (a.relname||'.'||a.attname)=ANY($2::text[])) AS columns,
 (SELECT coalesce(jsonb_agg(jsonb_build_object('table',r.relname,'kind',k.contype,
    'keys',ARRAY(SELECT a.attname FROM unnest(k.conkey) WITH ORDINALITY x(num,pos)
      JOIN pg_catalog.pg_attribute a ON a.attrelid=k.conrelid AND a.attnum=x.num ORDER BY x.pos),
    'target',j.relname,'foreign',ARRAY(SELECT a.attname FROM unnest(k.confkey) WITH ORDINALITY x(num,pos)
      JOIN pg_catalog.pg_attribute a ON a.attrelid=k.confrelid AND a.attnum=x.num ORDER BY x.pos),
    'valid',k.convalidated AND NOT k.condeferrable AND
      (k.contype<>'f' OR (k.confupdtype='a' AND k.confmatchtype='s')),
    'delete',k.confdeltype)), '[]'::jsonb)
  FROM relations r JOIN pg_catalog.pg_constraint k ON k.conrelid=r.oid
  LEFT JOIN relations j ON j.oid=k.confrelid WHERE k.contype IN ('p','u','f')) AS keys,
 (SELECT coalesce(jsonb_agg(jsonb_build_object('name',c.relname,
    'keys',ARRAY(SELECT a.attname FROM unnest(i.indkey) WITH ORDINALITY x(num,pos)
      JOIN pg_catalog.pg_attribute a ON a.attrelid=r.oid AND a.attnum=x.num ORDER BY x.pos),
    'valid',i.indisunique AND i.indisvalid AND i.indisready AND i.indislive AND i.indimmediate
      AND i.indexprs IS NULL AND i.indnatts=i.indnkeyatts AND am.amname='btree'
      AND NOT EXISTS (SELECT FROM unnest(i.indclass) op(oid) JOIN pg_catalog.pg_opclass o ON o.oid=op.oid
            WHERE NOT o.opcdefault OR o.opcnamespace<>'pg_catalog'::regnamespace)
      AND NOT EXISTS (SELECT FROM unnest(i.indcollation) col(oid)
            WHERE col.oid NOT IN (0,'pg_catalog."default"'::regcollation)),
    'predicate',CASE pg_catalog.pg_get_expr(i.indpred,i.indrelid)
      WHEN '(movement_type IS NULL)' THEN 'legacy'
      WHEN '((movement_type IS NOT NULL) AND (level = ''MACRO''::text))' THEN 'macro'
      WHEN '((movement_type IS NOT NULL) AND (level = ''MICRO''::text))' THEN 'micro'
      ELSE 'other' END)), '[]'::jsonb)
  FROM relations r JOIN pg_catalog.pg_index i ON i.indrelid=r.oid
  JOIN pg_catalog.pg_class c ON c.oid=i.indexrelid JOIN pg_catalog.pg_am am ON am.oid=c.relam
  WHERE r.relname='tb_categories' AND c.relname IN
    ('uq_tb_categories_legacy_name','uq_tb_categories_macro_name','uq_tb_categories_micro_name')) AS indexes
`;

const contract = {
  tb_categories: { id: "uuid!", name: "text!", movement_type: "text", level: "text",
    parent_id: "uuid", description: "text", is_active: "bool!" },
  tb_expenses: { id: "uuid!", household_id: "uuid!", category_id: "uuid" },
  tb_expense_items: { id: "uuid!", expense_id: "uuid!", category_id: "uuid" },
  tb_incomes: { id: "uuid!", household_id: "uuid!", category_id: "uuid" },
};
const tables = Object.keys(contract);
const guardParams = [tables, tables.flatMap(table => Object.keys(contract[table]).map(column => table + "." + column))];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function discrepancy(row) {
  for (const table of tables) {
    const matches = row.relations.filter(item => item.name === table);
    const relation = matches[0];
    if (matches.length !== 1 || relation.kind !== "r" || relation.partition || relation.inherits || relation.rules)
      return ["RELATION_CONTRACT_MISMATCH", table];
    for (const [name, expected] of Object.entries(contract[table])) {
      const matches = row.columns.filter(item => item.table === table && item.name === name);
      const column = matches[0];
      const type = expected.replace("!", "");
      if (matches.length !== 1 || column.type !== type || column.required !== expected.endsWith("!") ||
          column.typmod !== -1 || column.collation !== (type === "text" ? "default" : "none") || !column.readable)
        return ["COLUMN_CONTRACT_MISMATCH", table + "." + name];
    }
    if (!row.keys.some(key => key.table === table && key.kind === "p" && key.valid && same(key.keys, ["id"])))
      return ["PRIMARY_KEY_MISMATCH", table];
  }
  for (const [table, keys] of [["tb_categories", ["id", "movement_type"]], ["tb_expenses", ["household_id", "id"]]]) {
    if (!row.keys.some(k => k.table === table && k.kind === "u" && k.valid && same(k.keys, keys)))
      return ["UNIQUE_CONTRACT_MISMATCH", table];
  }
  const foreign = [
    ["tb_categories", ["parent_id", "movement_type"], "tb_categories", ["id", "movement_type"], "r"],
    ["tb_expense_items", ["expense_id"], "tb_expenses", ["id"], "c"],
    ...["tb_expenses", "tb_expense_items", "tb_incomes"].map(t => [t, ["category_id"], "tb_categories", ["id"], "n"]),
  ];
  for (const [table, keys, target, columns, action] of foreign) {
    if (!row.keys.some(k => k.table === table && k.kind === "f" && k.valid && same(k.keys, keys) &&
        k.target === target && same(k.foreign, columns) && k.delete === action))
      return ["FOREIGN_KEY_MISMATCH", table];
  }
  for (const [kind, keys] of [["legacy", ["name"]], ["macro", ["movement_type", "name"]],
    ["micro", ["movement_type", "parent_id", "name"]]]) {
    const match = row.indexes.find(i => i.name === "uq_tb_categories_" + kind + "_name");
    if (!match?.valid || match.predicate !== kind || !same(match.keys, keys))
      return ["CATEGORY_INDEX_MISMATCH", "tb_categories"];
  }
  return null;
}

module.exports = { categories, types, guard, guardParams, discrepancy, digest, docs };
