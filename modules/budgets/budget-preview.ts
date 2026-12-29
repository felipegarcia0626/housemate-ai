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

export function previewBudget(
  config: BudgetConfig,
  categories: BudgetCategory[],
  eligible: string[],
) {
  const base = config.method === "MANUAL" ? cents(config.base) : null;
  const errors: string[] = [];
  if (config.method === "MANUAL" && base === null)
    errors.push(
      "Indica un ingreso esperado válido en COP, con hasta dos decimales.",
    );
  function amount(rule: Rule, label: string) {
    const value = cents(rule.value);
    if (value === null) {
      errors.push(
        label +
          ": introduce un valor positivo o cero, con hasta dos decimales.",
      );
      return null;
    }
    if (rule.kind === "FIXED") return value;
    if (base == null) {
      errors.push(label + ": necesitas un ingreso base para usar porcentajes.");
      return null;
    }
    if (value > BigInt(10000)) {
      errors.push(label + ": el porcentaje no puede superar 100%.");
      return null;
    }
    return (base * value + BigInt(5000)) / BigInt(10000);
  }
  const saving = config.saving ? amount(config.saving, "Ahorro") : BigInt(0);
  const limits = new Map<string, bigint>();
  const catalog = new Map(categories.map((c) => [c.id, c]));
  const allowed = new Set(eligible);
  const parents = new Map<string, bigint>();
  let assigned = BigInt(0);
  for (const item of config.allocations) {
    if (!item.category_id) {
      errors.push(
        "Selecciona una categoría en cada fila nueva o quita la fila.",
      );
      continue;
    }
    if (limits.has(item.category_id)) {
      errors.push("Hay un límite duplicado. Elige otra categoría.");
      continue;
    }
    const category = catalog.get(item.category_id);
    if (!category || !allowed.has(item.category_id))
      errors.push(
        (category?.name ?? "Categoría") +
          ": ya no es elegible. Quita el límite o sustitúyelo.",
      );
    const effective = amount(item, category?.name ?? "Categoría");
    if (effective === null) continue;
    limits.set(item.category_id, effective);
    if (category?.parent_id)
      parents.set(
        category.parent_id,
        (parents.get(category.parent_id) ?? BigInt(0)) + effective,
      );
    else assigned += effective;
  }
  const warnings: string[] = [];
  for (const [id, subtotal] of parents) {
    const limit = limits.get(id);
    if (limit === undefined) assigned += subtotal;
    else if (subtotal > limit)
      warnings.push(
        (catalog.get(id)?.name ?? "Macro") +
          ": los límites de sus microcategorías superan el límite general en " +
          cop(subtotal - limit) +
          ". Se conserva el límite de la macro.",
      );
  }
  const remaining =
    base === null || saving === null ? null : base - assigned - saving;
  return {
    assigned,
    saving,
    remaining,
    errors,
    warnings,
    limits,
    over: remaining !== null && remaining < BigInt(0),
  };
}
