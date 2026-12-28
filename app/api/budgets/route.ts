import { resolveAuthenticatedContext } from "@/modules/context/authenticated-context.service";
import { AuthenticatedContextError } from "@/modules/context/authenticated-context.types";
import { BudgetError, invalid } from "@/modules/budgets/budget.contract";
import {
  budgetHistory,
  readBudget,
  saveBudget,
} from "@/modules/budgets/budget.service";

function respond(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}
function failure(status: number, code: string, message: string) {
  return respond({ error: { code, message } }, status);
}

async function handle(request: Request, write: boolean) {
  try {
    const context = await resolveAuthenticatedContext();
    if (
      request.headers.get("X-HouseMate-Expected-Household") !==
      context.householdId
    )
      return failure(
        409,
        "HOUSEHOLD_CHANGED",
        "El hogar activo cambió. Actualiza la aplicación antes de continuar.",
      );
    const query = new URL(request.url).searchParams;
    const period = query.get("period");
    if (
      (query.size !== 1 &&
        !(
          write &&
          query.size === 2 &&
          query.get("action") === "history" &&
          query.getAll("period").length === 1 &&
          period !== "template"
        )) ||
      !period ||
      !(
        /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(period) ||
        period === (write ? "template" : "current")
      )
    )
      invalid();
    if (!write) return respond({ data: await readBudget(context, period) });
    if (
      request.headers.get("content-type")?.split(";")[0]?.trim() !==
      "application/json"
    )
      invalid();
    const body = await request.json().catch(() => null);
    if (query.get("action") === "history")
      return respond({ data: await budgetHistory(context, period, body) });
    return respond({ data: await saveBudget(context, period, body) });
  } catch (error) {
    if (error instanceof BudgetError)
      return failure(error.status, error.code, error.message);
    if (error instanceof AuthenticatedContextError) {
      if (error.code === "UNAUTHENTICATED")
        return failure(
          401,
          error.code,
          "Inicia sesión para consultar tus presupuestos.",
        );
      if (error.code === "HOUSEHOLD_SELECTION_REQUIRED")
        return failure(409, error.code, "Selecciona un hogar.");
      if (
        [
          "NO_ACTIVE_MEMBERSHIP",
          "APPLICATION_USER_NOT_FOUND",
          "ACCOUNT_NOT_ELIGIBLE",
        ].includes(error.code)
      )
        return failure(403, error.code, "No tienes acceso al presupuesto.");
    }
    return failure(
      500,
      "INTERNAL_ERROR",
      "No fue posible consultar o guardar el presupuesto. Inténtalo de nuevo.",
    );
  }
}
export function GET(request: Request) {
  return handle(request, false);
}
export function POST(request: Request) {
  return handle(request, true);
}
