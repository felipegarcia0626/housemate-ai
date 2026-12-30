import type {
  AgentContext,
  AgentMessageResult,
  BudgetCard,
  BudgetRow,
} from "../agent.types";
import {
  financialToday,
  relativeFinancialPeriod,
} from "../financial-query-intent";
import { categoryQuery } from "@/modules/categories/category-resolution";
import { normalizeCategoryName as norm } from "@/modules/categories/category.types";
import { readAgentBudget } from "@/modules/budgets/agent-budget.repository";
import type {
  BudgetPlan,
  BudgetCategory,
  BudgetMetrics,
} from "@/modules/budgets/budget.contract";
import { cents, cop } from "@/modules/budgets/budget-preview";

const months =
  "enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split(
    " ",
  );
function monthFor(s: string, now: Date) {
  const today = financialToday(now);
  const named = months.filter((m) => new RegExp("\\b" + m + "\\b").test(s));
  if (
    named.length > 1 ||
    /\b(semana|trimestre|entre fechas|desde|hasta|ultimos|ano|meses)\b/.test(s)
  )
    return null;
  if ((s.match(/\b\d{4}-\d\d/g) ?? []).length > 1) return null;
  const iso = s.match(/\b(\d{4})-(0[1-9]|1[0-2])(?:-(\d\d))?\b/);
  if (iso) {
    if (iso[3] && new Date(iso[0] + "T00:00Z").getUTCDate() !== Number(iso[3]))
      return null;
    return iso[1] + "-" + iso[2];
  }
  const year = s.match(/\b(?:19|20)\d{2}\b/)?.[0];
  if (named.length)
    return (
      (year ?? today.slice(0, 4)) +
      "-" +
      String(months.indexOf(named[0]) + 1).padStart(2, "0")
    );
  const local = s.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b/);
  if (local) {
    const date =
      local[3] +
      "-" +
      local[2].padStart(2, "0") +
      "-" +
      local[1].padStart(2, "0");
    return new Date(date + "T00:00Z").getUTCDate() === Number(local[1])
      ? date.slice(0, 7)
      : null;
  }
  if (
    year ||
    /\d{4}-\d|\b\d{1,2}\/\d{1,2}\b/.test(
      s.replace(/\b\d{1,3}\/\d{1,3}\b/g, (pair) =>
        pair
          .split("/")
          .map(Number)
          .reduce((a, b) => a + b) === 100
          ? ""
          : pair,
      ),
    )
  )
    return null;
  if (/\b(?:mes que viene|proximo mes|mes siguiente)\b/.test(s))
    return new Date(
      Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 1),
    )
      .toISOString()
      .slice(0, 7);
  return (
    relativeFinancialPeriod(
      s.replace(/(?:el )?mes (?:anterior|pasado)/, "mes pasado"),
      now,
    )?.from ?? today
  ).slice(0, 7);
}
function path(plan: BudgetPlan, c: BudgetCategory) {
  return c.parent_id
    ? (plan.categories.find((p) => p.id === c.parent_id)?.name ?? "Macro") +
        " → " +
        c.name
    : c.name;
}
function applicable(plan: BudgetPlan, c?: BudgetCategory) {
  const parent = c?.parent_id
    ? plan.categories.find((p) => p.id === c.parent_id)
    : undefined;
  return [parent, c].filter(
    (l): l is BudgetCategory => !!l && l.limit !== null,
  );
}
function remaining(n: bigint) {
  return n < BigInt(0) ? "Exceso: " + cop(-n) : "Disponible: " + cop(n);
}
// Only the tool supplies emphasis. Names from the catalog remain plain text.
function heading(label: string) {
  return "**" + label.replace(/[\r\n*_~`]/g, " ").trim() + "**";
}
function channelText(ctx: AgentContext, body: string) {
  return ctx.source === "WHATSAPP"
    ? body.replace(/^\*\*([^*\n]+)\*\*$/gm, "*$1*")
    : body;
}
function cardFor(
  ctx: AgentContext,
  month: string,
  plan: BudgetPlan,
): BudgetCard {
  return {
    kind: "summary",
    title: "Resumen presupuestal",
    month,
    status: plan.status,
    rows: [],
    scope: ctx.personal
      ? "Mis finanzas"
      : "Hogar colectivo " + (ctx.householdName ?? "activo"),
  };
}
function rowFor(label: string, l: BudgetMetrics): BudgetRow {
  return {
    label,
    limit: l.limit,
    spent: l.spent,
    available: l.available,
    percent: l.used_percent,
    state: l.state,
  };
}
function decimal(value: bigint) {
  const magnitude = value < BigInt(0) ? -value : value;
  return (
    (value < BigInt(0) ? "-" : "") +
    String(magnitude / BigInt(100)) +
    "." +
    String(magnitude % BigInt(100)).padStart(2, "0")
  );
}
function line(label: string, l: BudgetMetrics) {
  if (l.limit === null)
    return heading(label) + "\nSin límite propio · Gasto: " + cop(l.spent);
  const state = {
    EXCEEDED: "Excedido",
    REACHED: "Alcanzado",
    NEAR_LIMIT: "Próximo al límite",
    AVAILABLE: "Disponible",
    UNBUDGETED: "Sin límite",
  }[l.state ?? "UNBUDGETED"];
  return [
    heading(label),
    state,
    "• Presupuesto: " + cop(l.limit),
    "• Gastado: " + cop(l.spent),
    ...(l.used_percent === null
      ? []
      : ["• Consumo: " + l.used_percent.replace(".", ",") + "%"]),
    "• " + remaining(cents(l.limit)! - cents(l.spent)!),
  ].join("\n");
}
function formatReport(body: string, context: string) {
  const boundary = body.indexOf("\n\n");
  return body.startsWith("**") && boundary > 0
    ? body.slice(0, boundary) +
        "\n" +
        context +
        "\n\n" +
        body.slice(boundary + 2)
    : context + "\n\n" + body;
}
function project(
  plan: BudgetPlan,
  c: BudgetCategory | undefined,
  delta: bigint,
  warning: boolean,
  card?: BudgetCard,
) {
  if (card) card.amount = decimal(delta);
  const levels = applicable(plan, c);
  const lines: string[] = [];
  if (!warning) {
    lines.push("Importe simulado: " + cop(delta));
    if (!levels.length)
      lines.push("Sin límite aplicable. El gasto quedaría sin cobertura.");
  }
  const groups = new Map<string, string[]>();
  function add(label: string, l: BudgetMetrics) {
    const cap = cents(l.limit)!,
      spent = cents(l.spent)!,
      after = spent + delta;
    if (warning && after * BigInt(100) < cap * BigInt(80)) return;
    const state =
      after > cap
        ? "Exceso proyectado " + cop(after - cap)
        : after === cap
          ? "Límite alcanzado"
          : after * BigInt(100) >= cap * BigInt(80)
            ? "Próximo al límite"
            : "Dentro del límite";
    card?.rows.push({
      ...rowFor(label, l),
      projected: decimal(after),
      projectedAvailable: decimal(cap - after),
      projectionLabel: state,
    });
    const detail =
      label.replace(/[\r\n*_~`]/g, " ") +
      "\n• Actual → proyectado: " +
      cop(spent) +
      " → " +
      cop(after) +
      "\n• Límite: " +
      cop(cap) +
      "\n• " +
      remaining(cap - after);
    groups.set(state, [...(groups.get(state) ?? []), detail]);
  }
  for (const l of levels) add(path(plan, l), l);
  if (
    warning &&
    levels.length &&
    plan.global.limit !== null &&
    !levels.some(
      (l) => l.limit === plan.global.limit && l.spent === plan.global.spent,
    )
  )
    add("Global cubierto", plan.global);
  if (!warning && plan.global.limit !== null) {
    const before = cents(plan.global.spent)!;
    const projected = before + (levels.length ? delta : BigInt(0));
    card?.rows.push({
      ...rowFor("Global cubierto", plan.global),
      projected: decimal(projected),
      projectedAvailable: decimal(cents(plan.global.limit)! - projected),
    });
    lines.push(
      "Consumo global cubierto (actual → proyectado)\n" +
        cop(before) +
        " → " +
        cop(projected) +
        "\n" +
        remaining(cents(plan.global.limit)! - projected),
    );
  }
  for (const [title, details] of groups)
    lines.push(heading(title), details.join("\n\n"));
  return lines.join("\n\n");
}
// Keep general expense queries with thresholds in the existing financial flow.
const exceededQuestion =
  /\bcategorias?\b.*\b(?:excedid[oa]s?|excediendo|sobrepasad[oa]s?|pasad[oa]s? del presupuesto)\b/;
const uncoveredQuestion = /\bsin (?:presupuesto|cobertura)\b/;

function render(
  plan: BudgetPlan,
  s: string,
  simulation: boolean,
  personal: boolean,
  card: BudgetCard,
) {
  function section(kind: BudgetCard["kind"], title: string, note?: string) {
    Object.assign(card, { kind, title, note });
  }
  function indicator(title: string, amount: string | null) {
    section("indicator", title);
    card.indicators = [{ label: title, amount }];
    return title + ": " + cop(amount);
  }
  if (plan.status !== "ACTIVE")
    section(
      "inactive",
      "Presupuesto mensual",
      plan.status === "NONE"
        ? "No hay presupuesto para este mes."
        : "Borrador sin activar. No hay límites vigentes.",
    );
  if (plan.status === "NONE") return "No hay presupuesto para este mes.";
  if (plan.status !== "ACTIVE")
    return "Existe un borrador sin activar. No hay límites vigentes.";
  const text = s
    .replace(/\b(?:en|del?|para)?\s*\d{1,2}[/-]\d{1,2}[/-]\d{4}\b/g, "")
    .replace(
      /\b(?:este mes|el mes pasado|mes pasado|mes anterior|hoy|ayer|manana)\b/g,
      "",
    )
    .replace(
      /\b(?:en|de|para)?\s*(?:\d{4}-\d\d(?:-\d\d)?|(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)(?: de \d{4})?)\b/g,
      "",
    )
    .trim();
  const asked = text
    .replace(
      /\b(?:mi parte|mi cuota|yo|me corresponde|entre |con un reparto|con reparto)\b.*$/,
      "",
    )
    .trim()
    .replace(/\b(?:para|en) (?:este mes|el mes pasado)$/, "")
    .match(
      /\b(?:para|en|de la categoria|presupuesto de|limite de)\s+(?:la categoria |la )?(.+?)(?:,|$)/,
    )?.[1];
  let category: BudgetCategory | undefined;
  if (
    asked &&
    !/^(?:que |mis |el hogar|este hogar|este presupuesto|ahorro|gastos|total|mi presupuesto)/.test(
      asked,
    )
  ) {
    const q = categoryQuery(
      asked
        .replace(
          /\s+(?:si |a medias|al \d|repartido|dividido|compartido|mi parte|mi cuota|yo |\d+\/\d+).*$/,
          "",
        )
        .replace(/\s+de\s+(?=\S+)/, " → "),
    );
    const matches = plan.categories.filter(
      (c) =>
        (!q.level || c.level === q.level) &&
        [norm(c.name), norm(path(plan, c))].includes(q.name),
    );
    if (matches.length !== 1)
      return matches.length
        ? "Aclara la ruta en tu pregunta: " +
            matches.map((c) => c.level + " " + path(plan, c)).join(" o ")
        : "¿Qué categoría de gasto quieres consultar? Indica la ruta completa.";
    category = matches[0];
  }
  if (simulation) {
    const match = text.match(
      /\b(?:gasto|gastara|gastase|gastar|compra(?: de)?|pago|pagar|gastar[a]? otros)\s+(?:otros?\s+)?(?:\$\s*)?(\d[\d.,]*)/,
    );
    const amount = cents(
      match?.[1].replace(/\.$/, "").replace(/\.(?=\d{3}(?:\.|,|$))/g, "") ??
        null,
    );
    if (
      !amount ||
      amount <= BigInt(0) ||
      /\b\d[\d.,]* (?:mil|millones?|usd|eur)\b/.test(text)
    )
      return "¿Qué importe quieres simular en COP?";
    if (!category) return "¿En qué categoría simulo el gasto?";
    let delta = amount;
    if (personal) {
      const fixed = text.match(
        /\b(?:mi parte|mi cuota|me corresponde|asumo)\s*(?:es |de |seria )?\$?\s*([\d.,]+)(?![\d.,]|\s*%)/,
      );
      const ratio = text.match(
        /\b(?:mi (?:cuota|parte)(?: es| seria| del| de)?|me corresponde|asumo|yo)\s*(?:el )?(\d{1,3}(?:[.,]\d{1,2})?)\s*%/,
      );
      if (ratio && fixed) return "Indica solo una cuota económica propia.";
      if (fixed) {
        const own = cents(fixed[1].replace(/\.(?=\d{3}(?:\.|,|$))/g, ""));
        if (own === null || own > amount)
          return "Indica una cuota válida que no supere el gasto.";
        delta = own;
      } else if (ratio) {
        const bps = cents(ratio[1])!;
        if (bps > BigInt(10000))
          return "Indica una cuota propia entre 0 y 100 %.";
        const product = amount * bps;
        if (product % BigInt(10000))
          return "Indica el importe exacto de tu cuota en centavos.";
        delta = product / BigInt(10000);
      } else if (
        /\b50\/50\b|a medias|mitad y mitad/.test(text) &&
        amount % BigInt(2) === BigInt(0)
      )
        delta = amount / BigInt(2);
      else if (
        /%|\d+\/\d+|repart|compart|divid|mitad|entre |a medias/.test(text)
      )
        return "¿Qué porcentaje te corresponde?";
    }
    section(
      "simulation",
      "Simulación de gasto",
      (personal ? "Cuota personal" : "Gasto colectivo") +
        " · " +
        path(plan, category),
    );
    if (!applicable(plan, category).length)
      card.note += " · Sin límite aplicable. El gasto quedaría sin cobertura.";
    return (
      heading("Simulación de gasto") +
      "\n\n" +
      (personal ? "Cuota personal" : "Gasto colectivo") +
      " · " +
      path(plan, category) +
      "\n" +
      project(plan, category, delta, false, card)
    );
  }
  const alerts = plan.categories.filter((c) =>
    ["NEAR_LIMIT", "REACHED", "EXCEEDED"].includes(c.state ?? ""),
  );
  const describe = (c: BudgetCategory) => {
    const label = path(plan, c);
    card.rows.push(rowFor(label, c));
    return line(label, c);
  };
  if (category) {
    section("category", "Presupuesto por categoría");
    const list = [describe(category)];
    if (category.parent_id && category.limit === null) {
      const parent = applicable(plan, category)[0];
      if (parent)
        card.note = "Consume el límite de " + path(plan, parent) + ".";
      if (parent)
        list.push(
          "Consume el límite de la categoría principal:\n" + describe(parent),
        );
    }
    return [
      heading("Presupuesto por categoría"),
      ...list,
      ...alerts
        .filter((l) => l.parent_id === category.id)
        .slice(0, 8)
        .map(describe),
    ].join("\n\n");
  }
  if (/sin asignar|sin asignacion/.test(s))
    return indicator(
      "Ingreso sin asignar tras límites y ahorro",
      plan.unassigned,
    );
  if (/ahorr/.test(s) && !category)
    return (
      indicator("Ahorro planificado", plan.planned_saving) + " (meta del mes)."
    );
  if (uncoveredQuestion.test(s)) {
    indicator("Gastos sin cobertura", plan.uncovered);
    return (
      heading("Gastos sin cobertura") +
      "\n\nGasto sin presupuesto: " +
      cop(plan.uncovered)
    );
  }
  if (/exced|superad|supere|sobrepas|proxim|alcanzad|cerca/.test(s)) {
    const requested = /proxim|cerca/.test(s)
      ? "NEAR_LIMIT"
      : /alcanzad/.test(s)
        ? "REACHED"
        : "EXCEEDED";
    // 0077 classifies exact amounts before rounding. A zero limit is still assigned.
    const list = alerts.filter(
      (c) => c.state === requested && c.limit !== null && c.spent !== null,
    );
    const title = {
      EXCEEDED: "Presupuestos excedidos",
      NEAR_LIMIT: "Presupuestos próximos al límite",
      REACHED: "Límites alcanzados",
    }[requested];
    const body = list.length
      ? [
          list.length === 1 ? "1 límite" : list.length + " límites",
          ...list.slice(0, 10).map(describe),
          ...(list.length > 10
            ? [
                "Hay " +
                  (list.length - 10) +
                  " más. Consulta Categorías en Presupuestos.",
              ]
            : []),
        ].join("\n\n")
      : requested === "EXCEEDED"
        ? "No hay límites excedidos en este periodo."
        : "No hay categorías en ese estado.";
    section(
      "alerts",
      title,
      list.length
        ? list.length > 10
          ? "Se muestran 10 de " +
            list.length +
            " límites. Consulta Categorías para ver el resto."
          : undefined
        : body,
    );
    return heading(title) + "\n\n" + body;
  }
  card.rows.push(rowFor("Presupuesto global", plan.global));
  card.indicators = [
    { label: "Ingreso esperado", amount: plan.expected_income },
    { label: "Ingreso real", amount: plan.actual_income },
    { label: "Asignado", amount: plan.assigned },
    { label: "Ahorro planificado", amount: plan.planned_saving },
    { label: "Sin asignar", amount: plan.unassigned },
    { label: "Gasto real", amount: plan.actual_expense },
    { label: "Cubierto", amount: plan.covered },
    { label: "Sin cobertura", amount: plan.uncovered },
  ];
  return [
    heading("Resumen presupuestal"),
    line("Presupuesto global", plan.global),
    [
      heading("Planificación"),
      "• Ingreso esperado: " + cop(plan.expected_income),
      "• Asignado: " + cop(plan.assigned),
      "• Ahorro planificado: " + cop(plan.planned_saving),
      "• Ingreso sin asignar: " + cop(plan.unassigned),
    ].join("\n"),
    [
      heading("Ejecución"),
      "• Ingreso real: " + cop(plan.actual_income),
      "• Gasto real: " + cop(plan.actual_expense),
      "• Cubierto: " + cop(plan.covered),
      "• Sin presupuesto: " + cop(plan.uncovered),
    ].join("\n"),
    ...(alerts.length
      ? [
          heading("Límites que requieren atención"),
          ...alerts.slice(0, 3).map(describe),
        ]
      : []),
  ].join("\n\n");
}
export async function budgetQuery(
  ctx: AgentContext,
  message: string,
  now: Date,
): Promise<AgentMessageResult | null> {
  const s = norm(message)
    .replace(/[¿?¡!]/g, "")
    .replace(/\.$/, "")
    .trim();
  const simulation =
    /\b(?:si (?:gasto|gastara|gastase|compro|hago una compra|pago)|simula(?:r)? (?:un )?gasto)\b/.test(
      s,
    );
  if (
    !simulation &&
    /^(?:cambia|modifica|edita|registra|anota|agrega|crea|guarda|ajusta)\b/.test(
      s,
    ) &&
    !/^\w+ (?:el |mi |un )?presupuesto\b/.test(s)
  )
    return null;
  if (
    !simulation &&
    !exceededQuestion.test(s) &&
    !uncoveredQuestion.test(s) &&
    !/\b(?:presupuestos?|presupuestado|planeado ahorrar|planee ahorrar|planeaba ahorrar|ahorro previsto|ahorro planificado|limites?|me estoy excediendo|cuanto me queda (?:disponible|para)|sin asignar)\b/.test(
      s,
    )
  )
    return null;

  function reply(message: string, card?: BudgetCard): AgentMessageResult {
    const structured =
      ctx.source === "WEB" &&
      card &&
      (card.kind !== "summary" || card.rows.length > 0);
    return {
      type: "READ_RESULT",
      operation: "GET_BUDGET",
      data: [],
      ...(structured ? { budgetCard: card } : {}),
      message:
        message + (simulation ? "\nNo se registró ningún movimiento." : ""),
    };
  }
  if (
    !simulation &&
    /\b(?:crear?|modifica|ajusta|activa|edita|elimina|cambiar?|guarda)\b/.test(
      s,
    )
  )
    return reply(
      "Puedes editar el presupuesto desde Configuración en Presupuestos.",
    );
  if (
    /\b(?:otro hogar|otros hogares|otro miembro|todos los hogares|del hogar |en el hogar |de mi hogar )/.test(
      s,
    )
  )
    return reply(
      "Selecciona el hogar que quieres consultar y repite la pregunta sin indicar otro destino.",
    );
  if (/\b(?:dia|mes) (?:\d+|de ayer)\b/.test(s) && !s.match(/\d{4}-\d{2}/))
    return reply("Indica el periodo con mes y año.");
  const month = monthFor(s, now);
  if (!month) return reply("¿Qué mes y año quieres consultar?");
  try {
    const plan = await readAgentBudget(ctx, month);
    const card = cardFor(ctx, month, plan);
    return reply(
      channelText(
        ctx,
        formatReport(
          render(plan, s, simulation, !!ctx.personal, card),
          (ctx.personal
            ? "Mis finanzas"
            : "Hogar colectivo " + (ctx.householdName ?? "activo")) +
            " · " +
            month +
            " · " +
            (plan.status === "ACTIVE" ? "Activo" : "Sin activar"),
        ),
      ),
      card,
    );
  } catch {
    return reply(
      "No pude consultar el presupuesto. Verifica el acceso y vuelve a intentarlo.",
    );
  }
}
export async function expenseImpact(
  ctx: AgentContext,
  expense: {
    expenseDate: string;
    categoryId?: string | null;
    totalAmount: number;
    splits?: { householdMemberId: string; percentage: number }[];
  },
) {
  if (
    ctx.personal &&
    (!expense.splits ||
      expense.splits.length !== 1 ||
      expense.splits[0].householdMemberId !== ctx.actorMemberId ||
      expense.splits[0].percentage !== 100)
  )
    throw Error("Invalid allocation");
  const month = expense.expenseDate.slice(0, 7);
  const plan = await readAgentBudget(ctx, month);
  if (plan.status !== "ACTIVE") return { notice: "" };
  const category = plan.categories.find((c) => c.id === expense.categoryId);
  const delta = cents(String(expense.totalAmount));
  if (!delta || delta < BigInt(0)) throw Error("Invalid expense");
  const card = cardFor(ctx, month, plan);
  card.kind = "impact";
  card.title = "Impacto presupuestal";
  const warning = project(plan, category, delta, true, card);
  const notice = warning
    ? channelText(
        ctx,
        heading("⚠️ Impacto presupuestal") +
          "\n" +
          month +
          " · Estimación actual\n\n" +
          warning +
          "\n",
      )
    : "";
  return { notice, card: notice && ctx.source === "WEB" ? card : undefined };
}
export async function expenseNotice(...args: Parameters<typeof expenseImpact>) {
  return (await expenseImpact(...args)).notice;
}
