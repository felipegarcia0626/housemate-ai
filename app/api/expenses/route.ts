import { resolveAuthenticatedContext } from "@/modules/context/authenticated-context.service";
import { AuthenticatedContextError } from "@/modules/context/authenticated-context.types";
import {
  createExpense,
  listExpensesCollection,
} from "@/modules/expenses/expense.service";
import {
  ExpenseCreatedNotHydratedError,
  ExpenseDomainError,
  type Expense,
  type ExpenseCreateInput,
  type ExpenseReadFilters,
} from "@/modules/expenses/expense.types";

const ALLOWED_QUERY_PARAMETERS = new Set([
  "from",
  "to",
  "categoryId",
  "memberId",
  "merchant",
  "minAmount",
  "maxAmount",
  "page",
  "pageSize",
  "search",
  "macroId",
  "sort",
  "sortDirection",
]);

function errorResponse(
  status: number,
  code:
    | "VALIDATION_ERROR"
    | "NOT_FOUND"
    | "INTERNAL_ERROR"
    | "UNAUTHENTICATED"
    | "APPLICATION_USER_NOT_FOUND"
    | "NO_ACTIVE_MEMBERSHIP"
    | "HOUSEHOLD_SELECTION_REQUIRED",
  message: string,
): Response {
  return Response.json({ error: { code, message } }, { status });
}

function invalidRequest(status: 400 | 422): Response {
  return errorResponse(status, "VALIDATION_ERROR", "Solicitud inválida.");
}

function contextErrorResponse(error: AuthenticatedContextError): Response {
  if (error.code === "ACCOUNT_NOT_ELIGIBLE") return Response.json({ error: { code: error.code, message: "Confirma tu correo para acceder a las finanzas." } }, { status: 403 });
  switch (error.code) {
    case "UNAUTHENTICATED":
      return errorResponse(401, "UNAUTHENTICATED", "Se requiere una sesión autenticada.");
    case "APPLICATION_USER_NOT_FOUND":
      return errorResponse(403, "APPLICATION_USER_NOT_FOUND", "La identidad autenticada no tiene acceso a la aplicación.");
    case "NO_ACTIVE_MEMBERSHIP":
      return errorResponse(403, "NO_ACTIVE_MEMBERSHIP", "La identidad autenticada no tiene un hogar activo.");
    case "HOUSEHOLD_SELECTION_REQUIRED":
      return errorResponse(409, "HOUSEHOLD_SELECTION_REQUIRED", "Debes seleccionar un hogar antes de continuar.");
    default:
      return errorResponse(500, "INTERNAL_ERROR", "No fue posible completar la operación.");
  }
}

function hasUnsupportedOrRepeatedParameters(
  searchParams: URLSearchParams,
): boolean {
  for (const name of new Set(searchParams.keys())) {
    if (
      !ALLOWED_QUERY_PARAMETERS.has(name) ||
      searchParams.getAll(name).length !== 1
    ) {
      return true;
    }
  }

  return false;
}

function buildFilters(searchParams: URLSearchParams): ExpenseReadFilters {
  const filters: ExpenseReadFilters = {};

  const stringFilters = [
    "from",
    "to",
    "categoryId",
    "memberId",
    "merchant",
    "search",
    "macroId",
  ] as const;

  for (const name of stringFilters) {
    const value = searchParams.get(name);

    if (value !== null) {
      filters[name] = value;
    }
  }

  const sort = searchParams.get("sort");
  const sortDirection = searchParams.get("sortDirection");
  if (sort !== null) {
    filters.sort = sort as "date" | "amount" | "merchant";
  }
  if (sortDirection !== null) {
    filters.sortDirection = sortDirection as "asc" | "desc";
  }

  const minAmount = searchParams.get("minAmount");
  const maxAmount = searchParams.get("maxAmount");
  const page = searchParams.get("page");
  const pageSize = searchParams.get("pageSize");

  if (minAmount !== null) {
    filters.minAmount = Number(minAmount);
  }
  if (maxAmount !== null) {
    filters.maxAmount = Number(maxAmount);
  }
  if (page !== null) {
    filters.page = Number(page);
  }
  if (pageSize !== null) {
    filters.pageSize = Number(pageSize) as 25 | 50 | 100;
  }

  return filters;
}

const CREATE_FIELDS = new Set([
  "automaticAssignment",
  "merchant",
  "description",
  "totalAmount",
  "expenseDate",
  "paidByMemberId",
  "categoryId",
  "receiptId",
  "items",
  "splits",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertAllowedFields(
  value: Record<string, unknown>,
  allowed: ReadonlySet<string>,
): void {
  if (Object.keys(value).some((field) => !allowed.has(field))) {
    throw new Error("unsupported field");
  }
}

function parseCreateInput(
  body: unknown,
  createdBy: string,
): ExpenseCreateInput {
  if (!isRecord(body)) {
    throw new Error("body must be an object");
  }

  assertAllowedFields(body, CREATE_FIELDS);

  const automatic = body.automaticAssignment === true;
  if (body.automaticAssignment !== undefined && !automatic) throw new Error("invalid automatic assignment");
  if (automatic && ("paidByMemberId" in body || "splits" in body)) throw new Error("conflicting assignment");
  for (const field of automatic ? ["totalAmount", "expenseDate"] : ["totalAmount", "expenseDate", "paidByMemberId", "splits"]) {
    if (!Object.hasOwn(body, field)) throw new Error("missing required field");
  }

  const items = body.items;
  if (items !== undefined) {
    if (!Array.isArray(items)) {
      throw new Error("items must be an array");
    }

    for (const item of items) {
      if (!isRecord(item)) {
        throw new Error("item must be an object");
      }
      assertAllowedFields(
        item,
        new Set(["name", "quantity", "unitPrice", "totalPrice", "categoryId"]),
      );
      if (!Object.hasOwn(item, "name") || !Object.hasOwn(item, "totalPrice")) {
        throw new Error("item fields are incomplete");
      }
    }
  }

  const splits = automatic ? [{ memberId: createdBy, percentage: 100 }] : body.splits;
  if (!Array.isArray(splits)) {
    throw new Error("splits must be an array");
  }

  for (const split of splits) {
    if (!isRecord(split)) {
      throw new Error("split must be an object");
    }
    assertAllowedFields(split, new Set(["memberId", "percentage"]));
    if (
      !Object.hasOwn(split, "memberId") ||
      !Object.hasOwn(split, "percentage")
    ) {
      throw new Error("split fields are incomplete");
    }
  }

  return {
    createdBy,
    automaticAssignment: automatic ? true : undefined,
    paidByMemberId: automatic ? createdBy : body.paidByMemberId as string,
    categoryId: (body.categoryId as string | null | undefined) ?? null,
    receiptId: (body.receiptId as string | null | undefined) ?? null,
    merchant: (body.merchant as string | null | undefined) ?? null,
    totalAmount: body.totalAmount as number,
    expenseDate: body.expenseDate as string,
    description: (body.description as string | null | undefined) ?? null,
    source: "WEB",
    items: (items as Array<Record<string, unknown>> | undefined)?.map(
      (item) => ({
        name: item.name as string,
        quantity: (item.quantity as number | null | undefined) ?? null,
        unitPrice: (item.unitPrice as number | null | undefined) ?? null,
        totalAmount: item.totalPrice as number,
        categoryId: (item.categoryId as string | null | undefined) ?? null,
      }),
    ),
    splits: splits.map((split) => ({
      householdMemberId: split.memberId as string,
      percentage: split.percentage as number,
    })),
  };
}

function publicExpense(expense: Expense) {
  return {
    id: expense.id,
    createdBy: expense.createdBy,
    paidByMemberId: expense.paidByMemberId,
    merchant: expense.merchant,
    description: expense.description,
    totalAmount: expense.totalAmount,
    expenseDate: expense.expenseDate,
    status: expense.status,
    category: expense.category,
    items: expense.items.map((item) => ({
      name: item.name,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      totalPrice: item.totalAmount,
      category: item.category,
    })),
    splits: expense.distributions.map((distribution) => ({
      memberId: distribution.householdMemberId,
      percentage: distribution.percentage,
      amount: distribution.amount,
    })),
  };
}

function invalidJson(): Response {
  return invalidRequest(422);
}

export async function GET(request: Request): Promise<Response> {
  const searchParams = new URL(request.url).searchParams;

  if (hasUnsupportedOrRepeatedParameters(searchParams)) {
    return invalidRequest(400);
  }

  if (
    searchParams.get("minAmount") === "" ||
    searchParams.get("maxAmount") === ""
  ) {
    return invalidRequest(422);
  }

  const filters = buildFilters(searchParams);

  try {
    const context = await resolveAuthenticatedContext();
    const result = await listExpensesCollection(
      { ...context, actorMemberId: context.memberId },
      filters,
    );

    return Response.json(result);
  } catch (error) {
    if (error instanceof AuthenticatedContextError) {
      return contextErrorResponse(error);
    }
    if (error instanceof ExpenseDomainError) {
      if (error.code === "ACCOUNT_NOT_ELIGIBLE") return Response.json({ error: { code: error.code, message: "Confirma tu correo para acceder a las finanzas." } }, { status: 403 });
      if (error.code === "VALIDATION_ERROR") {
        return invalidRequest(422);
      }
      if (error.code === "NOT_FOUND" || error.code === "HOUSEHOLD_MISMATCH") {
        return errorResponse(404, "NOT_FOUND", "Recurso no encontrado.");
      }
    }

    return errorResponse(
      500,
      "INTERNAL_ERROR",
      "No fue posible completar la operación.",
    );
  }
}

export async function POST(request: Request): Promise<Response> {
  if (new URL(request.url).search.length > 1) {
    return invalidRequest(400);
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return invalidJson();
  }

  try {
    const context = await resolveAuthenticatedContext();
    const expectedHousehold = request.headers.get("X-HouseMate-Expected-Household");
    if (expectedHousehold && expectedHousehold !== context.householdId) {
      return Response.json({ error: { code: "HOUSEHOLD_CHANGED", message: "El hogar activo cambió. Vuelve a abrir el formulario." } }, { status: 409 });
    }
    const input = parseCreateInput(body, context.memberId);
    const expense = await createExpense(
      { ...context, actorMemberId: context.memberId },
      input,
    );

    return Response.json({ data: publicExpense(expense) }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthenticatedContextError) {
      return contextErrorResponse(error);
    }
    const possibleExpenseId =
      typeof error === "object" && error !== null && "expenseId" in error
        ? (error as { expenseId?: unknown }).expenseId
        : undefined;
    if (
      (error instanceof ExpenseCreatedNotHydratedError ||
        (error instanceof ExpenseDomainError &&
          error.code === "CREATED_NOT_HYDRATED")) &&
      typeof possibleExpenseId === "string"
    ) {
      return Response.json(
        {
          error: {
            code: "CREATED_NOT_HYDRATED",
            message: "El Expense fue creado pero no pudo cargarse.",
            expenseId: possibleExpenseId,
          },
        },
        { status: 202 },
      );
    }

    if (error instanceof ExpenseDomainError) {
      if (error.code === "ACCOUNT_NOT_ELIGIBLE") return Response.json({ error: { code: error.code, message: "Confirma tu correo para acceder a las finanzas." } }, { status: 403 });
      if (error.code === "VALIDATION_ERROR") return invalidRequest(422);
      if (error.code === "NOT_FOUND" || error.code === "HOUSEHOLD_MISMATCH") {
        return errorResponse(404, "NOT_FOUND", "Recurso no encontrado.");
      }
    }

    if (error instanceof Error && error.message === "unsupported field") {
      return invalidRequest(400);
    }

    if (
      error instanceof Error &&
      /missing|must be|incomplete|object|array/.test(error.message)
    ) {
      return invalidRequest(422);
    }

    return errorResponse(
      500,
      "INTERNAL_ERROR",
      "No fue posible completar la operación.",
    );
  }
}
