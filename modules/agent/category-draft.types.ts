import type { ExpenseSource } from "@/modules/expenses/expense.types";
import type { IncomeCreateInput } from "@/modules/incomes/income.types";
import type { ExpenseProposalInput } from "./agent.types";
import type { ExpenseSplitInstruction } from "@/infrastructure/openai/openai.adapter";
import type { CategoryMovementType } from "@/modules/categories/category.types";

export type AgentCategoryDraftOperation = "CREATE_EXPENSE" | "CREATE_INCOME";

export type AgentCategoryDraftStatus =
  | "AWAITING_OPERATION"
  | "AWAITING_DETAILS"
  | "AWAITING_CATEGORY";

export interface PendingCategoryCreation {
  name: string;
  movementType: CategoryMovementType;
  parentMacroId: string | null;
}

export interface AgentOperationDraftPayload {
  amount: string | null;
  date: string | null;
  dateProvided?: boolean;
  merchant: string | null;
  description: string | null;
  paidBySelf: boolean | null;
  paidByMemberName: string | null;
  categoryName: string | null;
  splitRequested?: boolean;
  splitInstructions?: ExpenseSplitInstruction[] | null;
}

export interface CategoryDraftExpensePayload {
  actorMemberId?: string;
  source?: ExpenseSource;
  selectedMacroId?: string | null;
  categoryChoices?: import("@/modules/categories/category-resolution").CategoryChoice[];
  suggestedCategoryId?: string | null;
  pendingCategoryCreation?: PendingCategoryCreation | null;
  expense: Omit<ExpenseProposalInput, "splits"> & {
    splits?: ExpenseProposalInput["splits"];
    splitRequested?: boolean;
    splitInstructions?: ExpenseSplitInstruction[] | null;
  };
}

export interface CategoryDraftIncomePayload {
  actorMemberId?: string;
  source?: ExpenseSource;
  selectedMacroId?: string | null;
  categoryChoices?: import("@/modules/categories/category-resolution").CategoryChoice[];
  suggestedCategoryId?: string | null;
  pendingCategoryCreation?: PendingCategoryCreation | null;
  income: Omit<IncomeCreateInput, "memberId"> & { memberId?: string };
}

export type AgentCategoryDraftPayload =
  | AgentOperationDraftPayload
  | CategoryDraftExpensePayload
  | CategoryDraftIncomePayload;

export interface AgentOperationDraft {
  id: string;
  householdId: string;
  actorMemberId: string;
  conversationKey: string;
  source: ExpenseSource;
  operationType: null;
  payload: AgentOperationDraftPayload;
  status: "AWAITING_OPERATION";
  createdAt: string;
  updatedAt: string;
}

export interface AgentDetailsDraft {
  id: string;
  householdId: string;
  actorMemberId: string;
  conversationKey: string;
  source: ExpenseSource;
  operationType: AgentCategoryDraftOperation;
  payload: AgentOperationDraftPayload;
  status: "AWAITING_DETAILS";
  createdAt: string;
  updatedAt: string;
}

export interface AgentCategoryDraft {
  id: string;
  householdId: string;
  actorMemberId: string;
  conversationKey: string;
  source: ExpenseSource;
  operationType: AgentCategoryDraftOperation;
  payload: CategoryDraftExpensePayload | CategoryDraftIncomePayload;
  status: "AWAITING_CATEGORY";
  createdAt: string;
  updatedAt: string;
}

export type AgentDraft =
  | AgentOperationDraft
  | AgentDetailsDraft
  | AgentCategoryDraft;
