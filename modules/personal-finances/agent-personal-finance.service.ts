import { categoryQuery } from "@/modules/categories/category-resolution";
import type { AgentContext } from "@/modules/agent/agent.types";
import { normalizeCategoryName } from "@/modules/categories/category.types";
import { listHierarchicalCategories } from "@/modules/categories/category.service";
import {
  agentPersonalQuery,
  agentPersonalReport,
  type AgentPersonalQuery,
} from "./agent-personal-finance.contract";
import { readAgentPersonalReport } from "./agent-personal-finance.repository";

export class AmbiguousPersonalCategoryError extends Error {}

async function report(context: AgentContext, query: AgentPersonalQuery) {
  return agentPersonalReport.parse(
    await readAgentPersonalReport(context, query),
  );
}

async function resolveNamedCategory(
  context: AgentContext,
  query: AgentPersonalQuery,
  strictLevel: boolean,
) {
  const requested = categoryQuery(query.categoryName!);
  const name = requested.name;
  const requestedLevel = requested.level ?? (strictLevel ? query.level : undefined);
  const requestedKind = query.kind;
  const base = { ...query, categoryName: undefined, categoryId: undefined };
  // The existing authorized aggregate exposes historical category identities at both levels.
  const [macro, micro, ...catalogs] = await Promise.all([
    report(context, { ...base, level: "MACRO" }),
    report(context, { ...base, level: "MICRO" }),
    ...(requestedKind !== "income"
      ? [listHierarchicalCategories("EXPENSE")]
      : []),
    ...(requestedKind !== "expense"
      ? [listHierarchicalCategories("INCOME")]
      : []),
  ]);
  const matches = new Map<string, "MACRO" | "MICRO">();
  function add(
    id: string | null,
    label: string | null,
    level: "MACRO" | "MICRO",
  ) {
    if (
      id &&
      label &&
      (!requestedLevel || requestedLevel === level) &&
      normalizeCategoryName(label) === name &&
      !matches.has(id)
    )
      matches.set(id, level);
  }
  for (const item of macro.by_category)
    add(item.category_id, item.category_name, "MACRO");
  for (const item of micro.by_category)
    add(item.category_id, item.category_name, "MICRO");
  for (const catalog of catalogs)
    for (const entry of catalog) {
      add(entry.macroId, entry.macroName, "MACRO");
      add(entry.id, entry.name, "MICRO");
      add(entry.id, entry.path, "MICRO");
    }
  if (matches.size > 1) throw new AmbiguousPersonalCategoryError();
  const selected = matches.entries().next().value;
  return selected ? { categoryId: selected[0], level: selected[1] } : null;
}

export async function getAgentPersonalReport(
  context: AgentContext,
  input: unknown,
  strictLevel = false,
) {
  let query = agentPersonalQuery.parse(input);
  if (query.categoryName && !query.categoryId) {
    const resolved = await resolveNamedCategory(context, query, strictLevel);
    if (resolved) query = { ...query, ...resolved };
    else if (!strictLevel) query = { ...query, level: undefined };
  }
  const data = await report(
    context,
    query.categoryId ? { ...query, categoryName: undefined } : query,
  );
  return { query, data };
}
