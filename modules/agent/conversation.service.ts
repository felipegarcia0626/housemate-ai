
import {budgetQuery,expenseImpact} from "./tools/budget.tool";
import { catalogResult, parseCatalogRequest } from "./category-catalog";
import { ExpenseDomainError } from "@/modules/expenses/expense.types";
import { financialToday, financialQueryFocus, relativeFinancialPeriod } from "./financial-query-intent";
import { createExpenseTool } from "./tools/create-expense.tool";
import {
  confirmAgentProposal,
  findLatestTerminalProposal,
  getExpenseProposal,
  getTerminalProposalResult,
  prepareWebPendingProposalSnapshot,
  rejectAgentProposal,
} from "./agent.service";
import { createIncomeTool } from "./tools/create-income.tool";
import { normalizeAgentAmount } from "./agent-amount";
import { getExpensesTool } from "./tools/get-expenses.tool";
import { getIncomesTool } from "./tools/get-incomes.tool";
import { getBalanceTool } from "./tools/get-balance.tool";
import { getPersonalFinancesTool } from "./tools/get-personal-finances.tool";
import { getCategoryCatalogTool, getCategoriesTool as getCategoriesToolFromTool } from "./tools/get-categories.tool";
import { getSharingRulesTool } from "./tools/get-sharing-rules.tool";
import {
  getPeriodFinancialSummaryTool,
  type PeriodFinancialSummary,
} from "./tools/get-period-financial-summary.tool";
import {
  getPeriodExpenseCategorySummaryTool,
} from "./tools/get-period-expense-category-summary.tool";
import type { PeriodExpenseCategorySummary } from "@/modules/dashboard/dashboard.types";
import { createOrReuseMicroCategory } from "@/modules/categories/category.service";
import { listHouseholdMembers } from "@/modules/household-members/household-member.service";
import {
  createOperationDraft,
  createCategoryDraft,
  deleteAgentDraft,
  createDetailsDraft,
  getActiveAgentDraft,
  isCategoryDraftRepositoryError,
  updateAgentDraft,
  updateCategoryDraft,
} from "./category-draft.service";
import type {
  AgentDraft,
  AgentCategoryDraft,
  CategoryDraftExpensePayload,
  CategoryDraftIncomePayload,
  AgentOperationDraftPayload,
  PendingCategoryCreation,
} from "./category-draft.types";
import type {
  Category,
  CategoryMovementType,
  HierarchicalCategory,
} from "@/modules/categories/category.types";
import { categoryChoicePrompt, findCategoryChoices, selectCategoryChoice, type CategoryChoice } from "@/modules/categories/category-resolution";
import { normalizeCategoryName } from "@/modules/categories/category.types";
import { formatCopMoney, proposalDistributionLines } from "./agent-presentation";
import type {
  AgentContext,
  AgentMessageInput,
  AgentMessageResult,
  AgentProposalMessageResult,
  ExpenseProposalInput,
  PendingProposalCreationResult,
} from "./agent.types";
import { IncomeDomainError, type IncomeCreateInput } from "@/modules/incomes/income.types";
import { AgentDomainError } from "./agent.types";
import { CategoryDomainError } from "@/modules/categories/category.types";
import {
  consumePendingIncomeProposal,
  consumePendingProposal,
  findPendingProposalForConversation,
  PendingProposalRepositoryError,
  updatePendingProposalConditionally,
} from "./pending-proposal.repository";
import type { PendingProposal, PendingCorrection } from "./agent.types";
import {
  interpretExpenseMessage,
  explainPeriodFinancialSummary,
  type CorrectionInterpretation,
  type CorrectionChange,
  type ExpenseInterpretation,
  type ExpenseSplitInstruction,
  type PeriodFinancialToolCall,
  type PeriodExpenseCategoryToolCall,
} from "@/infrastructure/openai/openai.adapter";

type Interpreter = (
  message: string,
  personal?: boolean,
) => Promise<
  ExpenseInterpretation | CorrectionInterpretation | PeriodFinancialToolCall | PeriodExpenseCategoryToolCall
>;

async function assertAgentExecutionCurrent(context: AgentContext): Promise<void> {
  if (context.source !== "WHATSAPP") return;
  if (!context.whatsappExecution) {
    throw new AgentDomainError(
      "PERSISTENCE_ERROR",
      "The WhatsApp execution context is unavailable.",
    );
  }
  await context.whatsappExecution.assertCurrent();
}

async function getCategoriesTool(
  context: AgentContext,
  movementType: CategoryMovementType,
): Promise<HierarchicalCategory[]>;
async function getCategoriesTool(context: AgentContext): Promise<Category[]>;
async function getCategoriesTool(
  context: AgentContext,
  movementType?: CategoryMovementType,
): Promise<Category[] | HierarchicalCategory[]> {
  await assertAgentExecutionCurrent(context);
  return movementType === undefined
    ? getCategoriesToolFromTool(context)
    : getCategoriesToolFromTool(context, movementType);
}

async function resolveReadCategory(context: AgentContext, movementType: CategoryMovementType, categoryName: string, level?: "MACRO" | "MICRO") {
  const categories = await getCategoriesTool(context, movementType);
  const candidates = findCategoryChoices(categories, categoryName, level);
  if (candidates.length !== 1) return { error: candidates.length ? categoryChoicePrompt(candidates) : "No encontré esa categoría." } as const;
  const category = candidates[0];
  const id = category.id;
  return { label: category.path, filters: category.level === "MACRO" ? { macroId: id, categoryId: undefined } : { categoryId: id } } as const;
}

function isConfirmation(message: string): boolean {
  const normalized = normalizeOperationMessage(message);
  return new Set([
    "si",
    "si, creala",
    "si, crearla",
    "si, confirmar",
    "si por favor",
    "ok",
    "confirmo",
    "confirmar",
    "acepto",
    "yes",
  ]).has(normalized);
}

function isCancellation(message: string): boolean {
  return new Set([
    "cancelar", "cancela", "cancelo",
    "cancelar operacion", "cancelar la operacion",
    "cancelar propuesta", "cancelar la propuesta",
    "cancelar seleccion", "cancelar la seleccion",
  ]).has(normalizeOperationMessage(message));
}

function isRejection(message: string): boolean {
  const normalized = normalizeOperationMessage(message);
  if (isCancellation(message)) return true;
  const explicitRejection = new Set([
    "no",
    "no, gracias",
    "no la crees",
    "no, no la crees",
    "rechazo",
    "rechazar",
  ]);
  if (explicitRejection.has(normalized)) return true;
  if (looksLikeCorrection(message)) return false;
  return /^(?:no|rechazo|rechazar)(?:\s|,|$)/.test(normalized);
}

function isCategorySuggestionDeclined(message: string): boolean {
  return new Set(["no", "no, gracias"]).has(normalizeOperationMessage(message));
}

function looksLikeCorrection(message: string): boolean {
  const normalized = normalizeOperationMessage(message);
  const payerCorrection =
    /^pago\s+(?!(?:\d|de|en|por|para|con|el|la|los|las|un|una|mi|mis)\b)[a-z]+(?:\s+[a-z]+)?(?:\s+\d+(?:[.,]\d+)?)?$/.test(
      normalized,
    );
  return (
    /^(?:me equivoque\b|elimina(?:r)? (?:la )?descripcion\b|quita(?:r)? (?:la )?descripcion\b|no\s*,|no\s+(?:fueron|eran|fue|era)\b|en realidad\b|corrige\b|corregir\b|cambia\b|cambiar\b|actualiza\b|actualizar\b|quiero\s+(?:corregir|cambiar|actualizar)\b|la categoria (?:correcta|debe)\b|la fecha (?:correcta|debe)\b|el monto (?:correcto|debe)\b|la descripcion (?:correcta|debe)\b)/.test(
      normalized,
    ) || /^(?:fueron|eran|fue|era)\b/.test(normalized) || payerCorrection
  );
}

function confirmationMessageResult(
  result: Awaited<ReturnType<typeof confirmAgentProposal>>,
  repeated: boolean,
): AgentMessageResult {
  if (result.status === "REJECTED") {
    return { type: "REJECTED", ...result, message: "Esta operación fue cancelada y ya no puede confirmarse." };
  }
  if (result.status === "ALREADY_COMPLETED") {
    return {
      type: "CONFIRMED",
      ...result,
      message: "La propuesta ya fue procesada, pero el ingreso no está disponible para verificarlo.",
    };
  }
  if (!repeated) return { type: "CONFIRMED", ...result };
  const movement = "expenseId" in result ? "gasto" : "ingreso";
  return {
    type: "CONFIRMED",
    ...result,
    message: `✅ Este ${movement} ya fue registrado correctamente. No necesitas confirmarlo de nuevo.`,
  };
}
function clarification(
  missingFields: string[],
  message = "Necesito más información para preparar el gasto.",
  options?: Category[],
): AgentMessageResult {
  return {
    type: "CLARIFICATION_REQUIRED",
    missingFields,
    message,
    ...(options ? { options: options.map((category) => ({ name: category.name })) } : {}),
  };
}

function normalizeOperationMessage(value: string): string {
  return value
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es")
    .replace(/[.!?]+$/g, "")
    .replace(/\s+/g, " ");
}

function toIsoDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    !Number.isFinite(date.getTime()) ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() + 1 !== month ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date.toISOString().slice(0, 10);
}

function normalizeDraftDate(value: string | null, now = new Date()): string | null {
  if (!value) return null;
  const normalized = normalizeOperationMessage(value);
  const today = new Date(financialToday(now) + "T00:00:00Z");
  if (normalized === "hoy") return today.toISOString().slice(0, 10);
  if (["ayer", "anteayer", "manana"].includes(normalized)) {
    const yesterday = new Date(today);
    const offset = normalized === "manana" ? 1 : normalized === "anteayer" ? -2 : -1;
    yesterday.setUTCDate(yesterday.getUTCDate() + offset);
    return yesterday.toISOString().slice(0, 10);
  }
  const numericMatch = normalized.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (numericMatch) {
    return toIsoDate(
      Number(numericMatch[3]),
      Number(numericMatch[2]),
      Number(numericMatch[1]),
    );
  }
  const isoMatch = normalized.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoMatch) {
    return toIsoDate(
      Number(isoMatch[1]),
      Number(isoMatch[2]),
      Number(isoMatch[3]),
    );
  }
  const months: Record<string, number> = {
    enero: 0,
    febrero: 1,
    marzo: 2,
    abril: 3,
    mayo: 4,
    junio: 5,
    julio: 6,
    agosto: 7,
    septiembre: 8,
    octubre: 9,
    noviembre: 10,
    diciembre: 11,
  };
  const match = normalized.match(
    /^(\d{1,2}) de ([a-z]+)(?: de (\d{4}))?$/,
  );
  if (!match || !(match[2] in months)) return null;
  const year = match[3] ? Number(match[3]) : today.getUTCFullYear();
  const day = Number(match[1]);
  const month = months[match[2]];
  return toIsoDate(year, month + 1, day);
}

function hasExplicitDateReference(message: string): boolean {
  const normalized = normalizeOperationMessage(message);
  return (
    /\b(?:hoy|ayer|anteayer|manana)\b/.test(normalized) ||
    /\b\d{1,4}[/-]\d{1,2}[/-]\d{1,4}\b/.test(normalized) ||
    /\b\d{1,2}\s+de\s+(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)(?:\s+de\s+\d{4})?\b/.test(
      normalized,
    ) ||
    /\b(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo)(?:\s+(?:pasado|anterior))?\b/.test(
      normalized,
    )
  );
}

function resolveMovementDate(
  message: string,
  now = new Date(),
): { date: string | null; dateProvided: boolean } {
  const text = normalizeOperationMessage(message);
  const explicit = text.match(/\b(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/-]\d{1,2}[/-]\d{4}|\d{1,2} de (?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)(?: de \d{4})?|hoy|anteayer|ayer|manana)\b/g);
  if (explicit?.length) {
    return {
      date: explicit.length === 1 ? normalizeDraftDate(explicit[0], now) : null,
      dateProvided: true,
    };
  }
  const pastWeekday = text.match(/\b(domingo|lunes|martes|miercoles|jueves|viernes|sabado) (?:pasado|anterior)\b/);
  const daysAgo = text.match(/\bhace (\d{1,3}) dias?\b/);
  if (pastWeekday || daysAgo) {
    const date = new Date(financialToday(now) + "T00:00:00Z");
    const weekdays = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"];
    const distance = pastWeekday
      ? (date.getUTCDay() - weekdays.indexOf(pastWeekday[1]) + 7) % 7 || 7
      : Number(daysAgo?.[1]);
    date.setUTCDate(date.getUTCDate() - distance);
    return { date: date.toISOString().slice(0, 10), dateProvided: true };
  }
  const dateProvided = hasExplicitDateReference(message) ||
    /\b(?:fecha|el dia|hace|lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b/.test(text) ||
    /\bel\s+\d{1,2}[/-]\d{1,2}\b/.test(text) ||
    /\b(?:semana|mes|ano) pasad[oa]\b/.test(text);
  return {
    date: dateProvided
      ? null
      : financialToday(now),
    dateProvided,
  };
}

function resolveOperationChoice(
  message: string,
): "CREATE_EXPENSE" | "CREATE_INCOME" | null {
  const normalized = normalizeOperationMessage(message);
  if (/^(?:un )?gasto$/.test(normalized) || normalized === "registrar gasto") {
    return "CREATE_EXPENSE";
  }
  if (
    /^(?:un )?ingreso$/.test(normalized) ||
    normalized === "registrar ingreso"
  ) {
    return "CREATE_INCOME";
  }
  return null;
}

function looksLikeMovementRequest(message: string): boolean {
  const normalized = normalizeOperationMessage(message);
  if (
    /^(?:fecha|date|descripci[oó]n|description|monto|valor|categor[ií]a|category|pagado por|payer)\b/.test(
      normalized,
    )
  ) {
    return false;
  }
  const hasAmount =
    /\b\d+(?:[.,]\d+)?\b/.test(normalized) ||
    /\b(?:(?:un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)\s+(?:mil|millon|millones)|medio\s+millon)\b/.test(
      normalized,
    );
  const hasExpenseSignal =
    /\b(gaste|pague|gasto|gastos|compra|compras|compre|factura|registra|registrar|anota|anotar|apunta|apuntar|agrega|agregar)\b/.test(
      normalized,
    );
  const hasIncomeSignal =
    /\b(recibi|recibir|ingreso|ingresos|salario|sueldo|honorario|honorarios|nomina|bono|entraron|entro)\b/.test(
      normalized,
    );
  return hasAmount && (hasExpenseSignal || hasIncomeSignal);
}

function isExplicitNewCategoryName(
  message: string,
  expectedMacroName: string,
): boolean {
  const parts = message
    .split("→")
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length !== 2) return false;
  if (
    normalizeCategoryName(parts[0]) !== normalizeCategoryName(expectedMacroName)
  ) {
    return false;
  }
  const normalizedName = normalizeOperationMessage(parts[1]);
  if (
    !normalizedName ||
    looksLikeMovementRequest(parts[1]) ||
    /\d/.test(normalizedName)
  ) {
    return false;
  }
  return /^[a-záéíóúñü]+(?:\s+[a-záéíóúñü]+){0,4}$/i.test(normalizedName);
}

function operationClarification(): AgentMessageResult {
  return clarification(
    ["operation"],
    "¿Quieres registrar un gasto o un ingreso?",
  );
}

function periodCategoryFailureMessage(reason: string | undefined): string {
  const messages: Record<string, string> = {
    PERIOD_TOO_LONG: "El período solicitado no puede superar 366 días.",
    CATEGORY_UNRESOLVED: "No encontré esa categoría en el nivel solicitado.",
    CATEGORY_AMBIGUOUS: "El nombre coincide con más de una categoría; necesito que la especifiques.",
    CATEGORY_INACTIVE: "Esa categoría no está activa para nuevas consultas.",
    INVALID_ARGUMENTS: "El período o los filtros de categoría no son válidos.",
  };
  return messages[reason ?? ""] ?? "No pude completar la consulta; no mostraré cifras parciales.";
}

function explicitPeriodCategoryFilter(message: string): {
  categoryLevel: "MACRO" | "MICRO";
  categoryName: string;
} | null {
  const match =
    /\b(?:gastos?)\s+por\s+(?:la\s+)?categor[ií]a\s+(macro|micro)\s+["“«']([^"”»']+)["”»']/i.exec(message);
  if (!match) return null;
  const categoryName = match[2].trim();
  if (!categoryName) return null;
  return {
    categoryLevel: match[1].toUpperCase() as "MACRO" | "MICRO",
    categoryName,
  };
}

function applyExplicitPeriodCategoryFilter(argumentsValue: unknown, message: string): unknown {
  const categoryFilter = explicitPeriodCategoryFilter(message);
  if (
    !categoryFilter ||
    typeof argumentsValue !== "object" ||
    argumentsValue === null ||
    Array.isArray(argumentsValue)
  ) {
    return argumentsValue;
  }
  return { ...argumentsValue, ...categoryFilter };
}

function withoutPersonalOrigin(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const { originName, ...args } = value as Record<string, unknown>;
  return originName == null ? args : value;
}

function periodCategoryDetailLines(summary: PeriodExpenseCategorySummary): string[] {
  const lines: string[] = [];
  if (summary.categoryName !== null && summary.matchedCategory) {
    lines.push(
      "Gasto en " + summary.matchedCategory.categoryName + ": " +
      formatCopMoney(summary.matchedCategory.amount) + ".",
    );
  } else if (summary.topCategory) {
    lines.push(
      "Mayor gasto por categoría: " + summary.topCategory.categoryName +
      " (" + formatCopMoney(summary.topCategory.amount) + ").",
    );
    const ranking = summary.categories ?? [];
    lines.push(
      "Ranking: " + ranking.slice(0, 10)
        .map((row) => row.categoryName + " " + formatCopMoney(row.amount))
        .join("; ") + (ranking.length > 10 ? "; ranking completo disponible en los datos." : "."),
    );
  } else {
    lines.push("No hubo gastos asignables a categorías en el período.");
  }
  if (summary.uncategorizedAmount !== undefined && summary.uncategorizedAmount > 0) {
    lines.push("Sin categoría: " + formatCopMoney(summary.uncategorizedAmount) + ".");
  }
  if (summary.unmappedAmount !== undefined && summary.unmappedAmount > 0) {
    lines.push("Importe sin desglose seguro al nivel solicitado: " +
      formatCopMoney(summary.unmappedAmount) + ".");
  }
  return lines;
}

function operationDetailsClarification(
  operation: "CREATE_EXPENSE" | "CREATE_INCOME",
  missingFields: string[],
): AgentMessageResult {
  const labels = missingFields.map((field) => {
    if (field === "incomeDate") return "la fecha del ingreso";
    if (field === "expenseDate") return "la fecha del gasto";
    if (field === "description") return "la descripción del ingreso";
    if (field === "amount") return "el monto";
    if (field === "totalAmount") return "el monto";
    if (field === "paidByMemberName") return "qué integrante pagó";
    if (field === "splits") return "cómo repartir el gasto";
    return field;
  });
  const subject = operation === "CREATE_INCOME" ? "ingreso" : "gasto";
  return clarification(
    missingFields,
    `Necesito ${labels.join(" y ")} para continuar con el ${subject}.`,
  );
}

function operationPayloadFromInterpretation(
  interpretation: Extract<
    ExpenseInterpretation,
    { kind: "AMBIGUOUS_MOVEMENT" }
  >,
  message: string,
  now: Date,
): AgentOperationDraftPayload {
  const movementDate = resolveMovementDate(message, now);
  const payerEvidence = /\b(?:pago|pague|pagamos|pagad[oa]|pagador|pagaron|abon[oé]|abon[eé])\b/.test(normalizeOperationMessage(message));
  if (!payerEvidence) {
    interpretation.paidBySelf = null;
    interpretation.paidByMemberName = null;
  }
  return {
    amount: interpretation.amount ?? null,
    date: movementDate.date,
    dateProvided: movementDate.dateProvided,
    merchant: interpretation.merchant ?? null,
    description: interpretation.description ?? null,
    paidBySelf: interpretation.paidBySelf ?? null,
    paidByMemberName: interpretation.paidByMemberName ?? null,
    categoryName: interpretation.categoryName ?? null,
    ...(interpretation.splitRequested !== undefined
      ? { splitRequested: interpretation.splitRequested }
      : {}),
    ...(interpretation.splitInstructions !== undefined
      ? { splitInstructions: interpretation.splitInstructions }
      : {}),
  };
}

function operationPayloadFromIncomeInterpretation(
  interpretation: Extract<ExpenseInterpretation, { kind: "CREATE_INCOME" }>,
  message: string,
  now: Date,
): AgentOperationDraftPayload {
  const incomeDate = resolveMovementDate(message, now);
  return {
    amount: interpretation.amount ?? null,
    date: incomeDate.date,
    dateProvided: incomeDate.dateProvided,
    merchant: null,
    description: interpretation.description?.trim() || null,
    paidBySelf: null,
    paidByMemberName: null,
    categoryName: interpretation.categoryName ?? null,
  };
}

function operationPayloadFromExpenseInterpretation(
  interpretation: Extract<ExpenseInterpretation, { kind: "CREATE_EXPENSE" }>,
  dateProvided: boolean,
): AgentOperationDraftPayload {
  return {
    amount: interpretation.totalAmount ?? null,
    date: normalizeDraftDate(interpretation.expenseDate),
    dateProvided,
    merchant: interpretation.merchant ?? null,
    description: interpretation.description ?? null,
    paidBySelf: interpretation.paidBySelf ?? null,
    paidByMemberName: interpretation.paidByMemberName ?? null,
    categoryName: interpretation.categoryName ?? null,
    ...(interpretation.splitRequested !== undefined
      ? { splitRequested: interpretation.splitRequested }
      : {}),
    ...(interpretation.splitInstructions !== undefined
      ? { splitInstructions: interpretation.splitInstructions }
      : {}),
  };
}

function isDraftDateValue(value: string): boolean {
  return /^(?:hoy|ayer|\d{2}\/\d{2}\/\d{4}|\d{4}-\d{2}-\d{2}|\d{1,2} de [a-záéíóúñ]+(?: de \d{4})?)$/i.test(
    normalizeOperationMessage(value),
  );
}

function isDraftAmountValue(value: string): boolean {
  return normalizeAgentAmount(value) !== null;
}

function canResolveDraftDetails(
  message: string,
  pendingFields: string[],
): boolean {
  if (!looksLikeMovementRequest(message)) return true;
  const parts = message
    .split(/\s*;\s*|\s*\n+\s*|,(?!\d)\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length < 2) return false;
  return parts.every((part) => {
    if (
      pendingFields.some(
        (field) => field === "incomeDate" || field === "expenseDate",
      ) && isDraftDateValue(part)
    ) {
      return true;
    }
    if (
      pendingFields.some(
        (field) => field === "amount" || field === "totalAmount",
      ) && isDraftAmountValue(part)
    ) {
      return true;
    }
    return pendingFields.includes("description") && part.length > 0;
  });
}

function toCategoryExpensePayload(
  input: ExpenseProposalInput,
): CategoryDraftExpensePayload["expense"] {
  return { ...input, categoryId: input.categoryId ?? null };
}

function toCategoryIncomePayload(
  input: CategoryDraftIncomePayload["income"] & { memberId: string },
): CategoryDraftIncomePayload["income"] {
  const { memberId, ...payload } = input;
  void memberId;
  return payload;
}

function parseDraftDetails(
  message: string,
  payload: AgentOperationDraftPayload,
  pendingFields: string[],
  now = new Date(),
): AgentOperationDraftPayload {
  const labeledAmountMatch = message.match(
    /(?:monto|valor)\s*[:=]\s*([^;\n]+?)(?=\s*,\s*(?:fecha|date|descripci[oó]n|description|categor[ií]a|category|pag[oó]|payer)\s*[:=]|$|[;\n])/i,
  );
  const amountMatch = labeledAmountMatch ?? message.match(
    /\b(?:monto|valor|por)\s+((?:\$\s*)?\d[\d.,]*(?:\s+(?:mil|mill[oó]n(?:es)?)(?:\s+y\s+medio)?)?)(?=\s+(?:en|de|para|el|la)\b|[;,\n]|$)/i,
  );
  const dateMatch = message.match(
    /(?:fecha|date)\s*[:=]?\s*([^\s,;]+)/i,
  );
  const descriptionMatch = message.match(
    /(?:descripci[oó]n|description)\s*[:=]\s*(.*?)(?=\s+(?:categor[ií]a|category)\s*[:=]|$)/i,
  );
  const categoryMatch = message.match(
    /(?:categor[ií]a|category)\s*[:=]\s*(.+)$/i,
  );
  const payerMatch = message.match(
    /(?:pag[oó]|pagado por|payer)\s*[:=]?\s*(.+)$/i,
  );
  const updatedPayload = {
    ...payload,
    amount: amountMatch ? normalizeStructuredAmount(amountMatch[1]) ?? amountMatch[1].trim() : payload.amount,
    date: dateMatch ? normalizeDraftDate(dateMatch[1], now) : payload.date,
    ...(dateMatch
      ? { dateProvided: true }
      : payload.dateProvided !== undefined
        ? { dateProvided: payload.dateProvided }
        : {}),
    description: descriptionMatch?.[1]?.trim() ?? payload.description,
    paidByMemberName:
      payerMatch?.[1]?.trim() ?? payload.paidByMemberName,
    categoryName: categoryMatch?.[1]?.trim() ?? payload.categoryName,
  };

  const dateFields = pendingFields.filter(
    (field) => field === "incomeDate" || field === "expenseDate",
  );
  const amountFields = pendingFields.filter(
    (field) => field === "amount" || field === "totalAmount",
  );
  const parts = message
    .split(/\s*;\s*|\s*\n+\s*|,(?!\d)\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
  const canCaptureDescription =
    (!looksLikeCorrection(message) && pendingFields.includes("description")) ||
    (!looksLikeCorrection(message) &&
      !payload.description &&
      pendingFields.some(
        (field) => field === "incomeDate" || field === "expenseDate",
      ));

  for (const part of parts) {
    if (dateFields.length > 0 && isDraftDateValue(part)) {
      const date = normalizeDraftDate(part, now);
      if (date) updatedPayload.date = date;
      continue;
    }
    if (amountFields.length > 0 && isDraftAmountValue(part)) {
      updatedPayload.amount = normalizeStructuredAmount(part) ?? part;
      continue;
    }
    if (
      canCaptureDescription &&
      !descriptionMatch &&
      part
    ) {
      updatedPayload.description = part;
    }
  }

  if (
    pendingFields.length === 1 &&
    !amountMatch &&
    !dateMatch &&
    !descriptionMatch &&
    !payerMatch &&
    !categoryMatch &&
    !looksLikeCorrection(message)
  ) {
    const value = message.trim();
    if (pendingFields[0] === "amount" || pendingFields[0] === "totalAmount") {
      updatedPayload.amount = value;
    } else if (pendingFields[0] === "incomeDate" || pendingFields[0] === "expenseDate") {
      const date = normalizeDraftDate(value, now);
      if (date) updatedPayload.date = date;
    } else if (pendingFields[0] === "description") {
      updatedPayload.description = value;
    } else if (pendingFields[0] === "paidByMemberName") {
      if (/^(?:yo|yo pagu[eé]|me corresponde)$/i.test(value)) {
        updatedPayload.paidBySelf = true;
        updatedPayload.paidByMemberName = null;
      } else updatedPayload.paidByMemberName = value;
    }
  }
  return updatedPayload;
}

function resolveCategorySelection(
  message: string,
  categories: HierarchicalCategory[],
): HierarchicalCategory | null {
  const normalized = normalizeCategoryName(message);
  const matches = categories.filter(
    (category) =>
      category.level === "MICRO" &&
      (normalizeCategoryName(category.name) === normalized ||
        normalizeCategoryName(category.path) === normalized),
  );
  return matches.length === 1 ? matches[0] : null;
}

function categoryMovementType(
  operationType: "CREATE_EXPENSE" | "CREATE_INCOME",
): CategoryMovementType {
  return operationType === "CREATE_EXPENSE" ? "EXPENSE" : "INCOME";
}

function resolveMacroSelection(
  message: string,
  categories: HierarchicalCategory[],
): string | null {
  const macros = new Map<string, { name: string; ids: Set<string> }>();
  for (const category of categories) {
    const macro = macros.get(category.macroName);
    if (macro) {
      macro.ids.add(category.macroId);
    } else {
      macros.set(category.macroName, {
        name: category.macroName,
        ids: new Set([category.macroId]),
      });
    }
  }
  const options = [...macros.values()].flatMap(({ name, ids }) =>
    [...ids].map((id) => ({ id, name, isUnique: ids.size === 1 })),
  );
  const numeric = Number.parseInt(message.trim(), 10);
  if (Number.isInteger(numeric) && String(numeric) === message.trim()) {
    return options[numeric - 1]?.id ?? null;
  }
  const normalized = normalizeCategoryName(message.split("→")[0]);
  const matches = options.filter(
    ({ name, isUnique }) =>
      isUnique && normalizeCategoryName(name) === normalized,
  );
  return matches.length === 1 ? matches[0].id : null;
}

function resolveMentionedMacroSelection(
  message: string,
  categories: HierarchicalCategory[],
): string | null {
  const mentionedMacros = new Map(
    categories
      .filter((category) => containsCategoryName(message, category.macroName))
      .map((category) => [category.macroId, category.macroId]),
  );
  return mentionedMacros.size === 1
    ? [...mentionedMacros.values()][0]
    : null;
}

function resolveMicroSelection(
  message: string,
  categories: HierarchicalCategory[],
  macroId: string,
): HierarchicalCategory | null {
  const options = categories.filter((category) => category.macroId === macroId);
  const numeric = Number.parseInt(message.trim(), 10);
  if (Number.isInteger(numeric) && String(numeric) === message.trim()) {
    return options[numeric - 1] ?? null;
  }
  const normalized = normalizeCategoryName(message);
  const matches = options.filter(
    (category) =>
      normalizeCategoryName(category.name) === normalized ||
      normalizeCategoryName(category.path) === normalized,
  );
  return matches.length === 1 ? matches[0] : null;
}

function containsCategoryName(message: string, name: string): boolean {
  const normalizedMessage = normalizeCategoryName(message);
  const normalizedName = normalizeCategoryName(name);
  const escaped = normalizedName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`).test(normalizedMessage);
}

type CategoryDecision =
  | { kind: "DIRECT"; category: HierarchicalCategory }
  | { kind: "SUGGEST"; category: HierarchicalCategory }
  | { kind: "MACRO"; macroId: string }
  | { kind: "AMBIGUOUS"; choices: CategoryChoice[] }
  | { kind: "MANUAL" };

function decideCategory(
  message: string,
  hint: string | null,
  categories: HierarchicalCategory[],
): CategoryDecision {
  const explicitPath = categories.filter(c => hint && [normalizeCategoryName(c.path), normalizeCategoryName(c.name)].includes(normalizeCategoryName(hint).replace(/\s*[→>]\s*/g, " → ")) && containsCategoryName(message.replace(/\s*>\s*/g, " → "), c.path));
  if (explicitPath.length === 1) return { kind: "DIRECT", category: explicitPath[0] };
  const explicitLevel = normalizeCategoryName(message).match(/\b(macro(?:categoria)?|micro(?:categoria)?|subcategoria)\s+(?:de\s+)?(.+)$/);
    const mentionedNames = [...new Set(categories.flatMap(c => [c.name, c.macroName]))].filter(name => containsCategoryName(message, name));
  const ambiguousMention = mentionedNames.filter(name => findCategoryChoices(categories, name).length > 1 &&
    !mentionedNames.some(other => normalizeCategoryName(other).length > normalizeCategoryName(name).length && containsCategoryName(other, name)));
  const term = explicitLevel ? explicitLevel[0] : ambiguousMention.length === 1 ? ambiguousMention[0] : hint?.split("→").at(-1)?.trim();
  const matches = term ? findCategoryChoices(categories, term) : [];
  if (matches.length > 1) return { kind: "AMBIGUOUS", choices: matches };
  if (explicitLevel && matches.length === 1) {
    const choice = matches[0];
    if (choice.level === "MACRO") return { kind: "MACRO", macroId: choice.id };
    return { kind: "DIRECT", category: categories.find(c => c.id === choice.id)! };
  }
  const explicitMacro = resolveMentionedMacroSelection(message, categories);
  if (explicitMacro && !categories.some((category) => containsCategoryName(message, category.name))) return { kind: "MACRO", macroId: explicitMacro };
  const macroId = hint ? resolveMacroSelection(hint, categories) : null;
  const exact = hint ? resolveCategorySelection(hint, categories) : null;
  if (exact) {
    return macroId
      ? { kind: "MACRO", macroId }
      : { kind: "DIRECT", category: exact };
  }

  if (macroId) return { kind: "MACRO", macroId };

  const normalizedHint = hint ? normalizeCategoryName(hint) : null;
  const candidates = categories.filter((category) => {
    const normalizedName = normalizeCategoryName(category.name);
    return normalizedHint && normalizedHint.length >= 5
      ? normalizedName.includes(normalizedHint)
      : normalizedName.length >= 5 &&
          containsCategoryName(message, category.name);
  });
  if (candidates.length === 1) {
    return { kind: "SUGGEST", category: candidates[0] };
  }

  const mentionedMacroId = resolveMentionedMacroSelection(
    [message, hint].filter(Boolean).join(" "),
    categories,
  );
  if (mentionedMacroId) return { kind: "MACRO", macroId: mentionedMacroId };

  const words = normalizeCategoryName(message).match(/[a-z]{5,}/g) ?? [];
  const partialCandidates = categories.filter((category) =>
    words.some((word) => normalizeCategoryName(category.name).includes(word)),
  );
  return partialCandidates.length === 1
    ? { kind: "SUGGEST", category: partialCandidates[0] }
    : { kind: "MANUAL" };
}

function suggestedCategoryClarification(category: HierarchicalCategory): AgentMessageResult {
  return clarification(
    ["categoryId"],
    `¿Lo clasifico como ${category.path}? Responde "sí" para aceptar o "no" para elegir otra categoría.`,
    [{ id: category.id, name: category.path }],
  );
}

async function categoryClarification(
  context: AgentContext,
  message = "¿En qué categoría lo quieres registrar?",
  movementType: CategoryMovementType,
  selectedMacroId: string | null = null,
  availableCategories?: HierarchicalCategory[],
): Promise<AgentMessageResult> {
  const categories =
    availableCategories ?? (await getCategoriesTool(context, movementType));
  const effectiveMacroId = selectedMacroId && categories.some(
    (category) => category.macroId === selectedMacroId,
  ) ? selectedMacroId : null;
  const optionCategories = effectiveMacroId
    ? categories
        .filter((category) => category.macroId === effectiveMacroId)
        .map((category) => ({
          id: category.id,
          name: category.path,
        }))
    : [
        ...new Map(
          categories.map((category) => [
            category.macroId,
            { id: category.macroId, name: category.macroName },
          ]),
        ).values(),
      ];
  const options = optionCategories
    .map((category) => category.name)
    .map((name, index) => `${index + 1}. ${name}`)
    .join("\n");
  const prompt = effectiveMacroId
    ? 'Selecciona una microcategoría o responde "ninguna" para ver otras categorías principales:'
    : "Selecciona una categoría principal:";
  return clarification(
    ["categoryId"],
    `${message}\n\n${prompt}\n\n${options}`,
    optionCategories,
  );
}

function categoryCreationName(value: string | null): string | null {
  if (!value) return null;
  const parts = value
    .split("→")
    .map((part) => part.trim())
    .filter(Boolean);
  const name = (parts.at(-1) ?? value).trim();
  if (!name || looksLikeMovementRequest(name) || /^\d+$/.test(name) || /^(?:quiero\s+)?(?:registrar|registra|anotar|anota|agregar|agrega)\b/.test(normalizeOperationMessage(name))) return null;
  return name;
}

function isPendingCategoryCreation(value: unknown): value is PendingCategoryCreation {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.name === "string" &&
    (candidate.movementType === "EXPENSE" ||
      candidate.movementType === "INCOME") &&
    (candidate.parentMacroId === null ||
      typeof candidate.parentMacroId === "string")
  );
}

function getPendingCategoryCreation(
  draft: AgentCategoryDraft,
): PendingCategoryCreation | null {
  const payload = draft.payload as
    | CategoryDraftExpensePayload
    | CategoryDraftIncomePayload;
  return isPendingCategoryCreation(payload.pendingCategoryCreation)
    ? payload.pendingCategoryCreation
    : null;
}

function categoryCreationClarification(
  macroName: string,
  name: string,
): AgentMessageResult {
  return clarification(
    ["categoryCreation"],
    `Actualmente no existe la categoría ${macroName} → ${name}. ¿Quieres crearla? Responde "sí" para crearla o "no" para elegir otra categoría.`,
  );
}

function categoryCreationFailureClarification(
  message: string,
): AgentMessageResult {
  return clarification(["categoryId"], message);
}

async function persistCategoryDraft(
  context: AgentContext,
  draft: Parameters<typeof createCategoryDraft>[2],
  operationType: "CREATE_EXPENSE" | "CREATE_INCOME",
): Promise<void> {
  try {
    await createCategoryDraft(context, operationType, draft);
  } catch (error) {
    if (isCategoryDraftRepositoryError(error)) {
      throw new AgentDomainError(
        "PERSISTENCE_ERROR",
        "The category clarification could not be persisted.",
        error,
      );
    }
    throw error;
  }
}

async function persistOperationDraft(
  context: AgentContext,
  payload: AgentOperationDraftPayload,
): Promise<void> {
  try {
    await createOperationDraft(context, payload);
  } catch (error) {
    if (isCategoryDraftRepositoryError(error)) {
      throw new AgentDomainError(
        "PERSISTENCE_ERROR",
        "The operation clarification could not be persisted.",
        error,
      );
    }
    throw error;
  }
}

async function persistDetailsDraft(
  context: AgentContext,
  operationType: "CREATE_EXPENSE" | "CREATE_INCOME",
  payload: AgentOperationDraftPayload,
): Promise<void> {
  try {
    await createDetailsDraft(context, operationType, payload);
  } catch (error) {
    if (isCategoryDraftRepositoryError(error)) {
      throw new AgentDomainError(
        "PERSISTENCE_ERROR",
        "The conversation details could not be persisted.",
        error,
      );
    }
    throw error;
  }
}

async function confirmPendingCategoryCreation(
  context: AgentContext,
  draft: AgentCategoryDraft,
): Promise<AgentMessageResult> {
  if (context.source === "WHATSAPP" && !context.whatsappExecution?.event) {
    throw new AgentDomainError(
      "PERSISTENCE_ERROR",
      "The WhatsApp event context is unavailable.",
    );
  }
  const pendingCategoryCreation = getPendingCategoryCreation(draft);
  if (!pendingCategoryCreation?.parentMacroId) {
    return categoryCreationFailureClarification(
      "Primero selecciona una categoría principal válida.",
    );
  }
  if (!categoryCreationName(pendingCategoryCreation.name)) {
    await updateCategoryDraft(context, draft.id, {
      ...draft.payload,
      pendingCategoryCreation: null,
    }, draft.updatedAt);
    return categoryClarification(context, "La solicitud anterior no es un nombre de categoría válido. Selecciona una microcategoría:", categoryMovementType(draft.operationType), pendingCategoryCreation.parentMacroId);
  }

  let category: HierarchicalCategory;
  try {
    category = await createOrReuseMicroCategory({
      name: pendingCategoryCreation.name,
      movementType: pendingCategoryCreation.movementType,
      parentMacroId: pendingCategoryCreation.parentMacroId,
      whatsappEvent:
        context.source === "WHATSAPP"
          ? context.whatsappExecution?.event
          : undefined,
    });
  } catch (error) {
    if (error instanceof CategoryDomainError) {
      if (error.code === "CATEGORY_INACTIVE") {
        return categoryCreationFailureClarification(
          "Ya existe una categoría inactiva con ese nombre. Elige otra categoría.",
        );
      }
      if (error.code === "VALIDATION_ERROR") {
        return categoryCreationFailureClarification(
          "No puedo crear esa categoría bajo la categoría principal seleccionada.",
        );
      }
    }
    throw error;
  }

  const payload = draft.payload as
    | CategoryDraftExpensePayload
    | CategoryDraftIncomePayload;
  const nextPayload = {
    ...payload,
    selectedMacroId: null,
    pendingCategoryCreation: null,
    ...(draft.operationType === "CREATE_EXPENSE"
      ? {
          expense: {
            ...(payload as CategoryDraftExpensePayload).expense,
            categoryId: category.id,
          },
        }
      : {
          income: {
            ...(payload as CategoryDraftIncomePayload).income,
            categoryId: category.id,
          },
        }),
  } as CategoryDraftExpensePayload | CategoryDraftIncomePayload;

  const updatedDraft = await updateCategoryDraft(
    context,
    draft.id,
    nextPayload,
    draft.updatedAt,
  );
  return completeCategoryDraft(context, updatedDraft, category);
}

async function rejectPendingCategoryCreation(
  context: AgentContext,
  draft: AgentCategoryDraft,
): Promise<AgentMessageResult> {
  const payload = draft.payload as
    | CategoryDraftExpensePayload
    | CategoryDraftIncomePayload;
  const nextPayload = {
    ...payload,
    pendingCategoryCreation: null,
  } as CategoryDraftExpensePayload | CategoryDraftIncomePayload;
  const updatedDraft = await updateCategoryDraft(
    context,
    draft.id,
    nextPayload,
    draft.updatedAt,
  );
  return categoryClarification(
    context,
    "Está bien. Elige una categoría existente:",
    categoryMovementType(updatedDraft.operationType),
    updatedDraft.payload.selectedMacroId ?? null,
  );
}

async function completeCategoryDraft(
  context: AgentContext,
  draft: AgentCategoryDraft,
  category: HierarchicalCategory,
): Promise<AgentMessageResult> {
  const currentCategories = await getCategoriesTool(
    context,
    categoryMovementType(draft.operationType),
  );
  const currentCategory = currentCategories.find(
    (current) => current.id === category.id,
  );
  if (
    !currentCategory ||
    currentCategory.level !== "MICRO" ||
    currentCategory.movementType !== categoryMovementType(draft.operationType)
  ) {
    return categoryClarification(
      context,
      "Esa microcategoría ya no está disponible. Elige otra:",
      categoryMovementType(draft.operationType),
      draft.payload.selectedMacroId ?? null,
      currentCategories,
    );
  }
  try {
    if (draft.operationType === "CREATE_EXPENSE") {
      const payload = draft.payload as CategoryDraftExpensePayload;
      const nextPayload: CategoryDraftExpensePayload = {
        ...payload,
        selectedMacroId: null,
        categoryChoices: undefined,
        suggestedCategoryId: null,
        pendingCategoryCreation: null,
        expense: { ...payload.expense, categoryId: currentCategory.id },
      };
      let splitError: string | undefined;
      if (!nextPayload.expense.splits?.length) {
        const split = await resolveExpenseSplits(context, null, nextPayload.expense.splitRequested, nextPayload.expense.totalAmount);
        nextPayload.expense.splits = split.splits;
        splitError = split.error;
        if (split.error) nextPayload.expense.splitRequested = true;
      }
      let updatedCategoryDraft: AgentCategoryDraft | null = null;
      if (
        payload.expense.categoryId !== currentCategory.id ||
        Boolean(payload.suggestedCategoryId) ||
        (payload.selectedMacroId !== null &&
          payload.selectedMacroId !== undefined)
      ) {
        updatedCategoryDraft = await updateCategoryDraft(
          context,
          draft.id,
          nextPayload,
          draft.updatedAt,
        );
      }
      const expenseInput: ExpenseProposalInput = {
        ...nextPayload.expense,
        splits: nextPayload.expense.splits ?? [],
      };
      if (
        nextPayload.expense.splitRequested &&
        (!nextPayload.expense.splits || nextPayload.expense.splits.length === 0)
      ) {
        if (!updatedCategoryDraft) {
          updatedCategoryDraft = await updateCategoryDraft(
            context,
            draft.id,
            nextPayload,
            draft.updatedAt,
          );
        }
        return splitReplyClarification(context, splitError ?? "Indica cómo repartir el gasto.", expenseInput.totalAmount);
      }
      let result: Awaited<ReturnType<typeof createExpenseTool>>;
      try {
        result = await createExpenseTool(context, expenseInput, draft.id);
      } catch (error) {
        await restoreCategoryDraftAfterFailure(
          context,
          draft,
          updatedCategoryDraft,
        );
        throw error;
      }
      try {
        await deleteDraftOrThrow(
          context,
          updatedCategoryDraft ?? draft,
        );
      } catch (error) {
        await compensatePendingProposalAfterDraftFailure(
          context,
          draft.operationType,
          result.proposalId,
          result.createdAt,
          result.version,
        );
        await restoreCategoryDraftAfterFailure(
          context,
          draft,
          updatedCategoryDraft,
        );
        throw error;
      }
      return createdExpenseResult(result, expenseInput, currentCategory);
    }
    const payload = draft.payload as CategoryDraftIncomePayload;
    const nextPayload: CategoryDraftIncomePayload = {
      ...payload,
      selectedMacroId: null,
      suggestedCategoryId: null,
      pendingCategoryCreation: null,
      income: { ...payload.income, categoryId: currentCategory.id },
    };
    let updatedCategoryDraft: AgentCategoryDraft | null = null;
    if (
      payload.income.categoryId !== currentCategory.id ||
      Boolean(payload.suggestedCategoryId) ||
      (payload.selectedMacroId !== null &&
        payload.selectedMacroId !== undefined)
    ) {
      updatedCategoryDraft = await updateCategoryDraft(
        context,
        draft.id,
        nextPayload,
        draft.updatedAt,
      );
    }
    const incomeInput: IncomeCreateInput = {
      ...nextPayload.income,
      memberId: context.actorMemberId,
    };
    let result: Awaited<ReturnType<typeof createIncomeTool>>;
    try {
      result = await createIncomeTool(context, incomeInput, draft.id);
    } catch (error) {
      await restoreCategoryDraftAfterFailure(
        context,
        draft,
        updatedCategoryDraft,
      );
      throw error;
    }
    try {
      await deleteDraftOrThrow(
        context,
        updatedCategoryDraft ?? draft,
      );
    } catch (error) {
      await compensatePendingProposalAfterDraftFailure(
        context,
        draft.operationType,
        result.proposalId,
        result.createdAt,
        result.version,
      );
      await restoreCategoryDraftAfterFailure(
        context,
        draft,
        updatedCategoryDraft,
      );
      throw error;
    }
    return createdIncomeResult(result, incomeInput, currentCategory);
  } catch (error) {
    if (error instanceof AgentDomainError) throw error;
    throw new AgentDomainError(
      "PERSISTENCE_ERROR",
      "The category clarification could not be completed.",
      error,
    );
  }
}

function toAmount(value: string | null): number | null {
  return normalizeAgentAmount(value)?.amount ?? null;
}

type IncomeDiagnosticFields = {
  amountPresent?: boolean;
  amountStatus?: "missing" | "normalized" | "invalid";
  datePresent?: boolean;
  dateStatus?: "missing" | "normalized" | "invalid";
  descriptionPresent?: boolean;
  categoryPresent?: boolean;
  missingFields?: string[];
  draftStatus?: AgentDraft["status"];
};

function hasDiagnosticValue(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  return typeof value === "string" ? value.trim().length > 0 : true;
}

function logIncomeDiagnostic(
  context: AgentContext,
  stage: "normalization" | "missing_fields" | "draft_persisted",
  fields: IncomeDiagnosticFields,
): void {
  try {
    console.info("[agent-income-diagnostic]", {
      stage,
      operation: "CREATE_INCOME",
      source: context.source,
      conversationKeyPresent: Boolean(context.conversationKey.trim()),
      ...fields,
    });
  } catch {
    // Diagnostic logging must never alter conversation behavior.
  }
}

function logIncomeNormalization(
  context: AgentContext,
  amount: string | null,
  normalizedAmount: number | null,
  date: string | null,
  normalizedDate: string | null,
): void {
  logIncomeDiagnostic(context, "normalization", {
    amountStatus:
      !hasDiagnosticValue(amount)
        ? "missing"
        : normalizedAmount === null
          ? "invalid"
          : "normalized",
    dateStatus:
      normalizedDate !== null ? "normalized" : hasDiagnosticValue(date) ? "invalid" : "missing",
  });
}

function logIncomeDraft(
  context: AgentContext,
  status: AgentDraft["status"],
  fields: {
    amount?: unknown;
    date?: unknown;
    incomeDate?: unknown;
    description?: unknown;
    categoryName?: unknown;
    categoryId?: unknown;
  },
): void {
  logIncomeDiagnostic(context, "draft_persisted", {
    draftStatus: status,
    amountPresent: hasDiagnosticValue(fields.amount),
    datePresent: hasDiagnosticValue(fields.date ?? fields.incomeDate),
    descriptionPresent: hasDiagnosticValue(fields.description),
    categoryPresent: hasDiagnosticValue(
      fields.categoryName ?? fields.categoryId,
    ),
  });
}

function normalizeCorrectionDate(value: string, now: Date): string | null {
  const date = normalizeDraftDate(value, now);
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date
    ? null
    : date;
}

function normalizeMemberName(value: string): string {
  return value
    .trim()
    .replace(/\s+/g, " ")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es");
}

function correctionClarification(message: string): AgentMessageResult {
  return clarification([], message);
}

async function resolveCorrectionCategory(
  context: AgentContext,
  value: string,
  movementType: CategoryMovementType,
): Promise<{
  category: Category | null;
  macroId: string | null;
  categories: HierarchicalCategory[];
  choices: CategoryChoice[];
}> {
  const categories = await getCategoriesTool(context, movementType);
  const choices = findCategoryChoices(categories, value);
  const choice = choices.length === 1 ? choices[0] : undefined;
  return {
    category: choice?.level === "MICRO" ? categories.find(c => c.id === choice.id)! : null,
    macroId: choice?.level === "MACRO" ? choice.id : null,
    categories,
    choices,
  };
}

async function resolveCorrectionPayer(
  context: AgentContext,
  value: string,
): Promise<string | null> {
  const normalized = normalizeMemberName(value);
  if (/^(yo|mi|para mi)$/.test(normalized)) return context.actorMemberId;
  if (!normalized) return null;
  let members;
  try {
    members = await listHouseholdMembers({ householdId: context.householdId });
  } catch {
    throw new AgentDomainError(
      "PERSISTENCE_ERROR",
      "Household members could not be resolved.",
    );
  }
  const matches = members.filter(
    (member) => normalizeMemberName(member.displayName) === normalized,
  );
  return matches.length === 1 ? matches[0].id : null;
}

function correctionState(proposal: PendingProposal): PendingCorrection | undefined {
  return proposal.operationType === "CREATE_EXPENSE"
    ? proposal.payload.expense.pendingCorrection
    : proposal.payload.income.pendingCorrection;
}

function explicitCorrection(message: string): CorrectionInterpretation | null {
  const normalized = normalizeOperationMessage(message);
  if (/^(?:elimina(?:r)?|quita(?:r)?) (?:la )?descripcion$/.test(normalized)) {
    return { kind: "CORRECTION", field: "description", value: "" };
  }
  const literal = message.match(/^(?:cambiar|cambia|corrige|corregir)\s+(?:la\s+)?descripci[oó]n\s*(?:a\s*:?|:)\s*["“](.*)["”]$/i);
  if (literal) return { kind: "CORRECTION", field: "description", value: literal[1] };
  const description = message.match(/^(?:cambiar|cambia|corrige|corregir)\s+(?:la\s+)?descripci[oó]n\s*(?:a\s*)?:\s*(.+)$/i);
  if (description) return { kind: "CORRECTION", field: "description", value: description[1] };
  return null;
}

async function unresolvedCorrection(context: AgentContext, proposal: PendingProposal): Promise<AgentMessageResult> {
  const pending: PendingCorrection = {
    changes: correctionState(proposal)?.changes ?? [],
    field: correctionState(proposal)?.field ?? "description",
    prompt: "Indica el dato y el nuevo valor que quieres modificar, o cancela la propuesta.",
    awaitingField: true,
  };
  const payload = proposal.operationType === "CREATE_EXPENSE"
    ? { ...proposal.payload, expense: { ...proposal.payload.expense, pendingCorrection: pending } }
    : { ...proposal.payload, income: { ...proposal.payload.income, pendingCorrection: pending } };
  return persistProposalCorrection(context, proposal, payload, pending);
}

function correctionChanges(correction: CorrectionInterpretation): CorrectionChange[] {
  return "changes" in correction ? correction.changes : [{ field: correction.field, value: correction.value }];
}

async function persistProposalCorrection(
  context: AgentContext,
  proposal: PendingProposal,
  payload: PendingProposal["payload"],
  pending?: PendingCorrection,
  options?: Category[],
  successMessage = "✏️ Propuesta actualizada correctamente.",
): Promise<AgentMessageResult> {
  let updated: PendingProposal | null;
  try {
    const webConfirmationSnapshot = await prepareWebPendingProposalSnapshot(
      context,
      payload,
      true,
    );
    updated = await updatePendingProposalConditionally({
      id: proposal.id,
      householdId: context.householdId,
      conversationKey: context.conversationKey,
      actorMemberId: context.actorMemberId,
      source: context.source,
      operationType: proposal.operationType,
      payload,
      webConfirmationSnapshot,
      expectedVersion: context.source === "WEB" ? proposal.version : undefined,
      expectedUpdatedAt: context.source === "WHATSAPP" ? proposal.updatedAt : undefined,
      whatsappLease: context.whatsappExecution
        ? {
            userId: context.whatsappExecution.userId,
            leaseId: context.whatsappExecution.leaseId,
            epoch: context.whatsappExecution.epoch,
            event: context.whatsappExecution.event,
          }
        : undefined,
    });
  } catch (error) {
    if (error instanceof PendingProposalRepositoryError) {
      if (
        context.source === "WEB" &&
        error.kind === "ACCOUNT_NOT_ELIGIBLE"
      ) {
        throw new AgentDomainError(
          "ACCOUNT_NOT_ELIGIBLE",
          "Financial access is unavailable.",
          error,
        );
      }
      if (context.source === "WEB" && error.kind === "VERSION_CONFLICT") {
        return correctionClarification(
          "La propuesta cambió mientras la corregías. Vuelve a revisarla antes de continuar.",
        );
      }
      throw new AgentDomainError(
        "PERSISTENCE_ERROR",
        "The pending proposal could not be updated.",
        error,
      );
    }
    throw error;
  }
  if (!updated) {
    return correctionClarification(
      "La propuesta ya no está disponible para corregir.",
    );
  }
  if (updated.status !== "AWAITING_CONFIRMATION") {
    return correctionClarification(
      "La propuesta ya no está disponible para corregir.",
    );
  }
  if (pending) return clarification([pending.field], pending.prompt, options);
  return {
    type: "PROPOSAL_UPDATED",
    proposalVersion: updated.version,
    message: successMessage,
    proposalId: updated.id,
    operationType: updated.operationType,
    status: updated.status,
    payload: updated.payload,
  };
}

async function applyPendingProposalCorrection(
  context: AgentContext,
  proposal: PendingProposal,
  correction: CorrectionInterpretation,
  now: Date,
): Promise<AgentMessageResult> {
  const changes = new Map<CorrectionChange["field"], CorrectionChange>();
  for (const change of [...(correctionState(proposal)?.changes ?? []), ...correctionChanges(correction)]) {
    const date = change.field === "date" ? normalizeCorrectionDate(change.value, now) : null;
    changes.set(change.field, { ...change, ...(date ? { value: date } : {}) });
  }
  const requested = [...changes.values()];
  const expense = proposal.operationType === "CREATE_EXPENSE" ? { ...proposal.payload.expense } : null;
  const income = proposal.operationType === "CREATE_INCOME" ? { ...proposal.payload.income } : null;
  if (expense) delete expense.pendingCorrection;
  if (income) delete income.pendingCorrection;

  async function incomplete(change: CorrectionChange, prompt: string, macroId?: string, categories?: HierarchicalCategory[], choices?: CategoryChoice[]) {
    const pending: PendingCorrection = { changes: requested, field: change.field, prompt, ...(macroId ? { macroId } : {}), ...(choices ? { categoryChoices: choices } : {}) };
    const payload = proposal.operationType === "CREATE_EXPENSE"
      ? { ...proposal.payload, expense: { ...proposal.payload.expense, pendingCorrection: pending } }
      : { ...proposal.payload, income: { ...proposal.payload.income, pendingCorrection: pending } };
    const result = await persistProposalCorrection(context, proposal, payload, pending);
    if (result.type !== "CLARIFICATION_REQUIRED" || result.message !== prompt || !macroId) return result;
    return categoryClarification(context, prompt, expense ? "EXPENSE" : "INCOME", macroId, categories);
  }

  for (const change of requested) {
    const value = change.value.trim();
    switch (change.field) {
      case "household":
      case "operation":
        return incomplete(change, "El hogar de destino y el tipo de movimiento son fijos. Cancela esta propuesta y crea otra.");
      case "amount": {
        const amount = toAmount(value);
        if (amount === null) return incomplete(change, "El monto indicado no es válido. Indica un monto positivo.");
        if (expense) expense.totalAmount = amount;
        if (income) income.amount = amount;
        break;
      }
      case "description":
        if (income && !value) return incomplete(change, "El ingreso requiere una descripción. Indica la descripción.");
        if (expense) expense.description = value || null;
        if (income) income.description = value;
        break;
      case "date": {
        const date = normalizeCorrectionDate(value, now);
        if (!date) return incomplete(change, "La fecha indicada no es válida. Indica una fecha válida.");
        if (expense) expense.expenseDate = date;
        if (income) income.incomeDate = date;
        break;
      }
      case "category": {
        const selection = await resolveCorrectionCategory(context, value, expense ? "EXPENSE" : "INCOME");
        if (!selection.category) {
          if (selection.choices.length > 1) return incomplete(change, categoryChoicePrompt(selection.choices), undefined, selection.categories, selection.choices);
          return incomplete(change, selection.macroId ? "Selecciona una categoría específica dentro de esa macro." : "No encontré una categoría única para esa corrección. Indica la categoría.", selection.macroId ?? undefined, selection.categories);
        }
        if (expense) expense.categoryId = selection.category.id;
        if (income) income.categoryId = selection.category.id;
        break;
      }
      case "payer": {
        if (!expense) return incomplete(change, "Ese campo no aplica a la corrección de un ingreso. Cancela la propuesta si deseas cambiar el tipo.");
        const payer = await resolveCorrectionPayer(context, value);
        if (!payer || (context.personal && payer !== context.actorMemberId)) return incomplete(change, "Indica un pagador elegible del hogar de destino.");
        expense.paidByMemberId = payer;
        break;
      }
      case "distribution": {
        if (!expense) return incomplete(change, "Los ingresos no admiten distribución. Cancela la propuesta si deseas cambiar el tipo.");
        const split = await parseSplitReply(context, value);
        if (!split || split.error) return incomplete(change, split?.error ?? "Indica los integrantes y porcentajes del reparto. Los montos fijos no están soportados.");
        expense.splits = split.splits;
        break;
      }
      default: return incomplete(change, "Indica qué dato quieres modificar o cancela la propuesta.");
    }
  }
  const payload = proposal.operationType === "CREATE_EXPENSE"
    ? { ...proposal.payload, expense: expense! }
    : { ...proposal.payload, income: income! };
  try {
    const labels: Partial<Record<CorrectionChange["field"], string>> = { amount: "Monto actualizado correctamente.", description: "Descripción actualizada correctamente.", date: "Fecha actualizada correctamente.", category: "Categoría actualizada correctamente.", payer: "Pagador actualizado correctamente.", distribution: "Distribución actualizada correctamente." };
    const label = requested.length === 1 ? labels[requested[0].field] : undefined;
    return await persistProposalCorrection(context, proposal, payload, undefined, undefined, label ? "✏️ " + label : undefined);
  } catch (error) {
    if (error instanceof ExpenseDomainError || error instanceof IncomeDomainError) {
      return incomplete(requested.at(-1)!, "Los cambios no son compatibles con las reglas financieras. Revisa el dato o cancela la propuesta.");
    }
    throw error;
  }
}

async function continueProposalCorrection(context: AgentContext, proposal: PendingProposal, message: string, now: Date): Promise<AgentMessageResult> {
  const pending = correctionState(proposal)!;
  if (isConfirmation(message) || pending.awaitingField) {
    if (pending.macroId) return categoryClarification(context, pending.prompt, proposal.operationType === "CREATE_EXPENSE" ? "EXPENSE" : "INCOME", pending.macroId);
    return clarification([pending.field], pending.prompt);
  }
  if (pending.field === "household" || pending.field === "operation") return clarification([pending.field], pending.prompt);
  if (looksLikeMovementRequest(message)) return clarification([pending.field], "Hay una corrección pendiente. Completa el dato solicitado o cancela la propuesta.");
  let value = message;
  if (pending.categoryChoices?.length) {
    const categories = await getCategoriesTool(context, categoryMovementType(proposal.operationType));
    const choice = selectCategoryChoice(pending.categoryChoices, message, categories);
    if (!choice) return clarification([pending.field], pending.prompt);
    value = choice.level === "MACRO" ? `macro ${choice.name}` : choice.path;
  }
  if (pending.macroId) {
    const movementType = proposal.operationType === "CREATE_EXPENSE" ? "EXPENSE" : "INCOME";
    const categories = await getCategoriesTool(context, movementType);
    const micros = categories.filter((category) => category.macroId === pending.macroId);
    if (normalizeOperationMessage(message) === "ninguna") {
      const next: PendingCorrection = { ...pending, macroId: undefined, prompt: "Selecciona otra categoría principal." };
      const payload = proposal.operationType === "CREATE_EXPENSE"
        ? { ...proposal.payload, expense: { ...proposal.payload.expense, pendingCorrection: next } }
        : { ...proposal.payload, income: { ...proposal.payload.income, pendingCorrection: next } };
      const saved = await persistProposalCorrection(context, proposal, payload, next);
      if (saved.type !== "CLARIFICATION_REQUIRED" || saved.message !== next.prompt) return saved;
      return categoryClarification(context, next.prompt, movementType);
    }
    const normalized = normalizeCategoryName(message);
    const matches = /^\d+$/.test(message.trim())
      ? [micros[Number(message.trim()) - 1]].filter(Boolean)
      : micros.filter((category) => normalizeCategoryName(category.path) === normalized || normalizeCategoryName(category.name) === normalized);
    if (matches.length !== 1) return categoryClarification(context, pending.prompt, movementType, pending.macroId, categories);
    value = matches[0].path;
  }
  return applyPendingProposalCorrection(context, proposal, { kind: "CORRECTION", field: pending.field, value }, now);
}
interface ProposalInputResult {
  input: ExpenseProposalInput;
  missingFields: string[];
  clarificationMessage?: string;
}

function splitPercentageBasisPoints(value: string): bigint | null {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value.trim())) return null;
  const [whole, decimals = ""] = value.trim().split(".");
  const basisPoints = BigInt(whole) * BigInt(100) + BigInt(decimals.padEnd(2, "0"));
  return basisPoints <= BigInt(10000) ? basisPoints : null;
}

async function resolveExpenseSplits(
  context: AgentContext,
  instructions: ExpenseSplitInstruction[] | null,
  splitRequested = false,
  totalAmount?: number,
): Promise<{ splits: ExpenseProposalInput["splits"]; error?: string }> {
  let members;
  try {
    members = await listHouseholdMembers({ householdId: context.householdId });
  } catch {
    throw new AgentDomainError("PERSISTENCE_ERROR", "Household members could not be resolved.");
  }
  if (!members.some((member) => member.id === context.actorMemberId)) return { splits: [], error: "Tu membresía ya no está activa." };
  if (!instructions) {
    if (!splitRequested && members.length === 1) return { splits: [{ householdMemberId: context.actorMemberId, percentage: 100 }] };
    return { splits: [], error: context.personal ? "Mis finanzas admite únicamente una cuota propia del 100%." : splitPrompt(context, members.map((member) => member.displayName), totalAmount) };
  }
  const resolved: Array<{ householdMemberId: string; basisPoints: bigint }> = [];
  for (const instruction of instructions) {
    const memberId = instruction.participant === "SELF"
      ? context.actorMemberId
      : (() => {
          const normalized = normalizeMemberName(instruction.name ?? "");
          const matches = members.filter((member) => normalizeMemberName(member.displayName) === normalized);
          return matches.length === 1 ? matches[0].id : null;
        })();
    if (!memberId) return { splits: [], error: "No pude resolver de forma única uno de los integrantes del reparto." };
    if (resolved.some((item) => item.householdMemberId === memberId)) {
      return { splits: [], error: "Cada integrante debe aparecer una sola vez en el reparto." };
    }
    const basisPoints = instruction.equalShare ? null : splitPercentageBasisPoints(instruction.percentage ?? "");
    if (instruction.equalShare !== (basisPoints === null)) {
      return { splits: [], error: "El reparto indicado no contiene porcentajes válidos." };
    }
    resolved.push({ householdMemberId: memberId, basisPoints: basisPoints ?? BigInt(0) });
  }
  if (resolved.length === 0) return { splits: [], error: "Indica al menos un integrante para el reparto." };
  if (instructions.some((item) => item.equalShare)) {
    if (!instructions.every((item) => item.equalShare)) return { splits: [], error: "Usa porcentajes explícitos o reparto igualitario, no ambos." };
    const base = BigInt(10000) / BigInt(resolved.length);
    let residual = BigInt(10000) - base * BigInt(resolved.length);
    for (const item of resolved) { item.basisPoints = base; if (residual > BigInt(0)) { item.basisPoints += BigInt(1); residual -= BigInt(1); } }
  }
  if (resolved.reduce((sum, item) => sum + item.basisPoints, BigInt(0)) !== BigInt(10000)) {
    return { splits: [], error: "El reparto debe sumar exactamente 100.00%." };
  }
  if (context.personal && (resolved.length !== 1 || resolved[0].householdMemberId !== context.actorMemberId || resolved[0].basisPoints !== BigInt(10000))) return { splits: [], error: "Mis finanzas admite únicamente una cuota propia del 100%." };
  return { splits: resolved.map((item) => ({ householdMemberId: item.householdMemberId, percentage: Number(item.basisPoints) / 100 })) };
}

function heading(context: AgentContext, value: string): string {
  const marker = context.source === "WHATSAPP" ? "*" : "**";
  return `${marker}${value}${marker}`;
}

function splitPrompt(context: AgentContext, names: string[], totalAmount?: number): string {
  const examples = names.length === 2 && normalizeMemberName(names[0]) !== normalizeMemberName(names[1])
    ? ["50/50", `${names[0]} 70%, ${names[1]} 30%`, ...names.map((name) => `100% ${name}`)]
    : ["Indica el nombre de cada participante y su porcentaje."];
  return [
    heading(context, "👥 ¿Cómo quieres distribuir el gasto?"),
    ...(totalAmount === undefined ? [] : [`💰 Monto: ${formatCopMoney(totalAmount)}`]),
    `${heading(context, "Integrantes del hogar:")}\n${names.map((name) => `• ${name}`).join("\n")}`,
    `${heading(context, "Puedes responder:")}\n${examples.map((example) => `• ${example}`).join("\n")}`,
    "También puedes indicar otros porcentajes.",
  ].join("\n\n");
}

async function splitReplyClarification(context: AgentContext, message: string, totalAmount?: number): Promise<AgentMessageResult> {
  if (context.personal || message.startsWith(heading(context, "👥 ¿Cómo quieres distribuir el gasto?"))) return clarification(["splits"], message);
  const members = await listHouseholdMembers({ householdId: context.householdId });
  if (!members.some((member) => member.id === context.actorMemberId)) return clarification(["splits"], "Tu membresía ya no está activa.");
  return clarification(["splits"], `${message}\n\n${splitPrompt(context, members.map((member) => member.displayName), totalAmount)}`);
}

function looksLikeSplitReply(message: string): boolean {
  return /%/.test(message) || /\bmitad(?:es)?\b/i.test(message) || /\b(?:en|a|por)\s+partes\s+iguales\b/i.test(message);
}

type ParsedSplitReply = {
  recognized: boolean;
  instructions: ExpenseSplitInstruction[];
  error?: string;
};

function parseDeterministicSplitReply(message: string): ParsedSplitReply {
  const normalized = message.trim();
  if (!looksLikeSplitReply(normalized)) {
    return { recognized: false, instructions: [] };
  }
  if (/\b(?:en|a|por)\s+partes\s+iguales\b/i.test(normalized)) {
    return { recognized: true, instructions: [], error: "Indica quiénes participan en el reparto igualitario." };
  }
  if (/\bmitad(?:es)?\b/i.test(normalized) && !/%/.test(normalized)) {
    return { recognized: false, instructions: [] };
  }

  const clauses = normalized
    .split(/\s*,\s*|\s+(?:y|e)\s+/i)
    .map((clause) => clause.trim())
    .filter(Boolean);
  if (clauses.length === 0) {
    return { recognized: true, instructions: [], error: "Indica cómo repartir el gasto." };
  }

  const instructions: ExpenseSplitInstruction[] = [];
  for (const clause of clauses) {
    if ((clause.match(/%/g) ?? []).length > 1) {
      return { recognized: true, instructions: [], error: "Los porcentajes no están completos. Indica quién corresponde a cada porcentaje." };
    }
    const percentageFirst = clause.match(/^(\d+(?:\.\d{1,2})?)\s*%\s*(.+)$/);
    const participantFirst = clause.match(/^(.+?)\s+(\d+(?:\.\d{1,2})?)\s*%$/);
    const match = percentageFirst ?? participantFirst;
    if (!match) {
      return { recognized: true, instructions: [], error: "Indica cómo repartir el gasto." };
    }

    const percentage = percentageFirst ? match[1] : match[2];
    const participant = (percentageFirst ? match[2] : match[1]).trim().replace(/^(?:para|de)\s+/i, "");
    if (!participant || splitPercentageBasisPoints(percentage) === null) {
      return { recognized: true, instructions: [], error: "El reparto indicado no contiene porcentajes válidos." };
    }
    if (/^(?:yo|mi|mio|mia|propio)$/.test(normalizeOperationMessage(participant))) {
      instructions.push({ participant: "SELF", name: null, percentage, equalShare: false });
    } else {
      instructions.push({ participant: "NAME", name: participant, percentage, equalShare: false });
    }
  }
  return { recognized: true, instructions };
}

function normalizeStructuredAmount(value: string): string | null {
  return normalizeAgentAmount(value)?.decimal ?? null;
}

function parseInitialStructuredExpense(message: string): {
  totalAmount: string;
  splitInstructions: ExpenseSplitInstruction[];
} | null {
  // Preserve date, payer and category evidence in messages with additional details.
  if (hasExplicitDateReference(message) || /\b(?:categoria|pagado por|pago|en|concepto)\b/.test(normalizeOperationMessage(message))) return null;
  const hasExpenseSignal = /(?:^|\s)(?:gast(?:e|é)|pagu(?:e|é)|compr(?:e|é))(?:\s|$)/i.test(message);
  const hasParticipantSplit = /\brepart(?:irlo|ir)\s+(?:el\s+gasto\s+)?entre\s+/i.test(message);
  const hasGenericSplit = /\b(?:repart(?:irlo|ir)|divid(?:irlo|ir))\b/i.test(message);
  if (!hasExpenseSignal || (!/%/.test(message) && !hasGenericSplit)) return null;
  const splitStart = message.search(/\d+\s*%|\b(?:yo|self)\s+\d+\s*%/i);
  const prefix = splitStart >= 0 ? message.slice(0, splitStart) : message;
  const amountMatch = prefix.match(/\$?\s*\d[\d.,]*(?:\s+(?:mil|mill[oó]n(?:es)?)(?:\s+y\s+medio)?)?/i);
  if (!amountMatch) return null;
  const totalAmount = normalizeStructuredAmount(amountMatch[0]);
  if (!totalAmount) return null;
  if (splitStart >= 0) return null;
  const participantsMatch = message.match(/\brepart(?:irlo|ir)\s+(?:el\s+gasto\s+)?entre\s+(.+)$/i);
  if (!participantsMatch) {
    if (!hasGenericSplit) return null;
    return { totalAmount, splitInstructions: [] };
  }
  const participants = participantsMatch[1]
    .split(/\s+(?:y|e)\s+/i)
    .map((name) => name.trim())
    .filter(Boolean);
  if (participants.length < 2 || participants.some((name) => /%/.test(name))) return null;
  return {
    totalAmount,
    splitInstructions: participants.map((name) => ({
      participant: /^yo$/i.test(name) ? "SELF" : "NAME",
      name: /^yo$/i.test(name) ? null : name,
      percentage: null,
      equalShare: false,
    })),
  };
}

function parsePositionalSplitReply(
  message: string,
  participants: ExpenseSplitInstruction[] | null,
): ExpenseSplitInstruction[] | null {
  if (!participants?.length) return null;
  const percentages = message.trim().split(/\s*,\s*|\s+(?:y|e)\s+/i).map((part) => part.trim());
  if (percentages.some((part) => !/^\d+(?:\.\d{1,2})?\s*%$/.test(part))) return null;
  if (percentages.length !== participants.length) return [];
  return participants.map((participant, index) => ({
    ...participant,
    percentage: percentages[index].replace(/\s*%$/, "").trim(),
    equalShare: false,
  }));
}

async function parseSplitReply(
  context: AgentContext,
  message: string,
  pendingInstructions: ExpenseSplitInstruction[] | null = null,
): Promise<{ splits: ExpenseProposalInput["splits"]; splitInstructions: ExpenseSplitInstruction[]; error?: string } | null> {
  const ratio = message.match(/(?:^|[^\d/])(\d{1,3})\s*\/\s*(\d{1,3})(?![\d/])/);
  const normalized = normalizeOperationMessage(message);
  const equal = /\b(?:mitad y mitad|a medias)\b/.test(normalized);
  const own = /\b(?:todo para mi|100\s*%\s*(?:para mi|propio))\b/.test(normalized);
  const other = /\btodo para el otro integrante\b/.test(normalized);
  if (ratio || equal || own || other) {
    const members = await listHouseholdMembers({ householdId: context.householdId });
    const others = members.filter((member) => member.id !== context.actorMemberId);
    const first = ratio ? Number(ratio[1]) : 50;
    const second = ratio ? Number(ratio[2]) : 50;
    if (!own && (others.length !== 1 || (!other && (first !== second || first + second !== 100)))) {
      return {
        splits: [], splitInstructions: [],
        error: context.personal ? "Mis finanzas admite únicamente una cuota propia del 100%." : "Indica a qué integrante corresponde cada porcentaje.",
      };
    }
    const self: ExpenseSplitInstruction = { participant: "SELF", name: null, percentage: own ? "100" : String(first), equalShare: false };
    const instructions: ExpenseSplitInstruction[] = own ? [self] : [];
    if (!own) {
      if (!other) instructions.push(self);
      instructions.push({ participant: "NAME", name: others[0].displayName, percentage: other ? "100" : String(second), equalShare: false });
    }
    const resolved = await resolveExpenseSplits(context, instructions, true);
    return { splits: resolved.splits, splitInstructions: instructions, error: resolved.error };
  }
  const positional = parsePositionalSplitReply(message, pendingInstructions);
  if (positional) {
    if (positional.length === 0) return { splits: [], splitInstructions: [], error: "Indica un porcentaje para cada integrante del reparto." };
    const resolved = await resolveExpenseSplits(context, positional, true);
    if (resolved.error) return { splits: [], splitInstructions: positional, error: resolved.error };
    return { splits: resolved.splits, splitInstructions: positional };
  }
  if (/\b(?:en|a|por)\s+partes\s+iguales\b/i.test(message)) {
    if (!pendingInstructions?.length) {
      return { splits: [], splitInstructions: [], error: "Indica quiénes participan en el reparto igualitario." };
    }
    const equalInstructions = pendingInstructions.map((instruction) => ({
      ...instruction,
      percentage: null,
      equalShare: true,
    }));
    const resolved = await resolveExpenseSplits(context, equalInstructions, true);
    if (resolved.error) return { splits: [], splitInstructions: equalInstructions, error: resolved.error };
    return { splits: resolved.splits, splitInstructions: equalInstructions };
  }
  const parsed = parseDeterministicSplitReply(message);
  if (!parsed.recognized) return null;
  if (parsed.error) return { splits: [], splitInstructions: parsed.instructions, error: parsed.error };
  const resolved = await resolveExpenseSplits(context, parsed.instructions, true);
  if (resolved.error) return { splits: [], splitInstructions: parsed.instructions, error: resolved.error };
  return { splits: resolved.splits, splitInstructions: parsed.instructions };
}

async function toProposalInput(
  context: AgentContext,
  interpretation: Extract<ExpenseInterpretation, { kind: "CREATE_EXPENSE" }>,
  options: { defaultExpenseDate?: boolean } = {},
): Promise<ProposalInputResult> {
  const totalAmount = toAmount(interpretation.totalAmount);
  const rawExpenseDate = interpretation.expenseDate?.trim() ?? "";
  const normalizedExpenseDate = normalizeDraftDate(rawExpenseDate);
  const expenseDate =
    rawExpenseDate.length > 0
      ? normalizedExpenseDate
      : options.defaultExpenseDate === true
        ? financialToday()
        : null;
  const missingFields: string[] = [];
  if (totalAmount === null) missingFields.push("totalAmount");
  if (!expenseDate) missingFields.push("expenseDate");
  if (missingFields.length > 0) {
    return { input: {} as ExpenseProposalInput, missingFields };
  }

  let paidByMemberId = context.actorMemberId;
  let clarificationMessage: string | undefined;
  const paidByMemberName = interpretation.paidByMemberName?.trim() ?? "";
  if (paidByMemberName) {
    let members;
    try {
      members = await listHouseholdMembers({
        householdId: context.householdId,
      });
    } catch {
      throw new AgentDomainError(
        "PERSISTENCE_ERROR",
        "Household members could not be resolved.",
      );
    }
    const normalizedName = normalizeMemberName(paidByMemberName);
    const matches = members.filter(
      (member) => normalizeMemberName(member.displayName) === normalizedName,
    );
    if (matches.length === 1) {
      paidByMemberId = matches[0].id;
    } else if (matches.length > 1) {
      missingFields.push("paidByMemberName");
      clarificationMessage =
        "Encontré varios integrantes con ese nombre. ¿Cuál de ellos pagó?";
    } else {
      missingFields.push("paidByMemberName");
      clarificationMessage =
        "No encontré ese integrante en el household. ¿Quién pagó?";
    }
  } else if (interpretation.paidBySelf === false) {
    missingFields.push("paidByMemberName");
    clarificationMessage = "¿Qué integrante del household pagó el gasto?";
  }

  if (missingFields.length > 0) {
    return {
      input: {} as ExpenseProposalInput,
      missingFields,
      clarificationMessage,
    };
  }

  const splitResult = await resolveExpenseSplits(
    context,
    interpretation.splitInstructions,
    interpretation.splitRequested,
    totalAmount as number,
  );
  if (splitResult.error) {
    const pendingSplitInstructions = interpretation.splitInstructions?.some(
      (instruction) => !instruction.equalShare && instruction.percentage === null,
    )
      ? interpretation.splitInstructions
      : null;
    return {
      input: {
        paidByMemberId,
        totalAmount: totalAmount as number,
        expenseDate: expenseDate as string,
        merchant: interpretation.merchant,
        description: interpretation.description,
        items: [],
        splits: [],
        splitRequested: interpretation.splitRequested,
        ...(pendingSplitInstructions ? { splitInstructions: pendingSplitInstructions } : {}),
      } as ExpenseProposalInput,
      missingFields: ["splits"],
      clarificationMessage: splitResult.error,
    };
  }
  return {
    input: {
      paidByMemberId,
      totalAmount: totalAmount as number,
      expenseDate: expenseDate as string,
      merchant: interpretation.merchant,
      description: interpretation.description,
      items: [],
      splits: splitResult.splits,
    },
    missingFields,
  };
}

function createdExpenseResult(
  result: PendingProposalCreationResult,
  input: ExpenseProposalInput,
  category: HierarchicalCategory | null,
): AgentProposalMessageResult {
  return {
    type: "PROPOSAL_CREATED",
    proposalId: result.proposalId,
    proposalVersion: result.version,
    status: result.status,
    operationType: "CREATE_EXPENSE",
    payload: {
      expense: {
        totalAmount: input.totalAmount,
        expenseDate: input.expenseDate,
        description: input.description ?? null,
        categoryId: input.categoryId ?? null,
        categoryPath: category?.path ?? null,
        merchant: input.merchant ?? null,
        paidByMemberId: input.paidByMemberId,
        splits: input.splits,
      },
    },
  };
}

function createdIncomeResult(
  result: PendingProposalCreationResult,
  input: IncomeCreateInput,
  category: HierarchicalCategory | null,
): AgentProposalMessageResult {
  return {
    type: "PROPOSAL_CREATED",
    proposalId: result.proposalId,
    proposalVersion: result.version,
    status: result.status,
    operationType: "CREATE_INCOME",
    payload: {
      income: {
        amount: input.amount,
        incomeDate: input.incomeDate,
        description: input.description ?? null,
        categoryId: input.categoryId ?? null,
        categoryPath: category?.path ?? null,
        memberId: input.memberId,
      },
    },
  };
}

function toIncomeInput(
  context: AgentContext,
  payload: AgentOperationDraftPayload,
): {
  input: {
    memberId: string;
    amount: number;
    incomeDate: string;
    description: string;
    categoryId: null;
  };
  missingFields: string[];
} {
  const amount = toAmount(payload.amount);
  const incomeDate =
    payload.dateProvided === true
      ? normalizeDraftDate(payload.date)
      : normalizeDraftDate(payload.date) ?? financialToday();
  const description = payload.description?.trim() ?? "";
  const missingFields: string[] = [];
  if (amount === null) missingFields.push("amount");
  if (!incomeDate) missingFields.push("incomeDate");
  if (!description) missingFields.push("description");
  return {
    input: {
      memberId: context.actorMemberId,
      amount: amount as number,
      incomeDate: incomeDate as string,
      description,
      categoryId: null,
    },
    missingFields,
  };
}

async function getDraftMissingFields(
  context: AgentContext,
  draft: Extract<AgentDraft, { status: "AWAITING_DETAILS" }>,
): Promise<string[]> {
  const payload = draft.payload as AgentOperationDraftPayload;
  if (draft.operationType === "CREATE_INCOME") {
    return toIncomeInput(context, payload).missingFields;
  }
  return (
    await toProposalInput(context, {
      kind: "CREATE_EXPENSE",
      merchant: payload.merchant,
      description: payload.description,
      totalAmount: payload.amount,
      expenseDate: payload.date,
      paidBySelf: payload.paidBySelf,
      paidByMemberName: payload.paidByMemberName,
      categoryName: payload.categoryName,
      splitRequested: payload.splitRequested ?? false,
      splitInstructions: payload.splitInstructions ?? null,
    }, { defaultExpenseDate: false })
  ).missingFields;
}

async function updateDraftOrThrow(
  context: AgentContext,
  draft: AgentDraft,
  operationType: AgentDraft["operationType"],
  status: AgentDraft["status"],
  payload: AgentDraft["payload"],
): Promise<AgentDraft> {
  try {
    return await updateAgentDraft(
      context,
      draft,
      operationType,
      status,
      payload,
    );
  } catch (error) {
    if (isCategoryDraftRepositoryError(error)) {
      throw new AgentDomainError(
        "PERSISTENCE_ERROR",
        "The conversation draft could not be updated.",
        error,
      );
    }
    throw error;
  }
}

async function deleteDraftOrThrow(
  context: AgentContext,
  draft: AgentDraft,
): Promise<void> {
  try {
    const result = await deleteAgentDraft(
      context,
      draft.id,
      draft.updatedAt,
    );
    if (result !== "DELETED") {
      throw new AgentDomainError(
        "PERSISTENCE_ERROR",
        result === "VERSION_CONFLICT"
          ? "The conversation draft changed before cleanup."
          : "The conversation draft was not found during cleanup.",
      );
    }
  } catch (error) {
    if (error instanceof AgentDomainError) throw error;
    if (isCategoryDraftRepositoryError(error)) {
      throw new AgentDomainError(
        "PERSISTENCE_ERROR",
        "The conversation draft could not be completed.",
        error,
      );
    }
    throw error;
  }
}

async function deleteDraftIfCurrent(
  context: AgentContext,
  draft: AgentDraft,
): Promise<"DELETED" | "VERSION_CONFLICT" | "NOT_FOUND"> {
  try {
    return await deleteAgentDraft(context, draft.id, draft.updatedAt);
  } catch (error) {
    if (isCategoryDraftRepositoryError(error)) {
      throw new AgentDomainError(
        "PERSISTENCE_ERROR",
        "The conversation draft could not be completed.",
        error,
      );
    }
    throw error;
  }
}

async function compensatePendingProposalAfterDraftFailure(
  context: AgentContext,
  operationType: "CREATE_EXPENSE" | "CREATE_INCOME",
  proposalId: string,
  createdAt: string,
  version: string,
): Promise<void> {
  try {
    if (operationType === "CREATE_EXPENSE") {
      await consumePendingProposal(
        proposalId,
        context.householdId,
        context.conversationKey,
        context.source,
        context.whatsappExecution?.event,
        createdAt,
        version,
      );
      return;
    }
    await consumePendingIncomeProposal(
      proposalId,
      context.householdId,
      context.conversationKey,
      context.source,
      context.whatsappExecution?.event,
      createdAt,
      version,
    );
  } catch (error) {
    if (error instanceof PendingProposalRepositoryError) {
      throw new AgentDomainError(
        "PERSISTENCE_ERROR",
        "The pending proposal could not be rolled back after draft cleanup failed.",
        error,
      );
    }
    throw error;
  }
}

function terminalProposalSupersedesDraft(
  proposal: PendingProposal,
  draft: AgentDraft,
): boolean {
  return proposal.payload.draftId === draft.id;
}

function proposalOwnsDraft(
  proposal: PendingProposal | null,
  draft: AgentDraft | null,
): boolean {
  return Boolean(proposal && draft && proposal.payload.draftId === draft.id);
}

async function reconcileDraftWithProposal(
  context: AgentContext,
  draft: AgentDraft,
  proposal: PendingProposal,
): Promise<boolean> {
  if (!proposalOwnsDraft(proposal, draft)) return false;
  try {
    return (await deleteDraftIfCurrent(context, draft)) === "DELETED";
  } catch (error) {
    if (error instanceof AgentDomainError) throw error;
    throw new AgentDomainError(
      "PERSISTENCE_ERROR",
      "The conversation state could not be reconciled.",
    );
  }
}

async function restoreCategoryDraftAfterFailure(
  context: AgentContext,
  draft: AgentCategoryDraft,
  updatedDraft: AgentCategoryDraft | null,
): Promise<void> {
  if (!updatedDraft) return;
  try {
    await updateCategoryDraft(
      context,
      draft.id,
      draft.payload,
      updatedDraft.updatedAt,
    );
  } catch (error) {
    if (isCategoryDraftRepositoryError(error)) {
      throw new AgentDomainError(
        "PERSISTENCE_ERROR",
        "The category draft could not be restored after proposal failure.",
        error,
      );
    }
    throw error;
  }
}

async function completeOperationDraft(
  context: AgentContext,
  draft: AgentDraft,
  operation: "CREATE_EXPENSE" | "CREATE_INCOME",
  options: {
    defaultExpenseDate?: boolean;
    categoryEvidenceMessage?: string;
    showSplitSummary?: boolean;
  } = {},
): Promise<AgentMessageResult> {
  const operationPayload = draft.payload as AgentOperationDraftPayload;
  if (operation === "CREATE_EXPENSE") {
    const proposal = await toProposalInput(context, {
      kind: "CREATE_EXPENSE",
      merchant: operationPayload.merchant,
      description: operationPayload.description,
      totalAmount: operationPayload.amount,
      expenseDate: operationPayload.date,
      paidBySelf: operationPayload.paidBySelf,
      paidByMemberName: operationPayload.paidByMemberName,
      categoryName: operationPayload.categoryName,
      splitRequested: operationPayload.splitRequested ?? false,
      splitInstructions: operationPayload.splitInstructions ?? null,
    }, {
      defaultExpenseDate: options.defaultExpenseDate === true && operationPayload.dateProvided !== true,
    });
    const missingNonSplitFields = proposal.missingFields.filter(
      (field) => field !== "splits",
    );
    if (missingNonSplitFields.length > 0) {
      await updateDraftOrThrow(
        context,
        draft,
        operation,
        "AWAITING_DETAILS",
        operationPayload,
      );
      return operationDetailsClarification(
        operation,
        missingNonSplitFields,
      );
    }
    if (proposal.missingFields.includes("splits")) {
      await updateDraftOrThrow(context, draft, operation, "AWAITING_DETAILS", { ...operationPayload, splitRequested: true });
      return splitReplyClarification(context, proposal.clarificationMessage ?? "Indica cómo repartir el gasto.", proposal.input.totalAmount);
    }
    const categoryName = operationPayload.categoryName?.trim() ?? "";
    const categories = await getCategoriesTool(context, "EXPENSE");
    const categoryEvidenceMessage = options.categoryEvidenceMessage ?? "";
    const categoryDecision = decideCategory(
      categoryEvidenceMessage,
      categoryName || null,
      categories,
    );
    const category = categoryDecision.kind === "DIRECT" ? categoryDecision.category : null;
    if (!category) {
      const selectedMacroId = categoryDecision.kind === "MACRO"
        ? categoryDecision.macroId : null;
      const requestedCategoryName = categoryCreationName(
        operationPayload.categoryName,
      );
      const selectedMacro = selectedMacroId
        ? categories.find((item) => item.macroId === selectedMacroId)
        : null;
      const pendingCategoryCreation =
        categoryDecision.kind !== "SUGGEST" && categoryDecision.kind !== "AMBIGUOUS" && requestedCategoryName &&
        containsCategoryName(categoryEvidenceMessage, requestedCategoryName) &&
        normalizeCategoryName(requestedCategoryName) !==
          normalizeCategoryName(selectedMacro?.macroName ?? "")
          ? {
              name: requestedCategoryName,
              movementType: "EXPENSE" as const,
              parentMacroId: selectedMacroId,
            }
          : null;
      await updateDraftOrThrow(
        context,
        draft,
        operation,
        "AWAITING_CATEGORY",
        {
          selectedMacroId,
          suggestedCategoryId: categoryDecision.kind === "SUGGEST" ? categoryDecision.category.id : null,
          categoryChoices: categoryDecision.kind === "AMBIGUOUS" ? categoryDecision.choices : undefined,
          pendingCategoryCreation,
          expense: {
            ...toCategoryExpensePayload(proposal.input),
            splitRequested: operationPayload.splitRequested ?? false,
            splitInstructions: operationPayload.splitInstructions ?? null,
          },
        },
      );
      if (categoryDecision.kind === "AMBIGUOUS") return clarification(["categoryId"], categoryChoicePrompt(categoryDecision.choices));
      if (pendingCategoryCreation && selectedMacro) {
        return categoryCreationClarification(
          selectedMacro.macroName,
          pendingCategoryCreation.name,
        );
      }
      if (categoryDecision.kind === "SUGGEST") {
        return suggestedCategoryClarification(categoryDecision.category);
      }
      const macroMessage = selectedMacro
        ? `Reconocí la categoría principal ${selectedMacro.macroName}. Elige la microcategoría:`
        : operationPayload.categoryName
          ? "No tengo esa categoría disponible. Elige una de estas opciones:"
          : "Claro. ¿En qué categoría lo quieres registrar?";
      let message = macroMessage;
      if (options.showSplitSummary) {
        const members = await listHouseholdMembers({ householdId: context.householdId });
        if (!members.some((member) => member.id === context.actorMemberId)) {
          return clarification(["categoryId"], "Tu membresía ya no está activa.");
        }
        const lines = proposalDistributionLines(
          proposal.input.totalAmount,
          proposal.input.splits,
          (id) => members.find((member) => member.id === id)?.displayName,
        );
        message = [heading(context, "Distribución seleccionada:"), ...lines.slice(1).map((line) => line.replace(/^- /, "• ").replace(" · ", " — ")), "", `📂 ${macroMessage}`].join("\n");
      }
      return categoryClarification(
        context,
        message,
        "EXPENSE",
        selectedMacroId,
      );
    }
    const result = await createExpenseTool(context, {
      ...proposal.input,
      categoryId: category?.id ?? null,
    }, draft.id);
    try {
      await deleteDraftOrThrow(context, draft);
    } catch (error) {
      await compensatePendingProposalAfterDraftFailure(
        context,
        operation,
        result.proposalId,
        result.createdAt,
        result.version,
      );
      throw error;
    }
    return createdExpenseResult(
      result,
      { ...proposal.input, categoryId: category?.id ?? null },
      category,
    );
  }

  const income = toIncomeInput(context, operationPayload);
  logIncomeNormalization(
    context,
    operationPayload.amount,
    income.input.amount,
    operationPayload.date,
    income.input.incomeDate,
  );
  if (income.missingFields.length > 0) {
    await updateDraftOrThrow(
      context,
      draft,
      operation,
      "AWAITING_DETAILS",
      operationPayload,
    );
    logIncomeDiagnostic(context, "missing_fields", {
      missingFields: income.missingFields,
      draftStatus: "AWAITING_DETAILS",
    });
    logIncomeDraft(context, "AWAITING_DETAILS", operationPayload);
    return operationDetailsClarification(operation, income.missingFields);
  }
  const categoryName = operationPayload.categoryName?.trim() ?? "";
  const categories = await getCategoriesTool(context, "INCOME");
  const categoryEvidenceMessage = options.categoryEvidenceMessage ?? "";
  const categoryDecision = decideCategory(
    categoryEvidenceMessage,
    categoryName || null,
    categories,
  );
  const category = categoryDecision.kind === "DIRECT" ? categoryDecision.category : null;
  if (!category) {
    const selectedMacroId = categoryDecision.kind === "MACRO"
      ? categoryDecision.macroId : null;
    const requestedCategoryName = categoryCreationName(
      operationPayload.categoryName,
    );
    const selectedMacro = selectedMacroId
      ? categories.find((item) => item.macroId === selectedMacroId)
      : null;
    const pendingCategoryCreation =
      categoryDecision.kind !== "SUGGEST" && categoryDecision.kind !== "AMBIGUOUS" && requestedCategoryName &&
      containsCategoryName(categoryEvidenceMessage, requestedCategoryName) &&
      normalizeCategoryName(requestedCategoryName) !==
        normalizeCategoryName(selectedMacro?.macroName ?? "")
        ? {
            name: requestedCategoryName,
            movementType: "INCOME" as const,
            parentMacroId: selectedMacroId,
          }
        : null;
    await updateDraftOrThrow(
      context,
      draft,
      operation,
      "AWAITING_CATEGORY",
      {
        selectedMacroId,
        suggestedCategoryId: categoryDecision.kind === "SUGGEST" ? categoryDecision.category.id : null,
          categoryChoices: categoryDecision.kind === "AMBIGUOUS" ? categoryDecision.choices : undefined,
        pendingCategoryCreation,
        income: toCategoryIncomePayload(income.input),
      },
    );
    logIncomeDiagnostic(context, "missing_fields", {
      missingFields: ["categoryId"],
      draftStatus: "AWAITING_CATEGORY",
    });
    logIncomeDraft(context, "AWAITING_CATEGORY", {
      incomeDate: income.input.incomeDate,
      amount: income.input.amount,
      description: income.input.description,
      categoryId: income.input.categoryId,
    });
    if (categoryDecision.kind === "AMBIGUOUS") return clarification(["categoryId"], categoryChoicePrompt(categoryDecision.choices));
    if (pendingCategoryCreation && selectedMacro) {
      return categoryCreationClarification(
        selectedMacro.macroName,
        pendingCategoryCreation.name,
      );
    }
    if (categoryDecision.kind === "SUGGEST") {
      return suggestedCategoryClarification(categoryDecision.category);
    }
    return categoryClarification(
      context,
      selectedMacroId
        ? `Reconocí la categoría principal ${selectedMacro?.macroName}. Elige la microcategoría:`
        : operationPayload.categoryName
        ? "No tengo esa categoría disponible. Elige una de estas opciones:"
        : "¿En qué categoría quieres registrar el ingreso?",
      "INCOME",
      selectedMacroId,
    );
  }
  const result = await createIncomeTool(context, {
    ...income.input,
    categoryId: category?.id ?? null,
  }, draft.id);
  try {
    await deleteDraftOrThrow(context, draft);
  } catch (error) {
    await compensatePendingProposalAfterDraftFailure(
      context,
      operation,
      result.proposalId,
      result.createdAt,
      result.version,
    );
    throw error;
  }
  return createdIncomeResult(result, {
    ...income.input,
    categoryId: category?.id ?? null,
  }, category);
}

export async function processAgentMessage(
  context: AgentContext,
  input: AgentMessageInput,
  interpreter: Interpreter = interpretExpenseMessage,
  now: Date = new Date(),
): Promise<AgentMessageResult> {
  await assertAgentExecutionCurrent(context);
  const query = await budgetQuery(context,input.message,now);
  if (query) {
    await assertAgentExecutionCurrent(context);
    return query;
  }
  const result = await processConversation(context,input,interpreter,now);
  if ((result.type === "PROPOSAL_CREATED" || result.type === "PROPOSAL_UPDATED") && result.operationType==="CREATE_EXPENSE") {
    try {
      const stored = await getExpenseProposal(context,result.proposalId);
      if (stored.status==="AWAITING_CONFIRMATION" && !stored.payload.expense.pendingCorrection && stored.version===result.proposalVersion && stored.householdId===context.householdId) {
        const {notice,card}=await expenseImpact(context,stored.payload.expense);
        if(notice) result.budgetNotice=notice;
        if(card) result.budgetCard=card;
      }
    } catch {
      result.budgetNotice="No pude consultar el impacto presupuestal. Puedes continuar con la confirmación.";
    }
    await assertAgentExecutionCurrent(context);
  }
  return result;
}

async function processConversation(
  context: AgentContext,
  input: AgentMessageInput,
  interpreter: Interpreter,
  now: Date,
): Promise<AgentMessageResult> {
  const message = input.message.trim();
  const catalog = parseCatalogRequest(message);
  if (catalog) return catalogResult(catalog, async type => { await assertAgentExecutionCurrent(context); return getCategoryCatalogTool(context, type); }, context.source === "WEB");
  let activeDraft: AgentDraft | null;
  try {
    activeDraft = await getActiveAgentDraft(context);
  } catch (error) {
    if (isCategoryDraftRepositoryError(error)) {
      throw new AgentDomainError(
        "PERSISTENCE_ERROR",
        "The conversation draft could not be loaded.",
        error,
      );
    }
    throw error;
  }

  let pendingProposal: PendingProposal | null = null;
  let pendingProposalLoaded = false;
  const getPendingProposalForMessage = async (): Promise<PendingProposal | null> => {
    if (pendingProposalLoaded) return pendingProposal;
    try {
      pendingProposal = await findPendingProposalForConversation(
        context.householdId,
        context.conversationKey,
        context.actorMemberId,
        context.source,
      );
      pendingProposalLoaded = true;
      return pendingProposal;
    } catch (error) {
      if (error instanceof PendingProposalRepositoryError) {
        if (
          context.source === "WEB" &&
          error.kind === "ACCOUNT_NOT_ELIGIBLE"
        ) {
          throw new AgentDomainError(
            "ACCOUNT_NOT_ELIGIBLE",
            "Financial access is unavailable.",
            error,
          );
        }
        throw new AgentDomainError(
          "PERSISTENCE_ERROR",
          "The pending proposal could not be loaded.",
          error,
        );
      }
      throw error;
    }
  };

  let terminalProposal: PendingProposal | null = null;
  let terminalProposalLoaded = false;
  const getTerminalProposalForMessage = async (): Promise<PendingProposal | null> => {
    if (terminalProposalLoaded) return terminalProposal;
    terminalProposal = await findLatestTerminalProposal(context);
    terminalProposalLoaded = true;
    return terminalProposal;
  };

  const blockDraftCreationIfProposalActive = async (): Promise<AgentMessageResult | null> => {
    const activePendingProposal = await getPendingProposalForMessage();
    return activePendingProposal
      ? clarification(
          ["proposalId"],
          "Primero confirma o rechaza la propuesta pendiente.",
        )
      : null;
  };

  if (activeDraft && !isConfirmation(message) && !isRejection(message)) {
    const activePendingProposal = await getPendingProposalForMessage();
    if (activePendingProposal) {
      if (proposalOwnsDraft(activePendingProposal, activeDraft)) {
        const reconciled = await reconcileDraftWithProposal(
          context,
          activeDraft,
          activePendingProposal,
        );
        if (reconciled) activeDraft = null;
      } else if (looksLikeCorrection(message)) {
        // Preserve an unrelated draft while allowing the pending proposal's
        // explicit correction flow to run.
      } else {
        return clarification(
          ["proposalId"],
          "Primero confirma o rechaza la propuesta pendiente.",
        );
      }
    } else {
      const latestTerminalProposal = await getTerminalProposalForMessage();
      if (
        latestTerminalProposal &&
        terminalProposalSupersedesDraft(latestTerminalProposal, activeDraft)
      ) {
        const reconciled = await reconcileDraftWithProposal(
          context,
          activeDraft,
          latestTerminalProposal,
        );
        if (reconciled) activeDraft = null;
      }
    }
  }

  const correctionProposal = await getPendingProposalForMessage();
  if (correctionProposal && correctionState(correctionProposal) && !isRejection(message) && !looksLikeCorrection(message)) {
    return continueProposalCorrection(context, correctionProposal, message, now);
  }

  if (isConfirmation(message)) {
    if (activeDraft?.status === "AWAITING_CATEGORY" && activeDraft.payload.suggestedCategoryId) {
      const categoryDraft = activeDraft as AgentCategoryDraft;
      const suggestedCategoryId = categoryDraft.payload.suggestedCategoryId;
      const categories = await getCategoriesTool(context, categoryMovementType(categoryDraft.operationType));
      const candidate = categories.find((item) => item.id === suggestedCategoryId);
      if (!candidate) {
        const updated = await updateCategoryDraft(context, categoryDraft.id, {
          ...categoryDraft.payload,
          suggestedCategoryId: null,
        }, categoryDraft.updatedAt);
        return categoryClarification(context, "Esa microcategoría ya no está disponible. Elige otra:", categoryMovementType(updated.operationType), null, categories);
      }
      return completeCategoryDraft(context, categoryDraft, candidate);
    }
    if (
      activeDraft?.status === "AWAITING_CATEGORY" &&
      getPendingCategoryCreation(activeDraft)?.parentMacroId
    ) {
      return confirmPendingCategoryCreation(context, activeDraft);
    }
    const contextualProposal = await getPendingProposalForMessage();
    const proposalId = input.proposalId ?? contextualProposal?.id ?? null;
    if (proposalId) {
      let proposalForCleanup =
        contextualProposal?.id === proposalId ? contextualProposal : null;
      if (!proposalForCleanup) {
        const latestTerminalProposal = await getTerminalProposalForMessage();
        proposalForCleanup =
          latestTerminalProposal?.id === proposalId
            ? latestTerminalProposal
            : null;
      }
      if (contextualProposal?.id === proposalId) {
        if (correctionState(contextualProposal)) return continueProposalCorrection(context, contextualProposal, message, now);
        if (context.source === "WEB" && ((input.proposalVersion !== undefined && input.proposalVersion !== contextualProposal.version && (input.proposalVersion !== null || contextualProposal.version !== "1")) || (input.presentedProposalId != null && input.presentedProposalId !== contextualProposal.id))) {
          return { type: "PROPOSAL_UPDATED", proposalId, proposalVersion: contextualProposal.version, operationType: contextualProposal.operationType, status: "AWAITING_CONFIRMATION", payload: contextualProposal.payload, message: "La propuesta cambió. Revisa esta versión antes de confirmar." };
        }
      }
      const result = await confirmAgentProposal(context, proposalId, contextualProposal?.id === proposalId ? contextualProposal.version : undefined);
      if (activeDraft && proposalOwnsDraft(proposalForCleanup, activeDraft)) {
        const cleanupResult = await deleteDraftIfCurrent(context, activeDraft);
        if (cleanupResult === "DELETED") activeDraft = null;
      }
      return confirmationMessageResult(result, proposalForCleanup?.status === "COMPLETED");
    }
    const latestTerminalProposal = await getTerminalProposalForMessage();
    if (
      activeDraft &&
      latestTerminalProposal &&
      terminalProposalSupersedesDraft(latestTerminalProposal, activeDraft)
    ) {
      const reconciled = await reconcileDraftWithProposal(
        context,
        activeDraft,
        latestTerminalProposal,
      );
      if (reconciled) activeDraft = null;
    }
    if (activeDraft?.status === "AWAITING_CATEGORY") {
      if (activeDraft.payload.categoryChoices?.length) return clarification(["categoryId"], categoryChoicePrompt(activeDraft.payload.categoryChoices));
      return categoryClarification(
        context,
        undefined,
        activeDraft.operationType === "CREATE_EXPENSE" ? "EXPENSE" : "INCOME",
        activeDraft.payload.selectedMacroId ?? null,
      );
    }
    if (activeDraft?.status === "AWAITING_OPERATION") {
      return operationClarification();
    }
    if (activeDraft?.status === "AWAITING_DETAILS") {
      const missingFields = await getDraftMissingFields(context, activeDraft);
      if (missingFields.length === 1 && missingFields[0] === "splits") return splitReplyClarification(context, "Todavía falta indicar el reparto.", toAmount(activeDraft.payload.amount) ?? undefined);
      return operationDetailsClarification(
        activeDraft.operationType,
        missingFields,
      );
    }
    if (latestTerminalProposal) {
      const result = await getTerminalProposalResult(
        context,
        latestTerminalProposal,
      );
      return confirmationMessageResult(result, true);
    }
    return clarification([], "No tienes ninguna operación pendiente por confirmar.");
  }
  if (isRejection(message)) {
    if (
      activeDraft?.status === "AWAITING_CATEGORY" &&
      activeDraft.payload.suggestedCategoryId &&
      /^no,?\s+la otra\.?$/i.test(message.trim())
    ) {
      return clarification(
        ["categoryId"],
        'No sé cuál es "la otra". Responde "no" para elegirla del catálogo o "sí" para aceptar la sugerencia.',
      );
    }
    if (activeDraft?.status === "AWAITING_CATEGORY" && activeDraft.payload.suggestedCategoryId && isCategorySuggestionDeclined(message)) {
      const categoryDraft = activeDraft as AgentCategoryDraft;
      const suggestedCategoryId = categoryDraft.payload.suggestedCategoryId;
      const categories = await getCategoriesTool(context, categoryMovementType(categoryDraft.operationType));
      const candidate = categories.find((item) => item.id === suggestedCategoryId);
      const updated = await updateCategoryDraft(context, categoryDraft.id, {
        ...categoryDraft.payload,
        suggestedCategoryId: null,
        selectedMacroId: candidate?.macroId ?? null,
      }, categoryDraft.updatedAt);
      return categoryClarification(
        context,
        'Entendido. Elige una microcategoría o responde "ninguna" para ver otras categorías principales:',
        categoryMovementType(updated.operationType),
        candidate?.macroId ?? null,
        categories,
      );
    }
    if (
      activeDraft?.status === "AWAITING_CATEGORY" &&
      getPendingCategoryCreation(activeDraft) && !isCancellation(message)
    ) {
      return rejectPendingCategoryCreation(context, activeDraft);
    }
    const contextualProposal = await getPendingProposalForMessage();
    const proposalId = input.proposalId ?? contextualProposal?.id ?? null;
    if (proposalId) {
      let proposalForCleanup =
        contextualProposal?.id === proposalId ? contextualProposal : null;
      if (!proposalForCleanup) {
        const latestTerminalProposal = await getTerminalProposalForMessage();
        proposalForCleanup =
          latestTerminalProposal?.id === proposalId
            ? latestTerminalProposal
            : null;
      }
      const result = await rejectAgentProposal(context, proposalId);
      if (activeDraft && proposalOwnsDraft(proposalForCleanup, activeDraft)) {
        const cleanupResult = await deleteDraftIfCurrent(context, activeDraft);
        if (cleanupResult === "DELETED") activeDraft = null;
      }
      return { type: "REJECTED", ...result };
    }
    const latestTerminalProposal = await getTerminalProposalForMessage();
    if (
      activeDraft &&
      latestTerminalProposal &&
      terminalProposalSupersedesDraft(latestTerminalProposal, activeDraft)
    ) {
      const reconciled = await reconcileDraftWithProposal(
        context,
        activeDraft,
        latestTerminalProposal,
      );
      if (reconciled) activeDraft = null;
    }
    if (activeDraft) {
      await deleteDraftOrThrow(context, activeDraft);
      return {
        type: "REJECTED",
        proposalId: activeDraft.id,
        status: "REJECTED",
        message: "Operación cancelada.",
      };
    }
    return isCancellation(message)
      ? clarification([], "No tienes ninguna operación pendiente por cancelar.")
      : clarification(["proposalId"]);
  }

  let interpretation:
    | ExpenseInterpretation
    | CorrectionInterpretation
    | PeriodFinancialToolCall
    | PeriodExpenseCategoryToolCall
    | null = null;
  if (looksLikeCorrection(message)) {
    const activePendingProposal = await getPendingProposalForMessage();
    if (activePendingProposal) {
      try {
        interpretation = explicitCorrection(message) ?? await interpreter(message, context.personal === true);
      } catch (error) {
        if (error instanceof AgentDomainError) throw error;
        return unresolvedCorrection(context, activePendingProposal);
      }
      if (interpretation.kind === "CORRECTION") {
        const removal = /(?:^|\s+y\s+|,\s*)(?:elimina(?:r)?|quita(?:r)?) (?:la )?descripcion(?:$|\s+y\s+|,)/.test(normalizeOperationMessage(message));
        if (correctionChanges(interpretation).some((change) => change.field === "description" && !change.value.trim()) && !removal) {
          return unresolvedCorrection(context, activePendingProposal);
        }
        const dateEvidence = resolveMovementDate(message, now);
        const changes = correctionChanges(interpretation).map((change) =>
          change.field === "date" && dateEvidence.dateProvided ? { ...change, value: dateEvidence.date ?? "" } : change,
        );
        return applyPendingProposalCorrection(context, activePendingProposal, { kind: "CORRECTION", changes }, now);
      }
      return unresolvedCorrection(context, activePendingProposal);
    }
    if (!activeDraft && await getTerminalProposalForMessage()) {
      return correctionClarification("No hay una propuesta activa para corregir. Si la operación anterior fue registrada, edítala desde la gestión financiera.");
    }
  }

  if (!message)
    return { type: "UNSUPPORTED", message: "No pude interpretar el mensaje." };

  if (activeDraft?.status === "AWAITING_CATEGORY") {
    const categoryDraft = activeDraft as AgentCategoryDraft;
    if (categoryDraft.payload.selectedMacroId && looksLikeMovementRequest(message)) {
      return categoryClarification(context, 'Hay un movimiento pendiente de categoría. Selecciona una opción para terminarlo o escribe "cancelar" para iniciar otro.', categoryMovementType(categoryDraft.operationType), categoryDraft.payload.selectedMacroId ?? null);
    }
    if (categoryDraft.payload.suggestedCategoryId) {
      const categories = await getCategoriesTool(context, categoryMovementType(categoryDraft.operationType));
      const candidate = categories.find((item) => item.id === categoryDraft.payload.suggestedCategoryId);
      if (candidate) return suggestedCategoryClarification(candidate);
      const updated = await updateCategoryDraft(context, categoryDraft.id, {
        ...categoryDraft.payload,
        suggestedCategoryId: null,
      }, categoryDraft.updatedAt);
      return categoryClarification(context, "Esa microcategoría ya no está disponible. Elige otra:", categoryMovementType(updated.operationType), null, categories);
    }
    if (/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(message)) {
      return categoryClarification(context, "Selecciona una opción del catálogo; no acepto IDs enviados en el mensaje.", categoryMovementType(categoryDraft.operationType), categoryDraft.payload.selectedMacroId ?? null);
    }
    if (/^ninguna(?: de (?:esas|estas))?\.?$/i.test(message)) {
      const updated = await updateCategoryDraft(context, categoryDraft.id, {
        ...categoryDraft.payload,
        selectedMacroId: null,
        categoryChoices: undefined,
        suggestedCategoryId: null,
        pendingCategoryCreation: null,
      }, categoryDraft.updatedAt);
      return categoryClarification(context, "Elige otra categoría principal:", categoryMovementType(updated.operationType));
    }
    if (
      categoryDraft.operationType === "CREATE_EXPENSE" &&
      (categoryDraft.payload as CategoryDraftExpensePayload).expense.splitRequested &&
      (categoryDraft.payload as CategoryDraftExpensePayload).expense.splits?.length === 0
    ) {
      const splitReply = await parseSplitReply(context, message, (categoryDraft.payload as CategoryDraftExpensePayload).expense.splitInstructions ?? null);
      if (splitReply) {
        if (splitReply.error) return splitReplyClarification(context, splitReply.error, (categoryDraft.payload as CategoryDraftExpensePayload).expense.totalAmount);
        const expensePayload = (categoryDraft.payload as CategoryDraftExpensePayload).expense;
        const nextPayload: CategoryDraftExpensePayload = {
          ...(categoryDraft.payload as CategoryDraftExpensePayload),
          expense: {
            ...expensePayload,
            splits: splitReply.splits,
            splitRequested: true,
            splitInstructions: splitReply.splitInstructions,
          },
        };
        const categoriesForSplit = await getCategoriesTool(context, "EXPENSE");
        const categoryForSplit = categoriesForSplit.find((item) => item.id === expensePayload.categoryId);
        if (!categoryForSplit) return clarification(["categoryId"], "Necesito una categoría válida para continuar.");
        const updatedSplitDraft = await updateCategoryDraft(
          context,
          categoryDraft.id,
          nextPayload,
          categoryDraft.updatedAt,
        );
        return completeCategoryDraft(context, updatedSplitDraft, categoryForSplit);
      }
    }
    const categories = await getCategoriesTool(
      context,
      categoryMovementType(categoryDraft.operationType),
    );
    if (categoryDraft.payload.categoryChoices?.length) {
      const choice = selectCategoryChoice(categoryDraft.payload.categoryChoices, message, categories);
      if (!choice) return clarification(["categoryId"], categoryChoicePrompt(categoryDraft.payload.categoryChoices));
      if (choice.level === "MICRO") return completeCategoryDraft(context, categoryDraft, categories.find(c => c.id === choice.id)!);
      await updateCategoryDraft(context, categoryDraft.id, { ...categoryDraft.payload, categoryChoices: undefined, selectedMacroId: choice.id }, categoryDraft.updatedAt);
      return categoryClarification(context, "Ahora elige una categoría específica.", categoryMovementType(categoryDraft.operationType), choice.id, categories);
    }
    const selectedMacroId = categoryDraft.payload.selectedMacroId ?? null;
    if (selectedMacroId && !categories.some((item) => item.macroId === selectedMacroId)) {
      const updated = await updateCategoryDraft(context, categoryDraft.id, {
        ...categoryDraft.payload,
        selectedMacroId: null,
        pendingCategoryCreation: null,
      }, categoryDraft.updatedAt);
      return categoryClarification(context, "Esa categoría principal ya no está disponible. Elige otra:", categoryMovementType(updated.operationType), null, categories);
    }
    if (looksLikeCorrection(message)) {
      return categoryClarification(
        context,
        "Para continuar, selecciona una categoría. Podrás corregir los datos de la propuesta después.",
        categoryMovementType(categoryDraft.operationType),
        selectedMacroId,
        categories,
      );
    }
    if (!selectedMacroId) {
      const macroId =
        resolveMacroSelection(message, categories) ??
        resolveMentionedMacroSelection(message, categories);
      if (macroId) {
        const pendingCategoryCreation = getPendingCategoryCreation(categoryDraft);
        const requestedName = pendingCategoryCreation
          ? categoryCreationName(pendingCategoryCreation.name)
          : null;
        const macro = categories.find((category) => category.macroId === macroId);
        const existingCategory = requestedName
          ? resolveMicroSelection(requestedName, categories, macroId)
          : null;
        const nextPayload = {
          ...categoryDraft.payload,
          selectedMacroId: macroId,
          ...(requestedName && !existingCategory
            ? {
                pendingCategoryCreation: {
                  name: requestedName,
                  movementType: categoryMovementType(categoryDraft.operationType),
                  parentMacroId: macroId,
                },
              }
            : { pendingCategoryCreation: null }),
        };
        try {
          await updateCategoryDraft(
            context,
            categoryDraft.id,
            nextPayload,
            categoryDraft.updatedAt,
          );
        } catch (error) {
          if (isCategoryDraftRepositoryError(error)) {
            throw new AgentDomainError(
              "PERSISTENCE_ERROR",
              "The category clarification could not be updated.",
              error,
            );
          }
          throw error;
        }
        if (requestedName && macro && !existingCategory) {
          return categoryCreationClarification(macro.macroName, requestedName);
        }
        return categoryClarification(
          context,
          "Ahora elige una categoría específica.",
          categoryMovementType(categoryDraft.operationType),
          macroId,
        );
      }
      try {
        await updateCategoryDraft(
          context,
          categoryDraft.id,
          categoryDraft.payload,
          categoryDraft.updatedAt,
        );
      } catch (error) {
        if (isCategoryDraftRepositoryError(error)) {
          throw new AgentDomainError(
            "PERSISTENCE_ERROR",
            "The category clarification could not be updated.",
            error,
          );
        }
        throw error;
      }
      return categoryClarification(
        context,
        "No tengo esa categoría disponible. Elige una de estas opciones:",
        categoryMovementType(categoryDraft.operationType),
      );
    }
    const category = resolveMicroSelection(
      message,
      categories,
      selectedMacroId,
    );
    if (!category) {
      const requestedName = categoryCreationName(message);
      if (requestedName) {
        const otherMovementType =
          categoryMovementType(categoryDraft.operationType) === "EXPENSE"
            ? "INCOME"
            : "EXPENSE";
        const otherCategories = await getCategoriesTool(
          context,
          otherMovementType,
        );
        const normalizedRequestedName = normalizeCategoryName(requestedName);
        const categoryBelongsToOtherMovement = otherCategories.some(
          (candidate) =>
            [candidate.name, candidate.path, candidate.macroName].some(
              (name) => normalizeCategoryName(name) === normalizedRequestedName,
            ),
        );
        if (categoryBelongsToOtherMovement) {
          return categoryClarification(
            context,
            "Esa categoría no está disponible para este tipo de movimiento. Elige una categoría compatible:",
            categoryMovementType(categoryDraft.operationType),
            selectedMacroId,
            categories,
          );
        }
      }
      const macro = categories.find(
        (candidate) => candidate.macroId === selectedMacroId,
      );
      const pendingCategoryCreation = getPendingCategoryCreation(categoryDraft);
      const canReplacePendingCategory =
        !pendingCategoryCreation ||
        (macro !== undefined &&
          isExplicitNewCategoryName(message, macro.macroName));
      if (
        requestedName &&
        macro &&
        canReplacePendingCategory &&
        normalizeCategoryName(requestedName) !==
          normalizeCategoryName(macro.macroName)
      ) {
        try {
          await updateCategoryDraft(
            context,
            categoryDraft.id,
            {
              ...categoryDraft.payload,
              pendingCategoryCreation: {
                name: requestedName,
                movementType: categoryMovementType(categoryDraft.operationType),
                parentMacroId: selectedMacroId,
              },
            },
            categoryDraft.updatedAt,
          );
        } catch (error) {
          if (isCategoryDraftRepositoryError(error)) {
            throw new AgentDomainError(
              "PERSISTENCE_ERROR",
              "The category clarification could not be updated.",
              error,
            );
          }
          throw error;
        }
        return categoryCreationClarification(macro.macroName, requestedName);
      }
      try {
        await updateCategoryDraft(
          context,
          categoryDraft.id,
          categoryDraft.payload,
          categoryDraft.updatedAt,
        );
      } catch (error) {
        if (isCategoryDraftRepositoryError(error)) {
          throw new AgentDomainError(
            "PERSISTENCE_ERROR",
            "The category clarification could not be updated.",
            error,
          );
        }
        throw error;
      }
      return categoryClarification(
        context,
        "No tengo esa categoría disponible. Elige una de estas opciones:",
        categoryMovementType(categoryDraft.operationType),
        selectedMacroId,
      );
    }
    return completeCategoryDraft(context, categoryDraft, category);
  }

  if (activeDraft?.status === "AWAITING_OPERATION") {
    const operation = resolveOperationChoice(message);
    if (operation) {
      return completeOperationDraft(context, activeDraft, operation, {
        defaultExpenseDate: true,
      });
    }
    if (looksLikeMovementRequest(message)) {
      return clarification(
        ["operation"],
        'Primero necesito resolver la operación anterior. Responde "gasto", "ingreso" o "cancelar".',
      );
    }
    await updateDraftOrThrow(
      context,
      activeDraft,
      null,
      "AWAITING_OPERATION",
      activeDraft.payload,
    );
    return operationClarification();
  }

  if (activeDraft?.status === "AWAITING_DETAILS") {
    const operationPayload = activeDraft.payload as AgentOperationDraftPayload;
    if (activeDraft.operationType === "CREATE_EXPENSE" && (await getDraftMissingFields(context, activeDraft)).includes("splits")) {
      const splitReply = await parseSplitReply(context, message, operationPayload.splitInstructions ?? null);
      if (splitReply) {
        if (splitReply.error) return splitReplyClarification(context, splitReply.error, toAmount(operationPayload.amount) ?? undefined);
        const updatedSplitPayload: AgentOperationDraftPayload = {
          ...operationPayload,
          splitRequested: true,
          splitInstructions: splitReply.splitInstructions,
        };
        const updatedSplitDraft = await updateDraftOrThrow(
          context,
          activeDraft,
          activeDraft.operationType,
          "AWAITING_DETAILS",
          updatedSplitPayload,
        );
        return completeOperationDraft(context, updatedSplitDraft, "CREATE_EXPENSE", { showSplitSummary: true });
      }
    }
    const pendingFields = await getDraftMissingFields(context, activeDraft);
    if (!canResolveDraftDetails(message, pendingFields)) {
      return clarification(
        [],
        'Primero completa la operación anterior. Responde con los datos solicitados o "cancelar".',
      );
    }
    const updatedPayload = parseDraftDetails(
      message,
      operationPayload,
      pendingFields,
      now,
    );
    const updatedDraft = await updateDraftOrThrow(
      context,
      activeDraft,
      activeDraft.operationType,
      "AWAITING_DETAILS",
      updatedPayload,
    );
    return completeOperationDraft(
      context,
      updatedDraft,
      activeDraft.operationType,
      { categoryEvidenceMessage: message },
    );
  }

  if (!activeDraft && !interpretation) {
    const structuredExpense = parseInitialStructuredExpense(message);
    if (structuredExpense) {
      interpretation = {
        kind: "CREATE_EXPENSE",
        merchant: null,
        description: null,
        totalAmount: structuredExpense.totalAmount,
        expenseDate: null,
        paidBySelf: true,
        paidByMemberName: null,
        categoryName: null,
        splitRequested: true,
        splitInstructions: structuredExpense.splitInstructions,
      };
    }
  }

  if (!interpretation) {
    try {
      await assertAgentExecutionCurrent(context);
      const interpretationMessage = /\b(?:registrar|anotar|gast[eé]|compr[eé])\b/i.test(message)
        ? message.replace(/\bpagad[oa]\s+\d{1,3}\s*\/\s*\d{1,3}\b/gi, "").trim()
        : message;
      interpretation = await interpreter(interpretationMessage, context.personal === true);
    } catch (error) {
      if (error instanceof AgentDomainError) throw error;
      return {
        type: "ERROR",
        code: "INTERPRETATION_ERROR",
        message: "No pude interpretar el mensaje.",
      };
    }
  }

  await assertAgentExecutionCurrent(context);

  if ("targetHouseholdName" in interpretation && interpretation.targetHouseholdName &&
      context.householdName && normalizeMemberName(interpretation.targetHouseholdName) !== normalizeMemberName(context.householdName)) {
    return clarification([], "Selecciona o cambia al hogar de destino antes de registrar el movimiento.");
  }

  const relativePeriod = relativeFinancialPeriod(message, now);
  const focus = financialQueryFocus(message);
  const balanceFirst = /\b(balance|resultado econ[oó]mico|neto financiero)\b/i.test(message) && !/\bresum\w*\b/i.test(message);
  const explicitLevel = /\b(?:categor[ií]a\s+(macro|micro)|(macro|micro)categor[ií]a)\b/i.exec(message);
  const requestedCategoryLevel = (/\bsubcategor[ií]a\b/i.test(message) ? "MICRO" : (explicitLevel?.[1] ?? explicitLevel?.[2])?.toUpperCase()) as "MACRO" | "MICRO" | undefined;
  const categoryNameFromMessage = async (name: unknown, movementType: CategoryMovementType) => {
    if (typeof name !== "string") return name;
    const raw = message.replace(/\s*[→>]\s*/g, " → ");
    const path = name.replace(/\s*[→>]\s*/g, " → ");
    if (path.includes(" → ") && containsCategoryName(raw, path)) return path;
    if (raw.includes(" → ")) {
      const categories = await getCategoriesTool(context, movementType);
      const matches = categories.filter(c => containsCategoryName(raw, c.path) &&
        (normalizeCategoryName(c.name) === normalizeCategoryName(name) || normalizeCategoryName(c.path) === normalizeCategoryName(name.replace(/\s*[→>]\s*/g, " → "))));
      if (matches.length === 1) return matches[0].path;
    }
    return /[→>]/.test(name) ? name.split(/[→>]/).at(-1)!.trim() : name;
  };
  if (interpretation.kind === "GET_PERIOD_FINANCIAL_SUMMARY_TOOL_CALL" ||
      interpretation.kind === "GET_PERIOD_EXPENSE_CATEGORY_SUMMARY_TOOL_CALL") {
    if (interpretation.arguments && typeof interpretation.arguments === "object" && !Array.isArray(interpretation.arguments)) {
      const args = interpretation.arguments as Record<string, unknown>;
      const levelField = interpretation.kind === "GET_PERIOD_FINANCIAL_SUMMARY_TOOL_CALL" ? "categoryLevel" : "level";
      interpretation = { ...interpretation, arguments: { ...args, ...relativePeriod, categoryName: await categoryNameFromMessage(args.categoryName, focus === "income" ? "INCOME" : "EXPENSE"),
        ...(requestedCategoryLevel ? { [levelField]: requestedCategoryLevel } : typeof args.categoryName === "string" && args.categoryName.trim() && args[levelField] == null ? { [levelField]: "MACRO" } : {}),
      } };
    }
  } else if (relativePeriod && (interpretation.kind === "GET_EXPENSES" || interpretation.kind === "GET_INCOMES" || interpretation.kind === "GET_BALANCE")) {
    interpretation = { ...interpretation, filters: { ...interpretation.filters, ...relativePeriod } };
  }

  if ((interpretation.kind === "GET_EXPENSES" || interpretation.kind === "GET_INCOMES") && interpretation.filters.categoryName) {
    const categoryName = await categoryNameFromMessage(interpretation.filters.categoryName, interpretation.kind === "GET_EXPENSES" ? "EXPENSE" : "INCOME");
    if (typeof categoryName === "string") interpretation = { ...interpretation, filters: { ...interpretation.filters, categoryName } };
  }
  if (context.personal) {
    const byHousehold = /(?:por|entre)\s+(?:hogares?|households?)/i.test(input.message);
    const comparePrevious = /compar|per[ií]odo anterior/i.test(input.message);
    const categoryRanking = /por\s+(?:macro|micro)?\s*categor[ií]as?/i.test(input.message);
    if (interpretation.kind === "GET_BALANCE") {
      const filters = interpretation.filters ?? {};
      if (filters.memberId) return clarification([], "Mis finanzas muestra exclusivamente tus propias atribuciones.");
      return getPersonalFinancesTool(context, {
        from: filters.from, to: filters.to, kind: focus, originName: filters.originName,
        level: requestedCategoryLevel,
        categoryId: filters.categoryName ? undefined : filters.categoryId, categoryName: filters.categoryName,
        search: filters.search, minAmount: filters.minAmount, maxAmount: filters.maxAmount,
      }, { byHousehold, comparePrevious, balanceFirst, strictCategoryLevel: Boolean(requestedCategoryLevel) });
    }
    if (interpretation.kind === "GET_EXPENSES" || interpretation.kind === "GET_INCOMES") {
      const filters = interpretation.filters;
      if (filters.memberId) return clarification([], "Mis finanzas muestra exclusivamente tus propias atribuciones.");
      const expense = (focus ?? (interpretation.kind === "GET_EXPENSES" ? "expense" : "income")) === "expense";
      return getPersonalFinancesTool(context, {
        from: filters.from, to: filters.to, kind: expense ? "expense" : "income",
        categoryId: filters.categoryName ? undefined : filters.categoryId, categoryName: filters.categoryName, originName: filters.originName,
        level: requestedCategoryLevel ?? (categoryRanking ? "MICRO" : undefined),
        search: filters.search ?? ("merchant" in filters ? filters.merchant : undefined),
        minAmount: "minAmount" in filters ? filters.minAmount : undefined,
        maxAmount: "maxAmount" in filters ? filters.maxAmount : undefined,
      }, { showItems: !/\b(cu[aá]nto|total|importe|suma)\b/i.test(message) || /\b(recientes|lista|movimientos|detalle)\b/i.test(message), byHousehold, comparePrevious, balanceFirst, strictCategoryLevel: Boolean(requestedCategoryLevel) });
    }
    if (interpretation.kind === "GET_PERIOD_FINANCIAL_SUMMARY_TOOL_CALL" ||
        interpretation.kind === "GET_PERIOD_EXPENSE_CATEGORY_SUMMARY_TOOL_CALL") {
      const isCategory = interpretation.kind === "GET_PERIOD_EXPENSE_CATEGORY_SUMMARY_TOOL_CALL";
      const raw = isCategory ? interpretation.arguments : applyExplicitPeriodCategoryFilter(interpretation.arguments, input.message);
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return clarification([], "Indica un período de consulta válido.");
      const args = raw as Record<string, unknown>;
      if (typeof args.from !== "string" || typeof args.to !== "string") return clarification([], "Indica las fechas inicial y final.");
      return getPersonalFinancesTool(context, {
        from: args.from, to: args.to, kind: focus ?? (isCategory ? "expense" : undefined),
        level: requestedCategoryLevel ?? ((isCategory ? args.level : args.categoryLevel) ?? undefined),
        categoryName: args.categoryName ?? undefined, originName: args.originName ?? undefined,
      }, { byHousehold, comparePrevious, balanceFirst, strictCategoryLevel: Boolean(requestedCategoryLevel) });
    }
  }

  if ((interpretation.kind === "GET_EXPENSES" || interpretation.kind === "GET_INCOMES") && focus && /\b(cu[aá]nto|total|importe|suma)\b/i.test(message)) {
    const filters = interpretation.filters;
    if (filters.from && filters.to && !filters.categoryName && !filters.categoryId && !filters.memberId && !filters.search && !("merchant" in filters && filters.merchant) && !("minAmount" in filters && filters.minAmount !== undefined) && !("maxAmount" in filters && filters.maxAmount !== undefined)) {
      interpretation = { kind: "GET_PERIOD_FINANCIAL_SUMMARY_TOOL_CALL", responseId: "", callId: "", arguments: { from: filters.from, to: filters.to, categoryLevel: null, categoryName: null } };
    }
  }
  // A named category is resolved by the backend even if the model selected a list intent.
  if (interpretation.kind === "GET_EXPENSES" && interpretation.filters.categoryName && interpretation.filters.from && interpretation.filters.to && !interpretation.filters.memberId && !interpretation.filters.merchant && !interpretation.filters.search && interpretation.filters.minAmount === undefined && interpretation.filters.maxAmount === undefined) {
    const filters = interpretation.filters;
    interpretation = {
      kind: "GET_PERIOD_EXPENSE_CATEGORY_SUMMARY_TOOL_CALL", responseId: "", callId: "",
      arguments: { from: filters.from, to: filters.to, level: requestedCategoryLevel ?? "MACRO", categoryName: filters.categoryName },
    };
  }
  if (focus === "income" && interpretation.kind === "GET_PERIOD_FINANCIAL_SUMMARY_TOOL_CALL" && interpretation.arguments && typeof interpretation.arguments === "object") {
    const args = interpretation.arguments as Record<string, unknown>;
    if (typeof args.categoryName === "string" && typeof args.from === "string" && typeof args.to === "string") {
      interpretation = { kind: "GET_INCOMES", filters: { from: args.from, to: args.to, categoryName: args.categoryName } };
    }
  }

  if (interpretation.kind === "GET_PERIOD_FINANCIAL_SUMMARY_TOOL_CALL") {
    await assertAgentExecutionCurrent(context);
    const summary: PeriodFinancialSummary = await getPeriodFinancialSummaryTool(
      context,
      applyExplicitPeriodCategoryFilter(withoutPersonalOrigin(interpretation.arguments), input.message),
      undefined, Boolean(requestedCategoryLevel),
    );
    const explanation = summary.complete && !focus
      ? await explainPeriodFinancialSummary(interpretation, summary)
      : null;
    let message: string;
    if (!summary.complete) {
      message = summary.categorySummary && !summary.categorySummary.complete
        ? periodCategoryFailureMessage(summary.categorySummary.failureReason)
        : summary.failureReason === "PERIOD_TOO_LONG"
          ? "El período solicitado no puede superar 366 días."
          : summary.failureReason === "INVALID_ARGUMENTS"
            ? "El período o los filtros no son válidos."
            : "No pude completar la consulta del período; no mostraré cifras parciales.";
    } else {
      const lines = [
        `Período ${summary.from} a ${summary.to} (fechas incluidas).`,
        `Ingresos: ${formatCopMoney(summary.totalIncome!)}. Gastos confirmados: ${formatCopMoney(summary.totalSpent!)}. Neto financiero (ingresos menos gastos): ${formatCopMoney(summary.netAmount!)}. Movimientos: ${summary.movementCount}.`,
      ];
      if (focus) {
        lines[1] = focus === "expense"
          ? `Gastos confirmados: ${formatCopMoney(summary.totalSpent!)} (${summary.expenseCount}).`
          : `Ingresos: ${formatCopMoney(summary.totalIncome!)} (${summary.incomeCount}).`;
      }
      if (summary.categorySummary) {
        if (focus === "expense" && summary.categorySummary.matchedCategory) lines.splice(1, 1);
        lines.push(...periodCategoryDetailLines(summary.categorySummary));
      }
      if (explanation) lines.push(explanation);
      message = lines.join("\n");
    }
    return {
      type: "READ_RESULT",
      operation: "GET_PERIOD_FINANCIAL_SUMMARY",
      data: summary,
      message,
    };
  }

  if (interpretation.kind === "GET_PERIOD_EXPENSE_CATEGORY_SUMMARY_TOOL_CALL") {
    await assertAgentExecutionCurrent(context);
    const summary: PeriodExpenseCategorySummary =
      await getPeriodExpenseCategorySummaryTool(context, withoutPersonalOrigin(interpretation.arguments), undefined, Boolean(requestedCategoryLevel));
    let message: string;
    if (!summary.complete) {
      message = periodCategoryFailureMessage(summary.failureReason);
    } else {
      const lines = [
        "Período " + summary.from + " a " + summary.to + " (fechas incluidas).",
        ...(summary.matchedCategory ? [] : ["Total de gastos confirmados: " + formatCopMoney(summary.totalSpent!) + "."]),
      ];
      lines.push(...periodCategoryDetailLines(summary));
      message = lines.join("\n");
    }
    return {
      type: "READ_RESULT",
      operation: "GET_PERIOD_EXPENSE_CATEGORY_SUMMARY",
      data: summary,
      message,
    };
  }

  if (interpretation.kind === "CORRECTION") {
    const activePendingProposal = await getPendingProposalForMessage();
    if (activePendingProposal) {
      return applyPendingProposalCorrection(
        context,
        activePendingProposal,
        interpretation,
          now,
      );
    }
    return correctionClarification(
      "No hay una propuesta activa para corregir. Si ya registraste el movimiento, edítalo desde la gestión financiera.",
    );
  }

  if (interpretation.kind === "UNSUPPORTED") {
    return {
      type: "UNSUPPORTED",
      message: "No pude interpretarlo como un gasto.",
    };
  }
  if (interpretation.kind === "AMBIGUOUS_MOVEMENT") {
    const draftCreationBlocked = await blockDraftCreationIfProposalActive();
    if (draftCreationBlocked) return draftCreationBlocked;
    await persistOperationDraft(
      context,
      operationPayloadFromInterpretation(interpretation, message, now),
    );
    return operationClarification();
  }
  if (interpretation.kind === "GET_EXPENSES") {
    await assertAgentExecutionCurrent(context);
    const { categoryName, originName: _origin, ...filters } = interpretation.filters;
    if (categoryName) {
      const selected = await resolveReadCategory(context, "EXPENSE", categoryName, requestedCategoryLevel);
      if ("error" in selected) return clarification([], selected.error);
      return { type: "READ_RESULT", operation: "GET_EXPENSES", data: await getExpensesTool(context, { ...filters, ...selected.filters }) };
    }
    return {
      type: "READ_RESULT",
      operation: "GET_EXPENSES",
      data: await getExpensesTool(context, filters),
    };
  }
  if (interpretation.kind === "GET_INCOMES") {
    await assertAgentExecutionCurrent(context);
    const { categoryName, originName: _origin, ...filters } = interpretation.filters;
    if (categoryName) {
      const selected = await resolveReadCategory(context, "INCOME", categoryName, requestedCategoryLevel);
      if ("error" in selected) return clarification([], selected.error);
      const data = await getIncomesTool(context, { ...filters, ...selected.filters });
      return { type: "READ_RESULT", operation: "GET_INCOMES", data, message: `Ingresos en ${selected.label}: ${formatCopMoney(data.summary.totalIncome)} (${data.pagination.total}).` };
    }
    return {
      type: "READ_RESULT",
      operation: "GET_INCOMES",
      data: await getIncomesTool(context, filters),
    };
  }
  if (interpretation.kind === "GET_BALANCE") {
    await assertAgentExecutionCurrent(context);
    return {
      type: "READ_RESULT",
      operation: "GET_BALANCE",
      data: await getBalanceTool(context),
    };
  }
  if (interpretation.kind === "GET_CATEGORIES") {
    return catalogResult(parseCatalogRequest("Ver categorías")!, async type => { await assertAgentExecutionCurrent(context); return getCategoryCatalogTool(context, type); });
  }
  if (interpretation.kind === "GET_SHARING_RULES") {
    await assertAgentExecutionCurrent(context);
    return {
      type: "READ_RESULT",
      operation: "GET_SHARING_RULES",
      data: await getSharingRulesTool(context),
    };
  }
  if (interpretation.kind === "CREATE_INCOME") {
    const amount = toAmount(interpretation.amount);
    const incomeDate = resolveMovementDate(message, now);
    const explicitConcept = message.match(/\bpor concepto de\s+(.+?)(?=\s+(?:el\s+\d|hoy\b|ayer\b|anteayer\b|fecha\b|categor[ií]a\b)|[,;\n]|$)/i)?.[1]?.trim().replace(/[.!?]+$/, "");
    const incomeDescription = interpretation.description?.trim() || explicitConcept || null;
    interpretation.description = incomeDescription;
    logIncomeNormalization(
      context,
      interpretation.amount,
      amount,
      interpretation.incomeDate,
      incomeDate.date,
    );
    const missingFields: string[] = [];
    if (amount === null) missingFields.push("amount");
    if (!incomeDate.date) missingFields.push("incomeDate");
    if (!incomeDescription) missingFields.push("description");
    if (missingFields.length > 0) {
      let draftPayload = operationPayloadFromIncomeInterpretation(
        interpretation,
        message,
        now,
      );
      const categories = await getCategoriesTool(context, "INCOME");
      const interpretedCategory = draftPayload.categoryName?.trim() || null;
      const interpretedMicro = interpretedCategory
        ? resolveCategorySelection(interpretedCategory, categories)
        : null;
      const mentionedMacroId = resolveMentionedMacroSelection(
        message,
        categories,
      );
      const mentionedMacro = mentionedMacroId
        ? categories.find((category) => category.macroId === mentionedMacroId)
        : null;
      if (mentionedMacro && !interpretedMicro) {
        draftPayload = {
          ...draftPayload,
          categoryName: mentionedMacro.macroName,
        };
      } else if (interpretedCategory !== draftPayload.categoryName) {
        draftPayload = {
          ...draftPayload,
          categoryName: interpretedCategory,
        };
      }
      const draftCreationBlocked = await blockDraftCreationIfProposalActive();
      if (draftCreationBlocked) return draftCreationBlocked;
      await persistDetailsDraft(
        context,
        "CREATE_INCOME",
        draftPayload,
      );
      logIncomeDiagnostic(context, "missing_fields", {
        missingFields,
        draftStatus: "AWAITING_DETAILS",
      });
      logIncomeDraft(context, "AWAITING_DETAILS", draftPayload);
      return operationDetailsClarification("CREATE_INCOME", missingFields);
    }
    const incomeInput = {
      memberId: context.actorMemberId,
      amount: amount as number,
      incomeDate: incomeDate.date as string,
      description: incomeDescription as string,
      categoryId: null,
    };
    const categoryName = interpretation.categoryName?.trim() ?? "";
    const categories = await getCategoriesTool(context, "INCOME");
    const categoryDecision = decideCategory(message, categoryName || null, categories);
    const category = categoryDecision.kind === "DIRECT" ? categoryDecision.category : null;
    if (!category) {
      const selectedMacroId = categoryDecision.kind === "MACRO"
        ? categoryDecision.macroId : null;
      const requestedCategoryName = categoryCreationName(
        interpretation.categoryName,
      );
      const selectedMacro = selectedMacroId
        ? categories.find((item) => item.macroId === selectedMacroId)
        : null;
      const pendingCategoryCreation =
        categoryDecision.kind !== "SUGGEST" && categoryDecision.kind !== "AMBIGUOUS" && requestedCategoryName &&
        containsCategoryName(message, requestedCategoryName) &&
        normalizeCategoryName(requestedCategoryName) !==
          normalizeCategoryName(selectedMacro?.macroName ?? "")
          ? {
              name: requestedCategoryName,
              movementType: "INCOME" as const,
              parentMacroId: selectedMacroId,
            }
          : null;
      const draftCreationBlocked = await blockDraftCreationIfProposalActive();
      if (draftCreationBlocked) return draftCreationBlocked;
      await persistCategoryDraft(
        context,
        {
          selectedMacroId,
          suggestedCategoryId: categoryDecision.kind === "SUGGEST" ? categoryDecision.category.id : null,
          categoryChoices: categoryDecision.kind === "AMBIGUOUS" ? categoryDecision.choices : undefined,
          pendingCategoryCreation,
          income: toCategoryIncomePayload(incomeInput),
        },
        "CREATE_INCOME",
      );
      logIncomeDiagnostic(context, "missing_fields", {
        missingFields: ["categoryId"],
        draftStatus: "AWAITING_CATEGORY",
      });
      logIncomeDraft(context, "AWAITING_CATEGORY", {
        incomeDate: incomeInput.incomeDate,
        amount: incomeInput.amount,
        description: incomeInput.description,
        categoryId: incomeInput.categoryId,
      });
      if (categoryDecision.kind === "AMBIGUOUS") return clarification(["categoryId"], categoryChoicePrompt(categoryDecision.choices));
      if (pendingCategoryCreation && selectedMacro) {
        return categoryCreationClarification(
          selectedMacro.macroName,
          pendingCategoryCreation.name,
        );
      }
      if (categoryDecision.kind === "SUGGEST") {
        return suggestedCategoryClarification(categoryDecision.category);
      }
      return categoryClarification(
        context,
        selectedMacroId
          ? `Reconocí la categoría principal ${selectedMacro?.macroName}. Elige la microcategoría:`
          : interpretation.categoryName
          ? "No tengo esa categoría disponible. Elige una de estas opciones:"
          : "¿En qué categoría quieres registrar el ingreso?",
        "INCOME",
        selectedMacroId,
      );
    }
    const proposalInput = {
      ...incomeInput,
      categoryId: category?.id ?? null,
    };
    const result = await createIncomeTool(context, proposalInput);
    return createdIncomeResult(result, proposalInput, category);
  }
  const movementDate = resolveMovementDate(message, now);
  const initialCategories = await getCategoriesTool(context, "EXPENSE");
  if (!/\b(?:pago|pague|pagamos|pagad[oa]|pagador|pagaron|abono|abone|cubrio|cancele)\b/.test(normalizeOperationMessage(message))) {
    interpretation.paidBySelf = null;
    interpretation.paidByMemberName = null;
  }
  const explicitMacro = resolveMentionedMacroSelection(message, initialCategories);
  if (explicitMacro && !initialCategories.some((category) => containsCategoryName(message, category.name))) {
    interpretation.categoryName = initialCategories.find((category) => category.macroId === explicitMacro)?.macroName ?? interpretation.categoryName;
  }
  const ambiguousPayment = /\bpagad[oa]\s+\d{1,3}\s*\/\s*\d{1,3}\b/i.test(message);
  const naturalSplit = /\b(?:mitad y mitad|a medias|todo para|100\s*%\s*(?:para m[ií]|propio))\b|(?:^|[^\d/])\d{1,3}\s*\/\s*\d{1,3}(?![\d/])/i.test(normalizeOperationMessage(message)) ? await parseSplitReply(context, message) : null;
  const hasSplitEvidence = naturalSplit !== null || /%|\b(?:repart\w*|distribu\w*|divid\w*|compart\w*|partes iguales|cuota|corresponde|todo para|cada uno|mitad|a medias)\b/.test(normalizeOperationMessage(message));
  if (!hasSplitEvidence) {
    interpretation.splitRequested = false;
    interpretation.splitInstructions = null;
  }
  const namedSplitEvidence = interpretation.splitInstructions?.length && interpretation.splitInstructions.every((instruction) => {
    if (instruction.participant === "SELF") return /\b(?:yo|para mi|mio|mia)\b/.test(normalizeOperationMessage(message));
    return Boolean(instruction.name && containsCategoryName(message, instruction.name));
  });
  if (ambiguousPayment || naturalSplit) {
    interpretation.splitRequested = true;
    if (ambiguousPayment) {
      interpretation.splitInstructions = null;
      interpretation.paidBySelf = false;
      interpretation.paidByMemberName = null;
    } else if (!naturalSplit?.error) {
      interpretation.splitInstructions = naturalSplit?.splitInstructions ?? null;
    } else if (!namedSplitEvidence) {
      interpretation.splitInstructions = null;
    }
  }
  interpretation.expenseDate = movementDate.date;
  const proposal = await toProposalInput(context, interpretation);
  if (proposal.missingFields.length > 0) {
    const draftPayload = operationPayloadFromExpenseInterpretation(
      interpretation,
      movementDate.dateProvided,
    );
    if (proposal.missingFields.includes("splits")) draftPayload.splitRequested = true;
    const draftCreationBlocked = await blockDraftCreationIfProposalActive();
    if (draftCreationBlocked) return draftCreationBlocked;
    await persistDetailsDraft(context, "CREATE_EXPENSE", draftPayload);
    if (ambiguousPayment) return clarification(["paidByMemberName", "splits"], context.personal
      ? "Mis finanzas admite un solo pagador y el 100% propio. ¿Te referías a un reparto económico o a dos pagadores? Puedes aclarar la cuota propia o seleccionar explícitamente un hogar compartido."
      : "¿50/50 es el reparto económico o pagaron dos personas? El gasto admite un solo pagador. Primero dime quién pagó.");
    if (proposal.missingFields.length === 1 && proposal.missingFields[0] === "splits") return splitReplyClarification(context, proposal.clarificationMessage ?? "Indica cómo repartir el gasto.", proposal.input.totalAmount);
    if (proposal.missingFields.length === 1 && proposal.clarificationMessage) return clarification(proposal.missingFields, proposal.clarificationMessage);
    return operationDetailsClarification(
      "CREATE_EXPENSE",
      proposal.missingFields,
    );
  }
  const categoryName = interpretation.categoryName?.trim() ?? "";
  const categories = initialCategories;
  const categoryDecision = decideCategory(message, categoryName || null, categories);
  const category = categoryDecision.kind === "DIRECT" ? categoryDecision.category : null;
  if (!category) {
    const selectedMacroId = categoryDecision.kind === "MACRO"
      ? categoryDecision.macroId : null;
    const requestedCategoryName = categoryCreationName(
      interpretation.categoryName,
    );
    const selectedMacro = selectedMacroId
      ? categories.find((item) => item.macroId === selectedMacroId)
      : null;
    const pendingCategoryCreation =
      categoryDecision.kind !== "SUGGEST" && categoryDecision.kind !== "AMBIGUOUS" && requestedCategoryName &&
      containsCategoryName(message, requestedCategoryName) &&
      normalizeCategoryName(requestedCategoryName) !==
        normalizeCategoryName(selectedMacro?.macroName ?? "")
        ? {
            name: requestedCategoryName,
            movementType: "EXPENSE" as const,
            parentMacroId: selectedMacroId,
          }
        : null;
    const draftCreationBlocked = await blockDraftCreationIfProposalActive();
    if (draftCreationBlocked) return draftCreationBlocked;
    await persistCategoryDraft(
      context,
      {
        selectedMacroId,
        suggestedCategoryId: categoryDecision.kind === "SUGGEST" ? categoryDecision.category.id : null,
          categoryChoices: categoryDecision.kind === "AMBIGUOUS" ? categoryDecision.choices : undefined,
        pendingCategoryCreation,
        expense: toCategoryExpensePayload(proposal.input),
      },
      "CREATE_EXPENSE",
    );
    if (categoryDecision.kind === "AMBIGUOUS") return clarification(["categoryId"], categoryChoicePrompt(categoryDecision.choices));
    if (pendingCategoryCreation && selectedMacro) {
      return categoryCreationClarification(
        selectedMacro.macroName,
        pendingCategoryCreation.name,
      );
    }
    if (categoryDecision.kind === "SUGGEST") {
      return suggestedCategoryClarification(categoryDecision.category);
    }
    return categoryClarification(
      context,
      selectedMacro
        ? `Reconocí la categoría principal ${selectedMacro.macroName}. Elige la microcategoría:`
        : interpretation.categoryName
        ? "No tengo esa categoría disponible. Elige una de estas opciones:"
        : "Claro. ¿En qué categoría lo quieres registrar?",
      "EXPENSE",
      selectedMacroId,
    );
  }
  const proposalInput = {
    ...proposal.input,
    categoryId: category?.id ?? null,
  };
  const result = await createExpenseTool(context, proposalInput);
  return createdExpenseResult(result, proposalInput, category);
}
