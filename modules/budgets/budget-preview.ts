import type {
  BudgetCategory,
  BudgetConfig,
  BudgetPlan,
  Rule,
} from "./budget.contract";

// Local, unsaved preview only. PostgreSQL 0077 decides activation and persisted amounts.
export function budgetDraft(plan: BudgetPlan | null): BudgetConfig {
  return {
    method: plan?.method ?? "MANUAL",
    base: plan?.expected_income ?? "",
    saving:
      plan?.saving_kind && plan.saving_value != null
        ? { kind: plan.saving_kind, value: plan.saving_value }
        : null,
    status: plan?.status === "ACTIVE" ? "ACTIVE" : "DRAFT",
    allocations:
      plan?.categories.flatMap((c) =>
        c.kind && c.value != null
          ? [{ category_id: c.id, kind: c.kind, value: c.value }]
          : [],
      ) ?? [],
  };
}

export function cents(value: string | null): bigint | null {
  if (value == null || !/^\d{1,12}(?:[.,]\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(/[.,]/);
  return BigInt(whole) * BigInt(100) + BigInt(fraction.padEnd(2, "0"));
}
const integer = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
export function cop(value: string | bigint | null) {
  if (value === null) return "—";
  const raw = String(value);
  const [whole, fraction = ""] = raw.replace(/^-/, "").split(".");
  const amount =
    typeof value === "bigint"
      ? value < BigInt(0)
        ? -value
        : value
      : BigInt(whole) * BigInt(100) +
        BigInt(fraction.padEnd(2, "0").slice(0, 2));
  const remainder = amount % BigInt(100);
  return (
    (raw.startsWith("-") ? "−" : "") +
    "$" +
    integer.format(amount / BigInt(100)) +
    (remainder ? "," + String(remainder).padStart(2, "0") : "")
  );
}

type Issue = {
  field: "base" | "saving" | "category" | "value";
  row?: number;
  categoryId?: string;
  severity: "error" | "warning";
  code:
    | "income"
    | "amount"
    | "percentage"
    | "baseRequired"
    | "missing"
    | "duplicate"
    | "ineligible"
    | "hierarchy";
  message: string;
};

export function previewBudget(
  config: BudgetConfig,
  categories: BudgetCategory[],
  eligible: string[],
) {
  const base = config.method === "MANUAL" ? cents(config.base) : null;
  const issues: Issue[] = [];
  function issue(
    field: Issue["field"],
    code: Issue["code"],
    message: string,
    row?: number,
  ) {
    issues.push({
      field,
      code,
      message,
      row,
      categoryId:
        row === undefined ? undefined : config.allocations[row].category_id,
      severity: code === "hierarchy" ? "warning" : "error",
    });
  }
  if (config.method === "MANUAL" && base === null)
    issue(
      "base",
      "income",
      "Indica un ingreso esperado válido en COP, con hasta dos decimales.",
    );
  function amount(rule: Rule, row?: number) {
    const field = row === undefined ? "saving" : "value";
    const value = cents(rule.value);
    if (value === null) {
      issue(
        field,
        "amount",
        "Introduce un valor positivo o cero, con hasta dos decimales.",
        row,
      );
      return null;
    }
    if (rule.kind === "FIXED") return value;
    if (base == null) {
      issue(
        field,
        "baseRequired",
        "Para usar porcentajes necesitas un ingreso esperado válido.",
        row,
      );
      return null;
    }
    if (value > BigInt(10000)) {
      issue(
        field,
        "percentage",
        "El porcentaje no puede superar el 100%.",
        row,
      );
      return null;
    }
    return (base * value + BigInt(5000)) / BigInt(10000);
  }
  const saving = config.saving ? amount(config.saving) : BigInt(0);
  const limits = new Map<string, bigint>();
  const catalog = new Map(categories.map((c) => [c.id, c]));
  const allowed = new Set(eligible);
  const parents = new Map<string, bigint>();
  const rows = new Map<string, number>();
  let assigned = BigInt(0);
  for (const [index, item] of config.allocations.entries()) {
    const id = item.category_id;
    const category = catalog.get(id);
    const effective = amount(item, index);
    if (!id) {
      issue(
        "category",
        "missing",
        "Selecciona una categoría o quita la fila.",
        index,
      );
      continue;
    }
    if (rows.has(id)) {
      issue(
        "category",
        "duplicate",
        "Este límite ya está asignado. Elige otra categoría.",
        index,
      );
      continue;
    }
    rows.set(id, index);
    if (!category || !allowed.has(id)) {
      issue(
        "category",
        "ineligible",
        "Esta categoría ya no es elegible. Quita el límite o sustitúyelo.",
        index,
      );
      continue;
    }
    if (effective === null) continue;
    limits.set(id, effective);
    if (category.parent_id)
      parents.set(
        category.parent_id,
        (parents.get(category.parent_id) ?? BigInt(0)) + effective,
      );
    else assigned += effective;
  }
  for (const [id, subtotal] of parents) {
    const limit = limits.get(id);
    if (limit === undefined) assigned += subtotal;
    else if (subtotal > limit)
      issue(
        "value",
        "hierarchy",
        (catalog.get(id)?.name ?? "Macro") +
          ": los límites de sus microcategorías superan el límite general en " +
          cop(subtotal - limit) +
          ". Se conserva el límite de la macro.",
        rows.get(id),
      );
  }
  const errors = issues
    .filter((i) => i.severity === "error")
    .map((i) => i.message);
  const warnings = issues
    .filter((i) => i.severity === "warning")
    .map((i) => i.message);
  const remaining =
    errors.length || base === null || saving === null
      ? null
      : base - assigned - saving;
  return {
    base,
    issues,
    assigned: errors.length ? null : assigned,
    saving,
    remaining,
    errors,
    warnings,
    limits,
    over: remaining !== null && remaining < BigInt(0),
  };
}
