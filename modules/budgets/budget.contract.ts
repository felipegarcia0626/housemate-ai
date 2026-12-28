export type Rule = { kind: "FIXED" | "PERCENT"; value: string };
export type Allocation = Rule & { category_id: string };
export type BudgetConfig = {
  method: "MANUAL" | "FREE";
  base: string | null;
  saving: Rule | null;
  status: "DRAFT" | "ACTIVE" | "TEMPLATE";
  allocations: Allocation[];
};

export type BudgetMetrics = {
  limit: string | null;
  spent: string | null;
  available: string | null;
  used_percent: string | null;
  state:
    "UNBUDGETED" | "AVAILABLE" | "NEAR_LIMIT" | "REACHED" | "EXCEEDED" | null;
};

export type BudgetCategory = BudgetMetrics & {
  id: string;
  name: string;
  parent_id: string | null;
  level: "MACRO" | "MICRO";
  active: boolean | null;
  kind: Rule["kind"] | null;
  value: string | null;
  micro_assigned: string | null;
  inconsistent: boolean;
};

export type BudgetPlan = {
  household_id: string;
  scope: "PERSONAL" | "COLLECTIVE";
  month: string | null;
  version: string;
  template_version: string | null;
  status: BudgetConfig["status"] | "NONE";
  method: BudgetConfig["method"] | null;
  expected_income: string | null;
  actual_income: string | null;
  saving_kind: Rule["kind"] | null;
  saving_value: string | null;
  planned_saving: string | null;
  assigned: string;
  unassigned: string | null;
  actual_expense: string | null;
  covered: string | null;
  uncovered: string | null;
  uncategorized: string | null;
  global: BudgetMetrics;
  categories: BudgetCategory[];
};

export type BudgetView = {
  plan: BudgetPlan;
  template: BudgetPlan | null;
  canEdit: boolean;
  currentMonth: string;
  eligible: string[];
};
export type BudgetChange =
  | { version: string; config: BudgetConfig }
  | { version: "0"; materialize: true };
export type BudgetReceipt = {
  id: string;
  created: boolean;
  version: string;
  status: BudgetConfig["status"];
};

export class BudgetError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function invalid(): never {
  throw new BudgetError(
    422,
    "VALIDATION_ERROR",
    "Revisa el periodo, los importes y las categorías de gasto seleccionadas.",
  );
}

function object(
  value: unknown,
  keys: string[],
): asserts value is Record<string, unknown> {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).some((k) => !keys.includes(k))
  )
    invalid();
}

const decimal = /^\d{1,12}(?:\.\d{1,2})?$/;
function rule(value: unknown, allocation = false): Rule {
  object(
    value,
    allocation ? ["category_id", "kind", "value"] : ["kind", "value"],
  );
  if (
    (value.kind !== "FIXED" && value.kind !== "PERCENT") ||
    typeof value.value !== "string" ||
    !decimal.test(value.value)
  )
    invalid();
  return { kind: value.kind, value: value.value };
}

export function parseBudgetChange(
  value: unknown,
  template: boolean,
): BudgetChange {
  object(value, ["version", "config", "materialize"]);
  if (
    typeof value.version !== "string" ||
    !/^(0|[1-9]\d{0,18})$/.test(value.version) ||
    BigInt(value.version) > BigInt("9223372036854775807")
  )
    invalid();
  if ("materialize" in value) {
    if (
      template ||
      value.version !== "0" ||
      value.materialize !== true ||
      "config" in value
    )
      invalid();
    return { version: "0", materialize: true };
  }
  const cfg = value.config;
  object(cfg, ["status", "method", "base", "saving", "allocations"]);
  if (
    (cfg.method !== "FREE" && cfg.method !== "MANUAL") ||
    (cfg.method === "MANUAL"
      ? typeof cfg.base !== "string" || !decimal.test(cfg.base)
      : cfg.base != null) ||
    (cfg.status !== "ACTIVE" &&
      cfg.status !== "DRAFT" &&
      cfg.status !== "TEMPLATE") ||
    (cfg.status === "TEMPLATE") !== template ||
    !Array.isArray(cfg.allocations)
  )
    invalid();
  const allocations = cfg.allocations.map((row: unknown) => {
    const validated = rule(row, true);
    const id = (row as Record<string, unknown>).category_id;
    if (
      typeof id !== "string" ||
      !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)
    )
      invalid();
    return { category_id: id, ...validated };
  });
  return {
    version: value.version,
    config: {
      method: cfg.method,
      base: typeof cfg.base === "string" ? cfg.base : null,
      saving: cfg.saving == null ? null : rule(cfg.saving),
      status: cfg.status,
      allocations,
    },
  };
}
