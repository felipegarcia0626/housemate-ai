import type { AgentContext } from "@/modules/agent/agent.types";
import {
  agentPersonalQuery,
  agentPersonalReport,
} from "./agent-personal-finance.contract";
import { readAgentPersonalReport } from "./agent-personal-finance.repository";

export async function getAgentPersonalReport(
  context: AgentContext,
  input: unknown,
) {
  const query = agentPersonalQuery.parse(input);
  const data = agentPersonalReport.parse(
    await readAgentPersonalReport(context, query),
  );
  return { query, data };
}
