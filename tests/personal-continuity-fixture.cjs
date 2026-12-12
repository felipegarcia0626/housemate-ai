"use strict";

const assert = require("node:assert/strict");
const H = "c231cdd1-9ee3-4291-9c12-9e7923532cba";
const id = (n) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const timestamp = "2026-10-16T12:00:00.000000Z";
const date = "2026-10-16";
const authId = id(101);
const projections = {
  tb_households: "id name created_at",
  tb_users: "id display_name created_at auth_user_id",
  tb_categories: "id name description created_at movement_type level parent_id is_active updated_at",
  tb_household_members: "id household_id user_id display_name created_at role status",
  tb_expenses: "id household_id created_by paid_by category_id merchant total_amount currency expense_date description status source created_at updated_at",
  tb_incomes: "id household_id created_by member_id amount income_date description category_id created_at updated_at",
  tb_expense_items: "id expense_id name quantity unit_price total_amount category_id created_at",
  tb_expense_distributions: "id expense_id household_member_id amount percentage"
};
const loadOrder = Object.keys(projections);
const names = Object.fromEntries(loadOrder.map((table) => [table, projections[table].split(" ")]));
const filters = {
  tb_households: "id=H",
  tb_users: "id in selected_members.user_id",
  tb_categories: "category references and all ancestors",
  tb_household_members: "household_id=H",
  tb_expenses: "household_id=H",
  tb_incomes: "household_id=H",
  tb_expense_items: "expense_id in selected_expenses.id",
  tb_expense_distributions: "expense_id in selected_expenses.id"
};
const expectedIds = {
  tb_households: [H], tb_users: [id(1), id(2), id(3), id(4)],
  tb_categories: [id(31), id(32), id(33), id(34)],
  tb_household_members: [id(11), id(12), id(13), id(14)],
  tb_expenses: [id(41), id(42), id(43)], tb_incomes: [id(51), id(52)],
  tb_expense_items: [id(61), id(62)], tb_expense_distributions: [id(71), id(72)]
};

function fixture() {
  return {
    tb_households: [[H, "Personal", timestamp], [id(9), "Other synthetic", timestamp]],
    tb_users: [1, 2, 3, 4].map((n) => [id(n), "Profile " + n, timestamp, n === 1 ? authId : null]),
    tb_categories: [
      [id(31), "Expense macro", null, timestamp, "EXPENSE", "MACRO", null, "true", timestamp],
      [id(32), "Expense micro", "", timestamp, "EXPENSE", "MICRO", id(31), "true", timestamp],
      [id(33), "Income macro", null, timestamp, "INCOME", "MACRO", null, "true", timestamp],
      [id(34), "Income micro", null, timestamp, "INCOME", "MICRO", id(33), "true", timestamp],
      [id(35), "Unrelated category", null, timestamp, "EXPENSE", "MACRO", null, "true", timestamp]
    ],
    tb_household_members: [
      [id(11), H, id(1), "M1", timestamp, "OWNER", "ACTIVE"],
      [id(12), H, id(2), "M2", timestamp, "MEMBER", "ACTIVE"],
      [id(13), H, id(3), "M3", timestamp, "MEMBER", "LEFT"],
      [id(14), H, id(4), "M4", timestamp, "MEMBER", "REMOVED"],
      [id(15), id(9), id(2), "Other M2", timestamp, "OWNER", "ACTIVE"]
    ],
    tb_expenses: [
      [id(41), H, id(11), id(11), id(32), "Synthetic", "30.03", "COP", date, null, "CONFIRMED", "WEB", timestamp, timestamp],
      [id(42), H, id(12), id(12), id(32), null, "4.05", "COP", date, null, "PENDING", "WEB", timestamp, timestamp],
      [id(43), H, id(12), id(12), null, null, "2.00", "COP", date, "", "CANCELLED", "WEB", timestamp, timestamp]
    ],
    tb_incomes: [
      [id(51), H, id(11), id(12), "17.42", date, "Café,\né", id(34), timestamp, timestamp],
      [id(52), H, id(12), id(11), "0.58", date, "Cafe\u0301,\ne\u0301", id(34), timestamp, timestamp]
    ],
    tb_expense_items: [
      [id(61), id(41), "Item 1", "2.000", "5.01", "10.02", id(32), timestamp],
      [id(62), id(41), "Item 2", "3.000", "6.67", "20.01", id(32), timestamp]
    ],
    tb_expense_distributions: [
      [id(71), id(41), id(11), "10.01", "33.33"],
      [id(72), id(41), id(13), "20.02", "66.67"]
    ]
  };
}

function qualified(tables) {
  return Object.fromEntries(Object.entries(tables).map(([table, rows]) => ["public." + table, rows]));
}

function expected() {
  const source = fixture();
  return qualified(Object.fromEntries(loadOrder.map((table) => [
    table, expectedIds[table].map((pk) => source[table].find((row) => row[0] === pk))
  ])));
}

function oracle(rows) {
  const expectedRows = expected();
  const references = {};
  for (const table of loadOrder) {
    const key = "public." + table;
    assert.deepEqual(rows[key].slice().sort((a,b) => a[0].localeCompare(b[0])), expectedRows[key], "Independent oracle: " + table);
    references[key] = { check: "synthetic_exact_rows_and_references", verified: rows[key].length, missing: 0 };
  }
  return references;
}

// The selection is independent of the hardcoded expected PKs above.
function select(source) {
  const result = {};
  result.tb_households = source.tb_households.filter(([pk]) => pk === H);
  assert.deepEqual(result.tb_households, [[H, "Personal", timestamp]], "Household identity");
  for (const table of ["tb_household_members", "tb_expenses", "tb_incomes"]) {
    result[table] = source[table].filter((row) => row[1] === H);
  }
  function resolve(table, keys) {
    return [...new Set(keys)].map((pk) => {
      const matches = source[table].filter((row) => row[0] === pk);
      assert.equal(matches.length, 1, "Missing or duplicate reference: " + table);
      return matches[0];
    });
  }
  result.tb_users = resolve("tb_users", result.tb_household_members.map((row) => row[2]));
  const expenses = new Set(result.tb_expenses.map((row) => row[0]));
  const members = new Set(result.tb_household_members.map((row) => row[0]));
  for (const table of ["tb_expense_items", "tb_expense_distributions"]) {
    result[table] = source[table].filter((row) => expenses.has(row[1]));
  }
  for (const row of result.tb_expense_distributions) assert(members.has(row[2]), "Distribution outside Personal");
  for (const row of [...result.tb_expenses, ...result.tb_incomes]) {
    assert(members.has(row[2]) && members.has(row[3]), "Financial member outside Personal");
  }
  const categoryIds = new Set();
  for (const [table, column] of [["tb_expenses", 4], ["tb_expense_items", 6], ["tb_incomes", 7]]) {
    for (const row of result[table]) if (row[column] !== null) categoryIds.add(row[column]);
  }
  for (const category of categoryIds) {
    const row = resolve("tb_categories", [category])[0];
    if (row[6] !== null) {
      const parent = resolve("tb_categories", [row[6]])[0];
      assert(row[5] === "MICRO" && parent[5] === "MACRO" && row[4] === parent[4], "Invalid category hierarchy");
      categoryIds.add(parent[0]);
    }
  }
  result.tb_categories = resolve("tb_categories", categoryIds);
  return qualified(result);
}

module.exports = { H, id, timestamp, date, authId, names, filters, loadOrder, fixture, expected, oracle, select };
