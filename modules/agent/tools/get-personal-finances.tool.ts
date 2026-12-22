import {
  AmbiguousPersonalCategoryError,
  getAgentPersonalReport,
} from "@/modules/personal-finances/agent-personal-finance.service";
import type { AgentContext, AgentMessageResult } from "../agent.types";
import { formatCopMoney } from "../agent-presentation";

function money(value: string): string {
  const [whole, decimals = ""] = value.replace(/^-/, "").split(".");
  const cents = BigInt(whole) * BigInt(100) + BigInt(decimals.padEnd(2, "0"));
  if (cents > BigInt(Number.MAX_SAFE_INTEGER))
    throw new Error("Unsafe monetary amount");
  return formatCopMoney(Number(value.startsWith("-") ? -cents : cents) / 100);
}

export async function getPersonalFinancesTool(
  context: AgentContext,
  input: unknown,
  options: {
    showItems?: boolean;
    byHousehold?: boolean;
    comparePrevious?: boolean;
    strictCategoryLevel?: boolean;
    balanceFirst?: boolean;
  } = {},
): Promise<AgentMessageResult> {
  try {
    const { query, data } = await getAgentPersonalReport(
      context,
      input,
      options.strictCategoryLevel,
    );
    const lines = [
      "Mis finanzas" + (query.originName ? " · " + query.originName : "") + ".",
      query.from || query.to
        ? `Período: ${query.from ?? "inicio"} a ${query.to ?? "actualidad"}.`
        : "Todos los períodos.",
    ];
    if (query.categoryName) lines.push(`Categoría: ${query.categoryName}.`);
    const economicResult = `Resultado económico personal (ingresos menos gastos): ${money(data.result)}.`;
    if (!query.kind && options.balanceFirst) lines.push(economicResult);
    if (query.kind !== "expense")
      lines.push(`Tus ingresos: ${money(data.income)} (${data.income_count}).`);
    if (query.kind !== "income")
      lines.push(
        `Tus gastos atribuibles: ${money(data.expense)} (${data.expense_count}).`,
      );
    if (!query.kind && !options.balanceFirst) lines.push(economicResult);
    if (data.income_count + data.expense_count === 0)
      lines.push("No hay movimientos con esos criterios.");
    if (query.level && !query.categoryName) {
      for (const entry of data.by_category.slice(0, 10))
        lines.push(
          `${entry.kind === "expense" ? "Gasto" : "Ingreso"} · ${entry.category_name ?? "Sin categoría"}: ${money(entry.amount)}.`,
        );
    }
    if (options.byHousehold) {
      for (const entry of data.by_household.slice(0, 10))
        lines.push(
          `${entry.household_name} · ${entry.kind === "expense" ? "Gastos" : "Ingresos"}: ${money(entry.amount)}.`,
        );
    }
    if (options.comparePrevious && query.from && query.to) {
      const start = Date.parse(query.from);
      const end = Date.parse(query.to);
      const days = (end - start) / 86400000 + 1;
      const previousFrom = new Date(start - days * 86400000)
        .toISOString()
        .slice(0, 10);
      const previousTo = new Date(start - 86400000).toISOString().slice(0, 10);
      const previous = await getAgentPersonalReport(context, {
        ...query,
        from: previousFrom,
        to: previousTo,
      });
      const amounts =
        query.kind === "expense"
          ? `gastos atribuibles ${money(previous.data.expense)}`
          : query.kind === "income"
            ? `ingresos ${money(previous.data.income)}`
            : `ingresos ${money(previous.data.income)}, gastos atribuibles ${money(previous.data.expense)}; resultado ${money(previous.data.result)}`;
      lines.push(
        `Período anterior equivalente (${previousFrom} a ${previousTo}): ${amounts}.`,
      );
    }
    if (options.showItems) {
      for (const item of data.items)
        lines.push(
          `• ${item.movement_date} · ${item.household_name}${item.historical ? " (histórico)" : ""} · ${item.description || item.category_name || "Movimiento"}: ${money(item.amount)}`,
        );
      if (data.income_count + data.expense_count > data.items.length)
        lines.push(
          "Se muestran los movimientos más recientes; el total comprende todos los resultados.",
        );
    }
    return {
      type: "READ_RESULT",
      operation: "GET_PERSONAL_FINANCES",
      data,
      message: lines.join("\n"),
    };
  } catch (error) {
    return {
      type: "CLARIFICATION_REQUIRED",
      missingFields: [],
      message:
        error instanceof AmbiguousPersonalCategoryError
          ? "El nombre coincide con más de una categoría. Especifica la categoría que deseas consultar."
          : "No pude completar la consulta personal. Verifica el período, el hogar o la categoría y vuelve a intentarlo.",
    };
  }
}
