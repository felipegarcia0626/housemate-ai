import type {
  ExpenseCreateInput,
  Expense,
  ExpenseListItem,
  ExpenseSource,
} from "@/modules/expenses/expense.types";
import type {
  Income,
  IncomeCreateInput,
  IncomeListResult,
} from "@/modules/incomes/income.types";
import type { BalanceResult } from "@/modules/expenses/balance.types";
import type { Category } from "@/modules/categories/category.types";
import type { SharingRule } from "@/modules/sharing-rules/sharing-rule.types";
import type { PeriodFinancialSummary } from "./tools/get-period-financial-summary.tool";
import type { PeriodExpenseCategorySummary } from "@/modules/dashboard/dashboard.types";
import type { AgentPersonalReport } from "@/modules/personal-finances/agent-personal-finance.contract";

export interface AgentContext {
  /** Auth identity supplied only by the controlled Web channel. */
  authUserId?: string;
  householdId: string;
  actorMemberId: string;
  conversationKey: string;
  source: ExpenseSource;
  /** Structural personal-household perspective, resolved by a trusted channel. */
  personal?: boolean;
  householdName?: string;
  /** Trusted channel execution guard. Never included in model input or schemas. */
  whatsappExecution?: {
    event?: import("@/modules/whatsapp/whatsapp-event.repository").WhatsAppEventFence;
    userId: string;
    leaseId: string;
    epoch: number;
    assertCurrent: () => Promise<void>;
  };
}

export interface ConversationIdentity {
  conversationKey: string;
}

export type ExpenseProposalInput = Omit<
  ExpenseCreateInput,
  "createdBy" | "source"
>;

export interface PendingCorrection {
  changes: import("@/infrastructure/openai/openai.adapter").CorrectionChange[];
  field: import("@/infrastructure/openai/openai.adapter").CorrectionField;
  prompt: string;
  macroId?: string;
  categoryChoices?: import("@/modules/categories/category-resolution").CategoryChoice[];
  awaitingField?: boolean;
}

export interface PendingExpenseProposalPayload {
  actorMemberId: string;
  source: ExpenseSource;
  /** Identifies the AgentDraft that originated this proposal, when applicable. */
  draftId?: string;
  expense: ExpenseProposalInput & { pendingCorrection?: PendingCorrection };
}

export interface PendingExpenseProposal {
  id: string;
  householdId: string;
  conversationKey: string;
  operationType: "CREATE_EXPENSE";
  payload: PendingExpenseProposalPayload;
  status: PendingProposalStatus;
  resolvedAt: string | null;
  expenseId: string | null;
  incomeId: string | null;
  createdAt: string;
  updatedAt: string;
  version: string;
}

export interface PendingIncomeProposalPayload {
  actorMemberId: string;
  source: ExpenseSource;
  /** Identifies the AgentDraft that originated this proposal, when applicable. */
  draftId?: string;
  income: IncomeCreateInput & { pendingCorrection?: PendingCorrection };
}

export interface PendingIncomeProposal {
  id: string;
  householdId: string;
  conversationKey: string;
  operationType: "CREATE_INCOME";
  payload: PendingIncomeProposalPayload;
  status: PendingProposalStatus;
  resolvedAt: string | null;
  expenseId: string | null;
  incomeId: string | null;
  createdAt: string;
  updatedAt: string;
  version: string;
}

export type PendingProposalStatus =
  | "AWAITING_CONFIRMATION"
  | "COMPLETED"
  | "REJECTED";

export type PendingProposal = PendingExpenseProposal | PendingIncomeProposal;

export interface ExpenseProposalResult {
  proposalId: string;
  status: "AWAITING_CONFIRMATION";
}

export interface AgentExpenseProposalPresentation {
  totalAmount: number;
  expenseDate: string;
  description?: string | null;
  categoryId?: string | null;
  categoryPath?: string | null;
  merchant?: string | null;
  paidByMemberId: string;
  splits?: Array<{ householdMemberId: string; percentage: number }>;
}

export interface AgentIncomeProposalPresentation {
  amount: number;
  incomeDate: string;
  description?: string | null;
  categoryId?: string | null;
  categoryPath?: string | null;
  memberId: string;
}

export type AgentProposalPresentationPayload =
  | { expense: AgentExpenseProposalPresentation }
  | { income: AgentIncomeProposalPresentation };

export interface ExpenseConfirmationResult {
  proposalId: string;
  status: "CONFIRMED";
  expenseId: string;
  expense: Expense;
}

export interface ExpenseRejectionResult {
  proposalId: string;
  status: "REJECTED";
}

export interface IncomeProposalResult {
  proposalId: string;
  status: "AWAITING_CONFIRMATION";
}

/** Internal creation version used only for compare-and-delete compensation. */
export interface PendingProposalCreationResult {
  proposalId: string;
  status: "AWAITING_CONFIRMATION";
  createdAt: string;
  updatedAt: string;
  version: string;
}

export interface IncomeConfirmationResult {
  proposalId: string;
  status: "CONFIRMED" | "ALREADY_COMPLETED";
  incomeId: string;
  income: Income | null;
}

export interface IncomeRejectionResult {
  proposalId: string;
  status: "REJECTED";
}

export type AgentDomainErrorCode =
  | "ACCOUNT_NOT_ELIGIBLE"
  | "VALIDATION_ERROR"
  | "NOT_FOUND"
  | "HOUSEHOLD_MISMATCH"
  | "PENDING_PROPOSAL_EXISTS"
  | "PROPOSAL_NOT_AVAILABLE"
  | "INTERPRETATION_ERROR"
  | "PERSISTENCE_ERROR";

export class AgentDomainError extends Error {
  readonly code: AgentDomainErrorCode;

  constructor(code: AgentDomainErrorCode, message: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "AgentDomainError";
    this.code = code;
  }
}

export interface AgentMessageInput {
  message: string;
  proposalId?: string;
  proposalVersion?: string | null;
  presentedProposalId?: string | null;
}

export interface AgentClarificationResult {
  type: "CLARIFICATION_REQUIRED";
  missingFields: string[];
  message: string;
  options?: Array<{ name: string }>;
}

export interface AgentProposalMessageResult extends ExpenseProposalResult {
  budgetNotice?: string;
  budgetCard?: BudgetCard;
  proposalVersion?: string;
  type: "PROPOSAL_CREATED";
  operationType: "CREATE_EXPENSE" | "CREATE_INCOME";
  payload: AgentProposalPresentationPayload;
}

export interface AgentProposalUpdatedMessageResult {
  budgetNotice?: string;
  budgetCard?: BudgetCard;
  proposalVersion?: string;
  message?: string;
  type: "PROPOSAL_UPDATED";
  proposalId: string;
  operationType: "CREATE_EXPENSE" | "CREATE_INCOME";
  status: "AWAITING_CONFIRMATION";
  payload: PendingExpenseProposalPayload | PendingIncomeProposalPayload;
}

export interface AgentConfirmedMessageResult extends ExpenseConfirmationResult {
  type: "CONFIRMED";
  message?: string;
}

export interface AgentIncomeConfirmedMessageResult extends IncomeConfirmationResult {
  type: "CONFIRMED";
  message?: string;
}

export interface AgentRejectedMessageResult extends ExpenseRejectionResult {
  type: "REJECTED";
  message?: string;
}

export interface AgentUnsupportedMessageResult {
  type: "UNSUPPORTED";
  message: string;
}

export interface AgentInterpretationErrorResult {
  type: "ERROR";
  code: "INTERPRETATION_ERROR";
  message: string;
}

export type AgentReadOperation =
  | "GET_BUDGET"
  | "GET_PERSONAL_FINANCES"
  | "GET_PERIOD_FINANCIAL_SUMMARY"
  | "GET_PERIOD_EXPENSE_CATEGORY_SUMMARY"
  | "GET_EXPENSES"
  | "GET_INCOMES"
  | "GET_BALANCE"
  | "GET_CATEGORIES"
  | "GET_SHARING_RULES";

export interface AgentCategoryCatalogGroup {
  id: string;
  name: string;
  movementType: import("@/modules/categories/category.types").CategoryMovementType;
  micros: Category[];
}

// Web-only projection. Monetary strings use the same decimal units as 0077.
export type BudgetRow = {
  label:string;
  limit:string|null;
  spent:string|null;
  available:string|null;
  percent:string|null;
  state:import("@/modules/budgets/budget.contract").BudgetMetrics["state"];
  projected?:string;
  projectedAvailable?:string;
  projectionLabel?:string;
};
export type BudgetCard = {
  kind:"summary"|"category"|"alerts"|"simulation"|"impact"|"indicator"|"inactive";
  title:string;
  scope:string;
  month:string;
  status:import("@/modules/budgets/budget.contract").BudgetPlan["status"];
  rows:BudgetRow[];
  indicators?:{label:string;amount:string|null}[];
  amount?:string;
  note?:string;
};
export interface AgentReadResult {
  budgetCard?: BudgetCard;
  categoryCatalog?: AgentCategoryCatalogGroup[];
  type: "READ_RESULT";
  operation: AgentReadOperation;
  message?: string;
  data:
    | PeriodFinancialSummary
    | PeriodExpenseCategorySummary
    | AgentPersonalReport
    | ExpenseListItem[]
    | IncomeListResult
    | BalanceResult
    | Category[]
    | SharingRule[];
}

export type AgentMessageResult =
  | AgentProposalMessageResult
  | AgentProposalUpdatedMessageResult
  | AgentConfirmedMessageResult
  | AgentIncomeConfirmedMessageResult
  | AgentRejectedMessageResult
  | AgentClarificationResult
  | AgentUnsupportedMessageResult
  | AgentInterpretationErrorResult
  | AgentReadResult;
