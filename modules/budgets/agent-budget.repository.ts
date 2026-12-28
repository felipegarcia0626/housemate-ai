import { createSupabaseAuthServerClient } from "@/infrastructure/auth/supabase-server.client";
import { getSupabaseAdminClient } from "@/infrastructure/database/client";
import { eventArguments } from "@/modules/whatsapp/whatsapp-event.repository";
import type { AgentContext } from "@/modules/agent/agent.types";
import type { BudgetPlan } from "./budget.contract";

export async function readAgentBudget(
  ctx: AgentContext,
  month: string,
): Promise<BudgetPlan> {
  const args = { p_month: month + "-01" };
  async function read() {
    if (ctx.source === "WEB") {
      const client = await createSupabaseAuthServerClient();
      if (
        !ctx.authUserId ||
        (await client.auth.getUser()).data.user?.id !== ctx.authUserId
      )
        throw Error("Invalid session");
      return client.rpc("fn_budget_read", {
        p_household: ctx.householdId,
        ...args,
      });
    }
    const guard = ctx.whatsappExecution;
    if (ctx.source !== "WHATSAPP" || !guard?.event)
      throw Error("Missing event");
    await guard.assertCurrent();
    const response = await getSupabaseAdminClient().rpc(
      "fn_agent_whatsapp_budget",
      { ...eventArguments(guard.event), ...args },
    );
    await guard.assertCurrent();
    return response;
  }
  const { data, error } = await read();
  if (
    error ||
    data?.household_id !== ctx.householdId ||
    data.month !== args.p_month ||
    data.scope !== (ctx.personal ? "PERSONAL" : "COLLECTIVE")
  )
    throw Error("Budget unavailable");
  return data;
}
