import {
  eventArguments,
  type WhatsAppEventFence,
} from "@/modules/whatsapp/whatsapp-event.repository";
import { getSupabaseAdminClient } from "@/infrastructure/database/client";
import { createSupabaseAuthServerClient } from "@/infrastructure/auth/supabase-server.client";
import type { ExpenseCreatePersistenceInput } from "@/modules/expenses/expense.repository";
import type { ExpenseSource } from "@/modules/expenses/expense.types";
import type { IncomeCreatePersistenceInput } from "@/modules/incomes/income.repository";
import type {
  PendingIncomeProposal,
  PendingIncomeProposalPayload,
  PendingProposal,
  PendingExpenseProposal,
  PendingExpenseProposalPayload,
} from "./agent.types";
import type { PersistenceDiagnosticContext } from "@/infrastructure/database/persistence-diagnostic";

type RepositoryErrorKind = "ACCOUNT_NOT_ELIGIBLE" | "CONFLICT" | "VERSION_CONFLICT" | "PERSISTENCE";

export class PendingProposalRepositoryError extends Error {
  readonly kind: RepositoryErrorKind;
  readonly persistenceDiagnostic: PersistenceDiagnosticContext;

  constructor(
    kind: RepositoryErrorKind,
    message: string,
    cause: unknown,
    operation: string,
    tableOrRpc: string,
  ) {
    super(message, { cause });
    this.name = "PendingProposalRepositoryError";
    this.kind = kind;
    this.persistenceDiagnostic = {
      repository: "pending_proposal_repository",
      operation,
      database: "supabase",
      tableOrRpc,
    };
  }
}

interface PendingProposalRow {
  id: string;
  household_id: string;
  conversation_key: string;
  actor_member_id: string | null;
  source: ExpenseSource | null;
  operation_type: "CREATE_EXPENSE" | "CREATE_INCOME";
  payload: PendingExpenseProposalPayload | PendingIncomeProposalPayload;
  status: "AWAITING_CONFIRMATION" | "COMPLETED" | "REJECTED";
  created_at: string;
  updated_at: string;
  version: unknown;
  resolved_at: string | null;
  expense_id: string | null;
  income_id: string | null;
}

function mapRow(row: PendingProposalRow): PendingProposal {
  const version = parseProposalVersion(row.version);
  const actorMemberId = row.actor_member_id ?? row.payload.actorMemberId;
  const source = row.source ?? row.payload.source;
  if (!actorMemberId || !source) {
    throw new PendingProposalRepositoryError(
      "PERSISTENCE",
      "Pending proposal ownership is incomplete.",
      null,
      "map_pending_proposal",
      "tb_pending_proposals",
    );
  }
  if (row.operation_type === "CREATE_INCOME") {
    return {
      id: row.id,
      householdId: row.household_id,
      conversationKey: row.conversation_key,
      operationType: row.operation_type,
      payload: {
        ...publicPayload(row.payload),
        actorMemberId,
        source,
      } as PendingIncomeProposalPayload,
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      version,
      resolvedAt: row.resolved_at ?? null,
      expenseId: row.expense_id ?? null,
      incomeId: row.income_id ?? null,
    } satisfies PendingIncomeProposal;
  }
  return {
    id: row.id,
    householdId: row.household_id,
    conversationKey: row.conversation_key,
    operationType: row.operation_type,
    payload: {
      ...publicPayload(row.payload),
      actorMemberId,
      source,
    } as PendingExpenseProposalPayload,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    version,
    resolvedAt: row.resolved_at ?? null,
    expenseId: row.expense_id ?? null,
    incomeId: row.income_id ?? null,
  } satisfies PendingExpenseProposal;
}

function parseProposalVersion(value: unknown): string {
  if (typeof value === "string" && /^[1-9][0-9]*$/.test(value)) return value;
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) {
    return String(value);
  }
  throw new PendingProposalRepositoryError(
    "PERSISTENCE",
    "Pending proposal version is missing or cannot be represented safely.",
    null,
    "map_pending_proposal_version",
    "tb_pending_proposals",
  );
}

function persistenceError(
  operation: string,
  error: unknown,
  tableOrRpc?: string,
): PendingProposalRepositoryError {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code)
      : "";
  if (code === "42501" && typeof error === "object" && error !== null
      && "details" in error && error.details === "HOUSEMATE_FINANCIAL_ELIGIBILITY_V1") {
    return new PendingProposalRepositoryError("ACCOUNT_NOT_ELIGIBLE", "Financial access is unavailable.", error, operation, tableOrRpc ?? pendingProposalTableOrRpc(operation));
  }
  if (
    code === "40001" &&
    (tableOrRpc === "fn_update_web_pending_proposal" ||
      tableOrRpc === "fn_compensate_web_pending_proposal" ||
      tableOrRpc === "fn_confirm_web_pending_expense" ||
      tableOrRpc === "fn_confirm_web_pending_income")
  ) {
    return new PendingProposalRepositoryError(
      "VERSION_CONFLICT",
      `Pending proposal version changed during ${operation}.`,
      error,
      operation,
      tableOrRpc,
    );
  }
  if (code === "23505" || code === "40001") {
    return new PendingProposalRepositoryError(
      "CONFLICT",
      `Pending proposal conflict during ${operation}.`,
      error,
      operation,
      tableOrRpc ?? pendingProposalTableOrRpc(operation),
    );
  }
  return new PendingProposalRepositoryError(
    "PERSISTENCE",
    `Pending proposal persistence failed during ${operation}.`,
    error,
    operation,
    tableOrRpc ?? pendingProposalTableOrRpc(operation),
  );
}

export type WebProposalConfirmationSnapshot =
  | {
      operationType: "CREATE_EXPENSE";
      persistence: ExpenseCreatePersistenceInput;
    }
  | {
      operationType: "CREATE_INCOME";
      persistence: IncomeCreatePersistenceInput;
    };

const WEB_CONFIRMATION_PAYLOAD_KEY = "_web_confirmation";

function publicPayload(
  payload: PendingExpenseProposalPayload | PendingIncomeProposalPayload,
): PendingExpenseProposalPayload | PendingIncomeProposalPayload {
  const { [WEB_CONFIRMATION_PAYLOAD_KEY]: _privateSnapshot, ...visiblePayload } =
    payload as unknown as Record<string, unknown>;
  return visiblePayload as unknown as
    | PendingExpenseProposalPayload
    | PendingIncomeProposalPayload;
}

function storagePayload(
  payload: PendingExpenseProposalPayload | PendingIncomeProposalPayload,
  snapshot?: WebProposalConfirmationSnapshot,
): PendingExpenseProposalPayload | PendingIncomeProposalPayload {
  const visiblePayload = publicPayload(payload) as unknown as Record<string, unknown>;
  if (!snapshot) {
    return visiblePayload as unknown as
      | PendingExpenseProposalPayload
      | PendingIncomeProposalPayload;
  }
  if (snapshot.operationType === "CREATE_EXPENSE" && !("expense" in payload)) {
    throw persistenceError("store Web proposal confirmation", new Error("Snapshot operation mismatch"));
  }
  if (snapshot.operationType === "CREATE_INCOME" && !("income" in payload)) {
    throw persistenceError("store Web proposal confirmation", new Error("Snapshot operation mismatch"));
  }
  if (payload.source !== "WEB") {
    throw persistenceError("store Web proposal confirmation", new Error("Snapshot source mismatch"));
  }
  const presented = "expense" in payload ? payload.expense : payload.income;
  return {
    ...visiblePayload,
    [WEB_CONFIRMATION_PAYLOAD_KEY]: {
      presented,
      persistence: snapshot.persistence,
    },
  } as unknown as PendingExpenseProposalPayload | PendingIncomeProposalPayload;
}

function pendingProposalTableOrRpc(operation: string): string {
  if (operation === "confirm expense") {
    return "fn_confirm_pending_expense_eligible";
  }
  if (operation === "confirm income") {
    return "fn_confirm_pending_income_eligible";
  }
  if (operation === "reject proposal") {
    return "fn_reject_pending_proposal";
  }
  return "tb_pending_proposals";
}

async function callWebProposalRpc(
  rpcName: string,
  args: Record<string, unknown>,
  operation: string,
): Promise<unknown> {
  try {
    const client = await createSupabaseAuthServerClient();
    const { data, error } = await client.rpc(rpcName, args);
    if (error) throw persistenceError(operation, error, rpcName);
    return data;
  } catch (error) {
    if (error instanceof PendingProposalRepositoryError) throw error;
    throw persistenceError(operation, error, rpcName);
  }
}

function requireProposalRow(data: unknown, operation: string, rpcName: string): PendingProposalRow {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw persistenceError(operation, new Error("Invalid RPC result"), rpcName);
  }
  return data as PendingProposalRow;
}

export async function createPendingProposal(input: {
  id?: string;
  householdId: string;
  conversationKey: string;
  operationType: "CREATE_EXPENSE" | "CREATE_INCOME";
  payload: PendingExpenseProposalPayload | PendingIncomeProposalPayload;
  webConfirmationSnapshot?: WebProposalConfirmationSnapshot;
  whatsappLease?: {
    userId: string;
    leaseId: string;
    epoch: number;
    event?: WhatsAppEventFence;
  };
}): Promise<PendingExpenseProposal> {
  if (input.payload.source === "WHATSAPP") {
    if (!input.id || !input.whatsappLease) {
      throw persistenceError("create WhatsApp proposal", new Error("Missing execution lease"));
    }
    const { data, error } = await getSupabaseAdminClient().rpc(
      "fn_create_whatsapp_proposal_event",
      {
        p_id: input.id,
        p_conversation_key: input.conversationKey,
        p_operation_type: input.operationType,
        p_payload: input.payload,
        ...eventArguments(input.whatsappLease.event as WhatsAppEventFence),
      },
    );
    if (error || !data || typeof data !== "object" || Array.isArray(data)) {
      throw persistenceError("create WhatsApp proposal", error ?? new Error("Invalid RPC result"));
    }
    return mapRow(data as PendingProposalRow) as PendingExpenseProposal;
  }
  if (input.payload.source !== "WEB" || !input.webConfirmationSnapshot) {
    throw persistenceError(
      "create proposal",
      new Error("Only authenticated Web or fenced WhatsApp proposals are supported"),
    );
  }
  const data = await callWebProposalRpc(
    "fn_create_web_pending_proposal",
    {
      p_household_id: input.householdId,
      p_conversation_key: input.conversationKey,
      p_operation_type: input.operationType,
      p_payload: storagePayload(input.payload, input.webConfirmationSnapshot),
    },
    "create Web proposal",
  );
  return mapRow(requireProposalRow(data, "create Web proposal", "fn_create_web_pending_proposal")) as PendingExpenseProposal;
}

export async function createPendingIncomeProposal(input: {
  id?: string;
  householdId: string;
  conversationKey: string;
  payload: PendingIncomeProposalPayload;
  webConfirmationSnapshot?: WebProposalConfirmationSnapshot;
  whatsappLease?: {
    userId: string;
    leaseId: string;
    epoch: number;
    event?: WhatsAppEventFence;
  };
}): Promise<PendingIncomeProposal> {
  const proposal = await createPendingProposal({
    ...input,
    operationType: "CREATE_INCOME",
  });
  return proposal as unknown as PendingIncomeProposal;
}

export async function updatePendingProposalConditionally(input: {
  id: string;
  householdId: string;
  conversationKey: string;
  actorMemberId: string;
  source: ExpenseSource;
  operationType: "CREATE_EXPENSE" | "CREATE_INCOME";
  payload: PendingExpenseProposalPayload | PendingIncomeProposalPayload;
  webConfirmationSnapshot?: WebProposalConfirmationSnapshot;
  expectedVersion?: string;
  expectedUpdatedAt?: string;
  whatsappLease?: {
    userId: string;
    leaseId: string;
    epoch: number;
    event?: WhatsAppEventFence;
  };
}): Promise<PendingProposal | null> {
  if (input.source === "WHATSAPP") {
    if (!input.whatsappLease || !input.expectedUpdatedAt) {
      throw persistenceError("update WhatsApp proposal", new Error("Missing execution lease"));
    }
    const { data, error } = await getSupabaseAdminClient().rpc(
      "fn_update_whatsapp_proposal_event",
      {
        p_id: input.id,
        p_conversation_key: input.conversationKey,
        p_operation_type: input.operationType,
        p_payload: input.payload,
        p_expected_updated_at: input.expectedUpdatedAt,
        ...eventArguments(input.whatsappLease.event as WhatsAppEventFence),
      },
    );
    if (error) throw persistenceError("update WhatsApp proposal", error);
    if (!data) return null;
    if (typeof data !== "object" || Array.isArray(data)) {
      throw persistenceError("update WhatsApp proposal", new Error("Invalid RPC result"));
    }
    return mapRow(data as PendingProposalRow);
  }
  if (input.source !== "WEB" || !input.webConfirmationSnapshot || !input.expectedVersion) {
    throw persistenceError(
      "update proposal",
      new Error("Only authenticated Web or fenced WhatsApp proposals are supported"),
    );
  }
  const data = await callWebProposalRpc(
    "fn_update_web_pending_proposal",
    {
      p_proposal_id: input.id,
      p_household_id: input.householdId,
      p_conversation_key: input.conversationKey,
      p_operation_type: input.operationType,
      p_expected_version: input.expectedVersion,
      p_payload: storagePayload(input.payload, input.webConfirmationSnapshot),
    },
    "update Web proposal",
  );
  return data ? mapRow(requireProposalRow(data, "update Web proposal", "fn_update_web_pending_proposal")) : null;
}

export async function findPendingProposal(
  id: string,
  householdId: string,
  conversationKey: string,
  source: ExpenseSource,
): Promise<PendingExpenseProposal | null> {
  if (source === "WEB") {
    const data = await callWebProposalRpc(
      "fn_get_web_pending_proposal",
      {
        p_proposal_id: id,
        p_household_id: householdId,
        p_conversation_key: conversationKey,
        p_operation_type: "CREATE_EXPENSE",
      },
      "read Web proposal",
    );
    return data ? (mapRow(requireProposalRow(data, "read Web proposal", "fn_get_web_pending_proposal")) as PendingExpenseProposal) : null;
  }
  if (source !== "WHATSAPP") {
    throw persistenceError("read proposal", new Error("Receipt proposals have no authorized reader"));
  }
  const { data, error } = await getSupabaseAdminClient()
    .from("tb_pending_proposals")
    .select(
      "id,household_id,conversation_key,actor_member_id,source,operation_type,payload,status,created_at,updated_at,version::text,resolved_at,expense_id,income_id",
    )
    .eq("id", id)
    .eq("household_id", householdId)
    .eq("conversation_key", conversationKey)
    .eq("operation_type", "CREATE_EXPENSE")
    .eq("status", "AWAITING_CONFIRMATION")
    .maybeSingle();

  if (error) throw persistenceError("read", error);
  return data
    ? (mapRow(data as PendingProposalRow) as PendingExpenseProposal)
    : null;
}

export async function findPendingIncomeProposal(
  id: string,
  householdId: string,
  conversationKey: string,
  source: ExpenseSource,
): Promise<PendingIncomeProposal | null> {
  if (source === "WEB") {
    const data = await callWebProposalRpc(
      "fn_get_web_pending_proposal",
      {
        p_proposal_id: id,
        p_household_id: householdId,
        p_conversation_key: conversationKey,
        p_operation_type: "CREATE_INCOME",
      },
      "read Web income proposal",
    );
    return data ? (mapRow(requireProposalRow(data, "read Web income proposal", "fn_get_web_pending_proposal")) as PendingIncomeProposal) : null;
  }
  if (source !== "WHATSAPP") {
    throw persistenceError("read income proposal", new Error("Receipt proposals have no authorized reader"));
  }
  const { data, error } = await getSupabaseAdminClient()
    .from("tb_pending_proposals")
    .select(
      "id,household_id,conversation_key,actor_member_id,source,operation_type,payload,status,created_at,updated_at,version::text,resolved_at,expense_id,income_id",
    )
    .eq("id", id)
    .eq("household_id", householdId)
    .eq("conversation_key", conversationKey)
    .eq("operation_type", "CREATE_INCOME")
    .eq("status", "AWAITING_CONFIRMATION")
    .maybeSingle();

  if (error) throw persistenceError("read income", error);
  return data
    ? (mapRow(data as PendingProposalRow) as PendingIncomeProposal)
    : null;
}

export async function findWhatsAppProposalOperation(
  id: string,
  householdId: string,
  conversationKey: string,
  actorMemberId: string,
): Promise<PendingProposalRow["operation_type"] | null> {
  const { data, error } = await getSupabaseAdminClient()
    .from("tb_pending_proposals")
    .select("operation_type")
    .eq("id", id)
    .eq("household_id", householdId)
    .eq("conversation_key", conversationKey)
    .eq("actor_member_id", actorMemberId)
    .eq("source", "WHATSAPP")
    .maybeSingle();

  if (error) throw persistenceError("read WhatsApp proposal operation", error);
  return data?.operation_type ?? null;
}

export async function findPendingProposalForConversation(
  householdId: string,
  conversationKey: string,
  actorMemberId: string,
  source: PendingExpenseProposalPayload["source"],
): Promise<PendingProposal | null> {
  if (source === "WEB") {
    const data = await callWebProposalRpc(
      "fn_get_web_active_pending_proposal",
      { p_household_id: householdId, p_conversation_key: conversationKey },
      "read active Web proposal",
    );
    return data ? mapRow(requireProposalRow(data, "read active Web proposal", "fn_get_web_active_pending_proposal")) : null;
  }
  if (source !== "WHATSAPP") {
    throw persistenceError("read conversation proposal", new Error("Receipt proposals have no authorized reader"));
  }
  const { data, error } = await getSupabaseAdminClient()
    .from("tb_pending_proposals")
    .select(
      "id,household_id,conversation_key,actor_member_id,source,operation_type,payload,status,created_at,updated_at,version::text,resolved_at,expense_id,income_id",
    )
    .eq("household_id", householdId)
    .eq("conversation_key", conversationKey)
    .eq("actor_member_id", actorMemberId)
    .eq("source", source)
    .eq("status", "AWAITING_CONFIRMATION")
    .maybeSingle();

  if (error) throw persistenceError("read conversation", error);
  const proposal = data ? mapRow(data as PendingProposalRow) : null;
  if (
    !proposal ||
    proposal.payload.actorMemberId !== actorMemberId ||
    proposal.payload.source !== source
  ) {
    return null;
  }
  return proposal;
}

export async function findLatestTerminalProposalForConversation(
  householdId: string,
  conversationKey: string,
  actorMemberId: string,
  source: PendingExpenseProposalPayload["source"],
): Promise<PendingProposal | null> {
  if (source === "WEB") {
    const data = await callWebProposalRpc(
      "fn_get_web_latest_terminal_pending_proposal",
      { p_household_id: householdId, p_conversation_key: conversationKey },
      "read latest terminal Web proposal",
    );
    return data ? mapRow(requireProposalRow(data, "read latest terminal Web proposal", "fn_get_web_latest_terminal_pending_proposal")) : null;
  }
  if (source !== "WHATSAPP") {
    throw persistenceError("read terminal proposal", new Error("Receipt proposals have no authorized reader"));
  }
  const { data, error } = await getSupabaseAdminClient()
    .from("tb_pending_proposals")
    .select(
      "id,household_id,conversation_key,actor_member_id,source,operation_type,payload,status,created_at,updated_at,version::text,resolved_at,expense_id,income_id",
    )
    .eq("household_id", householdId)
    .eq("conversation_key", conversationKey)
    .eq("actor_member_id", actorMemberId)
    .eq("source", source);

  if (error) throw persistenceError("read terminal conversation", error);

  const terminalRows = (Array.isArray(data) ? data : [])
    .filter(
      (row) => row.status === "COMPLETED" || row.status === "REJECTED",
    )
    .filter(
      (row) =>
        row.payload.actorMemberId === actorMemberId &&
        row.payload.source === source,
    )
    .sort((left, right) => {
      const leftResolved = Date.parse(left.resolved_at ?? "");
      const rightResolved = Date.parse(right.resolved_at ?? "");
      return rightResolved - leftResolved;
    });

  return terminalRows[0] ? mapRow(terminalRows[0]) : null;
}

export type PendingExpenseConfirmationStatus =
  | "CREATED"
  | "ALREADY_COMPLETED"
  | "REJECTED"
  | "NOT_FOUND"
  | "INVALID_OPERATION";

export interface PendingExpenseConfirmationResult {
  status: PendingExpenseConfirmationStatus;
  expenseId: string | null;
}

function toExpenseRpcArguments(
  input: ExpenseCreatePersistenceInput,
): Record<string, unknown> {
  return {
    p_created_by: input.createdBy,
    p_paid_by: input.paidByMemberId,
    p_category_id: input.categoryId,
    p_receipt_id: input.receiptId,
    p_merchant: input.merchant,
    p_total_amount: input.totalAmount,
    p_expense_date: input.expenseDate,
    p_description: input.description,
    p_source: input.source,
    p_items: input.items.map((item) => ({
      name: item.name,
      quantity: item.quantity ?? null,
      unitPrice: item.unitPrice ?? null,
      totalAmount: item.totalAmount,
      categoryId: item.categoryId ?? null,
    })),
    p_distributions: input.distributions,
  };
}

function whatsappConfirmationArguments(
  input: Record<string, unknown>,
  event: WhatsAppEventFence | undefined,
  kind: "EXPENSE" | "INCOME",
) {
  const fields =
    kind === "EXPENSE"
      ? [
          "p_paid_by",
          "p_category_id",
          "p_receipt_id",
          "p_merchant",
          "p_total_amount",
          "p_expense_date",
          "p_description",
          "p_items",
          "p_distributions",
        ]
      : [
          "p_member_id",
          "p_amount",
          "p_income_date",
          "p_description",
          "p_category_id",
        ];
  return {
    ...eventArguments(event as WhatsAppEventFence),
    p_proposal_id: input.p_proposal_id,
    p_conversation_key: input.p_conversation_key,
    p_expected_updated_at: input.p_expected_updated_at,
    ...Object.fromEntries(fields.map((field) => [field, input[field] ?? null])),
  };
}

export async function confirmPendingExpense(input: {
  authUserId?: string;
  proposalId: string;
  householdId: string;
  conversationKey: string;
  actorMemberId: string;
  source: "WEB" | "WHATSAPP" | "RECEIPT";
  expectedVersion: string | null;
  expectedUpdatedAt: string | null;
  expense: ExpenseCreatePersistenceInput | null;
  whatsappLease?: {
    userId: string;
    leaseId: string;
    epoch: number;
    event?: WhatsAppEventFence;
  };
}): Promise<PendingExpenseConfirmationResult> {
  const rpcArguments: Record<string, unknown> = {
    p_proposal_id: input.proposalId,
    p_household_id: input.householdId,
    p_conversation_key: input.conversationKey,
    p_actor_member_id: input.actorMemberId,
    p_context_source: input.source,
    p_expected_updated_at: input.expectedUpdatedAt,
    p_auth_user_id: input.authUserId ?? null,
  };

  if (input.expense) {
    Object.assign(rpcArguments, toExpenseRpcArguments(input.expense));
  }
  if (input.source === "WHATSAPP") {
    if (!input.whatsappLease) {
      throw persistenceError("confirm WhatsApp expense", new Error("Missing execution lease"));
    }
    const eventInput = whatsappConfirmationArguments(
      rpcArguments,
      input.whatsappLease.event,
      "EXPENSE",
    );
    for (const key of Object.keys(rpcArguments)) delete rpcArguments[key];
    Object.assign(rpcArguments, eventInput);
  }

  let data: unknown;
  let error: unknown;
  if (input.source === "WHATSAPP") {
    const result = await getSupabaseAdminClient().rpc(
      "fn_confirm_whatsapp_expense_event",
      rpcArguments,
    );
    data = result.data;
    error = result.error;
  } else if (input.source === "WEB") {
    const rpcName = "fn_confirm_web_pending_expense";
    try {
      const client = await createSupabaseAuthServerClient();
      const result = await client.rpc(rpcName, {
        p_proposal_id: input.proposalId,
        p_household_id: input.householdId,
        p_expected_version: input.expectedVersion,
      });
      data = result.data;
      error = result.error;
    } catch (cause) {
      throw persistenceError("confirm expense", cause, rpcName);
    }
  } else {
    throw persistenceError(
      "confirm expense",
      new Error("Receipt proposal confirmation has no authorized caller"),
      "fn_confirm_web_pending_expense",
    );
  }

  if (error) throw persistenceError(
    "confirm expense",
    error,
    input.source === "WEB" ? "fn_confirm_web_pending_expense" : undefined,
  );
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    typeof (data as { status?: unknown }).status !== "string"
  ) {
    throw persistenceError("confirm expense", new Error("Invalid RPC result"));
  }

  const status = (data as { status: string }).status;
  if (
    status !== "CREATED" &&
    status !== "ALREADY_COMPLETED" &&
    status !== "REJECTED" &&
    status !== "NOT_FOUND" &&
    status !== "INVALID_OPERATION"
  ) {
    throw persistenceError("confirm expense", new Error("Unknown RPC status"));
  }

  const expenseId = (data as { expense_id?: unknown }).expense_id;
  if (expenseId !== undefined && expenseId !== null && typeof expenseId !== "string") {
    throw persistenceError("confirm expense", new Error("Invalid expense id"));
  }

  return {
    status,
    expenseId: typeof expenseId === "string" ? expenseId : null,
  };
}

export type PendingIncomeConfirmationStatus =
  | "CREATED"
  | "ALREADY_COMPLETED"
  | "REJECTED"
  | "NOT_FOUND"
  | "INVALID_OPERATION";

export interface PendingIncomeConfirmationResult {
  status: PendingIncomeConfirmationStatus;
  incomeId: string | null;
}

export type PendingProposalRejectionStatus =
  | "REJECTED"
  | "ALREADY_COMPLETED"
  | "NOT_FOUND"
  | "INVALID_OPERATION";

export interface PendingProposalRejectionResult {
  status: PendingProposalRejectionStatus;
  expenseId: string | null;
  incomeId: string | null;
}

function toIncomeRpcArguments(
  input: IncomeCreatePersistenceInput,
): Record<string, unknown> {
  return {
    p_created_by: input.createdBy,
    p_member_id: input.memberId,
    p_amount: input.amount,
    p_income_date: input.incomeDate,
    p_description: input.description,
    p_category_id: input.categoryId,
  };
}

export async function confirmPendingIncome(input: {
  authUserId?: string;
  proposalId: string;
  householdId: string;
  conversationKey: string;
  actorMemberId: string;
  source: "WEB" | "WHATSAPP" | "RECEIPT";
  expectedVersion: string | null;
  expectedUpdatedAt: string | null;
  income: IncomeCreatePersistenceInput | null;
  whatsappLease?: {
    userId: string;
    leaseId: string;
    epoch: number;
    event?: WhatsAppEventFence;
  };
}): Promise<PendingIncomeConfirmationResult> {
  const rpcArguments: Record<string, unknown> = {
    p_proposal_id: input.proposalId,
    p_household_id: input.householdId,
    p_conversation_key: input.conversationKey,
    p_actor_member_id: input.actorMemberId,
    p_context_source: input.source,
    p_expected_updated_at: input.expectedUpdatedAt,
    p_auth_user_id: input.authUserId ?? null,
  };

  if (input.income) {
    Object.assign(rpcArguments, toIncomeRpcArguments(input.income));
  }
  if (input.source === "WHATSAPP") {
    if (!input.whatsappLease) {
      throw persistenceError("confirm WhatsApp income", new Error("Missing execution lease"));
    }
    const eventInput = whatsappConfirmationArguments(
      rpcArguments,
      input.whatsappLease.event,
      "INCOME",
    );
    for (const key of Object.keys(rpcArguments)) delete rpcArguments[key];
    Object.assign(rpcArguments, eventInput);
  }

  let data: unknown;
  let error: unknown;
  if (input.source === "WHATSAPP") {
    const result = await getSupabaseAdminClient().rpc(
      "fn_confirm_whatsapp_income_event",
      rpcArguments,
    );
    data = result.data;
    error = result.error;
  } else if (input.source === "WEB") {
    const rpcName = "fn_confirm_web_pending_income";
    try {
      const client = await createSupabaseAuthServerClient();
      const result = await client.rpc(rpcName, {
        p_proposal_id: input.proposalId,
        p_household_id: input.householdId,
        p_expected_version: input.expectedVersion,
      });
      data = result.data;
      error = result.error;
    } catch (cause) {
      throw persistenceError("confirm income", cause, rpcName);
    }
  } else {
    throw persistenceError(
      "confirm income",
      new Error("Receipt proposal confirmation has no authorized caller"),
      "fn_confirm_web_pending_income",
    );
  }

  if (error) throw persistenceError(
    "confirm income",
    error,
    input.source === "WEB" ? "fn_confirm_web_pending_income" : undefined,
  );
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    typeof (data as { status?: unknown }).status !== "string"
  ) {
    throw persistenceError("confirm income", new Error("Invalid RPC result"));
  }

  const status = (data as { status: string }).status;
  if (
    status !== "CREATED" &&
    status !== "ALREADY_COMPLETED" &&
    status !== "REJECTED" &&
    status !== "NOT_FOUND" &&
    status !== "INVALID_OPERATION"
  ) {
    throw persistenceError("confirm income", new Error("Unknown RPC status"));
  }

  const incomeId = (data as { income_id?: unknown }).income_id;
  if (incomeId !== undefined && incomeId !== null && typeof incomeId !== "string") {
    throw persistenceError("confirm income", new Error("Invalid income id"));
  }

  return {
    status,
    incomeId: typeof incomeId === "string" ? incomeId : null,
  };
}

export async function rejectPendingProposal(input: {
  proposalId: string;
  householdId: string;
  conversationKey: string;
  actorMemberId: string;
  source: "WEB" | "WHATSAPP" | "RECEIPT";
  operationType: "CREATE_EXPENSE" | "CREATE_INCOME";
  whatsappLease?: {
    userId: string;
    leaseId: string;
    epoch: number;
    event?: WhatsAppEventFence;
  };
}): Promise<PendingProposalRejectionResult> {
  if (input.source === "WHATSAPP") {
    const lease = input.whatsappLease;
    if (!lease) {
      throw persistenceError("reject WhatsApp proposal", new Error("Missing execution lease"));
    }
    const { data, error } = await getSupabaseAdminClient().rpc(
      "fn_reject_whatsapp_proposal_event",
      {
        p_proposal_id: input.proposalId,
        p_conversation_key: input.conversationKey,
        p_operation_type: input.operationType,
        ...eventArguments(lease.event as WhatsAppEventFence),
      },
    );
    if (error) throw persistenceError("reject WhatsApp proposal", error);
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw persistenceError("reject WhatsApp proposal", new Error("Invalid RPC result"));
    }
    return mapRejectionResult(data as Record<string, unknown>);
  }

  if (input.source !== "WEB") {
    throw persistenceError(
      "reject proposal",
      new Error("Receipt proposal rejection has no authorized caller"),
      "fn_reject_web_pending_proposal",
    );
  }

  let data: unknown;
  let error: unknown;
  try {
    const client = await createSupabaseAuthServerClient();
    const result = await client.rpc("fn_reject_web_pending_proposal", {
      p_proposal_id: input.proposalId,
      p_household_id: input.householdId,
      p_operation_type: input.operationType,
    });
    data = result.data;
    error = result.error;
  } catch (cause) {
    throw persistenceError("reject proposal", cause, "fn_reject_web_pending_proposal");
  }

  if (error) throw persistenceError("reject proposal", error, "fn_reject_web_pending_proposal");
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    typeof (data as { status?: unknown }).status !== "string"
  ) {
    throw persistenceError("reject proposal", new Error("Invalid RPC result"));
  }

  const status = (data as { status: string }).status;
  if (
    status !== "REJECTED" &&
    status !== "ALREADY_COMPLETED" &&
    status !== "NOT_FOUND" &&
    status !== "INVALID_OPERATION"
  ) {
    throw persistenceError("reject proposal", new Error("Unknown RPC status"));
  }

  const expenseId = (data as { expense_id?: unknown }).expense_id;
  const incomeId = (data as { income_id?: unknown }).income_id;
  if (
    (expenseId !== undefined && expenseId !== null && typeof expenseId !== "string") ||
    (incomeId !== undefined && incomeId !== null && typeof incomeId !== "string")
  ) {
    throw persistenceError("reject proposal", new Error("Invalid proposal reference"));
  }

  return {
    status,
    expenseId: typeof expenseId === "string" ? expenseId : null,
    incomeId: typeof incomeId === "string" ? incomeId : null,
  };
}

function mapRejectionResult(
  data: Record<string, unknown>,
): PendingProposalRejectionResult {
  const status = data.status;
  if (
    status !== "REJECTED" &&
    status !== "ALREADY_COMPLETED" &&
    status !== "NOT_FOUND" &&
    status !== "INVALID_OPERATION"
  ) {
    throw persistenceError("reject proposal", new Error("Unknown RPC status"));
  }
  const expenseId = data.expense_id;
  const incomeId = data.income_id;
  if (
    (expenseId !== undefined && expenseId !== null && typeof expenseId !== "string") ||
    (incomeId !== undefined && incomeId !== null && typeof incomeId !== "string")
  ) {
    throw persistenceError("reject proposal", new Error("Invalid proposal reference"));
  }
  return {
    status,
    expenseId: typeof expenseId === "string" ? expenseId : null,
    incomeId: typeof incomeId === "string" ? incomeId : null,
  };
}

async function compensateWhatsAppProposal(
  id: string,
  conversationKey: string,
  operation: "CREATE_EXPENSE" | "CREATE_INCOME",
  event?: WhatsAppEventFence,
): Promise<void> {
  if (!event)
    throw persistenceError("compensate", new Error("Missing event fence"));
  const { data, error } = await getSupabaseAdminClient().rpc(
    "fn_compensate_whatsapp_proposal_event",
    {
      ...eventArguments(event),
      p_proposal_id: id,
      p_conversation_key: conversationKey,
      p_operation_type: operation,
    },
  );
  if (error || !data || !["REMOVED", "NOT_FOUND"].includes(data.status))
    throw persistenceError(
      "compensate",
      error ?? new Error("Proposal version conflict"),
    );
}

async function compensateWebProposal(
  id: string,
  householdId: string,
  conversationKey: string,
  operation: "CREATE_EXPENSE" | "CREATE_INCOME",
  expectedCreatedAt: string | undefined,
  expectedVersion: string | undefined,
): Promise<void> {
  if (!expectedCreatedAt || !expectedVersion) {
    throw persistenceError(
      "compensate Web proposal",
      new Error("Missing proposal creation version"),
      "fn_compensate_web_pending_proposal",
    );
  }
  const data = await callWebProposalRpc(
    "fn_compensate_web_pending_proposal",
    {
      p_proposal_id: id,
      p_household_id: householdId,
      p_conversation_key: conversationKey,
      p_operation_type: operation,
      p_expected_created_at: expectedCreatedAt,
      p_expected_version: expectedVersion,
    },
    "compensate Web proposal",
  );
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data)
  ) {
    throw persistenceError(
      "compensate Web proposal",
      new Error("Invalid proposal compensation result"),
      "fn_compensate_web_pending_proposal",
    );
  }
  const status = (data as { status?: string }).status;
  if (status === "VERSION_CONFLICT") {
    throw new PendingProposalRepositoryError(
      "VERSION_CONFLICT",
      "The proposal changed before compensation.",
      null,
      "compensate Web proposal",
      "fn_compensate_web_pending_proposal",
    );
  }
  if (status !== "REMOVED" && status !== "NOT_FOUND") {
    throw persistenceError(
      "compensate Web proposal",
      new Error("Unexpected proposal compensation result"),
      "fn_compensate_web_pending_proposal",
    );
  }
}

/**
 * Consumes a proposal atomically. The partial unique index prevents a second
 * active proposal for the same conversation, and this conditional delete
 * ensures that only one concurrent confirmation obtains the payload.
 */
export async function consumePendingProposal(
  id: string,
  householdId: string,
  conversationKey: string,
  source: ExpenseSource,
  event?: WhatsAppEventFence,
  expectedCreatedAt?: string,
  expectedVersion?: string,
): Promise<PendingExpenseProposal | null> {
  if (source === "WHATSAPP") {
    await compensateWhatsAppProposal(
      id,
      conversationKey,
      "CREATE_EXPENSE",
      event,
    );
    return null;
  }
  if (source !== "WEB") {
    throw persistenceError("compensate proposal", new Error("Receipt proposal compensation is unavailable"));
  }
  await compensateWebProposal(
    id,
    householdId,
    conversationKey,
    "CREATE_EXPENSE",
    expectedCreatedAt,
    expectedVersion,
  );
  return null;
}

export async function consumePendingIncomeProposal(
  id: string,
  householdId: string,
  conversationKey: string,
  source: ExpenseSource,
  event?: WhatsAppEventFence,
  expectedCreatedAt?: string,
  expectedVersion?: string,
): Promise<PendingIncomeProposal | null> {
  if (source === "WHATSAPP") {
    await compensateWhatsAppProposal(
      id,
      conversationKey,
      "CREATE_INCOME",
      event,
    );
    return null;
  }
  if (source !== "WEB") {
    throw persistenceError("compensate income proposal", new Error("Receipt proposal compensation is unavailable"));
  }
  await compensateWebProposal(
    id,
    householdId,
    conversationKey,
    "CREATE_INCOME",
    expectedCreatedAt,
    expectedVersion,
  );
  return null;
}

export async function restorePendingProposal(
  proposal: PendingExpenseProposal,
): Promise<void> {
  if (proposal.payload.source === "WHATSAPP")
    throw persistenceError(
      "restore",
      new Error("WhatsApp restoration is not permitted"),
    );
  const { error } = await getSupabaseAdminClient()
    .from("tb_pending_proposals")
    .insert({
      id: proposal.id,
      household_id: proposal.householdId,
      conversation_key: proposal.conversationKey,
      actor_member_id: proposal.payload.actorMemberId,
      source: proposal.payload.source,
      operation_type: proposal.operationType,
      payload: proposal.payload,
      status: proposal.status,
      created_at: proposal.createdAt,
      updated_at: proposal.updatedAt,
    });

  if (error) throw persistenceError("restore", error);
}

export async function restorePendingIncomeProposal(
  proposal: PendingIncomeProposal,
): Promise<void> {
  if (proposal.payload.source === "WHATSAPP")
    throw persistenceError(
      "restore income",
      new Error("WhatsApp restoration is not permitted"),
    );
  const { error } = await getSupabaseAdminClient()
    .from("tb_pending_proposals")
    .insert({
      id: proposal.id,
      household_id: proposal.householdId,
      conversation_key: proposal.conversationKey,
      actor_member_id: proposal.payload.actorMemberId,
      source: proposal.payload.source,
      operation_type: proposal.operationType,
      payload: proposal.payload,
      status: proposal.status,
      created_at: proposal.createdAt,
      updated_at: proposal.updatedAt,
    });

  if (error) throw persistenceError("restore income", error);
}
