import type { AuthenticatedContext } from "@/modules/context/authenticated-context.types";
import {
  listActiveCategoryMacros,
  listHierarchicalCategories,
} from "@/modules/categories/category.service";
import { budgetRepository, canManageBudget } from "./budget.repository";
import {
  BudgetError,
  invalid,
  parseBudgetChange,
  type BudgetView,
} from "./budget.contract";

function currentMonth() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  return (
    parts.find((p) => p.type === "year")!.value +
    "-" +
    parts.find((p) => p.type === "month")!.value
  );
}

export async function readBudget(
  ctx: AuthenticatedContext,
  period: string,
): Promise<BudgetView> {
  const repo = await budgetRepository(ctx);
  const month = currentMonth();
  const date = (period === "current" ? month : period) + "-01";
  const plan = await repo.read(date);
  if (!plan) throw new Error("Missing period");
  const canEdit = (await canManageBudget(ctx)) && date.slice(0, 7) >= month;
  if (!canEdit)
    return { plan, template: null, canEdit, currentMonth: month, eligible: [] };
  const [template, macros, micros] = await Promise.all([
    repo.read(null),
    listActiveCategoryMacros("EXPENSE"),
    listHierarchicalCategories("EXPENSE"),
  ]);
  const eligible = new Set(macros.map((c) => c.id));
  const allowed = micros
    .filter((c) => eligible.has(c.macroId))
    .map((c) => c.id);
  return {
    plan,
    template,
    canEdit,
    currentMonth: month,
    eligible: [...eligible, ...allowed],
  };
}

export async function budgetHistory(
  ctx: AuthenticatedContext,
  period: string,
  body: unknown,
) {
  if (!body || typeof body !== "object") invalid();
  const { window, excluded } = body as Record<string, unknown>;
  if (
    Object.keys(body).length !== 2 ||
    typeof window !== "number" ||
    ![3, 6, 12].includes(window) ||
    !Array.isArray(excluded) ||
    excluded.some(
      (id) =>
        typeof id !== "string" ||
        !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id),
    )
  )
    invalid();
  return (await budgetRepository(ctx)).history(
    period + "-01",
    window,
    excluded,
  );
}

export async function saveBudget(
  ctx: AuthenticatedContext,
  period: string,
  body: unknown,
) {
  const template = period === "template";
  const change = parseBudgetChange(body, template);
  if (period === "current") invalid();
  if (!(await canManageBudget(ctx)))
    throw new BudgetError(
      403,
      "FORBIDDEN",
      "Solo el propietario puede administrar el presupuesto.",
    );
  const repo = await budgetRepository(ctx);
  const receipt = await repo.save(template ? null : period + "-01", change);
  if ("materialize" in change && !receipt.created)
    throw new BudgetError(
      409,
      "BUDGET_CONFLICT",
      "El mes ya tiene un presupuesto. Recarga para ver su contenido.",
    );
  return receipt;
}
