import { createSupabaseAuthServerClient } from "@/infrastructure/auth/supabase-server.client";
import { getSupabaseAdminClient } from "@/infrastructure/database/client";
import type { AuthenticatedContext } from "@/modules/context/authenticated-context.types";
import {
  BudgetError,
  type BudgetChange,
  type BudgetPlan,
  type BudgetReceipt,
} from "./budget.contract";

// Match the controlled membership exactly. This lookup only governs affordances;
// the session-bound financial RPCs independently enforce membership and ownership.
export async function canManageBudget(ctx: AuthenticatedContext) {
  const { data, error } = await getSupabaseAdminClient()
    .from("tb_household_members")
    .select("role")
    .eq("id", ctx.memberId)
    .eq("user_id", ctx.userId)
    .eq("household_id", ctx.householdId)
    .eq("status", "ACTIVE")
    .maybeSingle();
  if (error) throw new Error("Membership unavailable");
  if (!data)
    throw new BudgetError(
      403,
      "FORBIDDEN",
      "No tienes acceso a este presupuesto.",
    );
  return data.role === "OWNER";
}

export async function budgetRepository(context: AuthenticatedContext) {
  const client = await createSupabaseAuthServerClient();
  const { data, error } = await client.auth.getUser();
  if (error || data.user?.id !== context.authUserId)
    throw new BudgetError(401, "UNAUTHENTICATED", "Inicia sesión nuevamente.");
  async function call(name: string, params: Record<string, unknown>) {
    const response = await client.rpc(name, {
      p_household: context.householdId,
      ...params,
    });
    if (!response.error) return response.data;
    switch (response.error.code) {
      case "42501":
        throw new BudgetError(
          403,
          "FORBIDDEN",
          "No tienes permisos para esta operación.",
        );
      case "40001":
      case "40P01":
        throw new BudgetError(
          409,
          "BUDGET_CONFLICT",
          "Otra sesión modificó el presupuesto. Recarga antes de continuar.",
        );
      case "P0002":
        throw new BudgetError(
          409,
          "TEMPLATE_MISSING",
          "La plantilla ya no está disponible. Recarga el periodo.",
        );
      case "23514":
        throw new BudgetError(
          422,
          "BUDGET_EXCESS",
          "Las asignaciones y el ahorro superan el ingreso esperado. Puedes guardarlo como borrador.",
        );
      case "22023":
      case "22003":
      case "22P02":
      case "22008":
      case "23503":
        throw new BudgetError(
          422,
          "VALIDATION_ERROR",
          "Comprueba el mes, los límites, los porcentajes y la vigencia de las categorías.",
        );
      default:
        throw new Error("Budget unavailable");
    }
  }
  return {
    async history(month: string, window: number, excluded: string[]) {
      return call("fn_budget_history", {
        p_month: month,
        p_window: window,
        p_excluded: excluded,
      });
    },
    async read(month: string | null): Promise<BudgetPlan | null> {
      const value = await call("fn_budget_read", { p_month: month });
      if (value === null && month === null) return null;
      if (
        value?.household_id !== context.householdId ||
        value.month !== month ||
        !Array.isArray(value.categories) ||
        typeof value.version !== "string"
      )
        throw new Error("Invalid budget response");
      return value;
    },
    async save(
      month: string | null,
      change: BudgetChange,
    ): Promise<BudgetReceipt> {
      const value = await call("fn_budget_save", {
        p_month: month,
        p_version: change.version,
        p_config: "config" in change ? change.config : null,
      });
      if (
        !value?.id ||
        typeof value.version !== "string" ||
        typeof value.created !== "boolean"
      )
        throw new Error("Invalid budget receipt");
      return {
        id: value.id,
        version: value.version,
        status: value.status,
        created: value.created,
      };
    },
  };
}
