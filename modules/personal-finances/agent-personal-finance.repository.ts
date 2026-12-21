import { createSupabaseAuthServerClient } from "@/infrastructure/auth/supabase-server.client";
import { getSupabaseAdminClient } from "@/infrastructure/database/client";
import { eventArguments } from "@/modules/whatsapp/whatsapp-event.repository";
import type { AgentContext } from "@/modules/agent/agent.types";
import type { AgentPersonalQuery } from "./agent-personal-finance.contract";

export async function readAgentPersonalReport(
  context: AgentContext,
  query: AgentPersonalQuery,
): Promise<unknown> {
  if (!context.personal) throw new Error("Personal context required");
  const args = {
    p_from: query.from ?? null,
    p_to: query.to ?? null,
    p_kind: query.kind ?? null,
    p_origin: query.originName ?? null,
    p_category_id: query.categoryId ?? null,
    p_category_name: query.categoryName ?? null,
    p_level: query.level ?? null,
    p_search: query.search ?? null,
    p_min: query.minAmount ?? null,
    p_max: query.maxAmount ?? null,
  };
  if (context.source === "WEB") {
    const client = await createSupabaseAuthServerClient();
    const response = await client.rpc("fn_agent_web_personal_report", {
      ...args,
      p_household_id: context.householdId,
    });
    if (response.error) throw new Error("Personal query unavailable");
    return response.data;
  }
  if (context.source !== "WHATSAPP" || !context.whatsappExecution?.event)
    throw new Error("Verified event required");
  await context.whatsappExecution.assertCurrent();
  const response = await getSupabaseAdminClient().rpc(
    "fn_agent_whatsapp_personal_report",
    {
      ...args,
      ...eventArguments(context.whatsappExecution.event),
    },
  );
  if (response.error) throw new Error("Personal query unavailable");
  await context.whatsappExecution.assertCurrent();
  return response.data;
}
