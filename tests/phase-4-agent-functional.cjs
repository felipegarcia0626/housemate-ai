const assert = require("node:assert/strict");

function completedModelText(value) {
  return {
    status: "completed",
    output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(value) }] }],
  };
}
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");
const clientModule = path.join(root, "infrastructure", "database", "client.ts");
const authClientModule = path.join(
  root,
  "infrastructure",
  "auth",
  "supabase-server.client.ts",
);
const expenseServiceModule = path.join(
  root,
  "modules",
  "expenses",
  "expense.service.ts",
);
const incomeServiceModule = path.join(
  root,
  "modules",
  "incomes",
  "income.service.ts",
);
const balanceServiceModule = path.join(
  root,
  "modules",
  "expenses",
  "balance.service.ts",
);
const categoryServiceModule = path.join(
  root,
  "modules",
  "categories",
  "category.service.ts",
);
const sharingRuleServiceModule = path.join(
  root,
  "modules",
  "sharing-rules",
  "sharing-rule.service.ts",
);
const householdMemberServiceModule = path.join(
  root,
  "modules",
  "household-members",
  "household-member.service.ts",
);
const agentServiceModule = path.join(
  root,
  "modules",
  "agent",
  "agent.service.ts",
);
const pendingProposalRepositoryModule = path.join(
  root,
  "modules",
  "agent",
  "pending-proposal.repository.ts",
);
const toolModule = path.join(
  root,
  "modules",
  "agent",
  "tools",
  "create-expense.tool.ts",
);
const incomeToolModule = path.join(
  root,
  "modules",
  "agent",
  "tools",
  "create-income.tool.ts",
);
const getExpensesToolModule = path.join(
  root,
  "modules",
  "agent",
  "tools",
  "get-expenses.tool.ts",
);
const getIncomesToolModule = path.join(
  root,
  "modules",
  "agent",
  "tools",
  "get-incomes.tool.ts",
);
const getBalanceToolModule = path.join(
  root,
  "modules",
  "agent",
  "tools",
  "get-balance.tool.ts",
);
const getCategoriesToolModule = path.join(
  root,
  "modules",
  "agent",
  "tools",
  "get-categories.tool.ts",
);
const getSharingRulesToolModule = path.join(
  root,
  "modules",
  "agent",
  "tools",
  "get-sharing-rules.tool.ts",
);
const conversationModule = path.join(
  root,
  "modules",
  "agent",
  "conversation.service.ts",
);
const agentPresentationModule = path.join(
  root,
  "modules",
  "agent",
  "agent-presentation.ts",
);
const agentAmountModule = path.join(root, "modules", "agent", "agent-amount.ts");
const categoryDraftServiceModule = path.join(
  root,
  "modules",
  "agent",
  "category-draft.service.ts",
);
const openaiAdapterModule = path.join(
  root,
  "infrastructure",
  "openai",
  "openai.adapter.ts",
);

const householdA = "42000000-0000-4000-8000-000000000001";
const householdB = "42000000-0000-4000-8000-000000000002";
const memberA = "42000000-0000-4000-8000-000000000011";
const memberB = "42000000-0000-4000-8000-000000000012";
const memberC = "42000000-0000-4000-8000-000000000014";

const bogotaDate = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

const contextA = {
  householdId: householdA,
  actorMemberId: memberA,
  conversationKey: "agent-test-conversation",
  source: "WEB",
};

const eventContexts = new Map();
function withWhatsAppExecution(context, assertCurrent = async () => {}) {
  const eventId = `agent:${context.householdId}:${context.actorMemberId}:${context.conversationKey}`;
  eventContexts.set(eventId, context);
  return {
    ...context,
    whatsappExecution: {
      userId: "42000000-0000-4000-8000-000000000099",
      leaseId: "52000000-0000-4000-8000-000000000099",
      epoch: 1,
      event: {
        eventId,
        token: "52000000-0000-4000-8000-000000000098",
        epoch: 1,
      },
      assertCurrent,
    },
  };
}

const expenseInput = {
  paidByMemberId: memberA,
  totalAmount: 100,
  expenseDate: "2026-08-12",
  description: "Agent proposal",
  categoryId: "category-1",
  splits: [{ householdMemberId: memberA, percentage: 100 }],
};

let proposals = [];
let categoryDrafts = [];
let operations = [];
let createdExpenses = [];
let createdIncomes = [];
const missingIncomeIds = new Set();
let nextProposal = 1;

// Test fixtures inserted before a case's first database operation represent
// rows after 0056's backfill/default. Updates emulate the BEFORE UPDATE trigger.
function initializeProposalVersion(row) {
  if (row.version === undefined || row.version === null) row.version = "1";
  return row;
}

function bumpProposalVersion(row) {
  initializeProposalVersion(row);
  row.version = (BigInt(row.version) + 1n).toString();
}
let hydrationFailure = false;
let confirmationFailure = false;
let confirmationRpcError = null;
let confirmationPayloadMutation = null;
let authClientCreationFailure = false;
let rejectionFailure = false;
let categoryDraftDeletionFailure = false;
let categoryDraftStaleDelete = false;
let categoryDraftRestorationFailure = false;
let draftRestoreFailureArmed = false;
let pendingProposalCreationFailure = false;
let pendingProposalDeletionFailure = false;
let ambiguousMemberNames = false;
let normalizedMemberNames = false;
let duplicateCategoryNames = false;
let includeMarketCategory = false;
const unavailableCategoryIds = new Set();
let includeInvalidHierarchyCategory = false;
let categoryCreationFailureCode = null;
const createdAgentCategories = [];

function canonicalCategoryName(value) {
  return value
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es");
}

function contextualRowValue(row, column) {
  if (column.startsWith("payload->>")) return row.payload?.[column.slice(10)];
  if (row[column] !== undefined) return row[column];
  if (column === "actor_member_id") return row.payload?.actorMemberId;
  if (column === "source") return row.payload?.source ?? "WEB";
  return row[column];
}

function normalizedCategoryDraftRow(row) {
  if (row.source !== undefined) return row;
  return { ...row, source: row.payload?.source ?? "WEB" };
}

function matches(row, filters) {
  return filters.every(
    ({ column, value }) => Array.isArray(value) ? value.includes(contextualRowValue(row, column)) : contextualRowValue(row, column) === value,
  );
}

async function captureInfoLogs(callback) {
  const entries = [];
  const previousInfo = console.info;
  console.info = (...args) => entries.push(args);
  try {
    await callback();
  } finally {
    console.info = previousInfo;
  }
  return entries;
}

class FakeQuery {
  constructor(table) {
    this.table = table;
    this.filters = [];
  }

  select(columns) {
    this.columns = columns;
    operations.push({ type: "select", table: this.table, columns });
    return this;
  }

  insert(payload) {
    this.insertPayload = payload;
    operations.push({ type: "insert", table: this.table, payload });
    return this;
  }

  update(payload) {
    this.updatePayload = payload;
    operations.push({ type: "update", table: this.table, payload });
    return this;
  }

  delete() {
    this.deleteRequested = true;
    operations.push({ type: "delete", table: this.table });
    return this;
  }

  eq(column, value) {
    this.filters.push({ column, value });
    operations.push({ type: "filter", table: this.table, column, value });
    return this;
  }

  in(column, values) {
    this.filters.push({ column, value: values });
    return this;
  }

  order(column, options) {
    (this.orders ??= []).push({ column, ...options });
    return this;
  }

  limit(count) {
    this.rowLimit = count;
    return this;
  }

  execute() {
    if (
      this.table !== "tb_pending_proposals" &&
      this.table !== "tb_agent_category_drafts"
    ) {
      return { data: null, error: { code: "UNEXPECTED_TABLE" } };
    }

    if (this.table === "tb_agent_category_drafts") {
      if (this.updatePayload !== undefined) {
        if (categoryDraftRestorationFailure && draftRestoreFailureArmed) {
          draftRestoreFailureArmed = false;
          return { data: null, error: { code: "DRAFT_RESTORE_FAILURE" } };
        }
        const row = categoryDrafts.find((candidate) =>
          matches(candidate, this.filters),
        );
        if (!row) return { data: null, error: { code: "PGRST116" } };
        const previousUpdatedAt = Date.parse(row.updated_at);
        const nextUpdatedAt = Math.max(
          Number.isFinite(previousUpdatedAt) ? previousUpdatedAt + 1 : 0,
          Date.now(),
        );
        Object.assign(row, this.updatePayload, {
          updated_at: new Date(nextUpdatedAt).toISOString(),
        });
        return { data: [normalizedCategoryDraftRow(row)], error: null };
      }
      if (this.insertPayload !== undefined) {
        const conflict = categoryDrafts.some((row) =>
          [
            "household_id",
            "actor_member_id",
            "conversation_key",
            "source",
          ].every(
            (column) =>
              contextualRowValue(row, column) ===
              contextualRowValue(this.insertPayload, column),
          ),
        );
        if (conflict) return { data: null, error: { code: "23505" } };
        const now = new Date().toISOString();
        const row = {
          ...this.insertPayload,
          created_at: this.insertPayload.created_at ?? now,
          updated_at: this.insertPayload.updated_at ?? now,
        };
        categoryDrafts.push(row);
        return { data: [normalizedCategoryDraftRow(row)], error: null };
      }
      if (this.deleteRequested) {
        if (categoryDraftDeletionFailure) {
          draftRestoreFailureArmed = true;
          return { data: null, error: { code: "DRAFT_DELETE_FAILURE" } };
        }
        if (categoryDraftStaleDelete) {
          const currentRow = categoryDrafts.find((row) =>
            matches(
              row,
              this.filters.filter(({ column }) => column !== "updated_at"),
            ),
          );
          if (currentRow) {
            currentRow.updated_at = "2026-08-12T12:03:00.000Z";
          }
          categoryDraftStaleDelete = false;
        }
        const rows = categoryDrafts.filter((row) => matches(row, this.filters));
        categoryDrafts = categoryDrafts.filter((row) => !rows.includes(row));
        return { data: rows.map(normalizedCategoryDraftRow), error: null };
      }
      const rows = categoryDrafts.filter((row) => matches(row, this.filters));
      return { data: rows.map(normalizedCategoryDraftRow), error: null };
    }

    proposals.forEach(initializeProposalVersion);

    if (this.insertPayload !== undefined) {
      if (pendingProposalCreationFailure) {
        return { data: null, error: { code: "PROPOSAL_CREATE_FAILURE" } };
      }
      const conflict = proposals.some(
        (row) =>
          row.household_id === this.insertPayload.household_id &&
          row.conversation_key === this.insertPayload.conversation_key &&
          contextualRowValue(row, "actor_member_id") ===
            contextualRowValue(this.insertPayload, "actor_member_id") &&
          contextualRowValue(row, "source") ===
            contextualRowValue(this.insertPayload, "source") &&
          row.status === "AWAITING_CONFIRMATION",
      );
      if (conflict) return { data: null, error: { code: "23505" } };
      const now = "2026-08-12T12:00:00.000Z";
      const row = {
        ...this.insertPayload,
        created_at: this.insertPayload.created_at ?? now,
        updated_at: this.insertPayload.updated_at ?? now,
        version: "1",
      };
      proposals.push(row);
      return { data: [row], error: null };
    }

    if (this.updatePayload !== undefined) {
      const row = proposals.find((candidate) =>
        matches(candidate, this.filters),
      );
      if (!row) return { data: [], error: null };
      const previousUpdatedAt = Date.parse(row.updated_at);
      const nextUpdatedAt = Math.max(
        Number.isFinite(previousUpdatedAt) ? previousUpdatedAt + 1 : 0,
        Date.now(),
      );
      Object.assign(row, this.updatePayload, {
        updated_at: new Date(nextUpdatedAt).toISOString(),
      });
      bumpProposalVersion(row);
      return { data: [row], error: null };
    }

    const rows = proposals.filter((row) => matches(row, this.filters));
    if (this.deleteRequested) {
      if (pendingProposalDeletionFailure) {
        return { data: null, error: { code: "PROPOSAL_DELETE_FAILURE" } };
      }
      proposals = proposals.filter((row) => !rows.includes(row));
    }
    if (this.orders) {
      rows.sort((left, right) => {
        for (const { column, ascending, nullsFirst } of this.orders) {
          const a = contextualRowValue(left, column);
          const b = contextualRowValue(right, column);
          if (a === b) continue;
          if (a == null) return nullsFirst ? -1 : 1;
          if (b == null) return nullsFirst ? 1 : -1;
          return (a < b ? -1 : 1) * (ascending ? 1 : -1);
        }
        return 0;
      });
    }
    return { data: this.rowLimit === undefined ? rows : rows.slice(0, this.rowLimit), error: null };
  }

  maybeSingle() {
    const result = this.execute();
    return Promise.resolve({
      data: result.data?.[0] ?? null,
      error: result.error,
    });
  }

  single() {
    const result = this.execute();
    return Promise.resolve({
      data: result.data?.[0] ?? null,
      error: result.error,
    });
  }

  then(resolve, reject) {
    return Promise.resolve(this.execute()).then(resolve, reject);
  }
}

const personalReportFixture = {
  income:"3500000", expense:"600000", result:"2900000", income_count:2, expense_count:3,
  by_category:[], by_household:[], items:[],
};
let personalCategoryAmbiguous = false;
const historicMacroId = "69000000-0000-4000-8000-000000000071";
const historicMicroId = "69000000-0000-4000-8000-000000000072";
function personalReport(args) {
  if (args.p_origin === "Prueba" && args.p_kind === "expense" && args.p_from === "2026-12-01") {
    return { ...personalReportFixture, income:"0", expense:"700000", result:"-700000", income_count:0 };
  }
  if (args.p_level) {
    const name = args.p_level === "MACRO" || personalCategoryAmbiguous ? "Categoría histórica" : "Subcategoría antigua";
    const id = args.p_level === "MACRO" ? historicMacroId : historicMicroId;
    return {...personalReportFixture, by_category:[{kind:"expense",category_id:id,category_name:name,amount:"100000"}], ...(args.p_category_id === historicMacroId ? {income:"0",expense:"100000",result:"-100000",income_count:0,expense_count:1} : {})};
  }
  return personalReportFixture;
}
const fakeClient = {
  from(table) {
    operations.push({ type: "from", table });
    return new FakeQuery(table);
  },
  rpc(name, args) {
    operations.push({ type: "rpc", name, args });
    if(name==="fn_agent_whatsapp_personal_report"){assert.ok(eventContexts.has(args.p_event_id));return {data:personalReport(args),error:null};}
    proposals.forEach(initializeProposalVersion);
    if (args.p_event_id) {
      const context = eventContexts.get(args.p_event_id);
      assert.ok(context, "Controlled event scope must exist in the fake");
      assert.equal(args.p_epoch, 1);
      assert.equal(args.p_token, "52000000-0000-4000-8000-000000000098");
      args = {
        ...args,
        p_household_id: context.householdId,
        p_actor_member_id: context.actorMemberId,
        p_context_source: "WHATSAPP",
        p_source: "WHATSAPP",
        p_created_by: context.actorMemberId,
      };
      const aliases = {
        fn_create_whatsapp_draft_event: "fn_create_whatsapp_agent_draft",
        fn_update_whatsapp_draft_event: "fn_update_whatsapp_agent_draft",
        fn_delete_whatsapp_draft_event: "fn_delete_whatsapp_agent_draft",
        fn_create_whatsapp_proposal_event:
          "fn_create_whatsapp_pending_proposal",
        fn_update_whatsapp_proposal_event:
          "fn_update_whatsapp_pending_proposal",
        fn_reject_whatsapp_proposal_event:
          "fn_reject_whatsapp_pending_proposal",
        fn_confirm_whatsapp_expense_event:
          "fn_confirm_pending_expense_eligible",
        fn_confirm_whatsapp_income_event: "fn_confirm_pending_income_eligible",
      };
      if (name === "fn_compensate_whatsapp_proposal_event") {
        const deletion = new FakeQuery("tb_pending_proposals")
          .delete()
          .eq("id", args.p_proposal_id)
          .eq("household_id", context.householdId)
          .eq("conversation_key", args.p_conversation_key)
          .eq("actor_member_id", context.actorMemberId)
          .eq("source", "WHATSAPP")
          .eq("operation_type", args.p_operation_type)
          .eq("status", "AWAITING_CONFIRMATION")
          .execute();
        return Promise.resolve({
          data: deletion.error ? null : { status: "REMOVED" },
          error: deletion.error,
        });
      }
      assert.ok(aliases[name], "Event RPC must have a controlled fake");
      name = aliases[name];
    }
    if (name === "fn_create_whatsapp_agent_draft") {
      const conflict = categoryDrafts.some(
        (row) =>
          row.household_id === args.p_household_id &&
          row.actor_member_id === args.p_actor_member_id &&
          row.conversation_key === args.p_conversation_key &&
          row.source === "WHATSAPP",
      );
      if (conflict) {
        return Promise.resolve({ data: null, error: { code: "23505" } });
      }
      const now = new Date().toISOString();
      const row = {
        id: args.p_id,
        household_id: args.p_household_id,
        actor_member_id: args.p_actor_member_id,
        conversation_key: args.p_conversation_key,
        source: "WHATSAPP",
        operation_type: args.p_operation_type,
        payload: args.p_payload,
        status: args.p_status,
        created_at: now,
        updated_at: now,
      };
      categoryDrafts.push(row);
      return Promise.resolve({ data: row, error: null });
    }
    if (name === "fn_update_whatsapp_agent_draft") {
      const row = categoryDrafts.find(
        (candidate) =>
          candidate.id === args.p_id &&
          candidate.household_id === args.p_household_id &&
          candidate.actor_member_id === args.p_actor_member_id &&
          candidate.conversation_key === args.p_conversation_key &&
          candidate.source === "WHATSAPP",
      );
      if (
        !row ||
        (args.p_expected_updated_at !== null &&
          args.p_expected_updated_at !== row.updated_at)
      ) {
        return Promise.resolve({ data: null, error: { code: "40001" } });
      }
      Object.assign(row, {
        operation_type: args.p_operation_type,
        payload: args.p_payload,
        status: args.p_status,
        updated_at: new Date(Date.parse(row.updated_at) + 1).toISOString(),
      });
      return Promise.resolve({ data: row, error: null });
    }
    if (name === "fn_delete_whatsapp_agent_draft") {
      const row = categoryDrafts.find(
        (candidate) =>
          candidate.id === args.p_id &&
          candidate.household_id === args.p_household_id &&
          candidate.actor_member_id === args.p_actor_member_id &&
          candidate.conversation_key === args.p_conversation_key &&
          candidate.source === "WHATSAPP" &&
          candidate.updated_at === args.p_expected_updated_at,
      );
      if (!row) return Promise.resolve({ data: false, error: null });
      categoryDrafts = categoryDrafts.filter((candidate) => candidate !== row);
      return Promise.resolve({ data: true, error: null });
    }
    if (name === "fn_create_whatsapp_pending_proposal") {
      const conflict = proposals.some(
        (row) =>
          row.household_id === args.p_household_id &&
          row.conversation_key === args.p_conversation_key &&
          row.actor_member_id === args.p_actor_member_id &&
          row.source === "WHATSAPP" &&
          row.status === "AWAITING_CONFIRMATION",
      );
      if (conflict) {
        return Promise.resolve({ data: null, error: { code: "23505" } });
      }
      const now = "2026-08-12T12:00:00.000Z";
      const row = {
        id: args.p_id,
        household_id: args.p_household_id,
        conversation_key: args.p_conversation_key,
        actor_member_id: args.p_actor_member_id,
        source: "WHATSAPP",
        operation_type: args.p_operation_type,
        payload: args.p_payload,
        status: "AWAITING_CONFIRMATION",
        created_at: now,
        updated_at: now,
        version: "1",
        resolved_at: null,
        expense_id: null,
        income_id: null,
      };
      proposals.push(row);
      return Promise.resolve({ data: row, error: null });
    }
    if (name === "fn_update_whatsapp_pending_proposal") {
      const row = proposals.find(
        (candidate) =>
          candidate.id === args.p_id &&
          candidate.household_id === args.p_household_id &&
          candidate.conversation_key === args.p_conversation_key &&
          candidate.actor_member_id === args.p_actor_member_id &&
          candidate.source === "WHATSAPP" &&
          candidate.operation_type === args.p_operation_type &&
          candidate.status === "AWAITING_CONFIRMATION" &&
          candidate.updated_at === args.p_expected_updated_at,
      );
      if (!row) return Promise.resolve({ data: null, error: null });
      Object.assign(row, {
        payload: args.p_payload,
        updated_at: new Date(Date.parse(row.updated_at) + 1).toISOString(),
      });
      bumpProposalVersion(row);
      return Promise.resolve({ data: row, error: null });
    }
    if (name === "fn_reject_whatsapp_pending_proposal") {
      const row = proposals.find(
        (candidate) =>
          candidate.id === args.p_proposal_id &&
          candidate.household_id === args.p_household_id &&
          candidate.conversation_key === args.p_conversation_key &&
          candidate.actor_member_id === args.p_actor_member_id &&
          candidate.source === "WHATSAPP" &&
          candidate.operation_type === args.p_operation_type,
      );
      if (!row) {
        return Promise.resolve({
          data: { status: "NOT_FOUND", expense_id: null, income_id: null },
          error: null,
        });
      }
      if (row.status === "COMPLETED") {
        return Promise.resolve({
          data: {
            status: "ALREADY_COMPLETED",
            expense_id: row.expense_id ?? null,
            income_id: row.income_id ?? null,
          },
          error: null,
        });
      }
      if (row.status === "REJECTED") {
        return Promise.resolve({
          data: { status: "REJECTED", expense_id: null, income_id: null },
          error: null,
        });
      }
      Object.assign(row, {
        status: "REJECTED",
        updated_at: "2026-08-12T12:01:00.000Z",
        resolved_at: "2026-08-12T12:01:00.000Z",
        expense_id: null,
        income_id: null,
      });
      bumpProposalVersion(row);
      return Promise.resolve({
        data: { status: "REJECTED", expense_id: null, income_id: null },
        error: null,
      });
    }
    if (
      name !== "fn_confirm_pending_expense_eligible" &&
      name !== "fn_confirm_pending_income_eligible" &&
      name !== "fn_reject_pending_proposal"
    ) {
      throw new Error(`Unexpected RPC: ${name}`);
    }
    if (name !== "fn_reject_pending_proposal" && confirmationRpcError) {
      return Promise.resolve({data:null,error:confirmationRpcError});
    }
    if (name !== "fn_reject_pending_proposal" && confirmationFailure) {
      return Promise.resolve({ data: null, error: { code: "40001" } });
    }
    if (name === "fn_reject_pending_proposal" && rejectionFailure) {
      return Promise.resolve({ data: null, error: { code: "40001" } });
    }
    const proposal = proposals.find(
      (row) =>
        row.id === args.p_proposal_id &&
        row.household_id === args.p_household_id &&
        row.conversation_key === args.p_conversation_key,
    );
    if (!proposal) {
      return Promise.resolve({
        data: { status: "NOT_FOUND", expense_id: null },
        error: null,
      });
    }
    if (
      proposal.payload.actorMemberId !== args.p_actor_member_id ||
      proposal.payload.source !== args.p_context_source
    ) {
      return Promise.resolve({
        data: { status: "NOT_FOUND", expense_id: null },
        error: null,
      });
    }
    if (confirmationPayloadMutation) {
      const mutation = confirmationPayloadMutation;
      confirmationPayloadMutation = null;
      proposal.payload = {
        ...proposal.payload,
        [mutation.operation]: {
          ...proposal.payload[mutation.operation],
          description: mutation.description,
        },
      };
      proposal.updated_at = "2026-08-12T12:02:00.000Z";
      bumpProposalVersion(proposal);
    }
    if (
      (name === "fn_confirm_pending_expense_eligible" ||
        name === "fn_confirm_pending_income_eligible") &&
      proposal.status === "AWAITING_CONFIRMATION" &&
      args.p_expected_updated_at !== null &&
      args.p_expected_updated_at !== proposal.updated_at
    ) {
      return Promise.resolve({ data: null, error: { code: "40001" } });
    }
    if (name === "fn_reject_pending_proposal") {
      if (
        args.p_operation_type !== "CREATE_EXPENSE" &&
        args.p_operation_type !== "CREATE_INCOME"
      ) {
        return Promise.resolve({
          data: {
            status: "INVALID_OPERATION",
            expense_id: null,
            income_id: null,
          },
          error: null,
        });
      }
      if (proposal.operation_type !== args.p_operation_type) {
        return Promise.resolve({
          data: {
            status: "INVALID_OPERATION",
            expense_id: null,
            income_id: null,
          },
          error: null,
        });
      }
      if (proposal.status === "REJECTED") {
        return Promise.resolve({
          data: { status: "REJECTED", expense_id: null, income_id: null },
          error: null,
        });
      }
      if (proposal.status === "COMPLETED") {
        return Promise.resolve({
          data: {
            status: "ALREADY_COMPLETED",
            expense_id: proposal.expense_id ?? null,
            income_id: proposal.income_id ?? null,
          },
          error: null,
        });
      }
      Object.assign(proposal, {
        status: "REJECTED",
        updated_at: "2026-08-12T12:01:00.000Z",
        resolved_at: "2026-08-12T12:01:00.000Z",
        expense_id: null,
        income_id: null,
      });
      bumpProposalVersion(proposal);
      return Promise.resolve({
        data: { status: "REJECTED", expense_id: null, income_id: null },
        error: null,
      });
    }
    if (name === "fn_confirm_pending_income_eligible") {
      if (proposal.operation_type !== "CREATE_INCOME") {
        return Promise.resolve({
          data: { status: "INVALID_OPERATION", income_id: null },
          error: null,
        });
      }
      if (proposal.status === "COMPLETED") {
        return Promise.resolve({
          data: { status: "ALREADY_COMPLETED", income_id: proposal.income_id },
          error: null,
        });
      }
      if (proposal.status === "REJECTED") {
        return Promise.resolve({
          data: { status: "REJECTED", income_id: null },
          error: null,
        });
      }
      const incomeId = `income-${createdIncomes.length + 1}`;
      createdIncomes.push({
        context: {
          householdId: args.p_household_id,
          memberId: args.p_created_by,
        },
        input: {
          memberId: args.p_member_id,
          amount: args.p_amount,
          incomeDate: args.p_income_date,
          description: args.p_description,
          categoryId: args.p_category_id,
        },
      });
      Object.assign(proposal, {
        status: "COMPLETED",
        expense_id: null,
        income_id: incomeId,
        resolved_at: "2026-08-12T12:00:00.000Z",
      });
      bumpProposalVersion(proposal);
      return Promise.resolve({
        data: { status: "CREATED", income_id: incomeId },
        error: null,
      });
    }
    if (proposal.operation_type !== "CREATE_EXPENSE") {
      return Promise.resolve({
        data: { status: "INVALID_OPERATION", expense_id: null },
        error: null,
      });
    }
    if (proposal.status === "COMPLETED") {
      return Promise.resolve({
        data: { status: "ALREADY_COMPLETED", expense_id: proposal.expense_id },
        error: null,
      });
    }
    if (proposal.status === "REJECTED") {
      return Promise.resolve({
        data: { status: "REJECTED", expense_id: null },
        error: null,
      });
    }
    const expenseId = `expense-${createdExpenses.length + 1}`;
    createdExpenses.push({
      context: { householdId: args.p_household_id },
      input: {
        ...proposal.payload.expense,
        createdBy: args.p_created_by,
        paidByMemberId: args.p_paid_by,
        categoryId: args.p_category_id,
        receiptId: args.p_receipt_id,
        merchant: args.p_merchant,
        totalAmount: args.p_total_amount,
        expenseDate: args.p_expense_date,
        description: args.p_description,
        source: args.p_source,
      },
    });
    Object.assign(proposal, {
      status: "COMPLETED",
      expense_id: expenseId,
      income_id: null,
      resolved_at: "2026-08-12T12:00:00.000Z",
    });
    bumpProposalVersion(proposal);
    return Promise.resolve({
      data: { status: "CREATED", expense_id: expenseId },
      error: null,
    });
  },
};

function resolveTypeScriptModule(specifier, parentFile) {
  if (specifier.startsWith("@/")) {
    return path.join(root, `${specifier.slice(2)}.ts`);
  }
  if (specifier.startsWith(".")) {
    return path.resolve(path.dirname(parentFile), `${specifier}.ts`);
  }
  return null;
}

function createLoader(overrides = new Map()) {
  const cache = new Map();

  function load(filename) {
    const resolved = path.resolve(filename);
    if (overrides.has(resolved)) return overrides.get(resolved);
    if (resolved === clientModule) {
      return { getSupabaseAdminClient: () => fakeClient };
    }
    if (resolved === authClientModule) {
      return {
        createSupabaseAuthServerClient: async () => {
          if (authClientCreationFailure) {
            throw new Error("Authenticated session is unavailable");
          }
          return {
            rpc(name, args) {
              if (name === "fn_create_web_agent_draft") {
                operations.push({ type: "rpc", name, args });
                return new FakeQuery("tb_agent_category_drafts")
                  .insert({
                    id: args.p_id,
                    household_id: args.p_household_id,
                    actor_member_id: args.p_actor_member_id,
                    conversation_key: args.p_conversation_key,
                    source: "WEB",
                    operation_type: args.p_operation_type,
                    payload: args.p_payload,
                    status: args.p_status,
                  })
                  .select()
                  .single();
              }

              operations.push({ type: "auth_rpc", name, args });
              if(name==="fn_agent_web_personal_report") return {data:personalReport(args),error:null};
              proposals.forEach(initializeProposalVersion);
              if (name === "fn_create_web_pending_proposal") {
                if (pendingProposalCreationFailure) {
                  return Promise.resolve({ data: null, error: { code: "PROPOSAL_CREATE_FAILURE" } });
                }
                assert.deepEqual(Object.keys(args).sort(), [
                  "p_conversation_key",
                  "p_household_id",
                  "p_operation_type",
                  "p_payload",
                ]);
                const actorMemberId = args.p_payload.actorMemberId;
                const conflict = proposals.some(
                  (row) => row.household_id === args.p_household_id &&
                    row.conversation_key === args.p_conversation_key &&
                    row.actor_member_id === actorMemberId && row.source === "WEB" &&
                    row.status === "AWAITING_CONFIRMATION",
                );
                if (conflict) return Promise.resolve({ data: null, error: { code: "23505" } });
                const now = new Date().toISOString();
                const row = {
                  id: `55000000-0055-4000-8000-${String(nextProposal++).padStart(12, "0")}`,
                  household_id: args.p_household_id,
                  conversation_key: args.p_conversation_key,
                  actor_member_id: actorMemberId,
                  source: "WEB",
                  operation_type: args.p_operation_type,
                  payload: { ...args.p_payload, actorMemberId, source: "WEB" },
                  status: "AWAITING_CONFIRMATION",
                  created_at: now,
                  updated_at: now,
                  version: "1",
                  resolved_at: null,
                  expense_id: null,
                  income_id: null,
                };
                proposals.push(row);
                return Promise.resolve({ data: row, error: null });
              }
              if (name === "fn_get_web_pending_proposal") {
                assert.deepEqual(Object.keys(args).sort(), [
                  "p_conversation_key", "p_household_id", "p_operation_type", "p_proposal_id",
                ]);
                const row = proposals.find((candidate) =>
                  candidate.id === args.p_proposal_id &&
                  candidate.household_id === args.p_household_id &&
                  candidate.conversation_key === args.p_conversation_key &&
                  (candidate.source ?? candidate.payload?.source) === "WEB" &&
                  candidate.operation_type === args.p_operation_type &&
                  candidate.status === "AWAITING_CONFIRMATION",
                );
                return Promise.resolve({ data: row ?? null, error: null });
              }
              if (name === "fn_get_web_active_pending_proposal") {
                assert.deepEqual(Object.keys(args).sort(), ["p_conversation_key", "p_household_id"]);
                const row = proposals.find((candidate) =>
                  candidate.household_id === args.p_household_id &&
                  candidate.conversation_key === args.p_conversation_key &&
                  (candidate.source ?? candidate.payload?.source) === "WEB" &&
                  candidate.status === "AWAITING_CONFIRMATION",
                );
                return Promise.resolve({ data: row ?? null, error: null });
              }
              if (name === "fn_get_web_latest_terminal_pending_proposal") {
                assert.deepEqual(Object.keys(args).sort(), ["p_conversation_key", "p_household_id"]);
                const row = proposals
                  .filter((candidate) =>
                    candidate.household_id === args.p_household_id &&
                    candidate.conversation_key === args.p_conversation_key &&
                    (candidate.source ?? candidate.payload?.source) === "WEB" &&
                    ["COMPLETED", "REJECTED"].includes(candidate.status),
                  )
                  .sort((left, right) => Date.parse(right.resolved_at ?? "") - Date.parse(left.resolved_at ?? ""))[0];
                return Promise.resolve({ data: row ?? null, error: null });
              }
              if (name === "fn_update_web_pending_proposal") {
                assert.deepEqual(Object.keys(args).sort(), [
                  "p_conversation_key", "p_expected_version", "p_household_id",
                  "p_operation_type", "p_payload", "p_proposal_id",
                ]);
                const row = proposals.find((candidate) =>
                  candidate.id === args.p_proposal_id &&
                  candidate.household_id === args.p_household_id &&
                  candidate.conversation_key === args.p_conversation_key &&
                  (candidate.source ?? candidate.payload?.source) === "WEB" &&
                  candidate.operation_type === args.p_operation_type &&
                  candidate.status === "AWAITING_CONFIRMATION",
                );
                if (!row) return Promise.resolve({ data: null, error: null });
                if (row.version !== String(args.p_expected_version)) {
                  return Promise.resolve({ data: null, error: { code: "40001" } });
                }
                const nextUpdatedAt = new Date(Math.max(Date.now(), Date.parse(row.updated_at) + 1)).toISOString();
                Object.assign(row, {
                  payload: { ...args.p_payload, actorMemberId: row.actor_member_id, source: "WEB" },
                  updated_at: nextUpdatedAt,
                });
                bumpProposalVersion(row);
                return Promise.resolve({ data: row, error: null });
              }
              if (name === "fn_compensate_web_pending_proposal") {
                assert.deepEqual(Object.keys(args).sort(), [
                  "p_conversation_key", "p_expected_created_at", "p_expected_version",
                  "p_household_id", "p_operation_type", "p_proposal_id",
                ]);
                if (pendingProposalDeletionFailure) {
                  return Promise.resolve({ data: null, error: { code: "PROPOSAL_DELETE_FAILURE" } });
                }
                const row = proposals.find((candidate) =>
                  candidate.id === args.p_proposal_id &&
                  candidate.household_id === args.p_household_id &&
                  candidate.conversation_key === args.p_conversation_key &&
                  (candidate.source ?? candidate.payload?.source) === "WEB" &&
                  candidate.operation_type === args.p_operation_type,
                );
                if (!row) return Promise.resolve({ data: { status: "NOT_FOUND" }, error: null });
                if (row.status !== "AWAITING_CONFIRMATION" ||
                    row.created_at !== args.p_expected_created_at ||
                    row.version !== String(args.p_expected_version)) {
                  return Promise.resolve({ data: { status: "VERSION_CONFLICT" }, error: null });
                }
                proposals = proposals.filter((candidate) => candidate !== row);
                return Promise.resolve({ data: { status: "REMOVED" }, error: null });
              }
              if (name === "fn_reject_web_pending_proposal") {
                assert.deepEqual(Object.keys(args).sort(), [
                  "p_household_id",
                  "p_operation_type",
                  "p_proposal_id",
                ]);
                if (rejectionFailure) {
                  return Promise.resolve({ data: null, error: { code: "58000" } });
                }
                const proposal = proposals.find(
                  (row) =>
                    row.id === args.p_proposal_id &&
                    row.household_id === args.p_household_id &&
                    (row.source ?? row.payload?.source) === "WEB",
                );
                if (!proposal) {
                  return Promise.resolve({
                    data: {
                      status: "NOT_FOUND",
                      expense_id: null,
                      income_id: null,
                    },
                    error: null,
                  });
                }
                if (
                  !["CREATE_EXPENSE", "CREATE_INCOME"].includes(args.p_operation_type) ||
                  proposal.operation_type !== args.p_operation_type
                ) {
                  return Promise.resolve({
                    data: {
                      status: "INVALID_OPERATION",
                      expense_id: null,
                      income_id: null,
                    },
                    error: null,
                  });
                }
                if (proposal.status === "COMPLETED") {
                  return Promise.resolve({
                    data: {
                      status: "ALREADY_COMPLETED",
                      expense_id: proposal.expense_id ?? null,
                      income_id: proposal.income_id ?? null,
                    },
                    error: null,
                  });
                }
                if (proposal.status === "REJECTED") {
                  return Promise.resolve({
                    data: { status: "REJECTED", expense_id: null, income_id: null },
                    error: null,
                  });
                }
                Object.assign(proposal, {
                  status: "REJECTED",
                  updated_at: "2026-08-12T12:01:00.000Z",
                  resolved_at: "2026-08-12T12:01:00.000Z",
                  expense_id: null,
                  income_id: null,
                });
                bumpProposalVersion(proposal);
                return Promise.resolve({
                  data: { status: "REJECTED", expense_id: null, income_id: null },
                  error: null,
                });
              }

              const rpcKinds = {
                fn_confirm_web_pending_expense: "CREATE_EXPENSE",
                fn_confirm_web_pending_income: "CREATE_INCOME",
              };
              assert.ok(rpcKinds[name], `Unexpected authenticated RPC: ${name}`);
              assert.deepEqual(Object.keys(args).sort(), [
                "p_expected_version",
                "p_household_id",
                "p_proposal_id",
              ]);
              if (confirmationRpcError) {
                return Promise.resolve({ data: null, error: confirmationRpcError });
              }
              if (confirmationFailure) {
                return Promise.resolve({ data: null, error: { code: "40001" } });
              }

              const proposal = proposals.find(
                (row) =>
                  row.id === args.p_proposal_id &&
                  row.household_id === args.p_household_id &&
                  (row.source ?? row.payload?.source) === "WEB",
              );
              if (!proposal) {
                return Promise.resolve({
                  data: {
                    status: "NOT_FOUND",
                    expense_id: null,
                    income_id: null,
                  },
                  error: null,
                });
              }
              if (confirmationPayloadMutation) {
                const mutation = confirmationPayloadMutation;
                confirmationPayloadMutation = null;
                proposal.payload = {
                  ...proposal.payload,
                  [mutation.operation]: {
                    ...proposal.payload[mutation.operation],
                    description: mutation.description,
                  },
                };
                proposal.updated_at = "2026-08-12T12:02:00.000Z";
                bumpProposalVersion(proposal);
              }
              if (proposal.operation_type !== rpcKinds[name]) {
                return Promise.resolve({
                  data: {
                    status: "INVALID_OPERATION",
                    [rpcKinds[name] === "CREATE_EXPENSE" ? "expense_id" : "income_id"]: null,
                  },
                  error: null,
                });
              }
              if (
                proposal.status === "AWAITING_CONFIRMATION" &&
                String(args.p_expected_version) !== proposal.version
              ) {
                return Promise.resolve({ data: null, error: { code: "40001" } });
              }
              if (proposal.status === "COMPLETED") {
                const id = proposal.operation_type === "CREATE_EXPENSE"
                  ? proposal.expense_id
                  : proposal.income_id;
                return Promise.resolve({
                  data: {
                    status: "ALREADY_COMPLETED",
                    [proposal.operation_type === "CREATE_EXPENSE" ? "expense_id" : "income_id"]: id,
                  },
                  error: null,
                });
              }
              if (proposal.status === "REJECTED") {
                return Promise.resolve({
                  data: {
                    status: "REJECTED",
                    expense_id: null,
                    income_id: null,
                  },
                  error: null,
                });
              }
              const snapshot = proposal.payload._web_confirmation;
              if (
                !snapshot ||
                JSON.stringify(snapshot.presented) !== JSON.stringify(
                  proposal.payload[
                    proposal.operation_type === "CREATE_EXPENSE" ? "expense" : "income"
                  ],
                )
              ) {
                return Promise.resolve({ data: null, error: { code: "40001" } });
              }
              if (proposal.operation_type === "CREATE_EXPENSE") {
                const expenseId = `expense-${createdExpenses.length + 1}`;
                createdExpenses.push({
                  context: { householdId: args.p_household_id },
                  input: {
                    ...snapshot.persistence,
                    splits: snapshot.persistence.distributions.map((distribution) => ({
                      householdMemberId: distribution.householdMemberId,
                      percentage: distribution.percentage,
                    })),
                  },
                });
                Object.assign(proposal, {
                  status: "COMPLETED",
                  expense_id: expenseId,
                  income_id: null,
                  resolved_at: "2026-08-12T12:00:00.000Z",
                });
                bumpProposalVersion(proposal);
                return Promise.resolve({
                  data: { status: "CREATED", expense_id: expenseId },
                  error: null,
                });
              }
              const incomeId = `income-${createdIncomes.length + 1}`;
              createdIncomes.push({
                context: {
                  householdId: args.p_household_id,
                  memberId: snapshot.persistence.createdBy,
                },
                input: snapshot.persistence,
              });
              Object.assign(proposal, {
                status: "COMPLETED",
                expense_id: null,
                income_id: incomeId,
                resolved_at: "2026-08-12T12:00:00.000Z",
              });
              bumpProposalVersion(proposal);
              return Promise.resolve({
                data: { status: "CREATED", income_id: incomeId },
                error: null,
              });
            },
          };
        },
      };
    }
    if (cache.has(resolved)) return cache.get(resolved).exports;
    const loaded = { exports: {} };
    cache.set(resolved, loaded);
    const output = ts.transpileModule(fs.readFileSync(resolved, "utf8"), {
      compilerOptions: {
        esModuleInterop: true,
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
      },
      fileName: resolved,
    }).outputText;
    const localRequire = (specifier) => {
      const target = resolveTypeScriptModule(specifier, resolved);
      return target ? load(target) : require(specifier);
    };
    new Function("require", "module", "exports", output)(
      localRequire,
      loaded,
      loaded.exports,
    );
    return loaded.exports;
  }

  return load;
}

function expectAgentError(promise, code) {
  return promise
    .then(() => assert.fail(`Expected ${code}`))
    .catch((error) => {
      assert.equal(error.code, code);
    });
}

async function main() {
  let expenseDomainErrorClass;
  let incomeDomainErrorClass;
  let categoryDomainErrorClass;
  const fakeExpenseService = {
    async prepareExpenseCreation(context, input) {
      return {
        householdId: context.householdId,
        createdBy: input.createdBy,
        paidByMemberId: input.paidByMemberId,
        categoryId: input.categoryId ?? null,
        receiptId: input.receiptId ?? null,
        merchant: input.merchant ?? null,
        totalAmount: input.totalAmount,
        expenseDate: input.expenseDate,
        description: input.description ?? null,
        source: input.source,
        items: input.items ?? [],
        distributions: input.splits.map((split) => ({
          householdMemberId: split.householdMemberId,
          amount: (input.totalAmount * split.percentage) / 100,
          percentage: split.percentage,
        })),
      };
    },
    async getExpenseById(context, expenseId) {
      if (hydrationFailure) {
        throw new expenseDomainErrorClass(
          "CREATED_NOT_HYDRATED",
          "created but not hydrated",
        );
      }
      return { id: expenseId };
    },
    async createExpense(context, input) {
      createdExpenses.push({ context, input });
      if (hydrationFailure) {
        throw new expenseDomainErrorClass(
          "CREATED_NOT_HYDRATED",
          "created but not hydrated",
        );
      }
      return { id: `expense-${createdExpenses.length}` };
    },
    async listExpenses(context, filters) {
      operations.push({ type: "expense-list", context, filters });
      return [{ id: "expense-read-1", totalAmount: 12 }];
    },
  };
  const fakeIncomeService = {
    async prepareIncomeCreation(context, input) {
      return {
        ...input,
        householdId: context.householdId,
        createdBy: context.memberId,
        categoryId: input.categoryId ?? null,
      };
    },
    async getIncomeById(context, incomeId) {
      if (missingIncomeIds.has(incomeId)) {
        throw new incomeDomainErrorClass("NOT_FOUND", "Income was deleted");
      }
      return { id: incomeId };
    },
    async createIncome(context, input) {
      createdIncomes.push({ context, input });
      return { id: `income-${createdIncomes.length}`, ...input };
    },
    async listIncomes(context, filters) {
      operations.push({ type: "income-list", context, filters });
      return {
        incomes: [{ id: "income-read-1", amount: 25 }],
        summary: { totalIncome: 25 },
        pagination: { total: 1, page: 1, pageSize: 25, totalPages: 1 },
      };
    },
  };
  const fakeBalanceService = {
    async getBalance(context) {
      operations.push({ type: "balance-read", context });
      return {
        members: [{ memberId: memberA, paid: 10, share: 5, balance: 5 }],
      };
    },
  };
  const fakeCategoryService = {
    async listActiveCategoryMacros(movementType) {
      return [...new Map((await fakeCategoryService.listHierarchicalCategories(movementType)).map(c => [c.macroId, { id: c.macroId, name: c.macroName }])).values()];
    },
    async listCategories() {
      operations.push({ type: "category-read" });
      return [
        { id: "category-1", name: "Food" },
        { id: "category-salud", name: "Salud" },
        { id: "category-vivienda", name: "Vivienda" },
        { id: "category-transporte", name: "Transporte" },
        { id: "category-mascotas", name: "Mascotas" },
        { id: "category-ocio", name: "Ocio" },
      ];
    },
    async listHierarchicalCategories(movementType) {
      operations.push({ type: "category-hierarchical-read", movementType });
      const categories = [
        ["category-1", "Food", "Household", "Household"],
        ["category-salud", "Salud", "Health", "Health"],
        ["category-vivienda", "Vivienda", "Home", "Home"],
        ["category-transporte", "Transporte", "Mobility", "Mobility"],
        ["category-mascotas", "Mascotas", "Pets", "Pets"],
        ["category-ocio", "Ocio", "Leisure", "Leisure"],
      ];
      if (movementType === "INCOME") {
        const transporteIndex = categories.findIndex(
          ([id]) => id === "category-transporte",
        );
        categories.splice(transporteIndex, 1);
        categories.push([
          "category-income-salary",
          "Sueldo mensual",
          "income-salary",
          "Salario",
        ]);
      } else {
        categories.push([
          "category-expense-restaurants",
          "Restaurantes",
          "Household",
          "Household",
        ]);
        if (includeMarketCategory) {
          categories.push(["category-market", "Supermercado", "category-food-macro", "Alimentación"]);
        }
      }
      if (process.argv.includes("--h015") && movementType === "EXPENSE") {
        categories.push(["category-transit", "Taxi", "macro-transport", "Transporte"], ["category-travel-transit", "Transporte", "macro-travel", "Viajes"]);
      }
      if (duplicateCategoryNames) {
        categories.push([
          "category-food-duplicate",
          "Food",
          "Leisure",
          "Leisure",
        ]);
      }
      if (includeInvalidHierarchyCategory) {
        categories.push(["category-invalid-parent", "Invalid parent", "Household", "Household"]);
      }
      const rows = [
        ...categories.map(([id, name, macroId, macroName]) => ({
          id,
          name,
          movementType,
          level: "MICRO",
          parentId: id === "category-invalid-parent" ? "other-macro" : macroId,
          isActive: true,
          macroId,
          macroName,
          path: `${macroName} → ${name}`,
        })),
        ...createdAgentCategories
          .filter((category) => category.movementType === movementType)
          .map((category) => ({ ...category })),
      ];
      return rows.filter((category) => !unavailableCategoryIds.has(category.id)).map((category) => ({
        ...category,
        movementType,
      }));
    },
    async createOrReuseMicroCategory({ name, movementType, parentMacroId }) {
      operations.push({
        type: "category-create",
        name,
        movementType,
        parentMacroId,
      });
      if (categoryCreationFailureCode) {
        throw new categoryDomainErrorClass(
          categoryCreationFailureCode,
          "fake category creation failure",
        );
      }
      const normalizedName = canonicalCategoryName(name);
      const existing = createdAgentCategories.find(
        (category) =>
          category.movementType === movementType &&
          category.parentId === parentMacroId &&
          canonicalCategoryName(category.name) === normalizedName,
      );
      if (existing) return { ...existing };
      const macroNames = {
        Household: "Household",
        Health: "Health",
        Home: "Home",
        Mobility: "Mobility",
        Pets: "Pets",
        Leisure: "Leisure",
      };
      const macroName = macroNames[parentMacroId];
      assert.ok(macroName, `unexpected fake category macro: ${parentMacroId}`);
      const category = {
        id: `category-created-${createdAgentCategories.length + 1}`,
        name: name.trim(),
        movementType,
        level: "MICRO",
        parentId: parentMacroId,
        isActive: true,
        macroId: parentMacroId,
        macroName,
        path: `${macroName} → ${name.trim()}`,
      };
      createdAgentCategories.push(category);
      return { ...category };
    },
  };
  const fakeSharingRuleService = {
    async listSharingRules(context) {
      operations.push({ type: "sharing-rule-read", context });
      return [{ id: "rule-1", name: "Equal", type: "PERCENTAGE", splits: [] }];
    },
  };
  let h011SingleMember = false;
  const fakeHouseholdMemberService = {
    async listHouseholdMembers(context) {
      operations.push({ type: "household-member-read", context });
      if (context.householdId === householdA) {
        const members = [
          { id: memberA, displayName: "Felipe" },
          { id: memberB, displayName: "Alejandra" },
        ];
        if (h011SingleMember) return members.slice(0, 1);
        if (ambiguousMemberNames) {
          members.push({
            id: "42000000-0000-4000-8000-000000000013",
            displayName: "Alejandra",
          });
        }
        if (normalizedMemberNames) {
          members.push({ id: memberC, displayName: "Ángela Gómez" });
        }
        return members;
      }
      return [
        { id: "42000000-0000-4000-8000-000000000013", displayName: "Carlos" },
      ];
    },
  };
  let interpreterCalls = 0;
  let mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "mercado",
    description: null,
    totalAmount: "85000",
    expenseDate: "2026-08-11",
    paidBySelf: true,
    categoryName: "Food",
  };
  const load = createLoader(
    new Map([
      [expenseServiceModule, fakeExpenseService],
      [incomeServiceModule, fakeIncomeService],
      [balanceServiceModule, fakeBalanceService],
      [categoryServiceModule, fakeCategoryService],
      [sharingRuleServiceModule, fakeSharingRuleService],
      [householdMemberServiceModule, fakeHouseholdMemberService],
      [
        openaiAdapterModule,
        {
          interpretExpenseMessage: async () => {
            interpreterCalls += 1;
            return mockInterpretation;
          },
        },
      ],
    ]),
  );
  expenseDomainErrorClass = load(
    path.join(root, "modules", "expenses", "expense.types.ts"),
  ).ExpenseDomainError;
  incomeDomainErrorClass = load(
    path.join(root, "modules", "incomes", "income.types.ts"),
  ).IncomeDomainError;
  categoryDomainErrorClass = load(
    path.join(root, "modules", "categories", "category.types.ts"),
  ).CategoryDomainError;
  const agentService = load(agentServiceModule);
  const pendingProposalRepository = load(pendingProposalRepositoryModule);
  const categoryDraftService = load(categoryDraftServiceModule);
  const tool = load(toolModule);
  const conversation = load(conversationModule);
  if(process.argv.includes("--p4-budget")){
    const repository=load(path.join(root,"modules","budgets","agent-budget.repository.ts"));
    let fail=false, status="ACTIVE", observed, noExcess=false;
    const macro={id:"a",name:"Alimentación",level:"MACRO",parent_id:null,limit:"100000",spent:"70000",state:"AVAILABLE",used_percent:"70"};
    const states=[
      {...macro,id:"f",name:"Ropa",limit:"100",spent:"100",state:"REACHED"},
      {...macro,id:"g",name:"Viajes",limit:"100",spent:"80",state:"NEAR_LIMIT"},
      {...macro,id:"h",name:"Salud",limit:"0",spent:"0",state:"REACHED",used_percent:null},
      {...macro,id:"i",name:"Vivienda",limit:"10",spent:"10.01",state:"EXCEEDED"},
      {...macro,id:"j",name:"Arte",limit:null,spent:"500000",state:"UNBUDGETED"},
    ]
    const micro={...macro,id:"b",level:"MICRO",name:"Domicilios",parent_id:"a",limit:"90000"};
    repository.readAgentBudget=async (ctx,month)=>{
      observed=month;
      if(fail)throw new Error("private");
      const fixture={status,global:macro,expected_income:null,actual_income:"3000000",actual_expense:"82000",unassigned:null,assigned:"100000",covered:"70000",uncovered:"12000",planned_saving:"50000",categories:[macro,micro,...states,{...micro,id:"c",name:"Mercado",limit:null,state:"UNBUDGETED"},{...macro,id:"d",name:"Transporte",limit:"0",spent:"1",state:"EXCEEDED",used_percent:null},{...micro,id:"e",name:"Transporte",parent_id:"a"}]}
      if(noExcess)fixture.categories=fixture.categories.filter(c=>c.state!=="EXCEEDED")
      return fixture
    }
    for(const source of ["WEB","WHATSAPP"]){
      const clock=new Date("2027-01-01T02:00:00Z")
      const ctx=source==="WEB"?contextA:withWhatsAppExecution({...contextA,source})
      const counts=[proposals.length,categoryDrafts.length,createdExpenses.length,createdIncomes.length]
      async function query(message,match,actor=ctx){
        const r=await conversation.processAgentMessage(actor,{message},()=>assert.fail("model"),clock)
        assert.equal(r.operation,"GET_BUDGET")
        if(actor.source==="WHATSAPP")assert.equal(r.budgetCard,undefined)
        if(actor.source==="WEB" && r.budgetCard){
          assert.ok(!("categories" in r.budgetCard))
          assert.deepEqual(r.data,[])
          assert.ok(r.budgetCard.rows.every(item=>!("id" in item) && !("category_id" in item)))
        }
        assert.match(r.message,match)
        return r.message
      }
      for(const message of ["¿En qué categorías estoy excedido?","¿En qué categorías estoy excedida este mes?","¿Qué límites del presupuesto superé?","¿En qué categorías me estoy excediendo?"]){
        const result=await query(message,/Vivienda/)
        const marker=source==="WEB"?"**":"*"
        assert.ok(result.startsWith(marker+"Presupuestos excedidos"+marker+"\n"))
        assert.ok(result.includes(marker+"Vivienda"+marker+"\n"))
        assert.match(result,/• Presupuesto: \$0\n• Gastado: \$1\n• Exceso: \$1/)
        assert.match(result,/Transporte/)
        assert.doesNotMatch(result,/Domicilios|Alimentación|Arte|Ropa|Viajes|Mercado|Salud|sin presupuesto/)
      }
      if(source==="WEB"){
        const inspect=async message=>(await conversation.processAgentMessage(ctx,{message},()=>assert.fail("model"),clock)).budgetCard
        const summary=await inspect("¿Cómo voy con mi presupuesto?")
        assert.equal(summary.kind,"summary")
        assert.equal(summary.rows[0].limit,"100000")
        const excess=await inspect("¿En qué categorías estoy excedido?")
        assert.equal(excess.kind,"alerts")
        assert.ok(excess.rows.length>=2 && excess.rows.every(c=>c.state==="EXCEEDED" && c.limit!==null))
        assert.ok(excess.rows.some(c=>c.limit==="0" && c.spent==="1"))
        const single=await inspect("¿Cuánto me queda para domicilios?")
        assert.equal(single.kind,"category")
        assert.equal(single.indicators,undefined)
        assert.ok(single.rows.every(c=>c.label.includes("Domicilios")))
        const simulated=await inspect("¿Qué pasa si gasto 80.000 en domicilios?")
        assert.equal(simulated.kind,"simulation")
        assert.equal(simulated.rows.filter(c=>c.label==="Global cubierto").length,1)
        assert.equal(simulated.rows.find(c=>c.label==="Global cubierto").projected,"150000.00")
      }
      await query("¿Cómo voy con mi presupuesto?",/2026-12/)
      await query("¿Cuánto presupuesto tengo este mes?",/100.000/)
      await query("¿Cuánto me queda para alimentación?",/30.000/)
      await query("¿Qué límites he alcanzado?",/Ropa/)
      await query("¿Cuánto gasté sin cobertura?",/12.000/)
      noExcess=true
      await query("¿En qué categorías estoy excedido?",/No hay.*excedido/)
      noExcess=false
      await query("¿Cuánto me queda para domicilios?",/20.000/)
      await query("¿Cuánto me queda para mercado?",/Consume el límite/)
      await query("¿Cuánto me queda para transporte?",/Aclara/)
      await query("¿Cuánto me queda para Alimentación → Domicilios?",/20.000/)
      await query("¿Qué presupuestos están próximos al límite?",/Viajes/)
      await query("¿Cuánto me queda disponible?",/30.000/)
      await query("¿Qué pasa si gasto 200.000 en domicilios?",/270.000/)
      await query("Si hago una compra de 50.000 en alimentación, ¿me excedería?",/120.000/)
      await query("Ver presupuesto de 2026-11-12",/2026-11/)
      await query("Presupuesto en el hogar secreto",/Selecciona el hogar/)
      await query("¿Cuánto me queda para macro transporte?",/Exceso/)
      await query("¿Cuál era mi presupuesto el mes pasado?",/2026-11/)
      await query("¿Cuál era mi presupuesto en enero de 2023?",/2023-01/)
      await query("¿Cuánto había planeado ahorrar?",/50.000/)
      await query("¿Cuánto he gastado sin presupuesto?",/12.000/)
      await query("¿En qué categorías me estoy excediendo?",/Transporte/)
      await query("¿Qué pasa si gasto otros 80.000 en domicilios?",/70.000 → .*150.000/)
      await query("¿Qué pasa si gasto 80.000 en domicilios a medias?",/110.000/,{...ctx,personal:true})
      await query("Si gasto 80.000 en domicilios, mi parte 25%",/90.000/,{...ctx,personal:true})
      await query("Si gasto 80.000 en domicilios 70/30",/porcentaje/,{...ctx,personal:true})
      const tool=load(path.join(root,"modules","agent","tools","budget.tool.ts"))
      const impact=totalAmount=>tool.expenseNotice(ctx,{totalAmount,expenseDate:"2025-02-19",categoryId:"b"})
      assert.equal(await impact(1000),"")
      assert.match(await impact(10000),/Próximo/)
      assert.equal(observed,"2025-02")
      assert.match(await impact(30000),/alcanzado/)
      assert.match(await impact(31000),/Exceso/)
      const mark=source==="WEB"?"**":"*"
      assert.ok((await impact(31000)).startsWith(mark+"⚠️ Impacto presupuestal"+mark))
      assert.ok((await query("¿Cómo voy con mi presupuesto?",/Consumo: 70%/)).includes(mark+"Resumen presupuestal"+mark))
      assert.match(await tool.expenseNotice(ctx,{totalAmount:1,expenseDate:"2025-01-01",categoryId:"d"}),/Exceso/)
      status="DRAFT"
      assert.equal(await impact(31000),"")
      await query("Ver presupuesto",/borrador/)
      status="NONE"
      await query("Ver presupuesto",/No hay presupuesto/)
      status="ACTIVE"
      fail=true
      await query("Ver presupuesto",/No pude/)
      fail=false
      assert.deepEqual([proposals.length,categoryDrafts.length,createdExpenses.length,createdIncomes.length],counts)
      console.log("PASS P4 "+source+" summaries, routes, periods, simulations, thresholds, no writes")
    }
    return
  }
  if (process.argv.includes("--h015")) {
    const { catalogResult, parseCatalogRequest } = load(path.join(root, "modules", "agent", "category-catalog.ts"));
    const largeCatalog = async movementType => ({
      macros: [{ id: "macro-test", name: "Macro extensa" }],
      micros: Array.from({ length: 180 }, (_, i) => ({ id: String(i), name: "Microcategoría " + String(i).padStart(3, "0"), macroId: "macro-test", macroName: "Macro extensa", path: "Macro extensa → Microcategoría " + i, movementType, level: "MICRO", isActive: true, parentId: "macro-test" })),
    });
    const page = await catalogResult(parseCatalogRequest("Ver catálogo completo"), largeCatalog);
    assert.match(page.message, /Página 1 de/);
    assert.ok(page.message.length < 4096);
    const next = await catalogResult(parseCatalogRequest("Ver catálogo completo página 2"), largeCatalog);
    assert.match(next.message, /Página 2 de/);
    assert.ok(next.message.length < 4096);
    const structured = await catalogResult(parseCatalogRequest("Ver catálogo completo"), largeCatalog, true);
    assert.equal(structured.categoryCatalog.length, 2);
    assert.equal(structured.categoryCatalog.reduce((sum, group) => sum + group.micros.length, 0), 360);
    assert.equal(structured.message, page.message);
    assert.equal(page.categoryCatalog, undefined);
    console.log("PASS H0.1.6 full Web catalog, unchanged paginated textual fallback");
    console.log("PASS H0.1.5 bounded stateless catalogue pagination");
    includeMarketCategory = true;
    for (const source of ["WEB", "WHATSAPP"]) {
      const base = { ...contextA, source, conversationKey: "H015-" + source };
      const context = source === "WHATSAPP" ? withWhatsAppExecution(base) : base;
      const original = await tool.createExpenseTool(context, { ...expenseInput, description: null });
      const row = () => proposals.find(p => p.id === original.proposalId);
      const before = createdExpenses.length;
      const noModel = async () => { throw new Error("Unexpected model call"); };
      const ask = (message, interpreter = noModel) => conversation.processAgentMessage(context, { message }, interpreter, new Date("2026-12-22T18:00:00Z"));
      const correction = await ask("Cambiar categoría a Transporte", async () => ({ kind: "CORRECTION", changes: [{ field: "category", value: "Transporte" }] }));
      assert.equal(correction.type, "CLARIFICATION_REQUIRED");
      assert.match(correction.message, /Transporte — Macrocategoría/);
      assert.match(correction.message, /Viajes → Transporte — Microcategoría/);
      assert.ok(row().payload.expense.pendingCorrection);
      const version = row().version;
      const confirmation = await ask("Sí");
      assert.equal(confirmation.type, "CLARIFICATION_REQUIRED");
      assert.equal(createdExpenses.length, before);
      for (const [command, expected] of [
        ["Ver categorías", /Ver macrocategorías de gastos/],
        ["Ver macrocategorías", /📂 Transporte/],
        ["Ver microcategorías de Transporte", /Taxi/],
        ["Qué subcategorías tiene Alimentación", /Supermercado/],
        ["Ver categorías de ingresos", /Salario/],
        ["Buscar categoría Transporte", /Viajes → Transporte — Microcategoría/],
        ["Ver catálogo completo", /Ingresos/],
      ]) {
        const result = await ask(command);
        assert.equal(result.operation, "GET_CATEGORIES");
        assert.match(result.message, expected);
        assert.ok(result.message.length < 4096);
        if (source === "WEB" && command === "Ver catálogo completo") {
          assert.ok(result.categoryCatalog.some(group => group.movementType === "EXPENSE" && group.name === "Transporte" && group.micros.some(micro => micro.name === "Taxi")));
          assert.ok(result.categoryCatalog.some(group => group.movementType === "INCOME" && group.name === "Salario"));
        } else assert.equal(result.categoryCatalog, undefined);
        assert.equal(row().version, version);
        assert.ok(row().payload.expense.pendingCorrection);
      }
      const select = await ask("macro Transporte");
      assert.equal(select.type, "CLARIFICATION_REQUIRED");
      assert.match(select.message, /Taxi/);
      assert.ok(row().payload.expense.pendingCorrection);
      const updated = await ask("Taxi");
      assert.equal(updated.type, "PROPOSAL_UPDATED");
      assert.equal(row().payload.expense.categoryId, "category-transit");
      assert.equal(row().payload.expense.pendingCorrection, undefined);
      const path = await ask("Cambiar categoría a Viajes → Transporte", async () => ({ kind: "CORRECTION", changes: [{ field: "category", value: "Viajes → Transporte" }] }));
      assert.equal(path.type, "PROPOSAL_UPDATED");
      assert.equal(row().payload.expense.categoryId, "category-travel-transit");
      assert.equal(createdExpenses.length, before);
      await ask("Cancelar");
      console.log("PASS H0.1.5 catalogue, durable ambiguous correction and explicit category path " + source);
    }
    return;
  }
  if (process.argv.includes("--h014")) {
    includeMarketCategory = true;
    const now = new Date("2026-12-22T18:00:00Z");
    const incomeTool = load(path.join(root, "modules", "agent", "tools", "create-income.tool.ts"));
    const testExpense = { ...expenseInput, totalAmount: 50000, description: "Original", splits: [{ householdMemberId: memberA, percentage: 50 }, { householdMemberId: memberB, percentage: 50 }] };
    for (const source of ["WEB", "WHATSAPP"]) {
      const makeContext = key => {
        const ctx = { ...contextA, source, conversationKey: "H014-" + source + "-" + key };
        return source === "WHATSAPP" ? withWhatsAppExecution(ctx) : ctx;
      };
      const ask = (context, message, changes, version) => conversation.processAgentMessage(context, { message, ...(version ? { proposalVersion: version } : {}) }, async () => ({ kind: "CORRECTION", changes }), now);
      const context = makeContext("expense");
      const budgetRepo=load(path.join(root,"modules","budgets","agent-budget.repository.ts"))
      let unavailable=false
      budgetRepo.readAgentBudget=async (actor,period)=>{
        assert.equal(actor.householdId,context.householdId)
        if(unavailable)throw Error("internal")
        return {status:"ACTIVE",global:{limit:null},categories:[{id:row().payload.expense.categoryId,name:"Límite del mes",parent_id:null,limit:"50000",spent:"30000"}]}
      }
      const original = await tool.createExpenseTool(context, testExpense);
      const expenseCount = createdExpenses.length;
      const row = () => proposals.find(p => p.id === original.proposalId);
      const update = await ask(context, "Cambiar monto a 10000 y descripción a Almuerzo", [{ field: "amount", value: "10000" }, { field: "description", value: "Almuerzo" }]);
      assert.equal(update.type, "PROPOSAL_UPDATED", JSON.stringify(update));
      assert.equal(update.proposalId, original.proposalId);
      assert.match(update.budgetNotice,/40.000/)
      if(source==="WEB"){
        assert.equal(update.budgetCard.kind,"impact")
        assert.ok(update.budgetCard.rows.some(r=>r.projected))
      }
      unavailable=true
      assert.equal(row().payload.expense.totalAmount, 10000);
      assert.equal(row().payload.expense.description, "Almuerzo");
      assert.deepEqual(row().payload.expense.splits, testExpense.splits);
      assert.equal(createdExpenses.length, expenseCount);
      const date = await ask(context, "Cambiar fecha a ayer", [{ field: "date", value: "ayer" }]);
      assert.equal(date.type, "PROPOSAL_UPDATED");
      assert.match(date.budgetNotice,/No pude consultar/)
      unavailable=false
      assert.equal(row().payload.expense.expenseDate, "2026-12-21");
      const literal = await ask(context, "Cambiar descripción a: Cambiar monto a 1", []);
      assert.equal(literal.type, "PROPOSAL_UPDATED");
      assert.equal(row().payload.expense.description, "Cambiar monto a 1");
      assert.equal(row().payload.expense.totalAmount, 10000);
      const cleared = await ask(context, "Elimina la descripción", []);
      assert.equal(cleared.type, "PROPOSAL_UPDATED");
      assert.equal(row().payload.expense.description, null);
      const payer = await ask(context, "Cambiar pagador a Alejandra", [{ field: "payer", value: "Alejandra" }]);
      assert.equal(payer.type, "PROPOSAL_UPDATED");
      assert.equal(row().payload.expense.paidByMemberId, memberB);
      assert.deepEqual(row().payload.expense.splits, testExpense.splits);
      const split = await ask(context, "Cambiar distribución a 70% Felipe, 30% Alejandra", [{ field: "distribution", value: "Felipe 70%, Alejandra 30%" }]);
      assert.equal(split.type, "PROPOSAL_UPDATED");
      assert.deepEqual(row().payload.expense.splits, [{ householdMemberId: memberA, percentage: 70 }, { householdMemberId: memberB, percentage: 30 }]);
      const beforeIncomplete = row().payload.expense.totalAmount;
      const incomplete = await ask(context, "Cambiar monto a 20000 y categoría a Alimentación", [{ field: "amount", value: "20000" }, { field: "category", value: "Alimentación" }]);
      assert.equal(incomplete.type, "CLARIFICATION_REQUIRED", JSON.stringify(incomplete));
      assert.ok(row().payload.expense.pendingCorrection);
      assert.equal(row().payload.expense.totalAmount, beforeIncomplete);
      const snapshot=JSON.stringify(row())
      await conversation.processAgentMessage(context,{message:"Si gasto 10.000 en transporte"},undefined,now)
      assert.equal(JSON.stringify(row()),snapshot)
      const blocked = await conversation.processAgentMessage(context, { message: "Sí" });
      assert.equal(blocked.type, "CLARIFICATION_REQUIRED");
      assert.equal(createdExpenses.length, expenseCount);
      await expectAgentError(agentService.confirmAgentProposal(context, original.proposalId), "PROPOSAL_NOT_AVAILABLE");
      const otherSource = source === "WEB" ? "WHATSAPP" : "WEB";
      const isolated = { ...context, source: otherSource };
      const foreignChannel = otherSource === "WHATSAPP" ? withWhatsAppExecution(isolated) : isolated;
      assert.equal((await conversation.processAgentMessage(foreignChannel, { message: "Sí" })).message, "No tienes ninguna operación pendiente por confirmar.");
      const otherContext = { ...context, householdId: householdB, actorMemberId: memberB };
      const foreignHousehold = source === "WHATSAPP" ? withWhatsAppExecution(otherContext) : otherContext;
      assert.equal((await conversation.processAgentMessage(foreignHousehold, { message: "Sí" })).message, "No tienes ninguna operación pendiente por confirmar.");
      assert.equal(row().payload.expense.totalAmount, beforeIncomplete);
      // Fresh service entry point and persisted draft, then category option.
      const selected = await conversation.processAgentMessage(context, { message: "1" }, undefined, now);
      assert.equal(selected.type, "PROPOSAL_UPDATED", JSON.stringify(selected));
      assert.match(selected.budgetNotice,/50.000/)
      assert.equal(row().payload.expense.totalAmount, 20000);
      assert.equal(row().payload.expense.categoryId, "category-market");
      assert.equal(row().payload.expense.pendingCorrection, undefined);
      const fixed = await ask(context, "Cambiar distribución a Felipe 1000 y Alejandra 19000", [{ field: "distribution", value: "Felipe 1000 y Alejandra 19000" }]);
      assert.equal(fixed.type, "CLARIFICATION_REQUIRED");
      assert.ok(row().payload.expense.pendingCorrection);
      const finished = await conversation.processAgentMessage(context, { message: "50/50" }, undefined, now);
      assert.equal(finished.type, "PROPOSAL_UPDATED");
      assert.deepEqual(row().payload.expense.splits, testExpense.splits);
      if (source === "WEB") {
        const stale = await conversation.processAgentMessage(context, { message: "Sí", proposalVersion: original.version });
        assert.equal(stale.type, "PROPOSAL_UPDATED");
        const reloaded = await conversation.processAgentMessage(context, { message: "Sí", proposalVersion: null, presentedProposalId: null });
        assert.equal(reloaded.type, "PROPOSAL_UPDATED");
        assert.equal(reloaded.proposalVersion, finished.proposalVersion);
        assert.equal(createdExpenses.length, expenseCount);
      }
      const confirmed = await conversation.processAgentMessage(context, { message: "Sí", proposalVersion: finished.proposalVersion });
      assert.equal(confirmed.type, "CONFIRMED");
      assert.equal(createdExpenses.length, expenseCount + 1);
      assert.equal(createdExpenses.at(-1).input.totalAmount, 20000);
      const distributions = source === "WEB" ? createdExpenses.at(-1).input.distributions : operations.findLast(op => op.name === "fn_confirm_whatsapp_expense_event").args.p_distributions;
      assert.equal(distributions[0].amount, 10000);
      assert.equal((await conversation.processAgentMessage(context, { message: "Sí" })).message, "✅ Este gasto ya fue registrado correctamente. No necesitas confirmarlo de nuevo.");
      assert.equal(createdExpenses.length, expenseCount + 1);
      const terminal = await ask(context, "Cambiar monto a 1", [{ field: "amount", value: "1" }]);
      assert.match(terminal.message, /propuesta activa/);

      const incomeContext = makeContext("income");
      const incomeOriginal = await incomeTool.createIncomeTool(incomeContext, { memberId: memberA, amount: 1000, incomeDate: "2026-12-22", description: "original", categoryId: "category-income-salary" });
      const incomeBefore = createdIncomes.length;
      const incomeUpdated = await ask(incomeContext, "Cambiar monto a 2000 y descripción a sueldo", [{ field: "amount", value: "2000" }, { field: "description", value: "sueldo" }]);
      assert.equal(incomeUpdated.type, "PROPOSAL_UPDATED");
      assert.equal(incomeUpdated.proposalId, incomeOriginal.proposalId);
      assert.equal(incomeUpdated.payload.income.memberId, memberA);
      assert.equal(incomeUpdated.payload.income.amount, 2000);
      assert.equal((await conversation.processAgentMessage(incomeContext,{message:"Sí",proposalVersion:incomeUpdated.proposalVersion})).type, "CONFIRMED");
      assert.equal(createdIncomes.length, incomeBefore + 1);
      assert.equal(createdIncomes.at(-1).input.amount, 2000);

      const invalidCtx = makeContext("invalid");
      const invalidProposal = await tool.createExpenseTool(invalidCtx, testExpense);
      const invalid = await ask(invalidCtx, "Cambiar monto a -5", [{ field: "amount", value: "-5" }]);
      assert.equal(invalid.type, "CLARIFICATION_REQUIRED");
      assert.equal(proposals.find(p=>p.id===invalidProposal.proposalId).payload.expense.totalAmount, 50000);
      assert.equal((await conversation.processAgentMessage(invalidCtx,{message:"Sí"})).type, "CLARIFICATION_REQUIRED");
      const corrected = await conversation.processAgentMessage(invalidCtx,{message:"10000"},undefined,now);
      assert.equal(corrected.type,"PROPOSAL_UPDATED");
      const destination = await ask(invalidCtx, "Cambiar hogar a Familia", [{field:"household",value:"Familia"}]);
      assert.equal(destination.type,"CLARIFICATION_REQUIRED");
      assert.match(destination.message,/fijos/);
      assert.equal((await conversation.processAgentMessage(invalidCtx,{message:"Cancelar"})).type,"REJECTED");
      assert.equal(createdExpenses.length,expenseCount+1);
      const operationCtx = makeContext("operation-immutable");
      const operationProposal = await tool.createExpenseTool(operationCtx,testExpense);
      const operationChange = await ask(operationCtx,"Cambiar tipo a ingreso",[{field:"operation",value:"ingreso"}]);
      assert.match(operationChange.message,/fijos/);
      assert.equal(proposals.find(p=>p.id===operationProposal.proposalId).operation_type,"CREATE_EXPENSE");
      await conversation.processAgentMessage(operationCtx,{message:"Cancelar"});
      const personalCtx = { ...makeContext("personal-distribution"), personal: true };
      await tool.createExpenseTool(personalCtx,{...testExpense,splits:[{householdMemberId:memberA,percentage:100}]});
      const personalSplit = await ask(personalCtx,"Cambiar distribución a 50/50",[{field:"distribution",value:"50/50"}]);
      assert.equal(personalSplit.type,"CLARIFICATION_REQUIRED");
      assert.match(personalSplit.message,/100%/);
      assert.equal((await conversation.processAgentMessage(personalCtx,{message:"Sí"})).type,"CLARIFICATION_REQUIRED");
      await conversation.processAgentMessage(personalCtx,{message:"Cancelar"});
      assert.equal(createdExpenses.length,expenseCount+1);
      console.log("PASS H0.1.4 " + source + ": multi-field correction, persisted lock, stale version, categories, split, cancellation, terminal and idempotency");
    }
    return;
  }
  if (process.argv.includes("--h011") || process.argv.includes("--h012") || process.argv.includes("--h013")) {
    const clock = new Date("2026-12-22T01:46:00Z");
    const later = new Date("2026-12-22T06:00:00Z");
    includeMarketCategory = true;
    const expense = { kind: "CREATE_EXPENSE", totalAmount: "50000", expenseDate: null, categoryName: "Supermercado", paidBySelf: null, paidByMemberName: null, merchant: null, description: null, splitRequested: false, splitInstructions: null };
    for (const source of ["WEB", "WHATSAPP"]) {
      const context = (key) => {
        const base = { ...contextA, source, householdName: "Familia", conversationKey: `H011-${source}-${key}` };
        return source === "WHATSAPP" ? withWhatsAppExecution(base) : base;
      };
      const ask = (ctx, message, interpretation = expense, now = clock) => conversation.processAgentMessage(ctx, { message }, async () => ({ ...interpretation }), now);
      const before = createdExpenses.length;
      const confirmationCallsBefore = interpreterCalls;
      const noProposal = context("confirm-idle");
      const initialCounts = [proposals.length, categoryDrafts.length, createdExpenses.length, createdIncomes.length];
      for (const message of ["Sí.", "Si", "Confirmar", "Sí, confirmar", "Confirmo"]) {
        const idleConfirmation = await conversation.processAgentMessage(noProposal, { message });
        assert.equal(idleConfirmation.message, "No tienes ninguna operación pendiente por confirmar.");
        assert.deepEqual(idleConfirmation.missingFields, []);
      }
      assert.equal(interpreterCalls, confirmationCallsBefore);
      assert.deepEqual([proposals.length, categoryDrafts.length, createdExpenses.length, createdIncomes.length], initialCounts);
      const affirmationContext = context("affirmation-in-request");
      let affirmationInterpretations = 0;
      const affirmativeRequest = await conversation.processAgentMessage(affirmationContext, { message: "Sí, quiero registrar un gasto de 50.000 en alimentación" }, async () => {
        affirmationInterpretations++;
        return { ...expense };
      }, clock);
      assert.equal(affirmationInterpretations, 1);
      assert.deepEqual(affirmativeRequest.missingFields, ["splits"]);
      await conversation.processAgentMessage(affirmationContext, { message: "Cancelar" });
      assert.equal(createdExpenses.length, before);
      const idle = context("cancel-idle");
      const callsBeforeCancellation = interpreterCalls;
      const proposalCount = proposals.length;
      const draftCount = categoryDrafts.length;
      for (const command of ["Cancelar", "Cancela.", "cancelo", "cancelar operación"]) {
        const result = await conversation.processAgentMessage(idle, { message: command });
        assert.equal(result.message, "No tienes ninguna operación pendiente por cancelar.");
        assert.deepEqual(result.missingFields, []);
      }
      assert.equal(interpreterCalls, callsBeforeCancellation);
      assert.equal(proposals.length, proposalCount);
      assert.equal(categoryDrafts.length, draftCount);
      assert.equal(createdExpenses.length, before);
      const descriptionContext = context("cancel-in-description");
      let descriptionInterpretations = 0;
      const description = await conversation.processAgentMessage(descriptionContext, { message: "registra el pago por cancelar una suscripción" }, async () => {
        descriptionInterpretations++;
        return { ...expense, description: "Pago por cancelar una suscripción" };
      }, clock);
      assert.equal(descriptionInterpretations, 1);
      assert.deepEqual(description.missingFields, ["splits"]);
      await conversation.processAgentMessage(descriptionContext, { message: "Cancelar" });
      assert.equal((await conversation.processAgentMessage(descriptionContext, { message: "Cancelar" })).message, "No tienes ninguna operación pendiente por cancelar.");
      assert.equal(categoryDrafts.some((row) => row.conversation_key === descriptionContext.conversationKey), false);
      const shared = context("shared");
      const initial = await ask(shared, "Quiero registrar un gasto de 50.000 en alimentación");
      assert.deepEqual(initial.missingFields, ["splits"]);
      const marker = source === "WHATSAPP" ? "*" : "**";
      assert.ok(initial.message.includes(marker + "👥 ¿Cómo quieres distribuir el gasto?" + marker));
      assert.ok(initial.message.includes(marker + "Integrantes del hogar:" + marker));
      assert.match(initial.message, /Monto: \$ 50\.000/);
      assert.match(initial.message, /• Felipe\n• Alejandra/);
      assert.match(initial.message, /• 50\/50\n• Felipe 70%, Alejandra 30%\n• 100% Felipe\n• 100% Alejandra/);
      const pendingSplit = await conversation.processAgentMessage(shared, { message: "Sí" });
      assert.deepEqual(pendingSplit.missingFields, ["splits"]);
      assert.equal(createdExpenses.length, before);
      const storedDraft = categoryDrafts.find((row) => row.conversation_key === shared.conversationKey);
      assert.equal(storedDraft.payload.date, "2026-12-21");
      assert.equal(storedDraft.payload.categoryName, "Alimentación");
      const afterSplit = await ask(shared, "50/50", expense, later);
      assert.deepEqual(afterSplit.missingFields, ["categoryId"]);
      assert.match(afterSplit.message, /Reconocí la categoría principal Alimentación/);
      assert.doesNotMatch(afterSplit.message, /No tengo esa categoría disponible/);
      assert.ok(afterSplit.message.includes(marker + "Distribución seleccionada:" + marker));
      assert.match(afterSplit.message, /• Felipe: 50.00% — \$ 25\.000\n• Alejandra: 50.00% — \$ 25\.000/);
      assert.match(afterSplit.message, /📂 Reconocí la categoría principal Alimentación/);
      const pendingMicro = await conversation.processAgentMessage(shared, { message: "Confirmar" });
      assert.deepEqual(pendingMicro.missingFields, ["categoryId"]);
      assert.ok(pendingMicro.options.every(({ name }) => name.startsWith("Alimentación")));
      assert.equal(createdExpenses.length, before);
      const proposal = await ask(shared, "1", expense, later);
      assert.equal(proposal.type, "PROPOSAL_CREATED");
      assert.equal(proposal.payload.expense.expenseDate, "2026-12-21");
      assert.equal(proposal.payload.expense.paidByMemberId, memberA);
      assert.deepEqual(proposal.payload.expense.splits, [{ householdMemberId: memberA, percentage: 50 }, { householdMemberId: memberB, percentage: 50 }]);
      assert.equal(createdExpenses.length, before);
      const originalSnapshot=JSON.stringify(proposals.find(row=>row.id===proposal.proposalId))
      const inquiry=await conversation.processAgentMessage(shared,{message:"¿Cómo voy con mi presupuesto?"},undefined,later)
      assert.equal(inquiry.operation,"GET_BUDGET")
      assert.equal(JSON.stringify(proposals.find(row=>row.id===proposal.proposalId)),originalSnapshot)
      const expenseConfirmation = await conversation.processAgentMessage(shared, { message: "sí", proposalId: proposal.proposalId }, undefined, later);
      assert.equal(expenseConfirmation.type, "CONFIRMED");
      assert.equal(expenseConfirmation.message, undefined);
      const callsBeforeRepeat = interpreterCalls;
      for (const input of [{ message: "Sí" }, { message: "Confirmar", proposalId: proposal.proposalId }, { message: "Confirmo" }]) {
        const repeated = await conversation.processAgentMessage(shared, input, undefined, later);
        assert.equal(repeated.message, "✅ Este gasto ya fue registrado correctamente. No necesitas confirmarlo de nuevo.");
        assert.equal(repeated.expenseId, expenseConfirmation.expenseId);
      }
      assert.equal(interpreterCalls, callsBeforeRepeat);
      assert.equal(createdExpenses.length, before + 1);
      const switchedBase = { ...shared, householdId: householdB, actorMemberId: memberB };
      const switched = source === "WHATSAPP" ? withWhatsAppExecution(switchedBase) : switchedBase;
      const afterSwitch = await conversation.processAgentMessage(switched, { message: "Sí" });
      assert.equal(afterSwitch.message, "No tienes ninguna operación pendiente por confirmar.");
      const otherChannelBase = { ...shared, source: source === "WEB" ? "WHATSAPP" : "WEB" };
      const otherChannel = otherChannelBase.source === "WHATSAPP" ? withWhatsAppExecution(otherChannelBase) : otherChannelBase;
      assert.equal((await conversation.processAgentMessage(otherChannel, { message: "Sí" })).message, "No tienes ninguna operación pendiente por confirmar.");
      assert.equal(createdExpenses.length, before + 1);
      const ambiguous = context("ambiguous");
      const clarification = await ask(ambiguous, "Quiero registrar un gasto de 50.000 en alimentación, pagado 50/50");
      assert.match(clarification.message, /un solo pagador/);
      const payerClarified = await ask(ambiguous, "yo");
      assert.deepEqual(payerClarified.missingFields, ["splits"]);
      const distributionClarified = await ask(ambiguous, "50/50");
      assert.deepEqual(distributionClarified.missingFields, ["categoryId"]);
      const canceledCapture = await ask(ambiguous, "cancelar");
      assert.equal(canceledCapture.type, "REJECTED");
      const named = context("different-payer");
      const namedProposal = await ask(named, "Gasté 50.000 en Supermercado, pagó Alejandra, todo para mí", { ...expense, paidBySelf: false, paidByMemberName: "Alejandra" });
      assert.equal(namedProposal.type, "PROPOSAL_CREATED", JSON.stringify(namedProposal));
      assert.equal(namedProposal.payload.expense.paidByMemberId, memberB);
      assert.deepEqual(namedProposal.payload.expense.splits, [{ householdMemberId: memberA, percentage: 100 }]);
      assert.equal((await ask(named, "cancelar")).type, "REJECTED");
      assert.equal((await ask(named, "cancelar")).message, "No tienes ninguna operación pendiente por cancelar.");
      assert.equal(proposals.find((row) => row.id === namedProposal.proposalId).status, "REJECTED");
      const afterReject = await conversation.processAgentMessage(named, { message: "Sí, confirmar" });
      assert.equal(afterReject.type, "REJECTED");
      assert.equal(afterReject.message, "Esta operación fue cancelada y ya no puede confirmarse.");
      assert.equal(createdExpenses.length, before + 1);
      const ratio = await ask(context("ratio"), "Gasté 50.000 en Supermercado ayer, reparto 50/50");
      assert.equal(ratio.type, "PROPOSAL_CREATED", JSON.stringify(ratio));
      assert.equal(ratio.payload.expense.expenseDate, "2026-12-20");
      const asymmetric = await ask(context("asymmetric"), "Gasté 50.000 en Supermercado, reparto 70/30");
      assert.deepEqual(asymmetric.missingFields, ["splits"]);
      const explicitAsymmetric = await ask(context("explicit-asymmetric"), "Gasté 50.000 en Supermercado, yo 70% y Alejandra 30%", { ...expense, splitRequested: true, splitInstructions: [{ participant: "SELF", name: null, percentage: "70", equalShare: false }, { participant: "NAME", name: "Alejandra", percentage: "30", equalShare: false }] });
      assert.equal(explicitAsymmetric.type, "PROPOSAL_CREATED");
      assert.deepEqual(explicitAsymmetric.payload.expense.splits, [{ householdMemberId: memberA, percentage: 70 }, { householdMemberId: memberB, percentage: 30 }]);
      normalizedMemberNames = true;
      const three = await ask(context("three-members"), "Gasté 50.000 en Supermercado, reparto 50/50");
      const threePrompt = await ask(context("three-members-new"), "Quiero registrar un gasto de 72.345 en alimentación", { ...expense, totalAmount: "72345" });
      assert.match(threePrompt.message, /Monto: \$ 72\.345/);
      assert.match(threePrompt.message, /• Ángela Gómez/);
      assert.doesNotMatch(threePrompt.message, /50\/50|70%|30%/);
      assert.deepEqual(three.missingFields, ["splits"]);
      normalizedMemberNames = false;
      h011SingleMember = true;
      const individual = { ...context("individual"), personal: true, householdName: "Mis finanzas" };
      const individualProposal = await ask(individual, "Gasté 50.000 en Supermercado");
      assert.equal(individualProposal.type, "PROPOSAL_CREATED");
      assert.deepEqual(individualProposal.payload.expense.splits, [{ householdMemberId: memberA, percentage: 100 }]);
      const pendingCategoryContext = { ...context("individual-repeated-request"), personal: true, householdName: "Mis finanzas" };
      const expenseRequest = "Quiero registrar un gasto de 50.000 en alimentación";
      const categoriesBefore = createdAgentCategories.length;
      const categoryInitial = await ask(pendingCategoryContext, expenseRequest, { ...expense, categoryName: expenseRequest });
      assert.deepEqual(categoryInitial.missingFields, ["categoryId"]);
      assert.match(categoryInitial.message, /Reconocí la categoría principal Alimentación/);
      const repeatedRequest = await ask(pendingCategoryContext, expenseRequest);
      assert.match(repeatedRequest.message, /movimiento pendiente/);
      assert.doesNotMatch(repeatedRequest.message, /Quieres crearla/);
      const pendingCategoryDraft = categoryDrafts.find((row) => row.conversation_key === pendingCategoryContext.conversationKey);
      assert.equal(pendingCategoryDraft.payload.pendingCategoryCreation, null);
      // A previously stored invalid candidate must also fail closed on confirmation.
      pendingCategoryDraft.payload.pendingCategoryCreation = { name: expenseRequest, movementType: "EXPENSE", parentMacroId: "category-food-macro" };
      const invalidCreation = await ask(pendingCategoryContext, "sí");
      assert.deepEqual(invalidCreation.missingFields, ["categoryId"]);
      assert.equal(createdAgentCategories.length, categoriesBefore);
      assert.equal(categoryDrafts.find((row) => row.conversation_key === pendingCategoryContext.conversationKey).payload.pendingCategoryCreation, null);
      const recoveredCategoryProposal = await ask(pendingCategoryContext, "1");
      assert.equal(recoveredCategoryProposal.type, "PROPOSAL_CREATED");
      assert.equal(recoveredCategoryProposal.payload.expense.totalAmount, 50000);
      await ask(pendingCategoryContext, "cancelar");
      const cancelCategory = { ...context("cancel-category-creation"), personal: true, householdName: "Mis finanzas" };
      await ask(cancelCategory, expenseRequest);
      const categoryToCancel = categoryDrafts.find((row) => row.conversation_key === cancelCategory.conversationKey);
      categoryToCancel.payload.pendingCategoryCreation = { name: "Otra comida", movementType: "EXPENSE", parentMacroId: "category-food-macro" };
      assert.equal((await conversation.processAgentMessage(cancelCategory, { message: "Cancelar" })).type, "REJECTED");
      assert.equal(categoryDrafts.some((row) => row.conversation_key === cancelCategory.conversationKey), false);
      assert.equal(createdAgentCategories.length, categoriesBefore);
      const incompatibleIndividual = { ...context("individual-incompatible"), personal: true, householdName: "Mis finanzas" };
      const incompatible = await ask(incompatibleIndividual, "Gasté 50.000 en Supermercado, a medias");
      assert.deepEqual(incompatible.missingFields, ["splits"]);
      assert.match(incompatible.message, /100%/);
      const singleShared = await ask(context("single-shared"), "Gasté 50.000 en Supermercado");
      assert.equal(singleShared.type, "PROPOSAL_CREATED");
      assert.deepEqual(singleShared.payload.expense.splits, [{ householdMemberId: memberA, percentage: 100 }]);
      h011SingleMember = false;
      const explicitDate = await ask(context("invalid-date"), "Gasté 50.000 en Supermercado el 31/02/2026, todo para mí", { ...expense, expenseDate: "2026-02-28" });
      assert.deepEqual(explicitDate.missingFields, ["expenseDate"]);
      const validDate = await ask(context("valid-date"), "Gasté 50.000 en Supermercado el 3/9/2026, todo para mí", { ...expense, expenseDate: "2023-12-22" });
      assert.equal(validDate.type, "PROPOSAL_CREATED");
      assert.equal(validDate.payload.expense.expenseDate, "2026-09-03");
      const incomeContext = context("income");
      const income = await ask(incomeContext, "Recibí 50000 de sueldo mensual", { kind: "CREATE_INCOME", amount: "50000", incomeDate: "2023-12-01", description: "Sueldo mensual", categoryName: "Sueldo mensual" });
      assert.equal(income.type, "PROPOSAL_CREATED");
      assert.equal(income.payload.income.incomeDate, "2026-12-21");
      const incomesBeforeConfirmation = createdIncomes.length;
      const incomeConfirmed = await conversation.processAgentMessage(incomeContext, { message: "Confirmo" });
      assert.equal(incomeConfirmed.type, "CONFIRMED");
      assert.equal(incomeConfirmed.message, undefined);
      const incomeCallsBeforeRepeat = interpreterCalls;
      const incomeRepeat = await conversation.processAgentMessage(incomeContext, { message: "Si" });
      assert.equal(interpreterCalls, incomeCallsBeforeRepeat);
      assert.equal(incomeRepeat.incomeId, incomeConfirmed.incomeId);
      assert.equal(incomeRepeat.message, "✅ Este ingreso ya fue registrado correctamente. No necesitas confirmarlo de nuevo.");
      assert.equal(createdIncomes.length, incomesBeforeConfirmation + 1);
      missingIncomeIds.add(incomeConfirmed.incomeId);
      try {
        const unavailableIncome = await conversation.processAgentMessage(incomeContext, { message: "Sí" });
        assert.equal(unavailableIncome.status, "ALREADY_COMPLETED");
        assert.match(unavailableIncome.message, /no está disponible para verificarlo/);
        assert.doesNotMatch(unavailableIncome.message, /registrado correctamente/);
      } finally {
        missingIncomeIds.delete(incomeConfirmed.incomeId);
      }
      assert.equal(createdIncomes.length, incomesBeforeConfirmation + 1);

      const uncertainContext = context("uncertain-expense");
      const uncertainProposal = await ask(uncertainContext, "Gasté 50.000 en Supermercado, todo para mí");
      assert.equal(uncertainProposal.type, "PROPOSAL_CREATED");
      const beforeUncertain = createdExpenses.length;
      hydrationFailure = true;
      try {
        await expectAgentError(conversation.processAgentMessage(uncertainContext, { message: "Sí" }), "CREATED_NOT_HYDRATED");
        // A repeat while hydration is still unavailable cannot claim success.
        await expectAgentError(conversation.processAgentMessage(uncertainContext, { message: "Confirmar" }), "CREATED_NOT_HYDRATED");
        assert.equal(createdExpenses.length, beforeUncertain + 1);
      } finally {
        hydrationFailure = false;
      }
      const recovered = await conversation.processAgentMessage(uncertainContext, { message: "Confirmo" });
      assert.equal(recovered.message, "✅ Este gasto ya fue registrado correctamente. No necesitas confirmarlo de nuevo.");
      assert.equal(createdExpenses.length, beforeUncertain + 1);
      const salaryContext = context("income-explicit-concept");
      const salary = await ask(salaryContext, "Recibí un ingreso de 100.000 por concepto de salario", { kind: "CREATE_INCOME", amount: "100000", incomeDate: null, description: null, categoryName: "Salario" });
      assert.deepEqual(salary.missingFields, ["categoryId"]);
      assert.match(salary.message, /Reconocí la categoría principal Salario/);
      const salaryProposal = await ask(salaryContext, "Sueldo mensual");
      assert.equal(salaryProposal.type, "PROPOSAL_CREATED");
      assert.equal(salaryProposal.payload.income.description, "salario");
      assert.equal(salaryProposal.payload.income.amount, 100000);
      await ask(salaryContext, "cancelar");
      const { proposalDistributionLines } = load(path.join(root, "modules/agent/agent-presentation.ts"));
      assert.deepEqual(proposalDistributionLines(50000, [{ householdMemberId: memberA, percentage: 50 }, { householdMemberId: memberB, percentage: 50 }], (id) => id === memberA ? "Felipe" : "Alejandra"), ["Reparto: distribución económica", "- Felipe: 50.00% · $ 25.000", "- Alejandra: 50.00% · $ 25.000"]);
      console.log(`PASS H0.1.1/H0.1.2/H0.1.3 ${source}: capture, clock, cancellation, distribution, repeated confirmation and uncertain results`);
    }
    return;
  }
  const operationsBeforeStaleWhatsAppGuard = operations.length;
  const interpreterCallsBeforeStaleWhatsAppGuard = interpreterCalls;
  await expectAgentError(
    conversation.processAgentMessage(
      {
        ...contextA,
        source: "WHATSAPP",
        conversationKey: "agent-missing-whatsapp-execution-context",
      },
      { message: "Muéstrame las categorías" },
    ),
    "PERSISTENCE_ERROR",
  );
  assert.equal(operations.length, operationsBeforeStaleWhatsAppGuard);
  assert.equal(interpreterCalls, interpreterCallsBeforeStaleWhatsAppGuard);
  await assert.rejects(
    agentService.createExpenseProposal(
      {
        ...contextA,
        source: "WHATSAPP",
        conversationKey: "agent-stale-whatsapp-execution-guard",
        whatsappExecution: {
          userId: "42000000-0000-4000-8000-000000000099",
          leaseId: "52000000-0000-4000-8000-000000000099",
          epoch: 1,
          assertCurrent: async () => {
            throw new Error("stale WhatsApp lease");
          },
        },
      },
      expenseInput,
    ),
    /stale WhatsApp lease/,
  );
  assert.equal(operations.length, operationsBeforeStaleWhatsAppGuard);
  assert.equal(interpreterCalls, interpreterCallsBeforeStaleWhatsAppGuard);
  console.log("PASS stale WhatsApp execution lease blocks Agent work before reads or writes");
  const proposalsBeforeInvalidCategory = proposals.length;
  for (const categoryId of [null, "invented-category", "category-income-salary"]) {
    await expectAgentError(
      agentService.createExpenseProposal(
        { ...contextA, conversationKey: `required-expense-category-${categoryId}` },
        { ...expenseInput, categoryId },
      ),
      "VALIDATION_ERROR",
    );
  }
  unavailableCategoryIds.add("category-1");
  await expectAgentError(
    agentService.createExpenseProposal(
      { ...contextA, conversationKey: "inactive-expense-category" },
      expenseInput,
    ),
    "VALIDATION_ERROR",
  );
  unavailableCategoryIds.delete("category-1");
  includeInvalidHierarchyCategory = true;
  await expectAgentError(
    agentService.createExpenseProposal(
      { ...contextA, conversationKey: "invalid-category-parent" },
      { ...expenseInput, categoryId: "category-invalid-parent" },
    ),
    "VALIDATION_ERROR",
  );
  includeInvalidHierarchyCategory = false;
  await expectAgentError(
    agentService.createIncomeProposal(
      { ...contextA, conversationKey: "required-income-category" },
      {
        memberId: memberA,
        amount: 100,
        incomeDate: "2026-08-12",
        description: "Salario",
        categoryId: null,
      },
    ),
    "VALIDATION_ERROR",
  );
  assert.equal(proposals.length, proposalsBeforeInvalidCategory);
  console.log("PASS new proposals require a valid movement-compatible microcategory");
  const { proposalCategoryLine } = load(agentPresentationModule);
  const { normalizeAgentAmount } = load(agentAmountModule);
  for (const [raw, decimal, amount] of [
    ["85 mil", "85000", 85000],
    ["un millón y medio", "1500000", 1500000],
    ["$42.500", "42500", 42500],
    ["42.500,50", "42500.5", 42500.5],
    ["85", "85", 85],
    ["42500.50", "42500.5", 42500.5],
    ["999999999999.99", "999999999999.99", 999999999999.99],
  ]) {
    assert.deepEqual(normalizeAgentAmount(raw), { decimal, amount });
  }
  for (const raw of [null, "", "85 mil y", "1,000", "-5", "1.234,567", "1000000000000", "Infinity", "0"]) {
    assert.equal(normalizeAgentAmount(raw), null);
  }
  console.log("PASS exact agent amount normalization and rejection");
  assert.equal(proposalCategoryLine(null), "Categoría: Sin categoría");
  assert.equal(proposalCategoryLine(undefined), null);
  assert.equal(
    proposalCategoryLine("category-food", "Alimentación → Mercado"),
    "Categoría: Alimentación → Mercado",
  );
  console.log(
    "PASS proposal category presentation distinguishes null and absent",
  );
  async function selectCategory(context, macro, micro) {
    const macroReply = await conversation.processAgentMessage(context, {
      message: macro,
    });
    assert.equal(macroReply.type, "CLARIFICATION_REQUIRED");
    return conversation.processAgentMessage(context, { message: micro });
  }
  async function finishRequiredCategory(context, result, macro, micro) {
    assert.equal(result.type, "CLARIFICATION_REQUIRED");
    if (result.missingFields?.includes("splits")) {
      result = await conversation.processAgentMessage(context, { message: "todo para mí" });
      if (result.type === "PROPOSAL_CREATED") return result;
    }
    assert.deepEqual(result.missingFields, ["categoryId"]);
    if (/¿Lo clasifico como/.test(result.message)) {
      return conversation.processAgentMessage(context, { message: "sí" });
    }
    if (/Selecciona una microcategoría/.test(result.message)) {
      return conversation.processAgentMessage(context, { message: micro });
    }
    return selectCategory(context, macro, micro);
  }
  const createIncome = load(incomeToolModule);
  const getExpenses = load(getExpensesToolModule);
  const getIncomes = load(getIncomesToolModule);
  const getBalance = load(getBalanceToolModule);
  const getCategories = load(getCategoriesToolModule);
  const getSharingRules = load(getSharingRulesToolModule);

  const previousOpenAIKey = process.env.OPENAI_API_KEY;
  const previousFetch = global.fetch;
  process.env.OPENAI_API_KEY = "test-only-openai-key";
  const ambiguousModelOutput = {
    kind: "AMBIGUOUS_MOVEMENT",
    merchant: "Éxito",
    description: null,
    totalAmount: "50000",
    expenseDate: null,
    paidBySelf: null,
    paidByMemberName: null,
    categoryName: null,
    amount: null,
    date: null,
    incomeDate: null,
    incomeDescription: null,
    correctionField: null,
    correctionValue: null,
    filters: null,
  };
  global.fetch = async () => ({
    ok: true,
    status: 200,
    async json() {
      return {
        ...completedModelText(ambiguousModelOutput),
      };
    },
  });
  try {
    const realOpenAIAdapter = createLoader()(openaiAdapterModule);
    const ambiguousCases = [
      { amount: "50000", totalAmount: null, expectedAmount: "50000" },
      { amount: null, totalAmount: "50000", expectedAmount: "50000" },
      {
        amount: "50000",
        totalAmount: "60000",
        expectedAmount: "50000",
      },
      { amount: null, totalAmount: null, expectedError: true },
    ];
    for (const testCase of ambiguousCases) {
      ambiguousModelOutput.amount = testCase.amount;
      ambiguousModelOutput.totalAmount = testCase.totalAmount;
      if (testCase.expectedError) {
        await assert.rejects(
          () =>
            realOpenAIAdapter.interpretExpenseMessage(
              "Registra un movimiento",
            ),
          (error) => error?.code === "INTERPRETATION_ERROR",
        );
        const beforeInvalidDraftCount = categoryDrafts.length;
        const invalidResult = await conversation.processAgentMessage(
          {
            ...contextA,
            conversationKey: "agent-invalid-ambiguous",
          },
          { message: "Registra un movimiento" },
          realOpenAIAdapter.interpretExpenseMessage,
        );
        assert.equal(invalidResult.type, "ERROR");
        assert.equal(categoryDrafts.length, beforeInvalidDraftCount);
        continue;
      }
      const ambiguousInterpretation =
        await realOpenAIAdapter.interpretExpenseMessage(
          "Registra 50000 en Éxito",
        );
      assert.equal(ambiguousInterpretation.kind, "AMBIGUOUS_MOVEMENT");
      assert.equal(ambiguousInterpretation.amount, testCase.expectedAmount);
      assert.equal(ambiguousInterpretation.merchant, "Éxito");
    }
    console.log("PASS ambiguous OpenAI amount matrix");

    const incomeModelOutput = {
      kind: "CREATE_INCOME",
      amount: "3000000",
      incomeDate: "2026-08-16",
      description: null,
      incomeDescription: "Salario",
      categoryName: "Salario",
      merchant: null,
      totalAmount: null,
      expenseDate: null,
      paidBySelf: null,
      paidByMemberName: null,
      date: null,
      correctionField: null,
      correctionValue: null,
      filters: null,
    };
    global.fetch = async () => ({
      ok: true,
      status: 200,
      async json() {
        return completedModelText(incomeModelOutput);
      },
    });
    const incomeDescriptionCases = [
      {
        description: null,
        incomeDescription: "Salario",
        expectedDescription: "Salario",
      },
      {
        description: "Salario",
        incomeDescription: null,
        expectedDescription: "Salario",
      },
      {
        description: "Descripción A",
        incomeDescription: "Descripción B",
        expectedDescription: "Descripción B",
      },
      {
        description: "Salario",
        incomeDescription: "",
        expectedDescription: "Salario",
      },
      {
        description: null,
        incomeDescription: null,
        expectedDescription: null,
      },
    ];
    for (const testCase of incomeDescriptionCases) {
      incomeModelOutput.description = testCase.description;
      incomeModelOutput.incomeDescription = testCase.incomeDescription;
      const incomeInterpretation =
        await realOpenAIAdapter.interpretExpenseMessage(
          "Recibí un salario de 3000000",
        );
      assert.equal(incomeInterpretation.kind, "CREATE_INCOME");
      assert.equal(incomeInterpretation.amount, "3000000");
      assert.equal(
        incomeInterpretation.description,
        testCase.expectedDescription,
      );
    }
    console.log(
      "PASS CREATE_INCOME description fields normalize to the internal contract",
    );

    const completeIncomeMessage =
      "Recibí un ingreso de 357000 por concepto de Subsidio Sismo el 03/09/2026";
    incomeModelOutput.amount = "357000";
    incomeModelOutput.totalAmount = null;
    incomeModelOutput.incomeDate = "2026-09-03";
    incomeModelOutput.date = null;
    incomeModelOutput.description = null;
    incomeModelOutput.incomeDescription = "Subsidio Sismo";
    const completeIncomeInterpretation =
      await realOpenAIAdapter.interpretExpenseMessage(completeIncomeMessage);
    assert.equal(completeIncomeInterpretation.kind, "CREATE_INCOME");
    assert.equal(completeIncomeInterpretation.amount, "357000");
    assert.equal(completeIncomeInterpretation.incomeDate, "2026-09-03");
    assert.equal(
      completeIncomeInterpretation.description,
      "Subsidio Sismo",
    );
    console.log(
      "PASS complete CREATE_INCOME sentence maps canonical fields",
    );

    incomeModelOutput.amount = "357000";
    incomeModelOutput.incomeDate = null;
    incomeModelOutput.description = null;
    incomeModelOutput.incomeDescription = "Subsidio Sismo";
    const incompleteIncomeInterpretation =
      await realOpenAIAdapter.interpretExpenseMessage(
        "Recibí un ingreso de 357000",
      );
    assert.equal(incompleteIncomeInterpretation.kind, "CREATE_INCOME");
    assert.equal(incompleteIncomeInterpretation.amount, "357000");
    assert.equal(incompleteIncomeInterpretation.incomeDate, null);
    console.log("PASS incomplete CREATE_INCOME preserves explicit amount");

    incomeModelOutput.amount = null;
    incomeModelOutput.totalAmount = "357000";
    incomeModelOutput.incomeDate = null;
    incomeModelOutput.date = "2026-09-03";
    const nonCanonicalIncomeInterpretation =
      await realOpenAIAdapter.interpretExpenseMessage(completeIncomeMessage);
    assert.equal(nonCanonicalIncomeInterpretation.kind, "CREATE_INCOME");
    assert.equal(nonCanonicalIncomeInterpretation.amount, null);
    assert.equal(nonCanonicalIncomeInterpretation.incomeDate, null);
    console.log("PASS CREATE_INCOME does not use Expense field fallbacks");

    const diagnosticAmountCases = [
      ["357000", "plain_decimal"],
      ["357.000", "grouped_decimal"],
      ["$357000", "currency_prefixed"],
      ["abc", "non_numeric"],
    ];
    for (const [diagnosticAmount, expectedFormat] of diagnosticAmountCases) {
      incomeModelOutput.amount = diagnosticAmount;
      incomeModelOutput.incomeDate = "03/09/2026";
      const diagnosticLogs = await captureInfoLogs(async () => {
        await realOpenAIAdapter.interpretExpenseMessage(
          "Recibí un ingreso de prueba",
        );
      });
      const diagnosticEvent = diagnosticLogs.find(
        ([label, event]) =>
          label === "[agent-income-diagnostic]" &&
          event?.stage === "interpretation_parsed",
      );
      assert.ok(diagnosticEvent);
      assert.equal(diagnosticEvent[1].amountFormat, expectedFormat);
      assert.equal(diagnosticEvent[1].incomeDateFormat, "dd_mm_yyyy");
      assert.equal(
        JSON.stringify(diagnosticLogs).includes(diagnosticAmount),
        false,
      );
    }
    console.log("PASS CREATE_INCOME interpretation diagnostics are sanitized");

    mockInterpretation = {
      kind: "CREATE_INCOME",
      amount: null,
      incomeDate: null,
      description: "Subsidio Sismo",
      categoryName: null,
    };
    const diagnosticMissingContext = {
      ...contextA,
      conversationKey: "agent-income-diagnostic-missing",
    };
    const missingDiagnosticLogs = await captureInfoLogs(async () => {
      const result = await conversation.processAgentMessage(
        diagnosticMissingContext,
        {
          message:
            "Recibí un ingreso de 357000 por concepto de Subsidio Sismo el 03/09/2026",
        },
      );
      assert.deepEqual(result.missingFields, ["amount"]);
    });
    const missingNormalizationEvent = missingDiagnosticLogs.find(
      ([label, event]) =>
        label === "[agent-income-diagnostic]" &&
        event?.stage === "normalization",
    );
    assert.deepEqual(missingNormalizationEvent[1], {
      stage: "normalization",
      operation: "CREATE_INCOME",
      source: "WEB",
      conversationKeyPresent: true,
      amountStatus: "missing",
      dateStatus: "normalized",
    });
    const missingFieldsEvent = missingDiagnosticLogs.find(
      ([label, event]) =>
        label === "[agent-income-diagnostic]" &&
        event?.stage === "missing_fields",
    );
    assert.deepEqual(missingFieldsEvent[1].missingFields, [
      "amount",
    ]);
    assert.equal(missingFieldsEvent[1].draftStatus, "AWAITING_DETAILS");
    const missingDraftEvent = missingDiagnosticLogs.find(
      ([label, event]) =>
        label === "[agent-income-diagnostic]" &&
        event?.stage === "draft_persisted",
    );
    assert.equal(missingDraftEvent[1].amountPresent, false);
    assert.equal(missingDraftEvent[1].datePresent, true);
    assert.equal(missingDraftEvent[1].descriptionPresent, true);
    assert.equal(missingDraftEvent[1].categoryPresent, false);
    const missingLogsText = JSON.stringify(missingDiagnosticLogs);
    assert.equal(missingLogsText.includes("357000"), false);
    assert.equal(missingLogsText.includes("03/09/2026"), false);
    assert.equal(missingLogsText.includes("Subsidio Sismo"), false);
    await conversation.processAgentMessage(diagnosticMissingContext, {
      message: "cancelar",
    });

    mockInterpretation = {
      kind: "CREATE_INCOME",
      amount: "357000",
      incomeDate: "03/09/2026",
      description: null,
      categoryName: null,
    };
    const normalizedDiagnosticContext = {
      ...contextA,
      conversationKey: "agent-income-diagnostic-normalized",
    };
    const normalizedDiagnosticLogs = await captureInfoLogs(async () => {
      const result = await conversation.processAgentMessage(
        normalizedDiagnosticContext,
        { message: "Recibí un ingreso de prueba" },
      );
      assert.deepEqual(result.missingFields, ["description"]);
    });
    const normalizedEvent = normalizedDiagnosticLogs.find(
      ([label, event]) =>
        label === "[agent-income-diagnostic]" &&
        event?.stage === "normalization",
    );
    assert.equal(normalizedEvent[1].amountStatus, "normalized");
    assert.equal(normalizedEvent[1].dateStatus, "normalized");
    const normalizedDraftEvent = normalizedDiagnosticLogs.find(
      ([label, event]) =>
        label === "[agent-income-diagnostic]" &&
        event?.stage === "draft_persisted",
    );
    assert.equal(normalizedDraftEvent[1].amountPresent, true);
    assert.equal(normalizedDraftEvent[1].datePresent, true);
    assert.equal(normalizedDraftEvent[1].descriptionPresent, false);
    assert.equal(normalizedDraftEvent[1].categoryPresent, false);
    assert.equal(
      JSON.stringify(normalizedDiagnosticLogs).includes("357000"),
      false,
    );
    assert.equal(
      JSON.stringify(normalizedDiagnosticLogs).includes("03/09/2026"),
      false,
    );
    await conversation.processAgentMessage(normalizedDiagnosticContext, {
      message: "cancelar",
    });
    console.log("PASS CREATE_INCOME normalization and draft diagnostics are sanitized");

    mockInterpretation = {
      kind: "CREATE_EXPENSE",
      merchant: "mercado",
      description: null,
      totalAmount: "85000",
      expenseDate: "2026-08-11",
      paidBySelf: true,
      categoryName: "Food",
    };

    const semanticRecognitionCases = [
      ["Gasté 70000 en comida", "CREATE_EXPENSE"],
      ["Pagué 70000 en comida", "CREATE_EXPENSE"],
      ["Fueron 70000 en comida", "CREATE_EXPENSE"],
      ["Hoy gasté 70000 en comida", "CREATE_EXPENSE"],
      ["Recibí 3000000 de salario", "CREATE_INCOME"],
      ["Hoy recibí 3000000 de salario", "CREATE_INCOME"],
      ["Me consignaron 3000000 por salario", "CREATE_INCOME"],
      ["Recibí un salario de 3000000", "CREATE_INCOME"],
      ["Me consignaron 3000000", "CREATE_INCOME"],
      ["Recibí honorarios", "CREATE_INCOME"],
      ["Entró un ingreso de 500000", "CREATE_INCOME"],
      ["Me pagaron 800000", "CREATE_INCOME"],
      ["Recibí mi sueldo", "CREATE_INCOME"],
      ["Me consignaron la nómina", "CREATE_INCOME"],
      ["Gasté 50000", "CREATE_EXPENSE"],
      ["Pagué 50000", "CREATE_EXPENSE"],
      ["Compré comida por 50000", "CREATE_EXPENSE"],
      ["Registra 50000", "AMBIGUOUS_MOVEMENT"],
      ["Anota 50000", "AMBIGUOUS_MOVEMENT"],
      ["Agrega 50000", "AMBIGUOUS_MOVEMENT"],
    ];
    global.fetch = async (_url, request) => {
      const body = JSON.parse(request.body);
      const userMessage = body.input.find(({ role }) => role === "user")
        ?.content?.[0]?.text;
      const testCase = semanticRecognitionCases.find(
        ([message]) => message === userMessage,
      );
      assert.ok(testCase, `Unexpected semantic recognition message: ${userMessage}`);
      const [, kind] = testCase;
      const output = {
        ...incomeModelOutput,
        kind,
        amount:
          kind === "CREATE_INCOME" && /\d/.test(userMessage)
            ? "3000000"
            : null,
        totalAmount:
          kind === "CREATE_EXPENSE" || kind === "AMBIGUOUS_MOVEMENT"
            ? "50000"
            : null,
        incomeDate: null,
        incomeDescription: null,
        correctionField: null,
        correctionValue: null,
        description: null,
        merchant: kind === "CREATE_EXPENSE" ? "Comercio" : null,
        expenseDate: null,
        paidBySelf: kind === "CREATE_EXPENSE" ? true : null,
        paidByMemberName: null,
        categoryName: null,
        date: null,
        filters: null,
      };
      return {
        ok: true,
        status: 200,
        async json() {
          return completedModelText(output);
        },
      };
    };
    for (const [message, expectedKind] of semanticRecognitionCases) {
      const interpretation =
        await realOpenAIAdapter.interpretExpenseMessage(message);
      assert.equal(interpretation.kind, expectedKind);
      if (expectedKind === "CREATE_INCOME" && !/\d/.test(message)) {
        assert.equal(interpretation.amount, null);
      }
    }
    console.log(
      "PASS semantic Income, Expense and ambiguous movement recognition matrix",
    );

    const correctionCases = [
      ["No, fueron 70000", "amount", "70000"],
      ["En realidad fueron 70000", "amount", "70000"],
      ["Corrige el monto a 70000", "amount", "70000"],
      ["No, fue ayer", "date", "ayer"],
      ["No, era mercado", "description", "mercado"],
      ["No, era comida", "category", "comida"],
      ["La categoría correcta es transporte", "category", "transporte"],
      ["No, pagó Alejandra", "payer", "Alejandra"],
    ];
    const nonCorrectionMessages = [
      "No",
      "No gracias",
      "rechazo",
      "rechazar",
      "cancelar",
      "cancela eso",
      "cancelo",
      "70000",
      "Ayer",
      "Comida",
      "No, fueron 70000 y fue ayer",
      "No, era mercado y pagó Alejandra",
    ];
    const correctionByMessage = new Map(
      correctionCases.map(([message, field, value]) => [
        message,
        { field, value },
      ]),
    );
    global.fetch = async (_url, request) => {
      const body = JSON.parse(request.body);
      const userMessage = body.input.find(({ role }) => role === "user")
        ?.content?.[0]?.text;
      const correction = correctionByMessage.get(userMessage);
      const output = {
        ...incomeModelOutput,
        kind: correction ? "CORRECTION" : "UNSUPPORTED",
        correctionField: correction?.field ?? null,
        correctionValue: correction?.value ?? null,
        amount: null,
        totalAmount: null,
        incomeDate: null,
        incomeDescription: null,
        description: null,
        merchant: null,
        expenseDate: null,
        paidBySelf: null,
        paidByMemberName: null,
        categoryName: null,
        date: null,
        filters: null,
      };
      return {
        ok: true,
        status: 200,
        async json() {
          return completedModelText(output);
        },
      };
    };
    for (const [message, field, value] of correctionCases) {
      const interpretation =
        await realOpenAIAdapter.interpretExpenseMessage(message);
      assert.deepEqual(interpretation, {
        kind: "CORRECTION",
        field,
        value,
      });
    }
    for (const message of nonCorrectionMessages) {
      const interpretation =
        await realOpenAIAdapter.interpretExpenseMessage(message);
      assert.notEqual(interpretation.kind, "CORRECTION");
    }
    console.log("PASS correction contract and rejection distinction");

    global.fetch = async () => ({
      ok: true,
      status: 200,
      async json() {
        return {
          ...completedModelText({
            ...incomeModelOutput,
            kind: "CORRECTION",
            correctionField: "amount",
            correctionValue: "   ",
          }),
        };
      },
    });
    await assert.rejects(
      () => realOpenAIAdapter.interpretExpenseMessage("No, fueron"),
      (error) => error?.code === "INTERPRETATION_ERROR",
    );
    console.log("PASS empty correction values are rejected");

    global.fetch = async () => ({
      ok: true,
      status: 200,
      async json() {
        return {
          ...completedModelText({
            ...incomeModelOutput,
            kind: "CREATE_EXPENSE",
            correctionField: "amount",
            correctionValue: "70000",
          }),
        };
      },
    });
    await assert.rejects(
      () => realOpenAIAdapter.interpretExpenseMessage("Pagué 70000"),
      (error) => error?.code === "INTERPRETATION_ERROR",
    );
    console.log("PASS non-correction outputs cannot carry correction fields");
  } finally {
    global.fetch = previousFetch;
    if (previousOpenAIKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousOpenAIKey;
  }

  const toolSource = fs.readFileSync(toolModule, "utf8");
  for (const forbidden of [
    "getSupabaseAdminClient",
    "database/client",
    "pending-proposal.repository",
    ".from(",
    ".rpc(",
    ".insert(",
    ".update(",
    ".delete(",
  ]) {
    assert.ok(!toolSource.includes(forbidden), `Tool contains ${forbidden}`);
  }
  const agentSource = fs.readFileSync(agentServiceModule, "utf8");
  assert.ok(agentSource.includes("@/modules/expenses/expense.service"));
  assert.ok(agentSource.includes("prepareExpenseCreation"));
  assert.ok(agentSource.includes("confirmPendingExpense"));
  console.log("PASS create_expense Tool has no direct persistence access");

  const categoryDeactivationCases = [
    {
      operation: "expense",
      categoryId: "category-1",
      context: {
        ...contextA,
        conversationKey: "agent-expense-category-deactivated-before-confirmation",
      },
      create: (context) => tool.createExpenseTool(context, expenseInput),
      confirm: (context, proposalId) =>
        tool.confirmCreateExpenseTool(context, proposalId),
      financialWrites: () => createdExpenses.length,
      financialReference: "expense_id",
      confirmRpc: "fn_confirm_web_pending_expense",
    },
    {
      operation: "income",
      categoryId: "category-income-salary",
      context: {
        ...contextA,
        conversationKey: "agent-income-category-deactivated-before-confirmation",
      },
      create: (context) =>
        createIncome.createIncomeTool(context, {
          memberId: memberA,
          amount: 100,
          incomeDate: "2026-08-12",
          description: "Salary category revalidation",
          categoryId: "category-income-salary",
        }),
      confirm: (context, proposalId) =>
        createIncome.confirmCreateIncomeTool(context, proposalId),
      financialWrites: () => createdIncomes.length,
      financialReference: "income_id",
      confirmRpc: "fn_confirm_web_pending_income",
    },
  ];
  for (const categoryCase of categoryDeactivationCases) {
    const writesBefore = categoryCase.financialWrites();
    const confirmationRpcsBefore = operations.filter(
      ({ type, name }) => type === "auth_rpc" && name === categoryCase.confirmRpc,
    ).length;
    const created = await categoryCase.create(categoryCase.context);
    const pendingRow = proposals.find((row) => row.id === created.proposalId);
    assert.ok(pendingRow);
    assert.equal(created.status, "AWAITING_CONFIRMATION");
    assert.equal(pendingRow.status, "AWAITING_CONFIRMATION");
    assert.equal(pendingRow.expense_id ?? null, null);
    assert.equal(pendingRow.income_id ?? null, null);
    const pendingUpdatedAt = pendingRow.updated_at;

    unavailableCategoryIds.add(categoryCase.categoryId);
    try {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        await expectAgentError(
          categoryCase.confirm(categoryCase.context, created.proposalId),
          "VALIDATION_ERROR",
        );
        assert.equal(categoryCase.financialWrites(), writesBefore);
        assert.equal(pendingRow.status, "AWAITING_CONFIRMATION");
        assert.equal(pendingRow[categoryCase.financialReference] ?? null, null);
        assert.equal(pendingRow.updated_at, pendingUpdatedAt);
        assert.equal(
          operations.filter(
            ({ type, name }) =>
              type === "auth_rpc" && name === categoryCase.confirmRpc,
          ).length,
          confirmationRpcsBefore,
        );
      }
    } finally {
      unavailableCategoryIds.delete(categoryCase.categoryId);
      proposals = proposals.filter((row) => row.id !== created.proposalId);
    }
  }
  console.log(
    "PASS inactive categories block Expense and Income confirmation before financial writes",
  );

  const webProposalCreateOpsStart = operations.length;
  const proposal = await tool.createExpenseTool(contextA, expenseInput);
  const webProposalCreateOps = operations.slice(webProposalCreateOpsStart);
  assert.ok(webProposalCreateOps.some(
    ({ type, name }) => type === "auth_rpc" && name === "fn_create_web_pending_proposal",
  ));
  assert.equal(webProposalCreateOps.some(
    ({ type, table }) => type === "from" && table === "tb_pending_proposals",
  ), false, "Web proposal creation must not use the admin table client");
  assert.equal(proposal.status, "AWAITING_CONFIRMATION");
  assert.equal(typeof proposal.createdAt, "string");
  assert.equal(typeof proposal.updatedAt, "string");
  assert.equal(proposal.version, "1");
  const createWithoutSessionContext = {
    ...contextA,
    conversationKey: "agent-web-proposal-create-no-session",
  };
  const createWithoutSessionOpsStart = operations.length;
  authClientCreationFailure = true;
  try {
    await expectAgentError(
      tool.createExpenseTool(createWithoutSessionContext, expenseInput),
      "PERSISTENCE_ERROR",
    );
  } finally {
    authClientCreationFailure = false;
  }
  const createWithoutSessionOps = operations.slice(createWithoutSessionOpsStart);
  assert.equal(createWithoutSessionOps.some(
    ({ type, table }) => type === "from" && table === "tb_pending_proposals",
  ), false, "Web proposal creation must not fall back to the admin client");
  assert.equal(proposals.some(
    (row) => row.conversation_key === createWithoutSessionContext.conversationKey,
  ), false);
  assert.equal(
    proposals.filter(
      (row) =>
        row.status === "AWAITING_CONFIRMATION" &&
        row.household_id === contextA.householdId &&
        row.conversation_key === contextA.conversationKey,
    ).length,
    1,
  );
  console.log("PASS valid intent creates a PendingProposal");

  const webProposalReadOpsStart = operations.length;
  const pending = await agentService.getExpenseProposal(
    contextA,
    proposal.proposalId,
  );
  const webProposalReadOps = operations.slice(webProposalReadOpsStart);
  assert.ok(webProposalReadOps.some(
    ({ type, name }) => type === "auth_rpc" && name === "fn_get_web_pending_proposal",
  ));
  assert.equal(webProposalReadOps.some(
    ({ type, table }) => type === "from" && table === "tb_pending_proposals",
  ), false, "Web proposal reads must not use the admin table client");
  assert.equal(pending.payload.actorMemberId, memberA);
  assert.equal(pending.householdId, householdA);
  const largeVersionRow = proposals.find((row) => row.id === proposal.proposalId);
  const originalVersion = largeVersionRow.version;
  largeVersionRow.version = "9007199254740993";
  const largeVersionProposal = await pendingProposalRepository.findPendingProposal(
    proposal.proposalId,
    contextA.householdId,
    contextA.conversationKey,
    "WEB",
  );
  assert.equal(largeVersionProposal.version, "9007199254740993");
  largeVersionRow.version = Number.MAX_SAFE_INTEGER + 1;
  await assert.rejects(
    () => pendingProposalRepository.findPendingProposal(
      proposal.proposalId,
      contextA.householdId,
      contextA.conversationKey,
      "WEB",
    ),
    (error) => error.kind === "PERSISTENCE",
  );
  largeVersionRow.version = originalVersion;
  console.log("PASS pending proposal is retrieved with controlled ownership");

  const conditionalContext = {
    ...contextA,
    conversationKey: "agent-conditional-proposal",
  };
  const conditionalCreated = await tool.createExpenseTool(
    conditionalContext,
    {
      ...expenseInput,
      description: "Original conditional proposal",
    },
  );
  const conditionalBefore = await pendingProposalRepository.findPendingProposal(
    conditionalCreated.proposalId,
    conditionalContext.householdId,
    conditionalContext.conversationKey,
    "WEB",
  );
  assert.ok(conditionalBefore);
  const financialWritesBeforeConditionalUpdate = createdExpenses.length;
  const updatedPayload = {
    ...conditionalBefore.payload,
    expense: {
      ...conditionalBefore.payload.expense,
      totalAmount: 200,
      description: "Updated conditional proposal",
    },
  };
  const webProposalUpdateOpsStart = operations.length;
  const updatedConditional =
    await pendingProposalRepository.updatePendingProposalConditionally({
      id: conditionalBefore.id,
      householdId: conditionalContext.householdId,
      conversationKey: conditionalContext.conversationKey,
      actorMemberId: conditionalContext.actorMemberId,
      source: conditionalContext.source,
      operationType: "CREATE_EXPENSE",
      payload: updatedPayload,
      webConfirmationSnapshot: await agentService.prepareWebPendingProposalSnapshot(
        conditionalContext,
        updatedPayload,
      ),
      expectedVersion: conditionalBefore.version,
    });
  const webProposalUpdateOps = operations.slice(webProposalUpdateOpsStart);
  assert.ok(webProposalUpdateOps.some(
    ({ type, name }) => type === "auth_rpc" && name === "fn_update_web_pending_proposal",
  ));
  assert.equal(webProposalUpdateOps.some(
    ({ type, table }) => type === "from" && table === "tb_pending_proposals",
  ), false, "Web proposal correction must not use the admin table client");
  assert.ok(updatedConditional);
  assert.equal(updatedConditional.id, conditionalBefore.id);
  assert.equal(updatedConditional.version, (BigInt(conditionalBefore.version) + 1n).toString());
  assert.notEqual(updatedConditional.updatedAt, conditionalBefore.updatedAt);
  assert.equal(updatedConditional.operationType, "CREATE_EXPENSE");
  assert.equal(updatedConditional.status, "AWAITING_CONFIRMATION");
  assert.equal(updatedConditional.payload.expense.totalAmount, 200);
  assert.equal(
    updatedConditional.payload.expense.description,
    "Updated conditional proposal",
  );
  assert.equal(
    updatedConditional.payload.actorMemberId,
    conditionalBefore.payload.actorMemberId,
  );
  assert.equal(
    updatedConditional.payload.source,
    conditionalBefore.payload.source,
  );
  assert.equal(
    updatedConditional.payload.expense.paidByMemberId,
    conditionalBefore.payload.expense.paidByMemberId,
  );
  assert.equal(
    updatedConditional.payload.expense.expenseDate,
    conditionalBefore.payload.expense.expenseDate,
  );
  assert.deepEqual(
    updatedConditional.payload.expense.splits,
    conditionalBefore.payload.expense.splits,
  );
  console.log("PASS conditional PendingProposal update preserves identity and fields");

  const updateAttempt = {
    id: updatedConditional.id,
    householdId: conditionalContext.householdId,
    conversationKey: conditionalContext.conversationKey,
    actorMemberId: conditionalContext.actorMemberId,
    source: conditionalContext.source,
    operationType: "CREATE_EXPENSE",
    payload: updatedConditional.payload,
    webConfirmationSnapshot: await agentService.prepareWebPendingProposalSnapshot(
      conditionalContext,
      updatedConditional.payload,
    ),
    expectedVersion: updatedConditional.version,
  };
  for (const invalidAttempt of [
    { ...updateAttempt, householdId: householdB },
    { ...updateAttempt, conversationKey: "other-conversation" },
    { ...updateAttempt, operationType: "CREATE_INCOME" },
    { ...updateAttempt, id: "42000000-0000-4000-8000-000000009999" },
  ]) {
    const result =
      await pendingProposalRepository.updatePendingProposalConditionally(
        invalidAttempt,
      );
    assert.equal(result, null);
  }
  const conditionalRow = proposals.find(
    (row) => row.id === updatedConditional.id,
  );
  assert.ok(conditionalRow);
  const statusBeforeInvalidAttempt = conditionalRow.status;
  conditionalRow.status = "REJECTED";
  const inactiveResult =
    await pendingProposalRepository.updatePendingProposalConditionally(
      updateAttempt,
    );
  assert.equal(inactiveResult, null);
  conditionalRow.status = statusBeforeInvalidAttempt;
  console.log("PASS PendingProposal update enforces ownership, operation and status");

  await assert.rejects(
    () => pendingProposalRepository.updatePendingProposalConditionally({
      ...updateAttempt,
      payload: {
        ...updateAttempt.payload,
        expense: {
          ...updateAttempt.payload.expense,
          totalAmount: 999,
        },
      },
      expectedVersion: conditionalBefore.version,
    }),
    (error) => error.kind === "VERSION_CONFLICT",
  );
  const conditionalAfterStaleAttempt =
    await pendingProposalRepository.findPendingProposal(
      conditionalBefore.id,
      conditionalContext.householdId,
      conditionalContext.conversationKey,
      "WEB",
    );
  assert.ok(conditionalAfterStaleAttempt);
  assert.equal(conditionalAfterStaleAttempt.payload.expense.totalAmount, 200);
  assert.equal(createdExpenses.length, financialWritesBeforeConditionalUpdate);
  console.log("PASS stale PendingProposal update is rejected without financial writes");
  proposals = proposals.filter((row) => row.id !== conditionalBefore.id);

  const conditionalIncomeContext = {
    ...contextA,
    conversationKey: "agent-conditional-income-proposal",
  };
  const webIncomeCreateOpsStart = operations.length;
  const conditionalIncomeCreated = await agentService.createIncomeProposal(
    conditionalIncomeContext,
    {
      memberId: memberA,
      amount: 300,
      incomeDate: "2026-08-12",
      description: "Original conditional income",
      categoryId: "category-income-salary",
    },
  );
  const webIncomeCreateOps = operations.slice(webIncomeCreateOpsStart);
  assert.ok(webIncomeCreateOps.some(
    ({ type, name }) => type === "auth_rpc" && name === "fn_create_web_pending_proposal",
  ));
  assert.equal(webIncomeCreateOps.some(
    ({ type, table }) => type === "from" && table === "tb_pending_proposals",
  ), false);
  const conditionalIncomeBefore =
    await pendingProposalRepository.findPendingIncomeProposal(
      conditionalIncomeCreated.proposalId,
      conditionalIncomeContext.householdId,
      conditionalIncomeContext.conversationKey,
      "WEB",
    );
  assert.ok(conditionalIncomeBefore);
  const updatedIncomePayload = {
    ...conditionalIncomeBefore.payload,
    income: {
      ...conditionalIncomeBefore.payload.income,
      description: "Updated conditional income",
    },
  };
  const webIncomeUpdateOpsStart = operations.length;
  const updatedConditionalIncome =
    await pendingProposalRepository.updatePendingProposalConditionally({
      id: conditionalIncomeBefore.id,
      householdId: conditionalIncomeContext.householdId,
      conversationKey: conditionalIncomeContext.conversationKey,
      actorMemberId: conditionalIncomeContext.actorMemberId,
      source: conditionalIncomeContext.source,
      operationType: "CREATE_INCOME",
      payload: updatedIncomePayload,
      webConfirmationSnapshot: await agentService.prepareWebPendingProposalSnapshot(
        conditionalIncomeContext,
        updatedIncomePayload,
      ),
      expectedVersion: conditionalIncomeBefore.version,
    });
  const webIncomeUpdateOps = operations.slice(webIncomeUpdateOpsStart);
  assert.ok(webIncomeUpdateOps.some(
    ({ type, name }) => type === "auth_rpc" && name === "fn_update_web_pending_proposal",
  ));
  assert.equal(webIncomeUpdateOps.some(
    ({ type, table }) => type === "from" && table === "tb_pending_proposals",
  ), false);
  assert.ok(updatedConditionalIncome);
  assert.equal(updatedConditionalIncome.id, conditionalIncomeBefore.id);
  assert.equal(
    updatedConditionalIncome.version,
    (BigInt(conditionalIncomeBefore.version) + 1n).toString(),
  );
  assert.notEqual(
    updatedConditionalIncome.updatedAt,
    conditionalIncomeBefore.updatedAt,
  );
  assert.equal(updatedConditionalIncome.operationType, "CREATE_INCOME");
  assert.equal(updatedConditionalIncome.status, "AWAITING_CONFIRMATION");
  assert.equal(
    updatedConditionalIncome.payload.income.description,
    "Updated conditional income",
  );
  assert.equal(
    updatedConditionalIncome.payload.income.memberId,
    conditionalIncomeBefore.payload.income.memberId,
  );
  assert.equal(
    updatedConditionalIncome.payload.income.amount,
    conditionalIncomeBefore.payload.income.amount,
  );
  assert.equal(
    updatedConditionalIncome.payload.income.incomeDate,
    conditionalIncomeBefore.payload.income.incomeDate,
  );
  assert.equal(
    updatedConditionalIncome.payload.income.categoryId,
    conditionalIncomeBefore.payload.income.categoryId,
  );
  proposals = proposals.filter((row) => row.id !== conditionalIncomeBefore.id);
  console.log("PASS conditional PendingProposal update supports CREATE_INCOME");

  const confirmed = await tool.confirmCreateExpenseTool(
    contextA,
    proposal.proposalId,
  );
  assert.equal(confirmed.status, "CONFIRMED");
  assert.equal(createdExpenses.length, 1);
  assert.equal(createdExpenses[0].context.householdId, householdA);
  assert.equal(createdExpenses[0].input.createdBy, memberA);
  assert.equal(proposals.length, 1);
  assert.equal(proposals[0].status, "COMPLETED");
  assert.equal(proposals[0].expense_id, confirmed.expenseId);
  assert.equal(typeof proposals[0].resolved_at, "string");
  assert.equal(proposals[0].income_id, null);
  console.log(
    "PASS confirmation creates Expense and marks proposal COMPLETED",
  );

  const repeatedConfirmation = await tool.confirmCreateExpenseTool(
    contextA,
    proposal.proposalId,
  );
  assert.equal(repeatedConfirmation.status, "CONFIRMED");
  assert.equal(repeatedConfirmation.expenseId, confirmed.expenseId);
  assert.equal(createdExpenses.length, 1);
  console.log("PASS repeated confirmation reuses the same Expense");

  const noSessionExpenseContext = {
    ...contextA,
    conversationKey: "agent-web-confirm-expense-no-session",
  };
  const noSessionExpenseProposal = await tool.createExpenseTool(
    noSessionExpenseContext,
    expenseInput,
  );
  const noSessionExpenseWrites = createdExpenses.length;
  const noSessionAdminConfirmCalls = operations.filter(
    ({ type, name }) =>
      type === "rpc" &&
      ["fn_confirm_pending_expense_eligible", "fn_confirm_pending_income_eligible"].includes(name),
  ).length;
  authClientCreationFailure = true;
  try {
    await expectAgentError(
      tool.confirmCreateExpenseTool(
        noSessionExpenseContext,
        noSessionExpenseProposal.proposalId,
      ),
      "PERSISTENCE_ERROR",
    );
  } finally {
    authClientCreationFailure = false;
  }
  assert.equal(createdExpenses.length, noSessionExpenseWrites);
  assert.equal(
    proposals.find((row) => row.id === noSessionExpenseProposal.proposalId)?.status,
    "AWAITING_CONFIRMATION",
  );
  assert.equal(
    operations.filter(
      ({ type, name }) =>
        type === "rpc" &&
        ["fn_confirm_pending_expense_eligible", "fn_confirm_pending_income_eligible"].includes(name),
    ).length,
    noSessionAdminConfirmCalls,
  );
  console.log("PASS missing Web session fails closed without privileged Expense confirmation");

  const fencedExpenseContext = {
    ...contextA,
    conversationKey: "agent-confirmation-payload-fence-expense",
  };
  const fencedExpenseProposal = await tool.createExpenseTool(
    fencedExpenseContext,
    { ...expenseInput, description: "Original fenced expense" },
  );
  const beforeFencedExpenseCount = createdExpenses.length;
  confirmationPayloadMutation = {
    operation: "expense",
    description: "Persisted correction before confirmation",
  };
  await expectAgentError(
    tool.confirmCreateExpenseTool(
      fencedExpenseContext,
      fencedExpenseProposal.proposalId,
    ),
    "PERSISTENCE_ERROR",
  );
  const fencedExpenseRow = proposals.find(
    (row) => row.id === fencedExpenseProposal.proposalId,
  );
  assert.equal(fencedExpenseRow.status, "AWAITING_CONFIRMATION");
  assert.equal(
    fencedExpenseRow.payload.expense.description,
    "Persisted correction before confirmation",
  );
  assert.equal(createdExpenses.length, beforeFencedExpenseCount);
  console.log(
    "PASS Expense confirmation rejects stale Node payload without financial write",
  );

  const hydrationProposal = await tool.createExpenseTool(
    contextA,
    expenseInput,
  );
  hydrationFailure = true;
  await expectAgentError(
    tool.confirmCreateExpenseTool(contextA, hydrationProposal.proposalId),
    "CREATED_NOT_HYDRATED",
  );
  hydrationFailure = false;
  const hydratedRetry = await tool.confirmCreateExpenseTool(
    contextA,
    hydrationProposal.proposalId,
  );
  assert.equal(hydratedRetry.status, "CONFIRMED");
  assert.equal(hydratedRetry.expenseId, "expense-2");
  assert.equal(createdExpenses.length, 2);
  console.log("PASS created-but-not-hydrated confirmation is idempotently retried");

  const rejectedProposal = await tool.createExpenseTool(contextA, {
    ...expenseInput,
    description: "Rejected proposal",
  });
  const rejected = await tool.rejectCreateExpenseTool(
    contextA,
    rejectedProposal.proposalId,
  );
  assert.equal(rejected.status, "REJECTED");
  assert.equal(createdExpenses.length, 2);
  const rejectedRow = proposals.find(
    (row) => row.id === rejectedProposal.proposalId,
  );
  assert.equal(rejectedRow.status, "REJECTED");
  assert.equal(typeof rejectedRow.resolved_at, "string");
  assert.equal(rejectedRow.expense_id, null);
  assert.equal(rejectedRow.income_id, null);
  assert.equal(rejectedRow.created_at, rejectedProposal.createdAt);
  assert.equal(rejectedRow.payload.expense.description, "Rejected proposal");
  const rejectedResolvedAt = rejectedRow.resolved_at;
  const rejectedUpdatedAt = rejectedRow.updated_at;
  const repeatedRejection = await tool.rejectCreateExpenseTool(
    contextA,
    rejectedProposal.proposalId,
  );
  assert.equal(repeatedRejection.status, "REJECTED");
  assert.equal(rejectedRow.resolved_at, rejectedResolvedAt);
  assert.equal(rejectedRow.updated_at, rejectedUpdatedAt);
  assert.equal(rejectedRow.created_at, rejectedProposal.createdAt);
  assert.equal(rejectedRow.payload.expense.description, "Rejected proposal");
  console.log("PASS rejection persists terminal Expense proposal idempotently");

  const completedExpenseRow = proposals.find((row) => row.id === proposal.proposalId);
  const completedExpenseId = completedExpenseRow.expense_id;
  await expectAgentError(
    tool.rejectCreateExpenseTool(contextA, proposal.proposalId),
    "PROPOSAL_NOT_AVAILABLE",
  );
  assert.equal(completedExpenseRow.status, "COMPLETED");
  assert.equal(completedExpenseRow.expense_id, completedExpenseId);
  assert.equal(createdExpenses.length, 2);
  console.log("PASS completed Expense proposal cannot be rejected");

  const rejectedTerminalProposal = {
    id: "62000000-0000-4000-8000-000000000099",
    household_id: householdA,
    conversation_key: contextA.conversationKey,
    operation_type: "CREATE_EXPENSE",
    status: "REJECTED",
    payload: {
      actorMemberId: memberA,
      source: "WEB",
      expense: expenseInput,
    },
    created_at: "2026-08-12T12:00:00.000Z",
    updated_at: "2026-08-12T12:00:00.000Z",
    resolved_at: "2026-08-12T12:01:00.000Z",
    expense_id: null,
    income_id: null,
  };
  proposals.push(rejectedTerminalProposal);
  const rejectedTerminalResult = await tool.confirmCreateExpenseTool(
    contextA,
    rejectedTerminalProposal.id,
  );
  assert.equal(rejectedTerminalResult.status, "REJECTED");
  assert.equal(createdExpenses.length, 2);
  console.log("PASS rejected terminal proposal does not create an Expense");

  const invalidOperationProposal = {
    ...rejectedTerminalProposal,
    id: "62000000-0000-4000-8000-000000000098",
    conversation_key: "agent-terminal-invalid-operation",
    operation_type: "CREATE_INCOME",
    status: "AWAITING_CONFIRMATION",
    resolved_at: null,
  };
  proposals.push(invalidOperationProposal);
  await expectAgentError(
    tool.confirmCreateExpenseTool(
      { ...contextA, conversationKey: invalidOperationProposal.conversation_key },
      invalidOperationProposal.id,
    ),
    "PROPOSAL_NOT_AVAILABLE",
  );
  assert.equal(createdExpenses.length, 2);
  console.log("PASS invalid operation does not create an Expense");

  await expectAgentError(
    tool.confirmCreateExpenseTool(
      contextA,
      "62000000-0000-4000-8000-000000000097",
    ),
    "PROPOSAL_NOT_AVAILABLE",
  );
  assert.equal(createdExpenses.length, 2);
  console.log("PASS missing proposal does not create an Expense");

  const isolatedProposal = await tool.createExpenseTool(contextA, expenseInput);
  await expectAgentError(
    agentService.getExpenseProposal(
      { ...contextA, householdId: householdB },
      isolatedProposal.proposalId,
    ),
    "NOT_FOUND",
  );
  await expectAgentError(
    tool.confirmCreateExpenseTool(
      { ...contextA, actorMemberId: memberB },
      isolatedProposal.proposalId,
    ),
    "HOUSEHOLD_MISMATCH",
  );
  await expectAgentError(
    tool.confirmCreateExpenseTool(
      { ...contextA, householdId: householdB },
      isolatedProposal.proposalId,
    ),
    "PROPOSAL_NOT_AVAILABLE",
  );
  assert.equal(createdExpenses.length, 2);
  console.log(
    "PASS household and actor isolation prevent unauthorized confirmation",
  );

  await expectAgentError(
    tool.createExpenseTool(contextA, expenseInput),
    "PENDING_PROPOSAL_EXISTS",
  );
  assert.equal(
    proposals.filter(
      (row) =>
        row.status === "AWAITING_CONFIRMATION" &&
        row.household_id === contextA.householdId &&
        row.conversation_key === contextA.conversationKey,
    ).length,
    1,
  );
  console.log("PASS concurrent proposal for one conversation is rejected");

  assert.equal(
    operations.filter(
      ({ type, table }) =>
        type === "from" &&
        !["tb_pending_proposals", "tb_agent_category_drafts"].includes(table),
    ).length,
    0,
  );
  assert.ok(
    operations.some(
      ({ type, name }) =>
        type === "auth_rpc" && name === "fn_confirm_web_pending_expense",
    ),
  );
  assert.equal(
    operations.filter(
      ({ type, name }) =>
        type === "rpc" &&
        [
          "fn_confirm_pending_expense_eligible",
          "fn_confirm_pending_income_eligible",
          "fn_reject_pending_proposal",
        ].includes(name),
    ).length,
    0,
    "Web proposal writes must not use the admin client or generic RPCs",
  );
  console.log("PASS Agent persistence is isolated to PendingProposal");

  console.log(
    "PASS Agent Foundation regression boundary is Expense Service delegation",
  );

  const naturalContext = {
    ...contextA,
    conversationKey: "agent-natural-language",
  };
  const naturalInitial = await conversation.processAgentMessage(
    naturalContext,
    { message: "Pagué 85000 de mercado ayer" },
  );
  const naturalProposal = naturalInitial.type === "CLARIFICATION_REQUIRED"
    ? await finishRequiredCategory(naturalContext, naturalInitial, "Household", "Food")
    : naturalInitial;
  assert.equal(naturalProposal.type, "PROPOSAL_CREATED");
  assert.equal(createdExpenses.length, 2);
  const naturalStored = proposals.find(
    (row) => row.id === naturalProposal.proposalId,
  );
  assert.equal(naturalStored.payload.expense.paidByMemberId, memberA);
  assert.equal(naturalStored.payload.source, "WEB");
  assert.equal(naturalStored.payload.expense.totalAmount, 85000);
  console.log(
    "PASS natural language creates a structured PendingProposal only",
  );

  const naturalConfirmed = await conversation.processAgentMessage(
    naturalContext,
    { message: "sí", proposalId: naturalProposal.proposalId },
  );
  assert.equal(naturalConfirmed.type, "CONFIRMED");
  assert.equal(createdExpenses.length, 3);
  const repeatedNaturalConfirmation = await conversation.processAgentMessage(
    naturalContext,
    {
      message: "sí",
      proposalId: naturalProposal.proposalId,
    },
  );
  assert.equal(repeatedNaturalConfirmation.type, "CONFIRMED");
  assert.equal(repeatedNaturalConfirmation.expenseId, naturalConfirmed.expenseId);
  assert.equal(createdExpenses.length, 3);
  console.log("PASS explicit confirmation reuses the existing Expense");

  const contextualNaturalRetry = await conversation.processAgentMessage(
    naturalContext,
    { message: "sí" },
  );
  assert.equal(contextualNaturalRetry.type, "CONFIRMED");
  assert.equal(contextualNaturalRetry.expenseId, naturalConfirmed.expenseId);
  assert.equal(createdExpenses.length, 3);
  assert.equal(
    proposals.filter((row) => row.id === naturalProposal.proposalId).length,
    1,
  );
  console.log("PASS contextual Expense confirmation retry reuses terminal result");

  const terminalIsolationContext = {
    ...contextA,
    conversationKey: "agent-terminal-retry-isolation",
  };
  const terminalIsolationProposal = {
    id: "62000000-0000-4000-8000-000000000097",
    household_id: householdA,
    conversation_key: terminalIsolationContext.conversationKey,
    operation_type: "CREATE_EXPENSE",
    status: "COMPLETED",
    payload: {
      actorMemberId: memberA,
      source: "WEB",
      expense: expenseInput,
    },
    created_at: "2026-08-12T12:00:00.000Z",
    updated_at: "2026-08-12T12:01:00.000Z",
    resolved_at: "2026-08-12T12:01:00.000Z",
    expense_id: "expense-terminal-isolation",
    income_id: null,
  };
  proposals.push(terminalIsolationProposal);
  const beforeForeignTerminalRetry = createdExpenses.length;
  const foreignTerminalRetry = await conversation.processAgentMessage(
    {
      householdId: householdB,
      actorMemberId: memberB,
      source: "WEB",
      conversationKey: "agent-terminal-retry-foreign",
    },
    { message: "sí" },
  );
  assert.equal(foreignTerminalRetry.type, "CLARIFICATION_REQUIRED");
  assert.equal(createdExpenses.length, beforeForeignTerminalRetry);
  assert.equal(
    proposals.filter((row) => row.id === terminalIsolationProposal.id)
      .length,
    1,
  );
  console.log("PASS terminal confirmation retry preserves context isolation");

  const defaultExpenseDate = bogotaDate();
  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Carulla",
    description: null,
    totalAmount: "10000",
    expenseDate: null,
    paidBySelf: null,
    householdId: householdB,
    actorMemberId: memberB,
    memberId: memberB,
    paidByMemberId: memberB,
    source: "RECEIPT",
    categoryName: "Food",
  };
  const defaultContext = { ...contextA, conversationKey: "agent-expense-defaults" };
  const defaultInitial = await conversation.processAgentMessage(
    defaultContext,
    { message: "Registra un gasto de 10000 pesos en Carulla" },
  );
  const defaultProposal = defaultInitial.type === "CLARIFICATION_REQUIRED"
    ? await finishRequiredCategory(defaultContext, defaultInitial, "Household", "Food")
    : defaultInitial;
  assert.equal(defaultProposal.type, "PROPOSAL_CREATED");
  const defaultStored = proposals.find(
    (row) => row.id === defaultProposal.proposalId,
  );
  assert.equal(defaultStored.payload.expense.expenseDate, defaultExpenseDate);
  assert.equal(defaultStored.payload.expense.paidByMemberId, memberA);
  assert.equal(defaultStored.payload.actorMemberId, memberA);
  assert.equal(defaultStored.payload.source, "WEB");
  assert.equal(createdExpenses.length, 3);
  /*
  const defaultConfirmed = await conversation.processAgentMessage(
    { ...contextA, conversationKey: "agent-expense-defaults" },
    { message: "sÃ­" },
  );
  );
  */
  const defaultConfirmed = await conversation.processAgentMessage(
    { ...contextA, conversationKey: "agent-expense-defaults" },
    { message: "si" },
  );
  assert.equal(defaultConfirmed.type, "CONFIRMED");
  const repeatedDefaultConfirmation = await conversation.processAgentMessage(
    { ...contextA, conversationKey: "agent-expense-defaults" },
    { message: "si" },
  );
  assert.equal(repeatedDefaultConfirmation.type, "CONFIRMED");
  assert.equal(repeatedDefaultConfirmation.expenseId, defaultConfirmed.expenseId);
  assert.equal(createdExpenses.length, 4);
  assert.equal(createdExpenses[3].input.expenseDate, defaultExpenseDate);
  assert.equal(createdExpenses[3].input.paidByMemberId, memberA);
  console.log(
    "PASS expense defaults use execution date and controlled actor without persisting before confirmation",
  );

  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Éxito",
    description: "Mercado",
    totalAmount: "50000",
    expenseDate: "2026-08-12",
    paidBySelf: false,
    paidByMemberName: "  ALEJANDRA  ",
    categoryName: "Food",
  };
  const otherPayerContext = {
    ...contextA,
    conversationKey: "agent-expense-other-payer",
  };
  const beforeOtherPayerExpenses = createdExpenses.length;
  const otherPayerInitial = await conversation.processAgentMessage(
    otherPayerContext,
    { message: "Alejandra pagó 50000 de mercado" },
  );
  const otherPayerProposal = otherPayerInitial.type === "CLARIFICATION_REQUIRED"
    ? await finishRequiredCategory(otherPayerContext, otherPayerInitial, "Household", "Food")
    : otherPayerInitial;
  assert.equal(otherPayerProposal.type, "PROPOSAL_CREATED");
  const otherPayerStored = proposals.find(
    (row) => row.id === otherPayerProposal.proposalId,
  );
  assert.equal(otherPayerStored.payload.actorMemberId, memberA);
  assert.equal(otherPayerStored.payload.expense.paidByMemberId, memberB);
  assert.equal(createdExpenses.length, beforeOtherPayerExpenses);
  const otherPayerConfirmed = await conversation.processAgentMessage(
    otherPayerContext,
    { message: "si" },
  );
  assert.equal(otherPayerConfirmed.type, "CONFIRMED");
  assert.equal(createdExpenses.length, beforeOtherPayerExpenses + 1);
  assert.equal(createdExpenses.at(-1).input.createdBy, memberA);
  assert.equal(createdExpenses.at(-1).input.paidByMemberId, memberB);
  const otherPayerRepeated = await conversation.processAgentMessage(
    otherPayerContext,
    { message: "si" },
  );
  assert.equal(otherPayerRepeated.type, "CONFIRMED");
  assert.equal(otherPayerRepeated.expenseId, otherPayerConfirmed.expenseId);
  assert.equal(createdExpenses.length, beforeOtherPayerExpenses + 1);
  console.log(
    "PASS explicit household member payer resolves without changing createdBy",
  );

  normalizedMemberNames = true;
  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Éxito",
    description: "Mercado",
    totalAmount: "50000",
    expenseDate: "2026-08-12",
    paidBySelf: false,
    paidByMemberName: "angela   gomez",
    categoryName: "Food",
  };
  const normalizedPayerContext = {
    ...contextA,
    conversationKey: "agent-expense-normalized-payer",
  };
  const normalizedPayerInitial = await conversation.processAgentMessage(
    normalizedPayerContext,
    { message: "angela   gomez pagó 50000 de mercado" },
  );
  const normalizedPayerProposal = normalizedPayerInitial.type === "CLARIFICATION_REQUIRED"
    ? await finishRequiredCategory(normalizedPayerContext, normalizedPayerInitial, "Household", "Food")
    : normalizedPayerInitial;
  assert.equal(normalizedPayerProposal.type, "PROPOSAL_CREATED");
  const normalizedPayerStored = proposals.find(
    (row) => row.id === normalizedPayerProposal.proposalId,
  );
  assert.equal(normalizedPayerStored.payload.expense.paidByMemberId, memberC);
  const normalizedPayerRejected = await conversation.processAgentMessage(
    normalizedPayerContext,
    { message: "no" },
  );
  assert.equal(normalizedPayerRejected.type, "REJECTED");
  const normalizedPayerRetry = await conversation.processAgentMessage(
    normalizedPayerContext,
    { message: "sí" },
  );
  assert.equal(normalizedPayerRetry.type, "REJECTED");
  assert.equal(normalizedPayerRetry.message, "Esta operación fue cancelada y ya no puede confirmarse.");
  assert.equal(createdExpenses.length, beforeOtherPayerExpenses + 1);
  normalizedMemberNames = false;
  console.log("PASS rejected proposal contextual retry stays terminal");

  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Carulla",
    description: null,
    totalAmount: "100",
    expenseDate: "2026-08-12",
    paidBySelf: false,
    paidByMemberName: "Carlos",
    categoryName: "Food",
  };
  const unknownPayerContext = {
    ...contextA,
    conversationKey: "agent-expense-unknown-payer",
  };
  const beforeUnknownPayerProposals = proposals.length;
  const unknownPayer = await conversation.processAgentMessage(
    unknownPayerContext,
    { message: "Carlos pagó 100 de mercado" },
  );
  assert.equal(unknownPayer.type, "CLARIFICATION_REQUIRED");
  assert.equal(proposals.length, beforeUnknownPayerProposals);
  assert.equal(createdExpenses.at(-1).input.paidByMemberId, memberB);
  await conversation.processAgentMessage(unknownPayerContext, {
    message: "cancelar",
  });
  console.log("PASS unknown household payer does not fall back to actor");

  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Carulla",
    description: null,
    totalAmount: "100",
    expenseDate: "2026-08-12",
    paidBySelf: false,
    paidByMemberName: null,
    categoryName: "Food",
  };
  const missingPayerContext = {
    ...contextA,
    conversationKey: "agent-expense-missing-payer",
  };
  const missingPayer = await conversation.processAgentMessage(
    missingPayerContext,
    { message: "Alguien pagó 100 de mercado" },
  );
  assert.equal(missingPayer.type, "CLARIFICATION_REQUIRED");
  assert.equal(proposals.length, beforeUnknownPayerProposals);
  await conversation.processAgentMessage(missingPayerContext, {
    message: "cancelar",
  });
  console.log("PASS missing explicit payer requests clarification");

  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Carulla",
    description: null,
    totalAmount: "100",
    expenseDate: "2026-08-12",
    paidBySelf: false,
    paidByMemberName: "Alejandra",
    categoryName: "Household",
  };
  const payerCategoryContext = {
    ...contextA,
    conversationKey: "agent-expense-payer-category",
  };
  const payerCategoryClarification = await conversation.processAgentMessage(
    payerCategoryContext,
    { message: "Alejandra pagó 100 de mercado, categoría Household" },
  );
  assert.equal(payerCategoryClarification.type, "CLARIFICATION_REQUIRED");
  assert.deepEqual(payerCategoryClarification.missingFields, ["splits"]);
  const payerCategoryAfterSplit = await conversation.processAgentMessage(payerCategoryContext, { message: "todo para mí" });
  assert.deepEqual(payerCategoryAfterSplit.missingFields, ["categoryId"]);
  const payerDraft = categoryDrafts.find(
    (row) => row.conversation_key === payerCategoryContext.conversationKey,
  );
  assert.equal(payerDraft.payload.expense.paidByMemberId, memberB);
  const payerCategoryProposal = await conversation.processAgentMessage(
    payerCategoryContext,
    { message: "Food" },
  );
  assert.equal(payerCategoryProposal.type, "PROPOSAL_CREATED");
  const payerCategoryStored = proposals.find(
    (row) => row.id === payerCategoryProposal.proposalId,
  );
  assert.equal(payerCategoryStored.payload.expense.paidByMemberId, memberB);
  await conversation.processAgentMessage(payerCategoryContext, {
    message: "si",
  });
  assert.equal(createdExpenses.at(-1).input.paidByMemberId, memberB);
  console.log("PASS payer resolution survives category draft continuation");

  ambiguousMemberNames = true;
  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Carulla",
    description: null,
    totalAmount: "100",
    expenseDate: "2026-08-12",
    paidBySelf: false,
    paidByMemberName: "Alejandra",
    categoryName: "Food",
  };
  const beforeAmbiguousPayerProposals = proposals.length;
  const ambiguousPayer = await conversation.processAgentMessage(
    { ...contextA, conversationKey: "agent-expense-ambiguous-payer" },
    { message: "Alejandra pagó 100 de mercado" },
  );
  assert.equal(ambiguousPayer.type, "CLARIFICATION_REQUIRED");
  assert.equal(proposals.length, beforeAmbiguousPayerProposals);
  assert.equal(createdExpenses.at(-1).input.paidByMemberId, memberB);
  ambiguousMemberNames = false;
  await conversation.processAgentMessage(
    { ...contextA, conversationKey: "agent-expense-ambiguous-payer" },
    { message: "cancelar" },
  );
  console.log("PASS ambiguous household payer requests clarification");

  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Carulla",
    description: null,
    totalAmount: "10000",
    expenseDate: "2026-08-12",
    paidBySelf: true,
    categoryName: "Household",
  };
  const categoryContext = {
    ...contextA,
    conversationKey: "agent-category-clarification",
  };
  const beforeCategoryProposalCount = proposals.length;
  const categoryClarificationResult = await conversation.processAgentMessage(
    categoryContext,
    { message: "Registra un gasto de 10000 pesos en Carulla, categoría Household, todo para mí" },
  );
  assert.equal(categoryClarificationResult.type, "CLARIFICATION_REQUIRED");
  assert.equal(operations.at(-1).type, "category-hierarchical-read");
  assert.equal(operations.at(-1).movementType, "EXPENSE");
  assert.equal(categoryDrafts.length, 1);
  assert.equal(proposals.length, beforeCategoryProposalCount);
  assert.equal(
    categoryDrafts.find(
      (row) => row.conversation_key === categoryContext.conversationKey,
    ).payload.selectedMacroId,
    "Household",
  );
  const categoryDraftAfterMacro = categoryDrafts.find(
    (row) => row.conversation_key === categoryContext.conversationKey,
  );
  assert.equal(categoryDraftAfterMacro.payload.expense.categoryId, null);
  assert.match(categoryClarificationResult.message, /Household → Food/);
  assert.equal(categoryDraftAfterMacro.payload.expense.totalAmount, 10000);
  assert.equal(categoryDraftAfterMacro.payload.expense.merchant, "Carulla");
  const repeatedMacroClarification = await conversation.processAgentMessage(
    categoryContext,
    { message: "Household" },
  );
  assert.equal(repeatedMacroClarification.type, "CLARIFICATION_REQUIRED");
  assert.match(repeatedMacroClarification.message, /Household → Food/);
  assert.equal(
    categoryDrafts.find(
      (row) => row.conversation_key === categoryContext.conversationKey,
    ).payload.pendingCategoryCreation,
    null,
  );
  assert.equal(proposals.length, beforeCategoryProposalCount);
  const categoryProposal = await conversation.processAgentMessage(
    categoryContext,
    { message: "Food" },
  );
  assert.equal(categoryProposal.type, "PROPOSAL_CREATED");
  const categoryStored = proposals.find(
    (row) => row.id === categoryProposal.proposalId,
  );
  assert.equal(categoryStored.payload.expense.categoryId, "category-1");
  assert.equal(
    categoryProposal.payload.expense.categoryPath,
    "Household → Food",
  );
  const categorySelectionUpdate = operations
    .filter(
      (operation) =>
        operation.type === "update" &&
        operation.table === "tb_agent_category_drafts" &&
        operation.payload?.payload?.expense?.categoryId === "category-1",
    )
    .at(-1);
  assert.ok(categorySelectionUpdate);
  assert.equal(categorySelectionUpdate.payload.payload.selectedMacroId, null);
  assert.equal(categoryDrafts.length, 0);
  const categoryConfirmed = await conversation.processAgentMessage(
    categoryContext,
    { message: "si" },
  );
  assert.equal(categoryConfirmed.type, "CONFIRMED");
  assert.equal(createdExpenses.at(-1).input.categoryId, "category-1");
  console.log(
    "PASS macro-only category request asks for a linked micro before proposal",
  );

  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Veterinaria HouseMate",
    description: "Consulta",
    totalAmount: "120000",
    expenseDate: "2026-09-24",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: "Veterinaria",
  };
  const categoryCreationExpenseContext = {
    ...contextA,
    conversationKey: "agent-category-creation-expense",
  };
  const categoryCreationStartProposals = proposals.length;
  const categoryCreationStartExpenses = createdExpenses.length;
  const categoryCreationStartCategories = createdAgentCategories.length;
  const unknownCategory = await conversation.processAgentMessage(
    categoryCreationExpenseContext,
    { message: "Gasté 120000 en veterinaria, todo para mí" },
  );
  assert.equal(unknownCategory.type, "CLARIFICATION_REQUIRED");
  assert.equal(createdAgentCategories.length, categoryCreationStartCategories);
  assert.equal(proposals.length, categoryCreationStartProposals);
  assert.equal(createdExpenses.length, categoryCreationStartExpenses);
  const categoryCreationMacro = await conversation.processAgentMessage(
    categoryCreationExpenseContext,
    { message: "Pets" },
  );
  assert.equal(categoryCreationMacro.type, "CLARIFICATION_REQUIRED");
  assert.match(categoryCreationMacro.message, /Pets → Veterinaria/);
  assert.match(categoryCreationMacro.message, /Responde "sí"/);
  const pendingCategoryCreationDraft = categoryDrafts.find(
    (row) =>
      row.conversation_key === categoryCreationExpenseContext.conversationKey,
  );
  assert.equal(
    pendingCategoryCreationDraft.payload.pendingCategoryCreation.name,
    "Veterinaria",
  );
  assert.equal(
    pendingCategoryCreationDraft.payload.pendingCategoryCreation.movementType,
    "EXPENSE",
  );
  assert.equal(
    pendingCategoryCreationDraft.payload.pendingCategoryCreation.parentMacroId,
    "Pets",
  );
  assert.equal(createdAgentCategories.length, categoryCreationStartCategories);
  const categoryCreationProposal = await conversation.processAgentMessage(
    categoryCreationExpenseContext,
    { message: "Sí, créala" },
  );
  assert.equal(categoryCreationProposal.type, "PROPOSAL_CREATED");
  assert.equal(categoryCreationProposal.operationType, "CREATE_EXPENSE");
  assert.equal(createdAgentCategories.length, categoryCreationStartCategories + 1);
  assert.equal(proposals.length, categoryCreationStartProposals + 1);
  assert.equal(createdExpenses.length, categoryCreationStartExpenses);
  assert.equal(
    categoryCreationProposal.payload.expense.categoryId,
    createdAgentCategories.at(-1).id,
  );
  assert.equal(
    createdAgentCategories.at(-1).path,
    "Pets → Veterinaria",
  );
  const categoryCreationConfirmation = await conversation.processAgentMessage(
    categoryCreationExpenseContext,
    { message: "sí" },
  );
  assert.equal(categoryCreationConfirmation.type, "CONFIRMED");
  assert.equal(createdExpenses.length, categoryCreationStartExpenses + 1);
  assert.equal(
    createdExpenses.at(-1).input.categoryId,
    createdAgentCategories.at(-1).id,
  );
  await conversation.processAgentMessage(categoryCreationExpenseContext, {
    message: "sí",
  });
  assert.equal(createdExpenses.length, categoryCreationStartExpenses + 1);
  console.log(
    "PASS Agent creates an EXPENSE microcategory only after category confirmation",
  );

  mockInterpretation = {
    kind: "CREATE_INCOME",
    amount: "800000",
    incomeDate: "2026-09-24",
    description: "Bono anual",
    categoryName: "Bono",
  };
  const categoryCreationIncomeContext = {
    ...contextA,
    conversationKey: "agent-category-creation-income",
  };
  const categoryCreationIncomeStart = createdIncomes.length;
  const unknownIncomeCategory = await conversation.processAgentMessage(
    categoryCreationIncomeContext,
    { message: "Recibí 800000 por bono" },
  );
  assert.equal(unknownIncomeCategory.type, "CLARIFICATION_REQUIRED");
  const incomeCategoryMacro = await conversation.processAgentMessage(
    categoryCreationIncomeContext,
    { message: "Household" },
  );
  assert.equal(incomeCategoryMacro.type, "CLARIFICATION_REQUIRED");
  assert.match(incomeCategoryMacro.message, /Household → Bono/);
  const createdIncomeCategoryProposal = await conversation.processAgentMessage(
    categoryCreationIncomeContext,
    { message: "Sí, créala" },
  );
  assert.equal(createdIncomeCategoryProposal.type, "PROPOSAL_CREATED");
  assert.equal(createdIncomeCategoryProposal.operationType, "CREATE_INCOME");
  assert.equal(
    createdIncomeCategoryProposal.payload.income.categoryId,
    "category-created-2",
  );
  assert.equal(createdIncomes.length, categoryCreationIncomeStart);
  const incomeCategoryConfirmation = await conversation.processAgentMessage(
    categoryCreationIncomeContext,
    { message: "sí" },
  );
  assert.equal(incomeCategoryConfirmation.type, "CONFIRMED");
  assert.equal(createdIncomes.length, categoryCreationIncomeStart + 1);
  assert.equal(createdIncomes.at(-1).input.categoryId, "category-created-2");
  console.log(
    "PASS Agent creates an INCOME microcategory before financial confirmation",
  );

  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Veterinaria Retry",
    description: "Reintento",
    totalAmount: "30000",
    expenseDate: "2026-09-24",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: "Veterinaria",
  };
  const categoryCreationRetryContext = {
    ...contextA,
    conversationKey: "agent-category-creation-retry",
  };
  const categoriesBeforeRetryConfirmation = createdAgentCategories.length;
  const retryProposal = await conversation.processAgentMessage(
    categoryCreationRetryContext,
    { message: "Gasté 30000 en veterinaria, todo para mí" },
  );
  assert.equal(retryProposal.type, "PROPOSAL_CREATED");
  assert.equal(
    createdAgentCategories.length,
    categoriesBeforeRetryConfirmation,
  );
  assert.equal(retryProposal.payload.expense.categoryId, "category-created-1");
  await conversation.processAgentMessage(categoryCreationRetryContext, {
    message: "no",
  });
  console.log(
    "PASS Agent reuses a semantic microcategory on category creation retry",
  );

  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Tienda de mascotas",
    description: "Compra",
    totalAmount: "25000",
    expenseDate: "2026-09-24",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: "Peluqueria",
  };
  const categoryCreationRejectContext = {
    ...contextA,
    conversationKey: "agent-category-creation-reject",
  };
  const rejectStartCategories = createdAgentCategories.length;
  const rejectStartProposals = proposals.length;
  await conversation.processAgentMessage(categoryCreationRejectContext, {
    message: "Gasté 25000 en peluqueria, todo para mí",
  });
  const rejectMacro = await conversation.processAgentMessage(
    categoryCreationRejectContext,
    { message: "Pets" },
  );
  assert.match(rejectMacro.message, /Pets → Peluqueria/);
  const protectedPendingCategory = categoryDrafts.find(
    (row) =>
      row.conversation_key === categoryCreationRejectContext.conversationKey,
  );
  assert.equal(
    protectedPendingCategory.payload.pendingCategoryCreation.name,
    "Peluqueria",
  );
  for (const arbitraryMessage of [
    "hola mundo",
    "por favor ayuda",
    "quiero crearla",
  ]) {
    const arbitraryResult = await conversation.processAgentMessage(
      categoryCreationRejectContext,
      { message: arbitraryMessage },
    );
    assert.equal(arbitraryResult.type, "CLARIFICATION_REQUIRED");
    const currentPendingCategory = categoryDrafts.find(
      (row) =>
        row.conversation_key === categoryCreationRejectContext.conversationKey,
    );
    assert.equal(
      currentPendingCategory.payload.pendingCategoryCreation.name,
      "Peluqueria",
    );
  }
  const protectedFinancialMessage = await conversation.processAgentMessage(
    categoryCreationRejectContext,
    { message: "Gasté 50000 en Carulla, todo para mí" },
    async () => {
      throw new Error("OpenAI must not receive a financial message while category creation is pending");
    },
  );
  assert.equal(protectedFinancialMessage.type, "CLARIFICATION_REQUIRED");
  assert.equal(
    protectedPendingCategory.payload.pendingCategoryCreation.name,
    "Peluqueria",
  );
  assert.equal(
    createdAgentCategories.some((category) => category.name === "Gasté 50000 en Carulla"),
    false,
  );
  const rejectCategory = await conversation.processAgentMessage(
    categoryCreationRejectContext,
    { message: "No, no la crees" },
  );
  assert.equal(rejectCategory.type, "CLARIFICATION_REQUIRED");
  assert.match(rejectCategory.message, /categoría existente/);
  assert.equal(createdAgentCategories.length, rejectStartCategories);
  assert.equal(proposals.length, rejectStartProposals);
  assert.equal(protectedPendingCategory.payload.pendingCategoryCreation, null);
  const fallbackExistingCategory = await conversation.processAgentMessage(
    categoryCreationRejectContext,
    { message: "Mascotas" },
  );
  assert.equal(fallbackExistingCategory.type, "PROPOSAL_CREATED");
  await conversation.processAgentMessage(categoryCreationRejectContext, {
    message: "no",
  });
  console.log(
    "PASS rejecting category creation preserves the draft without inserting",
  );

  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Mascota",
    description: null,
    totalAmount: null,
    expenseDate: null,
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: null,
  };
  const expenseDetailsUnknownCategoryContext = {
    ...contextA,
    conversationKey: "agent-expense-details-unknown-category",
  };
  const expenseDetailsUnknownCategoryStartCategories =
    createdAgentCategories.length;
  const expenseDetailsUnknownCategoryStartExpenses = createdExpenses.length;
  const expenseDetailsUnknownCategory = await conversation.processAgentMessage(
    expenseDetailsUnknownCategoryContext,
    { message: "Gasté algo el 31/02/2026, todo para mí" },
  );
  assert.deepEqual(expenseDetailsUnknownCategory.missingFields, [
    "totalAmount",
    "expenseDate",
  ]);
  const expenseDetailsUnknownCategoryCompleted =
    await conversation.processAgentMessage(
      expenseDetailsUnknownCategoryContext,
      {
        message:
          "monto: 18000; fecha: 2026-09-24; descripción: servicio; categoría: Pets → Adiestramiento",
      },
      async () => {
        throw new Error("OpenAI must not receive persisted expense details");
      },
    );
  assert.equal(
    expenseDetailsUnknownCategoryCompleted.type,
    "CLARIFICATION_REQUIRED",
  );
  assert.match(expenseDetailsUnknownCategoryCompleted.message, /Pets → Adiestramiento/);
  assert.match(expenseDetailsUnknownCategoryCompleted.message, /Responde "sí"/);
  const expenseDetailsUnknownCategoryDraft = categoryDrafts.find(
    (row) =>
      row.conversation_key ===
      expenseDetailsUnknownCategoryContext.conversationKey,
  );
  assert.equal(expenseDetailsUnknownCategoryDraft.status, "AWAITING_CATEGORY");
  assert.equal(
    expenseDetailsUnknownCategoryDraft.payload.pendingCategoryCreation.name,
    "Adiestramiento",
  );
  assert.equal(
    expenseDetailsUnknownCategoryDraft.payload.pendingCategoryCreation.parentMacroId,
    "Pets",
  );
  assert.equal(
    createdAgentCategories.length,
    expenseDetailsUnknownCategoryStartCategories,
  );
  assert.equal(
    createdExpenses.length,
    expenseDetailsUnknownCategoryStartExpenses,
  );
  const expenseDetailsUnknownCategoryProposal =
    await conversation.processAgentMessage(
      expenseDetailsUnknownCategoryContext,
      { message: "Sí, créala" },
    );
  assert.equal(expenseDetailsUnknownCategoryProposal.type, "PROPOSAL_CREATED");
  assert.equal(
    createdAgentCategories.length,
    expenseDetailsUnknownCategoryStartCategories + 1,
  );
  assert.equal(
    createdExpenses.length,
    expenseDetailsUnknownCategoryStartExpenses,
  );
  await conversation.processAgentMessage(expenseDetailsUnknownCategoryContext, {
    message: "sí",
  });
  assert.equal(
    createdExpenses.length,
    expenseDetailsUnknownCategoryStartExpenses + 1,
  );
  console.log(
    "PASS incomplete Expense preserves pending category creation through confirmation",
  );

  mockInterpretation = {
    kind: "CREATE_INCOME",
    amount: null,
    incomeDate: null,
    description: null,
    categoryName: null,
  };
  const incomeDetailsUnknownCategoryContext = {
    ...contextA,
    conversationKey: "agent-income-details-unknown-category",
  };
  const incomeDetailsUnknownCategoryStartCategories =
    createdAgentCategories.length;
  const incomeDetailsUnknownCategoryStartIncomes = createdIncomes.length;
  const incomeDetailsUnknownCategory = await conversation.processAgentMessage(
    incomeDetailsUnknownCategoryContext,
    { message: "Recibí algo" },
  );
  assert.deepEqual(incomeDetailsUnknownCategory.missingFields, [
    "amount",
    "description",
  ]);
  const incomeDetailsUnknownCategoryCompleted =
    await conversation.processAgentMessage(
      incomeDetailsUnknownCategoryContext,
      {
        message:
          "monto: 800000; fecha: 2026-09-24; descripción: bono; categoría: Household → Bono nuevo",
      },
      async () => {
        throw new Error("OpenAI must not receive persisted income details");
      },
    );
  assert.equal(
    incomeDetailsUnknownCategoryCompleted.type,
    "CLARIFICATION_REQUIRED",
  );
  assert.match(
    incomeDetailsUnknownCategoryCompleted.message,
    /Household → Bono nuevo/,
  );
  const incomeDetailsUnknownCategoryDraft = categoryDrafts.find(
    (row) =>
      row.conversation_key ===
      incomeDetailsUnknownCategoryContext.conversationKey,
  );
  assert.equal(incomeDetailsUnknownCategoryDraft.status, "AWAITING_CATEGORY");
  assert.equal(
    incomeDetailsUnknownCategoryDraft.payload.pendingCategoryCreation.name,
    "Bono nuevo",
  );
  assert.equal(
    incomeDetailsUnknownCategoryDraft.payload.pendingCategoryCreation.parentMacroId,
    "Household",
  );
  assert.equal(
    createdAgentCategories.length,
    incomeDetailsUnknownCategoryStartCategories,
  );
  assert.equal(
    createdIncomes.length,
    incomeDetailsUnknownCategoryStartIncomes,
  );
  const incomeDetailsUnknownCategoryProposal =
    await conversation.processAgentMessage(
      incomeDetailsUnknownCategoryContext,
      { message: "si, crearla" },
    );
  assert.equal(incomeDetailsUnknownCategoryProposal.type, "PROPOSAL_CREATED");
  assert.equal(
    createdAgentCategories.length,
    incomeDetailsUnknownCategoryStartCategories + 1,
  );
  assert.equal(
    createdIncomes.length,
    incomeDetailsUnknownCategoryStartIncomes,
  );
  await conversation.processAgentMessage(incomeDetailsUnknownCategoryContext, {
    message: "sí",
  });
  assert.equal(
    createdIncomes.length,
    incomeDetailsUnknownCategoryStartIncomes + 1,
  );
  console.log(
    "PASS incomplete Income preserves pending category creation through confirmation",
  );

  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Mascota",
    description: "Servicio",
    totalAmount: "18000",
    expenseDate: "2026-09-24",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: "Inactiva",
  };
  const categoryCreationFailureContext = {
    ...contextA,
    conversationKey: "agent-category-creation-inactive",
  };
  await conversation.processAgentMessage(categoryCreationFailureContext, {
    message: "Gasté 18000 en inactiva, todo para mí",
  });
  await conversation.processAgentMessage(categoryCreationFailureContext, {
    message: "Pets",
  });
  categoryCreationFailureCode = "CATEGORY_INACTIVE";
  const inactiveCreationResult = await conversation.processAgentMessage(
    categoryCreationFailureContext,
    { message: "sí" },
  );
  assert.equal(inactiveCreationResult.type, "CLARIFICATION_REQUIRED");
  assert.match(inactiveCreationResult.message, /inactiva/);
  categoryCreationFailureCode = null;
  const alternateCategory = await conversation.processAgentMessage(
    categoryCreationFailureContext,
    { message: "Pets → Gasolina" },
  );
  assert.match(alternateCategory.message, /Pets → Gasolina/);
  const alternateProposal = await conversation.processAgentMessage(
    categoryCreationFailureContext,
    { message: "sí" },
  );
  assert.equal(alternateProposal.type, "PROPOSAL_CREATED");
  assert.equal(
    alternateProposal.payload.expense.categoryId,
    createdAgentCategories.at(-1).id,
  );
  await conversation.processAgentMessage(categoryCreationFailureContext, {
    message: "no",
  });
  console.log(
    "PASS inactive category conflict allows a different microcategory request",
  );

  const terminalVsDraftContext = {
    ...contextA,
    conversationKey: "agent-terminal-vs-active-draft",
  };
  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "New Draft Market",
    description: null,
    totalAmount: "80000",
    expenseDate: "2026-08-16",
    paidBySelf: true,
    categoryName: "Household",
  };
  const draftBeforeTerminalFallback = await conversation.processAgentMessage(
    terminalVsDraftContext,
    { message: "Registra 80000 en New Draft Market, categoría Household, todo para mí" },
  );
  assert.equal(draftBeforeTerminalFallback.type, "CLARIFICATION_REQUIRED");
  const terminalProposalForDraft = {
    id: "62000000-0000-4000-8000-000000000901",
    household_id: terminalVsDraftContext.householdId,
    conversation_key: terminalVsDraftContext.conversationKey,
    operation_type: "CREATE_EXPENSE",
    status: "REJECTED",
    payload: {
      actorMemberId: terminalVsDraftContext.actorMemberId,
      source: terminalVsDraftContext.source,
      expense: {
        paidByMemberId: terminalVsDraftContext.actorMemberId,
        totalAmount: 70000,
        expenseDate: "2026-08-15",
        description: "Old terminal proposal",
        items: [],
        splits: [
          {
            householdMemberId: terminalVsDraftContext.actorMemberId,
            percentage: 100,
          },
        ],
      },
    },
    created_at: "2026-08-15T12:00:00.000Z",
    updated_at: "2026-08-15T12:00:00.000Z",
    resolved_at: "2026-08-15T12:01:00.000Z",
    expense_id: null,
    income_id: null,
  };
  proposals.push(terminalProposalForDraft);
  const activeDraftBeforeTerminalFallback = categoryDrafts.find(
    (row) => row.conversation_key === terminalVsDraftContext.conversationKey,
  );
  assert.ok(activeDraftBeforeTerminalFallback);
  const draftConfirmation = await conversation.processAgentMessage(
    terminalVsDraftContext,
    { message: "si" },
  );
  assert.equal(draftConfirmation.type, "CLARIFICATION_REQUIRED");
  assert.match(draftConfirmation.message, /categoría/i);
  assert.equal(
    categoryDrafts.some(
      (row) => row.id === activeDraftBeforeTerminalFallback.id,
    ),
    true,
  );
  assert.equal(terminalProposalForDraft.status, "REJECTED");
  console.log(
    "PASS active AgentDraft takes precedence over an old terminal proposal",
  );

  const draftCompensationContext = {
    ...contextA,
    conversationKey: "agent-draft-proposal-compensation",
  };
  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Compensation Market",
    description: null,
    totalAmount: "81000",
    expenseDate: "2026-08-16",
    paidBySelf: true,
    categoryName: "Household",
  };
  const compensationDraftStart = await conversation.processAgentMessage(
    draftCompensationContext,
    { message: "Registra 81000 en Compensation Market, categoría Household, todo para mí" },
  );
  assert.equal(compensationDraftStart.type, "CLARIFICATION_REQUIRED");
  const compensationMacro = await conversation.processAgentMessage(
    draftCompensationContext,
    { message: "Household" },
  );
  assert.equal(compensationMacro.type, "CLARIFICATION_REQUIRED");
  const compensationExpensesBefore = createdExpenses.length;
  categoryDraftDeletionFailure = true;
  try {
    await expectAgentError(
      conversation.processAgentMessage(draftCompensationContext, {
        message: "Food",
      }),
      "PERSISTENCE_ERROR",
    );
  } finally {
    categoryDraftDeletionFailure = false;
  }
  assert.equal(
    proposals.some(
      (row) =>
        row.conversation_key === draftCompensationContext.conversationKey &&
        row.status === "AWAITING_CONFIRMATION",
    ),
    false,
  );
  assert.equal(
    categoryDrafts.some(
      (row) => row.conversation_key === draftCompensationContext.conversationKey,
    ),
    true,
  );
  assert.equal(createdExpenses.length, compensationExpensesBefore);
  const compensationRetry = await conversation.processAgentMessage(
    draftCompensationContext,
    { message: "Food" },
  );
  assert.equal(compensationRetry.type, "PROPOSAL_CREATED");
  assert.equal(
    categoryDrafts.some(
      (row) => row.conversation_key === draftCompensationContext.conversationKey,
    ),
    false,
  );
  console.log(
    "PASS failed draft cleanup compensates the newly created proposal",
  );

  const creationFailureContext = {
    ...contextA,
    conversationKey: "agent-draft-proposal-creation-failure",
  };
  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Creation Failure Market",
    description: null,
    totalAmount: "82000",
    expenseDate: "2026-08-16",
    paidBySelf: true,
    categoryName: "Household",
  };
  const creationFailureStart = await conversation.processAgentMessage(
    creationFailureContext,
    { message: "Registra 82000 en Creation Failure Market, categoría Household, todo para mí" },
  );
  assert.equal(creationFailureStart.type, "CLARIFICATION_REQUIRED");
  await conversation.processAgentMessage(creationFailureContext, {
    message: "Household",
  });
  const creationFailureExpensesBefore = createdExpenses.length;
  pendingProposalCreationFailure = true;
  try {
    await expectAgentError(
      conversation.processAgentMessage(creationFailureContext, {
        message: "Food",
      }),
      "PERSISTENCE_ERROR",
    );
  } finally {
    pendingProposalCreationFailure = false;
  }
  assert.equal(
    proposals.some(
      (row) => row.conversation_key === creationFailureContext.conversationKey,
    ),
    false,
  );
  assert.equal(
    categoryDrafts.some(
      (row) => row.conversation_key === creationFailureContext.conversationKey,
    ),
    true,
  );
  assert.equal(createdExpenses.length, creationFailureExpensesBefore);
  const creationFailureRetry = await conversation.processAgentMessage(
    creationFailureContext,
    { message: "Food" },
  );
  assert.equal(creationFailureRetry.type, "PROPOSAL_CREATED");
  assert.equal(
    proposals.filter(
      (row) => row.conversation_key === creationFailureContext.conversationKey,
    ).length,
    1,
  );
  console.log("PASS proposal creation failure preserves a coherent draft");

  const doubleFailureContext = {
    ...contextA,
    conversationKey: "agent-draft-double-compensation-failure",
  };
  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Double Failure Market",
    description: null,
    totalAmount: "83000",
    expenseDate: "2026-08-16",
    paidBySelf: true,
    categoryName: "Household",
  };
  const doubleFailureStart = await conversation.processAgentMessage(
    doubleFailureContext,
    { message: "Registra 83000 en Double Failure Market, categoría Household, todo para mí" },
  );
  assert.equal(doubleFailureStart.type, "CLARIFICATION_REQUIRED");
  await conversation.processAgentMessage(doubleFailureContext, {
    message: "Household",
  });
  const doubleFailureExpensesBefore = createdExpenses.length;
  const webProposalCompensationOpsStart = operations.length;
  categoryDraftDeletionFailure = true;
  pendingProposalDeletionFailure = true;
  try {
    await expectAgentError(
      conversation.processAgentMessage(doubleFailureContext, {
        message: "Food",
      }),
      "PERSISTENCE_ERROR",
    );
  } finally {
    categoryDraftDeletionFailure = false;
    pendingProposalDeletionFailure = false;
    categoryDraftRestorationFailure = false;
    draftRestoreFailureArmed = false;
  }
  const webProposalCompensationOps = operations.slice(webProposalCompensationOpsStart);
  assert.ok(webProposalCompensationOps.some(
    ({ type, name }) => type === "auth_rpc" && name === "fn_compensate_web_pending_proposal",
  ));
  assert.equal(webProposalCompensationOps.some(
    ({ type, table }) => type === "from" && table === "tb_pending_proposals",
  ), false, "Web proposal compensation must not use the admin table client");
  const doubleFailureProposal = proposals.find(
    (row) =>
      row.conversation_key === doubleFailureContext.conversationKey &&
      row.status === "AWAITING_CONFIRMATION",
  );
  assert.ok(doubleFailureProposal);
  assert.equal(
    categoryDrafts.some(
      (row) => row.conversation_key === doubleFailureContext.conversationKey,
    ),
    true,
  );
  assert.equal(createdExpenses.length, doubleFailureExpensesBefore);
  const doubleFailureRecovery = await conversation.processAgentMessage(
    doubleFailureContext,
    { message: "si" },
  );
  assert.equal(doubleFailureRecovery.type, "CONFIRMED");
  assert.equal(createdExpenses.length, doubleFailureExpensesBefore + 1);
  assert.equal(
    categoryDrafts.some(
      (row) => row.conversation_key === doubleFailureContext.conversationKey,
    ),
    false,
  );
  assert.equal(
    proposals.filter(
      (row) => row.conversation_key === doubleFailureContext.conversationKey,
    ).length,
    1,
  );
  console.log(
    "PASS double compensation failure blocks independent processing and recovers on retry",
  );

  const restorationFailureContext = {
    ...contextA,
    conversationKey: "agent-draft-restoration-failure",
  };
  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Restoration Failure Market",
    description: null,
    totalAmount: "84000",
    expenseDate: "2026-08-16",
    paidBySelf: true,
    categoryName: "Household",
  };
  const restorationFailureStart = await conversation.processAgentMessage(
    restorationFailureContext,
    { message: "Registra 84000 en Restoration Failure Market, categoría Household, todo para mí" },
  );
  assert.equal(restorationFailureStart.type, "CLARIFICATION_REQUIRED");
  await conversation.processAgentMessage(restorationFailureContext, {
    message: "Household",
  });
  const restorationFailureExpensesBefore = createdExpenses.length;
  categoryDraftDeletionFailure = true;
  categoryDraftRestorationFailure = true;
  try {
    await expectAgentError(
      conversation.processAgentMessage(restorationFailureContext, {
        message: "Food",
      }),
      "PERSISTENCE_ERROR",
    );
  } finally {
    categoryDraftDeletionFailure = false;
    categoryDraftRestorationFailure = false;
    draftRestoreFailureArmed = false;
  }
  assert.equal(
    proposals.some(
      (row) => row.conversation_key === restorationFailureContext.conversationKey,
    ),
    false,
  );
  assert.equal(
    categoryDrafts.some(
      (row) => row.conversation_key === restorationFailureContext.conversationKey,
    ),
    true,
  );
  assert.equal(createdExpenses.length, restorationFailureExpensesBefore);
  const restorationFailureRetryMacro = await conversation.processAgentMessage(
    restorationFailureContext,
    { message: "Household" },
  );
  assert.equal(restorationFailureRetryMacro.type, "CLARIFICATION_REQUIRED");
  const restorationFailureRetry = await conversation.processAgentMessage(
    restorationFailureContext,
    { message: "Food" },
  );
  assert.equal(restorationFailureRetry.type, "PROPOSAL_CREATED");
  assert.equal(
    proposals.filter(
      (row) => row.conversation_key === restorationFailureContext.conversationKey,
    ).length,
    1,
  );
  console.log("PASS draft restoration failure remains recoverable");

  const terminalCleanupFailureContext = {
    ...contextA,
    conversationKey: "agent-terminal-cleanup-failure",
  };
  const terminalCleanupFailureFixture = seedLifecycleState(
    terminalCleanupFailureContext,
    6,
  );
  const terminalCleanupFailureTimestamp = new Date().toISOString();
  terminalCleanupFailureFixture.draft.created_at =
    terminalCleanupFailureTimestamp;
  terminalCleanupFailureFixture.draft.updated_at =
    terminalCleanupFailureTimestamp;
  const terminalCleanupFailureExpensesBefore = createdExpenses.length;
  categoryDraftDeletionFailure = true;
  try {
    await expectAgentError(
      conversation.processAgentMessage(terminalCleanupFailureContext, {
        message: "si",
      }),
      "PERSISTENCE_ERROR",
    );
  } finally {
    categoryDraftDeletionFailure = false;
    draftRestoreFailureArmed = false;
  }
  terminalCleanupFailureFixture.proposal.resolved_at = new Date(
    Date.now() + 1000,
  ).toISOString();
  assert.equal(
    terminalCleanupFailureFixture.proposal.status,
    "COMPLETED",
  );
  assert.equal(
    createdExpenses.length,
    terminalCleanupFailureExpensesBefore + 1,
  );
  assert.equal(
    categoryDrafts.some(
      (row) => row.id === terminalCleanupFailureFixture.draft.id,
    ),
    true,
  );
  const terminalCleanupFailureRetry = await conversation.processAgentMessage(
    terminalCleanupFailureContext,
    { message: "si" },
  );
  assert.equal(terminalCleanupFailureRetry.type, "CONFIRMED");
  assert.equal(
    createdExpenses.length,
    terminalCleanupFailureExpensesBefore + 1,
  );
  assert.equal(
    categoryDrafts.some(
      (row) => row.id === terminalCleanupFailureFixture.draft.id,
    ),
    false,
  );
  console.log(
    "PASS terminal confirmation remains idempotent after draft cleanup failure",
  );

  const terminalCleanupContext = {
    ...contextA,
    conversationKey: "agent-terminal-cleanup-recovery",
  };
  const terminalCleanupDraft = {
    id: "62000000-0000-4000-8000-000000000906",
    household_id: terminalCleanupContext.householdId,
    actor_member_id: terminalCleanupContext.actorMemberId,
    conversation_key: terminalCleanupContext.conversationKey,
    operation_type: "CREATE_EXPENSE",
    status: "AWAITING_DETAILS",
    payload: {
      amount: "85000",
      date: "2026-08-16",
      merchant: "Terminal Cleanup Market",
      description: null,
      paidBySelf: true,
      paidByMemberName: null,
      categoryName: null,
    },
    created_at: "2026-08-16T12:00:00.000Z",
    updated_at: "2026-08-16T12:01:00.000Z",
  };
  const terminalCleanupProposal = {
    id: "62000000-0000-4000-8000-000000000907",
    household_id: terminalCleanupContext.householdId,
    conversation_key: terminalCleanupContext.conversationKey,
    actor_member_id: terminalCleanupContext.actorMemberId,
    source: terminalCleanupContext.source,
    operation_type: "CREATE_EXPENSE",
    status: "COMPLETED",
    payload: {
      actorMemberId: terminalCleanupContext.actorMemberId,
      source: terminalCleanupContext.source,
      draftId: terminalCleanupDraft.id,
      expense: {
        paidByMemberId: terminalCleanupContext.actorMemberId,
        totalAmount: 85000,
        expenseDate: "2026-08-16",
        description: "Terminal cleanup proposal",
        items: [],
        splits: [
          {
            householdMemberId: terminalCleanupContext.actorMemberId,
            percentage: 100,
          },
        ],
      },
    },
    created_at: "2026-08-16T12:02:00.000Z",
    updated_at: "2026-08-16T12:02:00.000Z",
    resolved_at: "2026-08-16T12:03:00.000Z",
    expense_id: "expense-terminal-cleanup",
    income_id: null,
  };
  categoryDrafts.push(terminalCleanupDraft);
  proposals.push(terminalCleanupProposal);
  const terminalCleanupExpensesBefore = createdExpenses.length;
  const terminalCleanupRetry = await conversation.processAgentMessage(
    terminalCleanupContext,
    { message: "si" },
  );
  assert.equal(terminalCleanupRetry.type, "CONFIRMED");
  assert.equal(terminalCleanupRetry.expenseId, "expense-terminal-cleanup");
  assert.equal(createdExpenses.length, terminalCleanupExpensesBefore);
  assert.equal(
    categoryDrafts.some((row) => row.id === terminalCleanupDraft.id),
    false,
  );
  console.log("PASS terminal proposal supersedes stale draft on recovery");

  duplicateCategoryNames = true;
  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Ambiguous category market",
    description: null,
    totalAmount: "10100",
    expenseDate: "2026-08-12",
    paidBySelf: true,
    categoryName: "Food",
  };
  const ambiguousCategoryContext = {
    ...contextA,
    conversationKey: "agent-ambiguous-hierarchical-category",
  };
  const beforeAmbiguousCategoryProposals = proposals.length;
  const beforeAmbiguousCategoryExpenses = createdExpenses.length;
  const ambiguousCategory = await conversation.processAgentMessage(
    ambiguousCategoryContext,
    { message: "Registra un gasto de 10100 en Ambiguous category market, todo para mí" },
  );
  assert.equal(ambiguousCategory.type, "CLARIFICATION_REQUIRED");
  assert.match(ambiguousCategory.message, /Household → Food/);
  assert.match(ambiguousCategory.message, /Leisure → Food/);
  assert.equal(proposals.length, beforeAmbiguousCategoryProposals);
  assert.equal(createdExpenses.length, beforeAmbiguousCategoryExpenses);
  const ambiguousCategoryResolved = await conversation.processAgentMessage(ambiguousCategoryContext, { message: "Household → Food" });
  duplicateCategoryNames = false;
  assert.equal(ambiguousCategoryResolved.type, "PROPOSAL_CREATED");
  await conversation.processAgentMessage(ambiguousCategoryContext, {
    message: "no",
  });
  console.log("PASS ambiguous category names require hierarchical disambiguation");

  const canonicalCategories = [
    ["Vivienda", "category-vivienda"],
    ["Transporte", "category-transporte"],
    ["Mascotas", "category-mascotas"],
    ["Ocio", "category-ocio"],
  ];
  for (const [categoryName, categoryId] of canonicalCategories) {
    mockInterpretation = {
      kind: "CREATE_EXPENSE",
      merchant: "Prueba de catálogo",
      description: null,
      totalAmount: "100",
      expenseDate: "2026-08-12",
      paidBySelf: true,
      categoryName,
    };
    const canonicalCategoryContext = {
      ...contextA,
      conversationKey: `agent-canonical-category-${categoryName}`,
    };
    const canonicalProposal = await conversation.processAgentMessage(
      canonicalCategoryContext,
      { message: `Registra un gasto de 100 en ${categoryName}, todo para mí` },
    );
    assert.equal(canonicalProposal.type, "PROPOSAL_CREATED");
    const canonicalStored = proposals.find(
      (row) => row.id === canonicalProposal.proposalId,
    );
    assert.equal(canonicalStored.payload.expense.categoryId, categoryId);
    const canonicalRejected = await conversation.processAgentMessage(
      canonicalCategoryContext,
      { message: "no" },
    );
    assert.equal(canonicalRejected.type, "REJECTED");
  }
  console.log(
    "PASS canonical essential expense categories resolve without semantic mapping",
  );

  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Compra sin categoría",
    description: "Compra general",
    totalAmount: "25000",
    expenseDate: "2026-08-12",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: null,
  };
  const expenseWithoutCategoryContext = {
    ...contextA,
    conversationKey: "agent-expense-without-category",
  };
  const categoryReadsBeforeUncategorizedExpense = operations.filter(
    ({ type }) => type === "category-hierarchical-read",
  ).length;
  const expenseWithoutCategoryWrites = createdExpenses.length;
  const expenseWithoutCategory = await conversation.processAgentMessage(
    expenseWithoutCategoryContext,
    { message: "Gasté 25000 en una compra general, todo para mí" },
  );
  assert.equal(expenseWithoutCategory.type, "CLARIFICATION_REQUIRED");
  assert.equal(expenseWithoutCategory.missingFields.includes("categoryId"), true);
  assert.equal(proposals.some((row) => row.conversation_key === expenseWithoutCategoryContext.conversationKey), false);
  assert.ok(operations.filter(({ type }) => type === "category-hierarchical-read").length > categoryReadsBeforeUncategorizedExpense);
  assert.equal(createdExpenses.length, expenseWithoutCategoryWrites);
  const inventedCategoryReply = await conversation.processAgentMessage(
    expenseWithoutCategoryContext,
    { message: "62000000-0000-4000-8000-000000000099" },
  );
  assert.equal(inventedCategoryReply.type, "CLARIFICATION_REQUIRED");
  assert.equal(proposals.some((row) => row.conversation_key === expenseWithoutCategoryContext.conversationKey), false);
  const expenseMacroChoice = await conversation.processAgentMessage(
    expenseWithoutCategoryContext,
    { message: "Household" },
  );
  assert.equal(expenseMacroChoice.type, "CLARIFICATION_REQUIRED");
  const categorizedExpense = await conversation.processAgentMessage(
    expenseWithoutCategoryContext,
    { message: "Food" },
  );
  assert.equal(categorizedExpense.type, "PROPOSAL_CREATED");
  assert.equal(categorizedExpense.payload.expense.categoryId, "category-1");
  const expenseWithoutCategoryStored = proposals.find(
    (row) => row.id === categorizedExpense.proposalId,
  );
  assert.equal(expenseWithoutCategoryStored.payload.expense.categoryId, "category-1");
  const expenseWithoutCategoryConfirmation =
    await conversation.processAgentMessage(expenseWithoutCategoryContext, {
      message: "sí",
    });
  assert.equal(expenseWithoutCategoryConfirmation.type, "CONFIRMED");
  assert.equal(createdExpenses.length, expenseWithoutCategoryWrites + 1);
  assert.equal(createdExpenses.at(-1).input.categoryId, "category-1");
  console.log(
    "PASS expense without a category requires manual selection before confirmation",
  );

  const flexibleExpenseContext = {
    ...contextA,
    conversationKey: "agent-flexible-expense-amount",
  };
  includeMarketCategory = true;
  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Mercado",
    description: "Mercado",
    totalAmount: "85 mil",
    expenseDate: "2026-08-12",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: null,
  };
  const writesBeforeFlexibleExpense = createdExpenses.length;
  const suggestedFlexibleExpense = await conversation.processAgentMessage(
    flexibleExpenseContext,
    { message: "Gasté 85 mil en mercado, todo para mí" },
  );
  assert.equal(suggestedFlexibleExpense.type, "CLARIFICATION_REQUIRED");
  assert.match(suggestedFlexibleExpense.message, /Alimentación → Supermercado/);
  assert.equal(proposals.some((row) => row.conversation_key === flexibleExpenseContext.conversationKey), false);
  const flexibleExpense = await conversation.processAgentMessage(flexibleExpenseContext, { message: "sí" });
  assert.equal(flexibleExpense.type, "PROPOSAL_CREATED");
  assert.equal(flexibleExpense.payload.expense.totalAmount, 85000);
  assert.equal(flexibleExpense.payload.expense.categoryId, "category-market");
  assert.equal(createdExpenses.length, writesBeforeFlexibleExpense);
  mockInterpretation = { kind: "CORRECTION", field: "amount", value: "42.500,50" };
  const correctedFlexibleExpense = await conversation.processAgentMessage(
    flexibleExpenseContext,
    { message: "Fueron 42.500,50" },
  );
  assert.equal(correctedFlexibleExpense.type, "PROPOSAL_UPDATED");
  assert.equal(correctedFlexibleExpense.proposalId, flexibleExpense.proposalId);
  assert.equal(correctedFlexibleExpense.payload.expense.totalAmount, 42500.5);
  assert.equal(createdExpenses.length, writesBeforeFlexibleExpense);
  const confirmedFlexibleExpense = await conversation.processAgentMessage(
    flexibleExpenseContext,
    { message: "sí" },
  );
  assert.equal(confirmedFlexibleExpense.type, "CONFIRMED");
  assert.equal(createdExpenses.length, writesBeforeFlexibleExpense + 1);
  assert.equal(createdExpenses.at(-1).input.totalAmount, 42500.5);
  await conversation.processAgentMessage(flexibleExpenseContext, { message: "sí" });
  assert.equal(createdExpenses.length, writesBeforeFlexibleExpense + 1);
  includeMarketCategory = false;

  includeMarketCategory = true;
  const declinedCandidateContext = {
    ...contextA,
    conversationKey: "agent-declined-category-candidate",
  };
  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Mercado",
    description: "Mercado",
    totalAmount: "85 mil",
    expenseDate: "2026-08-12",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: null,
  };
  const proposedCandidate = await conversation.processAgentMessage(
    declinedCandidateContext,
    { message: "Gasté 85 mil en mercado, todo para mí" },
  );
  assert.equal(proposedCandidate.type, "CLARIFICATION_REQUIRED");
  const ambiguousCandidateReply = await conversation.processAgentMessage(
    declinedCandidateContext,
    { message: "no, la otra" },
  );
  assert.equal(ambiguousCandidateReply.type, "CLARIFICATION_REQUIRED");
  assert.equal(proposals.some((row) => row.conversation_key === declinedCandidateContext.conversationKey), false);
  const declinedCandidate = await conversation.processAgentMessage(
    declinedCandidateContext,
    { message: "no" },
  );
  assert.equal(declinedCandidate.type, "CLARIFICATION_REQUIRED");
  assert.match(declinedCandidate.message, /Supermercado/);
  assert.equal(proposals.some((row) => row.conversation_key === declinedCandidateContext.conversationKey), false);
  const changedMacro = await conversation.processAgentMessage(
    declinedCandidateContext,
    { message: "ninguna" },
  );
  assert.equal(changedMacro.type, "CLARIFICATION_REQUIRED");
  await conversation.processAgentMessage(declinedCandidateContext, { message: "Household" });
  const manualChoice = await conversation.processAgentMessage(declinedCandidateContext, { message: "Food" });
  assert.equal(manualChoice.type, "PROPOSAL_CREATED");
  assert.equal(manualChoice.payload.expense.totalAmount, 85000);
  assert.equal(manualChoice.payload.expense.categoryId, "category-1");
  await conversation.processAgentMessage(declinedCandidateContext, { message: "no" });
  const staleCandidateContext = {
    ...contextA,
    conversationKey: "agent-stale-category-candidate",
  };
  const staleCandidateInitial = await conversation.processAgentMessage(
    staleCandidateContext,
    { message: "Gasté 85 mil en mercado, todo para mí" },
  );
  assert.equal(staleCandidateInitial.type, "CLARIFICATION_REQUIRED");
  unavailableCategoryIds.add("category-market");
  const staleCandidateAcceptance = await conversation.processAgentMessage(
    staleCandidateContext,
    { message: "sí" },
  );
  assert.equal(staleCandidateAcceptance.type, "CLARIFICATION_REQUIRED");
  assert.equal(proposals.some((row) => row.conversation_key === staleCandidateContext.conversationKey), false);
  unavailableCategoryIds.delete("category-market");
  await conversation.processAgentMessage(staleCandidateContext, { message: "Household" });
  const staleCandidateAlternative = await conversation.processAgentMessage(staleCandidateContext, { message: "Food" });
  assert.equal(staleCandidateAlternative.type, "PROPOSAL_CREATED");
  assert.equal(staleCandidateAlternative.payload.expense.categoryId, "category-1");
  await conversation.processAgentMessage(staleCandidateContext, { message: "no" });
  const cancelledCandidateContext = {
    ...contextA,
    conversationKey: "agent-cancelled-category-candidate",
  };
  await conversation.processAgentMessage(cancelledCandidateContext, { message: "Gasté 85 mil en mercado, todo para mí" });
  const cancelledCandidate = await conversation.processAgentMessage(cancelledCandidateContext, { message: "cancelar" });
  assert.equal(cancelledCandidate.type, "REJECTED");
  assert.equal(proposals.some((row) => row.conversation_key === cancelledCandidateContext.conversationKey), false);
  includeMarketCategory = false;
  console.log("PASS candidate rejection and stale catalog retain amount for manual selection");

  const flexibleIncomeContext = withWhatsAppExecution({
    ...contextA,
    source: "WHATSAPP",
    conversationKey: "agent-flexible-income-amount-whatsapp",
  });
  mockInterpretation = {
    kind: "CREATE_INCOME",
    amount: "un millón y medio",
    incomeDate: "2026-08-12",
    incomeDescription: "Salario",
    description: "Salario",
    categoryName: null,
  };
  const writesBeforeFlexibleIncome = createdIncomes.length;
  const salaryMacroChoice = await conversation.processAgentMessage(
    flexibleIncomeContext,
    { message: "Recibí un millón y medio de salario" },
  );
  assert.equal(salaryMacroChoice.type, "CLARIFICATION_REQUIRED");
  assert.match(salaryMacroChoice.message, /Sueldo mensual/);
  const flexibleIncome = await conversation.processAgentMessage(flexibleIncomeContext, { message: "Sueldo mensual" });
  assert.equal(flexibleIncome.type, "PROPOSAL_CREATED");
  assert.equal(flexibleIncome.payload.income.amount, 1500000);
  assert.equal(flexibleIncome.payload.income.categoryId, "category-income-salary");
  assert.equal(createdIncomes.length, writesBeforeFlexibleIncome);
  const rejectedFlexibleIncome = await conversation.processAgentMessage(
    flexibleIncomeContext,
    { message: "no" },
  );
  assert.equal(rejectedFlexibleIncome.type, "REJECTED");
  assert.equal(createdIncomes.length, writesBeforeFlexibleIncome);

  const repeatedSalaryContext = {
    ...contextA,
    conversationKey: "agent-income-repeated-natural-category",
  };
  mockInterpretation = {
    kind: "CREATE_INCOME",
    amount: "un millón y medio",
    incomeDate: null,
    incomeDescription: "Ingreso",
    description: "Ingreso",
    categoryName: null,
  };
  const uncategorizedIncome = await conversation.processAgentMessage(
    repeatedSalaryContext,
    { message: "Recibí un millón y medio" },
  );
  assert.equal(uncategorizedIncome.type, "CLARIFICATION_REQUIRED");
  assert.match(uncategorizedIncome.message, /Selecciona una categoría principal/);
  const narrowedSalary = await conversation.processAgentMessage(
    repeatedSalaryContext,
    { message: "Recibí un millón y medio de salario" },
  );
  assert.equal(narrowedSalary.type, "CLARIFICATION_REQUIRED");
  assert.match(narrowedSalary.message, /Sueldo mensual/);
  assert.doesNotMatch(narrowedSalary.message, /Ingresos por Capital/);
  await conversation.processAgentMessage(repeatedSalaryContext, {
    message: "cancelar",
  });
  assert.equal(
    proposals.some(
      (row) => row.conversation_key === repeatedSalaryContext.conversationKey,
    ),
    false,
  );
  console.log("PASS natural macro mention narrows an existing category draft");
  console.log("PASS flexible expense and income amounts preserve confirmation and rejection");

  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Mercado",
    description: "Mercado",
    totalAmount: "1,000",
    expenseDate: "2026-08-12",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: null,
  };
  const ambiguousAmountContext = {
    ...contextA,
    conversationKey: "agent-ambiguous-expense-amount",
  };
  const proposalsBeforeAmbiguousAmount = proposals.length;
  const writesBeforeAmbiguousAmount = createdExpenses.length;
  const ambiguousAmount = await conversation.processAgentMessage(
    ambiguousAmountContext,
    { message: "Gasté 1,000 en mercado, todo para mí" },
  );
  assert.equal(ambiguousAmount.type, "CLARIFICATION_REQUIRED");
  assert.equal(proposals.length, proposalsBeforeAmbiguousAmount);
  assert.equal(createdExpenses.length, writesBeforeAmbiguousAmount);
  const cancelledAmbiguousAmount = await conversation.processAgentMessage(
    ambiguousAmountContext,
    { message: "cancelar" },
  );
  assert.equal(cancelledAmbiguousAmount.type, "REJECTED");
  assert.equal(cancelledAmbiguousAmount.status, "REJECTED");
  assert.equal(cancelledAmbiguousAmount.message, "Operación cancelada.");
  assert.equal(
    categoryDrafts.some(
      (row) => row.conversation_key === ambiguousAmountContext.conversationKey,
    ),
    false,
  );
  assert.equal(proposals.length, proposalsBeforeAmbiguousAmount);
  assert.equal(createdExpenses.length, writesBeforeAmbiguousAmount);
  console.log(
    "PASS ambiguous amount draft cancels without creating a proposal",
  );

  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Mercado",
    description: "Mercado",
    totalAmount: null,
    expenseDate: "2026-08-12",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: null,
  };
  const flexibleDraftContext = {
    ...contextA,
    conversationKey: "agent-flexible-amount-draft",
  };
  const missingDraftAmount = await conversation.processAgentMessage(
    flexibleDraftContext,
    { message: "Gasté en mercado, todo para mí" },
  );
  assert.equal(missingDraftAmount.type, "CLARIFICATION_REQUIRED");
  const completedFlexibleDraft = await conversation.processAgentMessage(
    flexibleDraftContext,
    { message: "Monto: 85 mil" },
  );
  assert.equal(completedFlexibleDraft.type, "CLARIFICATION_REQUIRED");
  await conversation.processAgentMessage(flexibleDraftContext, { message: "Household" });
  const categorizedFlexibleDraft = await conversation.processAgentMessage(flexibleDraftContext, { message: "Food" });
  assert.equal(categorizedFlexibleDraft.type, "PROPOSAL_CREATED");
  assert.equal(categorizedFlexibleDraft.payload.expense.totalAmount, 85000);
  assert.equal(categorizedFlexibleDraft.payload.expense.categoryId, "category-1");
  await conversation.processAgentMessage(flexibleDraftContext, { message: "no" });
  console.log("PASS draft amount clarification preserves the Spanish scale");

  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Carulla",
    description: null,
    totalAmount: "100",
    expenseDate: "2026-08-12",
    paidBySelf: true,
    categoryName: "Household",
  };
  const invalidCategoryContext = {
    ...contextA,
    conversationKey: "agent-invalid-category",
  };
  await conversation.processAgentMessage(invalidCategoryContext, {
    message: "Registra un gasto de 100 en Carulla, categoría Household, todo para mí",
  });
  const invalidCategory = await conversation.processAgentMessage(
    invalidCategoryContext,
    { message: "Transport" },
  );
  assert.equal(invalidCategory.type, "CLARIFICATION_REQUIRED");
  assert.equal(proposals.filter((row) => row.household_id === householdA).length > 0, true);
  const invalidCategoryProposal = await conversation.processAgentMessage(
    invalidCategoryContext,
    { message: "Household" },
  );
  assert.equal(invalidCategoryProposal.type, "CLARIFICATION_REQUIRED");
  const validCategoryProposal = await conversation.processAgentMessage(
    invalidCategoryContext,
    { message: "Food" },
  );
  assert.equal(validCategoryProposal.type, "PROPOSAL_CREATED");
  await conversation.processAgentMessage(invalidCategoryContext, {
    message: "no",
  });
  const cancelledDraftResult = await conversation.processAgentMessage(
    { ...contextA, conversationKey: "agent-draft-cancel" },
    { message: "Registra un gasto de 50 en Carulla, todo para mí" },
  );
  assert.equal(cancelledDraftResult.type, "CLARIFICATION_REQUIRED");
  const cancelledDraft = await conversation.processAgentMessage(
    { ...contextA, conversationKey: "agent-draft-cancel" },
    { message: "cancelar" },
  );
  assert.equal(cancelledDraft.type, "REJECTED");
  assert.equal(cancelledDraft.message, "Operación cancelada.");
  console.log("PASS invalid category keeps the draft and reoffers real options");

  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Correction-like Category Market",
    description: null,
    totalAmount: "101",
    expenseDate: "2026-08-16",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: "Household",
  };
  const correctionLikeCategoryContext = {
    ...contextA,
    conversationKey: "agent-correction-like-category-draft",
  };
  await conversation.processAgentMessage(correctionLikeCategoryContext, {
    message: "Registra un gasto de 101 en Correction-like Category Market, categoría Household, todo para mí",
  });
  const correctionLikeCategory = await conversation.processAgentMessage(
    correctionLikeCategoryContext,
    { message: "Fueron 70000" },
    async () => {
      throw new Error("OpenAI must not receive category draft selections");
    },
  );
  assert.equal(correctionLikeCategory.type, "CLARIFICATION_REQUIRED");
  assert.match(correctionLikeCategory.message, /categoría/);
  assert.equal(
    categoryDrafts.find(
      (row) => row.conversation_key === correctionLikeCategoryContext.conversationKey,
    ).status,
    "AWAITING_CATEGORY",
  );
  await conversation.processAgentMessage(correctionLikeCategoryContext, {
    message: "cancelar",
  });
  console.log("PASS correction-like input continues AWAITING_CATEGORY draft");

  const isolatedCategoryContext = {
    ...contextA,
    conversationKey: "agent-category-isolation",
  };
  await conversation.processAgentMessage(isolatedCategoryContext, {
    message: "Registra un gasto de 200 en Carulla, categoría Household, todo para mí",
  });
  const otherHouseholdCategory = await conversation.processAgentMessage(
    { ...isolatedCategoryContext, householdId: householdB, actorMemberId: memberB },
    { message: "Household" },
  );
  assert.equal(otherHouseholdCategory.type, "CLARIFICATION_REQUIRED");
  assert.equal(categoryDrafts.some((row) => row.household_id === householdA), true);
  const isolatedCompleted = await selectCategory(
    isolatedCategoryContext,
    "Household",
    "Food",
  );
  assert.equal(isolatedCompleted.type, "PROPOSAL_CREATED");
  await conversation.processAgentMessage(isolatedCategoryContext, {
    message: "no",
  });
  console.log("PASS category drafts are isolated by household and actor");

  const beforeAmbiguousMovementExpenses = createdExpenses.length;
  const beforeAmbiguousMovementIncomes = createdIncomes.length;
  mockInterpretation = {
    kind: "AMBIGUOUS_MOVEMENT",
    amount: "50000",
    date: null,
    merchant: "Éxito",
    description: "mercado de la semana",
    paidBySelf: null,
    paidByMemberName: null,
    categoryName: null,
  };
  const ambiguousMovementContext = {
    ...contextA,
    conversationKey: "agent-ambiguous-movement",
  };
  const ambiguousMovement = await conversation.processAgentMessage(
    ambiguousMovementContext,
    {
      message: "Registra 50000 en Éxito. Descripción: mercado de la semana.",
    },
  );
  assert.equal(ambiguousMovement.type, "CLARIFICATION_REQUIRED");
  assert.deepEqual(ambiguousMovement.missingFields, ["operation"]);
  assert.equal(
    ambiguousMovement.message,
    "¿Quieres registrar un gasto o un ingreso?",
  );
  const operationDraft = categoryDrafts.find(
    (row) => row.conversation_key === ambiguousMovementContext.conversationKey,
  );
  assert.ok(operationDraft);
  assert.equal(operationDraft.status, "AWAITING_OPERATION");
  assert.equal(operationDraft.operation_type, null);
  assert.deepEqual(Object.keys(operationDraft.payload).sort(), [
    "amount",
    "categoryName",
    "date",
    "dateProvided",
    "description",
    "merchant",
    "paidByMemberName",
    "paidBySelf",
  ]);
  assert.equal(operationDraft.payload.amount, "50000");
  assert.equal(operationDraft.payload.dateProvided, false);
  assert.equal(operationDraft.payload.merchant, "Éxito");
  assert.ok(!JSON.stringify(operationDraft.payload).includes("Registra"));
  assert.equal(createdExpenses.length, beforeAmbiguousMovementExpenses);
  assert.equal(createdIncomes.length, beforeAmbiguousMovementIncomes);
  console.log(
    "PASS ambiguous registration persists operation choice without financial persistence",
  );

  const categoryReadsBeforeOperationChoice = operations.filter(
    ({ type }) => type === "category-hierarchical-read",
  ).length;
  const expenseOperationChoice = await conversation.processAgentMessage(
    ambiguousMovementContext,
    { message: "gasto" },
    async () => {
      throw new Error("OpenAI must not receive operation choices");
    },
  );
  assert.equal(expenseOperationChoice.type, "CLARIFICATION_REQUIRED");
  assert.deepEqual(expenseOperationChoice.missingFields, ["splits"]);
  const distributionChoice = await conversation.processAgentMessage(ambiguousMovementContext, { message: "todo para mí" });
  assert.deepEqual(distributionChoice.missingFields, ["categoryId"]);
  assert.equal(proposals.some((row) => row.conversation_key === ambiguousMovementContext.conversationKey), false);
  assert.equal(
    categoryDrafts.some((row) => row.id === operationDraft.id),
    true,
  );
  assert.equal(createdExpenses.length, beforeAmbiguousMovementExpenses);
  assert.equal(createdIncomes.length, beforeAmbiguousMovementIncomes);
  assert.ok(operations.filter(({ type }) => type === "category-hierarchical-read").length > categoryReadsBeforeOperationChoice);
  await conversation.processAgentMessage(ambiguousMovementContext, { message: "Household" });
  const categorizedOperationChoice = await conversation.processAgentMessage(ambiguousMovementContext, { message: "Food" });
  assert.equal(categorizedOperationChoice.type, "PROPOSAL_CREATED");
  assert.equal(
    proposals.at(-1).payload.expense.totalAmount,
    50000,
  );
  assert.equal(proposals.at(-1).payload.expense.merchant, "Éxito");
  assert.equal(proposals.at(-1).payload.expense.categoryId, "category-1");
  assert.equal(createdExpenses.length, beforeAmbiguousMovementExpenses);
  const expenseConfirmation = await conversation.processAgentMessage(
    ambiguousMovementContext,
    { message: "si" },
  );
  assert.equal(expenseConfirmation.type, "CONFIRMED");
  assert.equal(createdExpenses.length, beforeAmbiguousMovementExpenses + 1);
  assert.deepEqual(createdExpenses.at(-1).input.splits, [
    { householdMemberId: memberA, percentage: 100 },
  ]);
  console.log("PASS ambiguous expense requires a category and confirms once");

  mockInterpretation = {
    kind: "AMBIGUOUS_MOVEMENT",
    amount: "50000",
    date: null,
    merchant: "Éxito",
    description: null,
    paidBySelf: null,
    paidByMemberName: null,
    categoryName: null,
  };
  const incomeOperationContext = {
    ...contextA,
    conversationKey: "agent-ambiguous-income",
  };
  const beforeAmbiguousIncomeCount = createdIncomes.length;
  const incomeAmbiguous = await conversation.processAgentMessage(
    incomeOperationContext,
    { message: "Registra 50000 en Éxito" },
  );
  assert.equal(incomeAmbiguous.type, "CLARIFICATION_REQUIRED");
  const incomeOperationDraft = categoryDrafts.find(
    (row) => row.conversation_key === incomeOperationContext.conversationKey,
  );
  assert.equal(incomeOperationDraft.status, "AWAITING_OPERATION");
  const incomeChoice = await conversation.processAgentMessage(
    incomeOperationContext,
    { message: "ingreso" },
    async () => {
      throw new Error("OpenAI must not receive operation choices");
    },
  );
  assert.equal(incomeChoice.type, "CLARIFICATION_REQUIRED");
  assert.equal(incomeOperationDraft.payload.amount, "50000");
  assert.deepEqual(incomeChoice.missingFields, ["description"]);
  assert.equal(incomeOperationDraft.status, "AWAITING_DETAILS");
  assert.equal(incomeOperationDraft.operation_type, "CREATE_INCOME");
  const prematureIncomeConfirmation = await conversation.processAgentMessage(
    incomeOperationContext,
    { message: "sí" },
    async () => {
      throw new Error("OpenAI must not receive premature confirmations");
    },
  );
  assert.equal(prematureIncomeConfirmation.type, "CLARIFICATION_REQUIRED");
  assert.deepEqual(prematureIncomeConfirmation.missingFields, ["description"]);
  assert.doesNotMatch(prematureIncomeConfirmation.message, /fecha del ingreso/);
  assert.match(prematureIncomeConfirmation.message, /descripción del ingreso/);
  console.log("PASS premature confirmation reports the actual missing fields");
  const incomeDraftAmountBeforeNewRequest = incomeOperationDraft.payload.amount;
  const incomeNewRequestReply = await conversation.processAgentMessage(
    incomeOperationContext,
    { message: "Registra 30000 en Carulla" },
    async () => {
      throw new Error("OpenAI must not receive a new request while details are pending");
    },
  );
  assert.equal(incomeNewRequestReply.type, "CLARIFICATION_REQUIRED");
  assert.equal(incomeOperationDraft.status, "AWAITING_DETAILS");
  assert.equal(incomeOperationDraft.payload.amount, incomeDraftAmountBeforeNewRequest);
  for (const newRequest of [
    "Gasté 30000 en Carulla",
    "Recibí 200000",
    "Recibí un millón y medio de salario",
  ]) {
    const protectedReply = await conversation.processAgentMessage(
      incomeOperationContext,
      { message: newRequest },
      async () => {
        throw new Error("OpenAI must not receive a new request while details are pending");
      },
    );
    assert.equal(protectedReply.type, "CLARIFICATION_REQUIRED");
    assert.equal(incomeOperationDraft.status, "AWAITING_DETAILS");
    assert.equal(
      incomeOperationDraft.payload.amount,
      incomeDraftAmountBeforeNewRequest,
    );
    assert.match(protectedReply.message, /operación anterior/);
  }
  console.log("PASS active details drafts are not overwritten by new requests");
  const incomeDetails = await conversation.processAgentMessage(
    incomeOperationContext,
    {
      message: "fecha: 2026-08-16; descripción: ingreso por trabajo",
    },
    async () => {
      throw new Error("OpenAI must not receive persisted details");
    },
  );
  assert.equal(incomeDetails.type, "CLARIFICATION_REQUIRED");
  assert.deepEqual(incomeDetails.missingFields, ["categoryId"]);
  await conversation.processAgentMessage(incomeOperationContext, { message: "Salario" });
  const categorizedIncomeDetails = await conversation.processAgentMessage(incomeOperationContext, { message: "Sueldo mensual" });
  assert.equal(categorizedIncomeDetails.type, "PROPOSAL_CREATED");
  assert.equal(categorizedIncomeDetails.payload.income.categoryId, "category-income-salary");
  assert.equal("memberId" in incomeOperationDraft.payload, false);
  assert.equal(createdIncomes.length, beforeAmbiguousIncomeCount);
  assert.equal(
    categoryDrafts.some((row) => row.id === incomeOperationDraft.id),
    false,
  );
  const incomeDraftConfirmation = await conversation.processAgentMessage(
    incomeOperationContext,
    { message: "si" },
  );
  assert.equal(incomeDraftConfirmation.type, "CONFIRMED");
  assert.equal(createdIncomes.length, beforeAmbiguousIncomeCount + 1);
  assert.equal(createdIncomes.at(-1).input.memberId, memberA);
  const contextualIncomeRetry = await conversation.processAgentMessage(
    incomeOperationContext,
    { message: "sí" },
  );
  assert.equal(contextualIncomeRetry.type, "CONFIRMED");
  assert.equal(
    contextualIncomeRetry.incomeId,
    incomeDraftConfirmation.incomeId,
  );
  assert.equal(createdIncomes.length, beforeAmbiguousIncomeCount + 1);
  console.log(
    "PASS ambiguous income persists details, requires category and supports contextual retry",
  );

  mockInterpretation = {
    kind: "AMBIGUOUS_MOVEMENT",
    amount: "120",
    date: "2026-08-16",
    merchant: "Carulla",
    description: null,
    paidBySelf: null,
    paidByMemberName: null,
    categoryName: null,
  };
  const plainDescriptionContext = {
    ...contextA,
    conversationKey: "agent-plain-description-detail",
  };
  await conversation.processAgentMessage(plainDescriptionContext, {
    message: "Registra 120 en Carulla",
  });
  const plainDescriptionChoice = await conversation.processAgentMessage(
    plainDescriptionContext,
    { message: "ingreso" },
  );
  assert.deepEqual(plainDescriptionChoice.missingFields, ["description"]);
  const plainDescriptionResult = await conversation.processAgentMessage(
    plainDescriptionContext,
    { message: "mercado" },
    async () => {
      throw new Error("OpenAI must not receive plain details");
    },
  );
  assert.equal(plainDescriptionResult.type, "CLARIFICATION_REQUIRED");
  await conversation.processAgentMessage(plainDescriptionContext, { message: "Salario" });
  const plainDescriptionCategorized = await conversation.processAgentMessage(plainDescriptionContext, { message: "Sueldo mensual" });
  assert.equal(plainDescriptionCategorized.type, "PROPOSAL_CREATED");
  assert.equal(plainDescriptionCategorized.payload.income.categoryId, "category-income-salary");
  await conversation.processAgentMessage(plainDescriptionContext, {
    message: "no",
  });

  mockInterpretation = {
    kind: "AMBIGUOUS_MOVEMENT",
    amount: "121",
    date: null,
    merchant: "Carulla",
    description: "nómina",
    paidBySelf: null,
    paidByMemberName: null,
    categoryName: null,
  };
  const plainDateContext = {
    ...contextA,
    conversationKey: "agent-plain-date-detail",
  };
  await conversation.processAgentMessage(plainDateContext, {
    message: "Registra 121 en Carulla",
  });
  const plainDateChoice = await conversation.processAgentMessage(
    plainDateContext,
    { message: "ingreso" },
  );
  assert.deepEqual(plainDateChoice.missingFields, ["categoryId"]);
  const plainDateCategorized = await finishRequiredCategory(
    plainDateContext,
    plainDateChoice,
    "Salario",
    "Sueldo mensual",
  );
  assert.equal(plainDateCategorized.type, "PROPOSAL_CREATED");
  assert.equal(plainDateCategorized.payload.income.categoryId, "category-income-salary");
  assert.equal(
    plainDateCategorized.payload.income.incomeDate,
    bogotaDate(),
  );
  await conversation.processAgentMessage(plainDateContext, {
    message: "no",
  });
  console.log("PASS plain description and default income date continue drafts");

  mockInterpretation = {
    kind: "AMBIGUOUS_MOVEMENT",
    amount: "100",
    date: null,
    merchant: "Prueba",
    description: null,
    paidBySelf: null,
    paidByMemberName: null,
    categoryName: null,
  };
  const ambiguousReplyContext = {
    ...contextA,
    conversationKey: "agent-ambiguous-reply",
  };
  await conversation.processAgentMessage(ambiguousReplyContext, {
    message: "Registra 100 en Prueba",
  });
  const ambiguousReply = await conversation.processAgentMessage(
    ambiguousReplyContext,
    { message: "los dos" },
    async () => {
      throw new Error("OpenAI must not receive ambiguous operation replies");
    },
  );
  assert.equal(ambiguousReply.type, "CLARIFICATION_REQUIRED");
  assert.equal(
    categoryDrafts.find(
      (row) => row.conversation_key === ambiguousReplyContext.conversationKey,
    ).status,
    "AWAITING_OPERATION",
  );
  const dependsReply = await conversation.processAgentMessage(
    ambiguousReplyContext,
    { message: "depende" },
    async () => {
      throw new Error("OpenAI must not receive operation replies");
    },
  );
  assert.equal(dependsReply.type, "CLARIFICATION_REQUIRED");
  assert.deepEqual(dependsReply.missingFields, ["operation"]);
  const cancelledOperation = await conversation.processAgentMessage(
    ambiguousReplyContext,
    { message: "cancelar" },
  );
  assert.equal(cancelledOperation.type, "REJECTED");
  assert.equal(
    categoryDrafts.some(
      (row) => row.conversation_key === ambiguousReplyContext.conversationKey,
    ),
    false,
  );
  console.log("PASS ambiguous operation stays pending and can be cancelled");

  mockInterpretation = {
    kind: "AMBIGUOUS_MOVEMENT",
    amount: "102",
    date: "2026-08-16",
    merchant: "Correction-like Operation Market",
    description: null,
    paidBySelf: null,
    paidByMemberName: null,
    categoryName: null,
  };
  const correctionLikeOperationContext = {
    ...contextA,
    conversationKey: "agent-correction-like-operation-draft",
  };
  await conversation.processAgentMessage(correctionLikeOperationContext, {
    message: "Registra 102 en Correction-like Operation Market",
  });
  const correctionLikeOperation = await conversation.processAgentMessage(
    correctionLikeOperationContext,
    { message: "Fueron 70000" },
    async () => {
      throw new Error("OpenAI must not receive operation draft selections");
    },
  );
  assert.equal(correctionLikeOperation.type, "CLARIFICATION_REQUIRED");
  assert.deepEqual(correctionLikeOperation.missingFields, ["operation"]);
  assert.equal(
    categoryDrafts.find(
      (row) => row.conversation_key === correctionLikeOperationContext.conversationKey,
    ).status,
    "AWAITING_OPERATION",
  );
  await conversation.processAgentMessage(correctionLikeOperationContext, {
    message: "cancelar",
  });
  console.log("PASS correction-like input continues AWAITING_OPERATION draft");

  const expiryContext = {
    ...contextA,
    conversationKey: "agent-operation-expiry",
  };
  await conversation.processAgentMessage(expiryContext, {
    message: "Registra 100 en Expirado",
  });
  const expiredDraft = categoryDrafts.find(
    (row) => row.conversation_key === expiryContext.conversationKey,
  );
  expiredDraft.updated_at = new Date(Date.now() - 31 * 60 * 1000).toISOString();
  const expiredReply = await conversation.processAgentMessage(
    expiryContext,
    { message: "gasto" },
    async () => ({ kind: "UNSUPPORTED" }),
  );
  assert.equal(expiredReply.type, "UNSUPPORTED");
  assert.equal(
    categoryDrafts.some(
      (row) => row.conversation_key === expiryContext.conversationKey,
    ),
    false,
  );
  console.log("PASS expired operation drafts do not continue");

  const migrationSource = fs.readFileSync(
    path.join(root, "database", "migrations", "0015_extend_agent_draft_states.sql"),
    "utf8",
  );
  assert.match(
    migrationSource,
    /status IN \('AWAITING_DETAILS', 'AWAITING_CATEGORY'\)[\s\S]*operation_type IS NOT NULL/,
  );
  assert.equal(migrationSource.includes("pending_operation_type"), false);
  const stateMatrix = [
    ["AWAITING_OPERATION", null, true],
    ["AWAITING_OPERATION", "CREATE_EXPENSE", false],
    ["AWAITING_OPERATION", "CREATE_INCOME", false],
    ["AWAITING_DETAILS", null, false],
    ["AWAITING_DETAILS", "CREATE_EXPENSE", true],
    ["AWAITING_DETAILS", "CREATE_INCOME", true],
    ["AWAITING_CATEGORY", null, false],
    ["AWAITING_CATEGORY", "CREATE_EXPENSE", true],
    ["AWAITING_CATEGORY", "CREATE_INCOME", true],
  ];
  for (const [status, operationType, valid] of stateMatrix) {
    assert.equal(
      (status === "AWAITING_OPERATION" && operationType === null) ||
        (status !== "AWAITING_OPERATION" &&
          operationType !== null &&
          (operationType === "CREATE_EXPENSE" || operationType === "CREATE_INCOME")),
      valid,
    );
  }
  console.log("PASS migration state matrix is explicit and does not alter pending proposal enums");

  const invalidDraftPayload = {
    amount: "100",
    date: "2026-08-16",
    merchant: "Invalid draft",
    description: null,
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: null,
  };
  const invalidDraftRows = [
    ["AWAITING_OPERATION", "CREATE_EXPENSE"],
    ["AWAITING_OPERATION", "CREATE_INCOME"],
    ["AWAITING_DETAILS", null],
    ["AWAITING_CATEGORY", null],
  ];
  const beforeInvalidDraftExpenses = createdExpenses.length;
  const beforeInvalidDraftIncomes = createdIncomes.length;
  const beforeInvalidDraftProposals = proposals.length;
  for (const [status, operationType] of invalidDraftRows) {
    const invalidContext = {
      ...contextA,
      conversationKey: `agent-invalid-row-${status}-${operationType ?? "null"}`,
    };
    const invalidId = `invalid-${status}-${operationType ?? "null"}`;
    categoryDrafts.push({
      id: invalidId,
      household_id: invalidContext.householdId,
      actor_member_id: invalidContext.actorMemberId,
      conversation_key: invalidContext.conversationKey,
      operation_type: operationType,
      payload: invalidDraftPayload,
      status,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
    await expectAgentError(
      conversation.processAgentMessage(invalidContext, { message: "test" }),
      "PERSISTENCE_ERROR",
    );
    assert.equal(
      categoryDrafts.some((row) => row.id === invalidId),
      true,
    );
    categoryDrafts = categoryDrafts.filter((row) => row.id !== invalidId);
  }
  assert.equal(createdExpenses.length, beforeInvalidDraftExpenses);
  assert.equal(createdIncomes.length, beforeInvalidDraftIncomes);
  assert.equal(proposals.length, beforeInvalidDraftProposals);
  console.log("PASS invalid persisted draft states fail safely without financial writes");

  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Concurrency",
    description: null,
    totalAmount: "100",
    expenseDate: "2026-08-16",
    paidBySelf: true,
    categoryName: "Household",
  };
  const concurrentDraftContext = {
    ...contextA,
    conversationKey: "agent-draft-concurrency",
  };
  await conversation.processAgentMessage(concurrentDraftContext, {
    message: "Registra 100 en Concurrency, categoría Household, todo para mí",
  });
  const beforeConcurrentProposalCount = proposals.length;
  const concurrentResults = await Promise.allSettled([
    conversation.processAgentMessage(concurrentDraftContext, {
      message: "Categoría inexistente",
    }),
    conversation.processAgentMessage(concurrentDraftContext, {
      message: "Otra categoría inexistente",
    }),
  ]);
  assert.equal(
    concurrentResults.filter((result) => result.status === "fulfilled").length,
    1,
  );
  assert.equal(
    concurrentResults.filter((result) => result.status === "rejected").length,
    1,
  );
  const concurrentError = concurrentResults.find(
    (result) => result.status === "rejected",
  ).reason;
  assert.equal(concurrentError.code, "PERSISTENCE_ERROR");
  assert.equal(proposals.length, beforeConcurrentProposalCount);
  assert.equal(
    categoryDrafts.some(
      (row) => row.conversation_key === concurrentDraftContext.conversationKey,
    ),
    true,
  );
  await conversation.processAgentMessage(concurrentDraftContext, {
    message: "cancelar",
  });
  console.log("PASS optimistic draft updates prevent lost concurrent transitions");

  const isolatedOperationContext = {
    ...contextA,
    conversationKey: "agent-operation-isolation",
  };
  mockInterpretation = {
    kind: "AMBIGUOUS_MOVEMENT",
    amount: "100",
    date: null,
    merchant: "Aislado",
    description: null,
    paidBySelf: null,
    paidByMemberName: null,
    categoryName: null,
  };
  await conversation.processAgentMessage(isolatedOperationContext, {
    message: "Registra 100 en Aislado",
  });
  const isolatedOperationReply = await conversation.processAgentMessage(
    { ...isolatedOperationContext, householdId: householdB, actorMemberId: memberB },
    { message: "gasto" },
    async () => ({ kind: "UNSUPPORTED" }),
  );
  assert.equal(isolatedOperationReply.type, "UNSUPPORTED");
  assert.equal(
    categoryDrafts.some(
      (row) => row.conversation_key === isolatedOperationContext.conversationKey,
    ),
    true,
  );
  await conversation.processAgentMessage(isolatedOperationContext, {
    message: "cancelar",
  });
  console.log("PASS operation drafts are isolated by household and actor");

  const pendingNewRequestContext = {
    ...contextA,
    conversationKey: "agent-operation-new-request",
  };
  mockInterpretation = {
    kind: "AMBIGUOUS_MOVEMENT",
    amount: "100",
    date: null,
    merchant: "Pendiente",
    description: null,
    paidBySelf: null,
    paidByMemberName: null,
    categoryName: null,
  };
  await conversation.processAgentMessage(pendingNewRequestContext, {
    message: "Registra 100 en Pendiente",
  });
  const newRequestReply = await conversation.processAgentMessage(
    pendingNewRequestContext,
    { message: "Registra 30000 en Carulla" },
    async () => {
      throw new Error("OpenAI must not receive a new request while draft is active");
    },
  );
  assert.equal(newRequestReply.type, "CLARIFICATION_REQUIRED");
  assert.match(newRequestReply.message, /operación anterior/);
  await conversation.processAgentMessage(pendingNewRequestContext, {
    message: "cancelar",
  });
  console.log("PASS active operation drafts are not overwritten by new requests");

  mockInterpretation = {
    kind: "CREATE_INCOME",
    amount: "126",
    incomeDate: "2026-08-12",
    description: "Otro ingreso",
    categoryName: "Mobility",
  };
  const wrongMovementCategoryContext = {
    ...contextA,
    conversationKey: "agent-income-wrong-movement-category",
  };
  const wrongMovementProposalCount = proposals.length;
  const wrongMovementIncomeCount = createdIncomes.length;
  const wrongMovementInitial = await conversation.processAgentMessage(
    wrongMovementCategoryContext,
    { message: "Recibí un ingreso de 126 por movilidad" },
  );
  assert.equal(wrongMovementInitial.type, "CLARIFICATION_REQUIRED");
  assert.equal(proposals.length, wrongMovementProposalCount);
  assert.equal(createdIncomes.length, wrongMovementIncomeCount);
  const wrongMovementCategory = await conversation.processAgentMessage(
    wrongMovementCategoryContext,
    { message: "Mobility" },
  );
  assert.equal(wrongMovementCategory.type, "CLARIFICATION_REQUIRED");
  assert.doesNotMatch(wrongMovementCategory.message, /Mobility/);
  assert.equal(proposals.length, wrongMovementProposalCount);
  assert.equal(createdIncomes.length, wrongMovementIncomeCount);
  await conversation.processAgentMessage(wrongMovementCategoryContext, {
    message: "cancelar",
  });
  console.log("PASS wrong movement category is rejected for income selection");
  /*
  await expectAgentError(
    conversation.processAgentMessage(
      { ...contextA, conversationKey: "agent-expense-defaults" },
      { message: "sÃ­" },
    ),
    "PROPOSAL_NOT_AVAILABLE",
  );
  assert.equal(createdExpenses.length, 4);
  console.log(
    "PASS expense defaults use execution date and controlled actor without persisting before confirmation",
  );

  */
  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "algo",
    description: null,
    totalAmount: null,
    expenseDate: "2026-08-12",
    paidBySelf: true,
    categoryName: "Food",
  };
  const clarification = await conversation.processAgentMessage(
    { ...contextA, conversationKey: "agent-clarification" },
    { message: "Pagué algo, todo para mí" },
  );
  assert.equal(clarification.type, "CLARIFICATION_REQUIRED");
  assert.deepEqual(clarification.missingFields, ["totalAmount"]);
  const incompleteExpenseDraft = categoryDrafts.find(
    (row) => row.conversation_key === "agent-clarification",
  );
  assert.equal(incompleteExpenseDraft.status, "AWAITING_DETAILS");
  assert.equal(incompleteExpenseDraft.operation_type, "CREATE_EXPENSE");
  assert.equal(incompleteExpenseDraft.payload.amount, null);
  assert.equal(incompleteExpenseDraft.payload.merchant, "algo");
  await conversation.processAgentMessage(
    { ...contextA, conversationKey: "agent-clarification" },
    { message: "cancelar" },
  );
  console.log(
    "PASS incomplete Expense intent persists details without financial persistence",
  );

  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Restaurante de prueba",
    description: "Almuerzo",
    totalAmount: null,
    expenseDate: "2026-08-16",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: null,
  };
  const expenseDetailsContext = {
    ...contextA,
    conversationKey: "agent-expense-details-continuation",
  };
  const beforeExpenseDetailsCreated = createdExpenses.length;
  const beforeExpenseDetailsProposals = proposals.length;
  const expenseDetailsInitial = await conversation.processAgentMessage(
    expenseDetailsContext,
    { message: "Gasté en un restaurante, todo para mí" },
  );
  assert.deepEqual(expenseDetailsInitial.missingFields, ["totalAmount"]);
  const expenseDetailsDraft = categoryDrafts.find(
    (row) => row.conversation_key === expenseDetailsContext.conversationKey,
  );
  const expenseDetailsCompleted = await conversation.processAgentMessage(
    expenseDetailsContext,
    { message: "45000" },
    async () => {
      throw new Error("OpenAI must not receive persisted expense details");
    },
  );
  assert.equal(expenseDetailsCompleted.type, "CLARIFICATION_REQUIRED");
  assert.deepEqual(expenseDetailsCompleted.missingFields, ["categoryId"]);
  await conversation.processAgentMessage(expenseDetailsContext, { message: "Household" });
  const expenseDetailsCategorized = await conversation.processAgentMessage(expenseDetailsContext, { message: "Food" });
  assert.equal(expenseDetailsCategorized.type, "PROPOSAL_CREATED");
  assert.equal(expenseDetailsCategorized.payload.expense.categoryId, "category-1");
  assert.equal(proposals.length, beforeExpenseDetailsProposals + 1);
  assert.equal(proposals.at(-1).payload.expense.totalAmount, 45000);
  assert.equal(proposals.at(-1).payload.expense.categoryId, "category-1");
  assert.equal(
    categoryDrafts.some(
      (row) => row.conversation_key === expenseDetailsContext.conversationKey,
    ),
    false,
  );
  assert.equal(createdExpenses.length, beforeExpenseDetailsCreated);
  const expenseDetailsConfirmation = await conversation.processAgentMessage(
    expenseDetailsContext,
    { message: "sí" },
  );
  assert.equal(expenseDetailsConfirmation.type, "CONFIRMED");
  assert.equal(createdExpenses.length, beforeExpenseDetailsCreated + 1);
  assert.equal(createdExpenses.at(-1).input.categoryId, "category-1");
  console.log(
    "PASS incomplete Expense requires category before confirmation",
  );

  mockInterpretation = {
    kind: "UNSUPPORTED",
  };
  const unsupported = await conversation.processAgentMessage(
    { ...contextA, conversationKey: "agent-unsupported" },
    { message: "¿Cómo estará el clima?" },
  );
  assert.equal(unsupported.type, "UNSUPPORTED");
  console.log("PASS uninterpretable message does not create a proposal");

  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "mercado",
    description: null,
    totalAmount: "100",
    expenseDate: "2026-08-12",
    paidBySelf: true,
    householdId: householdB,
    actorMemberId: memberB,
    source: "RECEIPT",
    categoryName: "Food",
  };
  const protectedContext = {
    ...contextA,
    conversationKey: "agent-context-protection",
  };
  const protectedInitial = await conversation.processAgentMessage(
    protectedContext,
    { message: "Pagué 100, todo para mí" },
  );
  const protectedProposal = protectedInitial.type === "CLARIFICATION_REQUIRED"
    ? await finishRequiredCategory(protectedContext, protectedInitial, "Household", "Food")
    : protectedInitial;
  assert.equal(protectedProposal.type, "PROPOSAL_CREATED");
  const protectedStored = proposals.find(
    (row) => row.id === protectedProposal.proposalId,
  );
  assert.equal(protectedStored.household_id, householdA);
  assert.equal(protectedStored.payload.actorMemberId, memberA);
  assert.equal(protectedStored.payload.source, "WEB");
  console.log("PASS model output cannot override controlled context");

  const rejectionContext = {
    ...contextA,
    conversationKey: "agent-natural-rejection",
  };
  const beforeRejectionExpenses = createdExpenses.length;
  const rejectionInitial = await conversation.processAgentMessage(
    rejectionContext,
    { message: "Pagué 100, todo para mí" },
  );
  const rejectionProposal = rejectionInitial.type === "CLARIFICATION_REQUIRED"
    ? await finishRequiredCategory(rejectionContext, rejectionInitial, "Household", "Food")
    : rejectionInitial;
  const conversationalRejection = await conversation.processAgentMessage(
    rejectionContext,
    { message: "no", proposalId: rejectionProposal.proposalId },
  );
  assert.equal(conversationalRejection.type, "REJECTED");
  assert.equal(createdExpenses.length, beforeRejectionExpenses);
  console.log("PASS explicit rejection persists terminal state without writing");

  const staleStateContext = {
    ...contextA,
    conversationKey: "agent-stale-draft-proposal",
  };
  const staleDraft = {
    id: "stale-draft-1",
    household_id: staleStateContext.householdId,
    actor_member_id: staleStateContext.actorMemberId,
    conversation_key: staleStateContext.conversationKey,
    operation_type: "CREATE_EXPENSE",
    status: "AWAITING_DETAILS",
    payload: {
      amount: "321",
      date: null,
      merchant: "Stale Market",
      description: null,
      paidBySelf: true,
      paidByMemberName: null,
      categoryName: null,
    },
    created_at: "2026-08-12T12:00:00.000Z",
    updated_at: "2026-08-12T12:00:00.000Z",
  };
  const staleProposal = {
    id: "62000000-0000-4000-8000-000000000001",
    household_id: staleStateContext.householdId,
    conversation_key: staleStateContext.conversationKey,
    operation_type: "CREATE_EXPENSE",
    status: "AWAITING_CONFIRMATION",
    payload: {
      actorMemberId: staleStateContext.actorMemberId,
      source: staleStateContext.source,
      draftId: staleDraft.id,
      expense: {
        paidByMemberId: staleStateContext.actorMemberId,
        totalAmount: 321,
        expenseDate: "2026-08-12",
        description: "Stale proposal",
        categoryId: "category-1",
        items: [],
        splits: [
          {
            householdMemberId: staleStateContext.actorMemberId,
            percentage: 100,
          },
        ],
      },
    },
    created_at: "2026-08-12T12:00:00.000Z",
    updated_at: "2026-08-12T12:00:00.000Z",
  };
  staleProposal.payload._web_confirmation = {
    presented: staleProposal.payload.expense,
    persistence: {
      householdId: staleStateContext.householdId,
      createdBy: staleStateContext.actorMemberId,
      paidByMemberId: staleStateContext.actorMemberId,
      categoryId: "category-1",
      receiptId: null,
      merchant: null,
      totalAmount: 321,
      expenseDate: "2026-08-12",
      description: "Stale proposal",
      source: "WEB",
      items: [],
      distributions: [{
        householdMemberId: staleStateContext.actorMemberId,
        amount: 321,
        percentage: 100,
      }],
    },
  };
  categoryDrafts.push(staleDraft);
  proposals.push(staleProposal);
  const createdExpensesBeforeStaleRejection = createdExpenses.length;
  const staleRejected = await conversation.processAgentMessage(
    staleStateContext,
    { message: "no" },
  );
  assert.equal(staleRejected.type, "REJECTED");
  assert.equal(
    categoryDrafts.some(
      (row) => row.conversation_key === staleStateContext.conversationKey,
    ),
    false,
  );
  assert.equal(
    proposals.find(
      (row) => row.id === staleProposal.id,
    ).status,
    "REJECTED",
  );
  assert.equal(
    proposals.find((row) => row.id === staleProposal.id).expense_id,
    null,
  );
  assert.equal(createdExpenses.length, createdExpensesBeforeStaleRejection);
  console.log(
    "PASS rejecting a proposal clears a stale draft in the same conversation",
  );

  categoryDrafts.push(staleDraft);
  Object.assign(staleProposal, {
    status: "AWAITING_CONFIRMATION",
    updated_at: "2026-08-12T12:00:00.000Z",
    resolved_at: null,
    expense_id: null,
    income_id: null,
  });
  const createdExpensesBeforeStaleConfirmation = createdExpenses.length;
  const staleConfirmed = await conversation.processAgentMessage(
    staleStateContext,
    { message: "si" },
  );
  assert.equal(staleConfirmed.type, "CONFIRMED");
  assert.equal(
    createdExpenses.length,
    createdExpensesBeforeStaleConfirmation + 1,
  );
  assert.equal(
    categoryDrafts.some(
      (row) => row.conversation_key === staleStateContext.conversationKey,
    ),
    false,
  );
  console.log(
    "PASS confirming a proposal clears a stale draft in the same conversation",
  );

  function seedLifecycleState(context, index) {
    const timestamp = new Date().toISOString();
    const suffix = String(index).padStart(12, "0");
    const draft = {
      id: `62000000-0000-4000-8000-${String(index + 100).padStart(12, "0")}`,
      household_id: context.householdId,
      actor_member_id: context.actorMemberId,
      conversation_key: context.conversationKey,
      operation_type: "CREATE_EXPENSE",
      status: "AWAITING_DETAILS",
      payload: {
        amount: "321",
        date: null,
        merchant: "Lifecycle Market",
        description: null,
        paidBySelf: true,
        paidByMemberName: null,
        categoryName: null,
      },
      created_at: timestamp,
      updated_at: timestamp,
    };
    const proposal = {
      id: `62000000-0000-4000-8000-${suffix}`,
      household_id: context.householdId,
      conversation_key: context.conversationKey,
      actor_member_id: context.actorMemberId,
      source: context.source,
      operation_type: "CREATE_EXPENSE",
      status: "AWAITING_CONFIRMATION",
      payload: {
        actorMemberId: context.actorMemberId,
        source: context.source,
        draftId: draft.id,
        expense: {
          paidByMemberId: context.actorMemberId,
          totalAmount: 321,
          expenseDate: "2026-08-12",
          description: "Lifecycle proposal",
          categoryId: "category-1",
          items: [],
          splits: [
            {
              householdMemberId: context.actorMemberId,
              percentage: 100,
            },
          ],
        },
      },
      created_at: timestamp,
      updated_at: timestamp,
    };
    if (context.source === "WEB") {
      const presented = proposal.payload.expense;
      proposal.payload._web_confirmation = {
        presented,
        persistence: {
          householdId: context.householdId,
          createdBy: context.actorMemberId,
          paidByMemberId: presented.paidByMemberId,
          categoryId: presented.categoryId,
          receiptId: null,
          merchant: null,
          totalAmount: presented.totalAmount,
          expenseDate: presented.expenseDate,
          description: presented.description,
          source: "WEB",
          items: [],
          distributions: [{
            householdMemberId: context.actorMemberId,
            amount: presented.totalAmount,
            percentage: 100,
          }],
        },
      };
    }
    categoryDrafts.push(draft);
    proposals.push(proposal);
    return { draft, proposal };
  }

  const confirmationFailureContext = {
    ...contextA,
    conversationKey: "agent-stale-confirm-failure",
  };
  const confirmationFailureFixture = seedLifecycleState(
    confirmationFailureContext,
    2,
  );
  const createdExpensesBeforeConfirmationFailure = createdExpenses.length;
  for(const error of [
    {code:"42501",details:"HOUSEMATE_FINANCIAL_ELIGIBILITY_V1"},
    {code:"42501",message:"permission denied"}
  ]) {
    confirmationRpcError=error;
    try {
      await expectAgentError(conversation.processAgentMessage(confirmationFailureContext,{message:"si"}),error.details?"ACCOUNT_NOT_ELIGIBLE":"PERSISTENCE_ERROR");
      assert.equal(createdExpenses.length,createdExpensesBeforeConfirmationFailure);
      assert.equal(proposals.find(row=>row.id===confirmationFailureFixture.proposal.id)?.status,"AWAITING_CONFIRMATION");
    } finally { confirmationRpcError=null; }
  }
  console.log("PASS Agent SQL eligibility signal propagates without writing; generic permissions stay technical");
  confirmationFailure = true;
  try {
    await expectAgentError(
      conversation.processAgentMessage(confirmationFailureContext, {
        message: "si",
      }),
      "PERSISTENCE_ERROR",
    );
  } finally {
    confirmationFailure = false;
  }
  assert.equal(
    createdExpenses.length,
    createdExpensesBeforeConfirmationFailure,
  );
  assert.equal(
    categoryDrafts.some((row) => row.id === confirmationFailureFixture.draft.id),
    true,
  );
  assert.equal(
    proposals.find((row) => row.id === confirmationFailureFixture.proposal.id)
      ?.status,
    "AWAITING_CONFIRMATION",
  );
  console.log("PASS confirmation failure preserves draft and proposal");

  const rejectionFailureContext = {
    ...contextA,
    conversationKey: "agent-stale-rejection-failure",
  };
  const rejectionFailureFixture = seedLifecycleState(
    rejectionFailureContext,
    3,
  );
  const createdExpensesBeforeRejectionFailure = createdExpenses.length;
  const originalRejectAgentProposal = agentService.rejectAgentProposal;
  agentService.rejectAgentProposal = async () => {
    const error = new Error("simulated rejection failure");
    error.code = "PERSISTENCE_ERROR";
    throw error;
  };
  try {
    await expectAgentError(
      conversation.processAgentMessage(rejectionFailureContext, {
        message: "no",
      }),
      "PERSISTENCE_ERROR",
    );
  } finally {
    agentService.rejectAgentProposal = originalRejectAgentProposal;
  }
  assert.equal(
    createdExpenses.length,
    createdExpensesBeforeRejectionFailure,
  );
  assert.equal(
    categoryDrafts.some((row) => row.id === rejectionFailureFixture.draft.id),
    true,
  );
  assert.equal(
    proposals.find((row) => row.id === rejectionFailureFixture.proposal.id)
      ?.status,
    "AWAITING_CONFIRMATION",
  );
  console.log("PASS rejection failure preserves draft and proposal");

  const reviveContext = {
    ...contextA,
    conversationKey: "agent-stale-no-revive",
  };
  const reviveFixture = seedLifecycleState(reviveContext, 4);
  const createdExpensesBeforeReviveCheck = createdExpenses.length;
  const reviveRejection = await conversation.processAgentMessage(reviveContext, {
    message: "no",
  });
  assert.equal(reviveRejection.type, "REJECTED");
  assert.equal(
    categoryDrafts.some((row) => row.id === reviveFixture.draft.id),
    false,
  );
  assert.equal(
    proposals.find((row) => row.id === reviveFixture.proposal.id)?.status,
    "REJECTED",
  );

  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "New Market",
    description: null,
    totalAmount: "444",
    expenseDate: "2026-08-16",
    paidBySelf: true,
    categoryName: "Food",
  };
  const newOperation = await conversation.processAgentMessage(reviveContext, {
    message: "Pagué 444 en New Market, todo para mí",
  });
  assert.equal(newOperation.type, "PROPOSAL_CREATED");
  assert.equal(createdExpenses.length, createdExpensesBeforeReviveCheck);
  assert.equal(
    categoryDrafts.some((row) => row.id === reviveFixture.draft.id),
    false,
  );
  const replacementProposal = proposals.find(
    (row) =>
      row.conversation_key === reviveContext.conversationKey &&
      row.status === "AWAITING_CONFIRMATION",
  );
  assert.ok(replacementProposal);
  assert.notEqual(replacementProposal.id, reviveFixture.proposal.id);
  assert.equal(replacementProposal.payload.expense.totalAmount, 444);
  assert.equal(replacementProposal.payload.expense.merchant, "New Market");
  await conversation.processAgentMessage(reviveContext, { message: "no" });
  console.log("PASS rejected proposal cannot revive its old draft");

  const duplicateLifecycleContext = {
    ...contextA,
    conversationKey: "agent-stale-duplicate-confirmation",
  };
  const duplicateLifecycleFixture = seedLifecycleState(
    duplicateLifecycleContext,
    5,
  );
  const createdExpensesBeforeDuplicateLifecycle = createdExpenses.length;
  const duplicateFirstConfirmation = await conversation.processAgentMessage(
    duplicateLifecycleContext,
    { message: "si" },
  );
  assert.equal(duplicateFirstConfirmation.type, "CONFIRMED");
  assert.equal(
    createdExpenses.length,
    createdExpensesBeforeDuplicateLifecycle + 1,
  );
  assert.equal(
    categoryDrafts.some(
      (row) => row.id === duplicateLifecycleFixture.draft.id,
    ),
    false,
  );
  assert.equal(
    proposals.find((row) => row.id === duplicateLifecycleFixture.proposal.id)
      ?.status,
    "COMPLETED",
  );
  const duplicateSecondConfirmation = await conversation.processAgentMessage(
    duplicateLifecycleContext,
    { message: "si", proposalId: duplicateLifecycleFixture.proposal.id },
  );
  assert.equal(duplicateSecondConfirmation.type, "CONFIRMED");
  assert.equal(
    createdExpenses.length,
    createdExpensesBeforeDuplicateLifecycle + 1,
  );
  assert.equal(
    categoryDrafts.some(
      (row) => row.id === duplicateLifecycleFixture.draft.id,
    ),
    false,
  );
  console.log(
    "PASS duplicate confirmation with stale draft cannot create a second Expense",
  );

  const providerError = await conversation.processAgentMessage(
    { ...contextA, conversationKey: "agent-provider-error" },
    { message: "Pagué 100, todo para mí" },
    async () => {
      throw new Error("internal-provider-error-details");
    },
  );
  assert.equal(providerError.type, "ERROR");
  assert.equal(providerError.code, "INTERPRETATION_ERROR");
  assert.ok(!providerError.message.includes("provider-error-details"));
  console.log("PASS provider errors are sanitized");

  const incomeContext = {
    ...contextA,
    conversationKey: "agent-income-create",
  };
  const beforeDirectIncomeCount = createdIncomes.length;
  const incomeProposal = await createIncome.createIncomeTool(incomeContext, {
    memberId: memberB,
    amount: 75,
    incomeDate: "2026-08-12",
    description: "Salary",
    categoryId: "category-income-salary",
  });
  assert.equal(incomeProposal.status, "AWAITING_CONFIRMATION");
  assert.equal(createdIncomes.length, beforeDirectIncomeCount);
  const incomeConfirmed = await conversation.processAgentMessage(
    incomeContext,
    {
      message: "si",
      proposalId: incomeProposal.proposalId,
    },
  );
  assert.equal(incomeConfirmed.type, "CONFIRMED");
  assert.equal(createdIncomes.length, beforeDirectIncomeCount + 1);
  assert.equal(createdIncomes.at(-1).context.householdId, householdA);
  assert.equal(createdIncomes.at(-1).context.memberId, memberA);
  assert.equal(createdIncomes.at(-1).input.memberId, memberB);
  const incomeProposalRow = proposals.find(
    (row) => row.id === incomeProposal.proposalId,
  );
  assert.equal(incomeProposalRow.status, "COMPLETED");
  assert.equal(incomeProposalRow.income_id, incomeConfirmed.incomeId);
  assert.equal(typeof incomeProposalRow.resolved_at, "string");
  const repeatedIncomeConfirmation = await conversation.processAgentMessage(
    incomeContext,
    {
      message: "si",
      proposalId: incomeProposal.proposalId,
    },
  );
  assert.equal(repeatedIncomeConfirmation.type, "CONFIRMED");
  assert.equal(repeatedIncomeConfirmation.incomeId, incomeConfirmed.incomeId);
  assert.equal(createdIncomes.length, beforeDirectIncomeCount + 1);
  assert.equal(
    await agentService.findActiveProposalId(incomeContext),
    null,
  );
  console.log("PASS create_income confirmation is terminal and idempotent");

  const noSessionIncomeContext = {
    ...contextA,
    conversationKey: "agent-web-confirm-income-no-session",
  };
  const noSessionIncomeProposal = await createIncome.createIncomeTool(
    noSessionIncomeContext,
    {
      memberId: memberA,
      amount: 41,
      incomeDate: "2026-08-12",
      description: "No session income",
      categoryId: "category-income-salary",
    },
  );
  const noSessionIncomeWrites = createdIncomes.length;
  const noSessionAdminIncomeCalls = operations.filter(
    ({ type, name }) => type === "rpc" && name === "fn_confirm_pending_income_eligible",
  ).length;
  authClientCreationFailure = true;
  try {
    await expectAgentError(
      createIncome.confirmCreateIncomeTool(
        noSessionIncomeContext,
        noSessionIncomeProposal.proposalId,
      ),
      "PERSISTENCE_ERROR",
    );
  } finally {
    authClientCreationFailure = false;
  }
  assert.equal(createdIncomes.length, noSessionIncomeWrites);
  assert.equal(
    proposals.find((row) => row.id === noSessionIncomeProposal.proposalId)?.status,
    "AWAITING_CONFIRMATION",
  );
  assert.equal(
    operations.filter(
      ({ type, name }) => type === "rpc" && name === "fn_confirm_pending_income_eligible",
    ).length,
    noSessionAdminIncomeCalls,
  );
  console.log("PASS missing Web session fails closed without privileged Income confirmation");

  missingIncomeIds.add(incomeConfirmed.incomeId);
  const deletedIncomeRetry = await conversation.processAgentMessage(
    incomeContext,
    {
      message: "si",
      proposalId: incomeProposal.proposalId,
    },
  );
  assert.equal(deletedIncomeRetry.type, "CONFIRMED");
  assert.equal(deletedIncomeRetry.status, "ALREADY_COMPLETED");
  assert.equal(deletedIncomeRetry.incomeId, incomeConfirmed.incomeId);
  assert.equal(deletedIncomeRetry.income, null);
  assert.equal(createdIncomes.length, beforeDirectIncomeCount + 1);
  missingIncomeIds.delete(incomeConfirmed.incomeId);
  console.log(
    "PASS completed Income confirmation remains idempotent after Income deletion",
  );

  const fencedIncomeContext = {
    ...contextA,
    conversationKey: "agent-confirmation-payload-fence-income",
  };
  const fencedIncomeProposal = await createIncome.createIncomeTool(
    fencedIncomeContext,
    {
      memberId: memberB,
      amount: 80,
      incomeDate: "2026-08-12",
      description: "Original fenced income",
      categoryId: "category-income-salary",
    },
  );
  const beforeFencedIncomeCount = createdIncomes.length;
  confirmationPayloadMutation = {
    operation: "income",
    description: "Persisted correction before income confirmation",
  };
  await expectAgentError(
    createIncome.confirmCreateIncomeTool(
      fencedIncomeContext,
      fencedIncomeProposal.proposalId,
    ),
    "PERSISTENCE_ERROR",
  );
  const fencedIncomeRow = proposals.find(
    (row) => row.id === fencedIncomeProposal.proposalId,
  );
  assert.equal(fencedIncomeRow.status, "AWAITING_CONFIRMATION");
  assert.equal(
    fencedIncomeRow.payload.income.description,
    "Persisted correction before income confirmation",
  );
  assert.equal(createdIncomes.length, beforeFencedIncomeCount);
  console.log(
    "PASS Income confirmation rejects stale Node payload without financial write",
  );

  await expectAgentError(
    createIncome.confirmCreateIncomeTool(
      incomeContext,
      "62000000-0000-4000-8000-000000000097",
    ),
    "PROPOSAL_NOT_AVAILABLE",
  );
  const invalidIncomeOperationContext = {
    ...contextA,
    conversationKey: "agent-income-invalid-operation",
  };
  const invalidIncomeOperationProposal = await tool.createExpenseTool(
    invalidIncomeOperationContext,
    expenseInput,
  );
  await expectAgentError(
    createIncome.confirmCreateIncomeTool(
      invalidIncomeOperationContext,
      invalidIncomeOperationProposal.proposalId,
    ),
    "PROPOSAL_NOT_AVAILABLE",
  );
  assert.equal(createdIncomes.length, beforeDirectIncomeCount + 1);
  console.log("PASS income NOT_FOUND and INVALID_OPERATION do not write");

  const failedIncomeContext = {
    ...contextA,
    conversationKey: "agent-income-confirmation-failure",
  };
  const failedIncomeProposal = await createIncome.createIncomeTool(
    failedIncomeContext,
    {
      memberId: memberB,
      amount: 90,
      incomeDate: "2026-08-12",
      description: "Failed confirmation",
      categoryId: "category-income-salary",
    },
  );
  const beforeFailedIncomeCount = createdIncomes.length;
  for(const error of [
    {code:"42501",details:"HOUSEMATE_FINANCIAL_ELIGIBILITY_V1"},
    {code:"42501",message:"permission denied"}
  ]) {
    confirmationRpcError=error;
    try {
      await expectAgentError(conversation.processAgentMessage(failedIncomeContext,{message:"si",proposalId:failedIncomeProposal.proposalId}),error.details?"ACCOUNT_NOT_ELIGIBLE":"PERSISTENCE_ERROR");
      assert.equal(createdIncomes.length,beforeFailedIncomeCount);
      assert.equal(proposals.find(row=>row.id===failedIncomeProposal.proposalId)?.status,"AWAITING_CONFIRMATION");
    } finally { confirmationRpcError=null; }
  }
  console.log("PASS Income Agent confirmation distinguishes eligibility and infrastructure without writing");
  confirmationFailure = true;
  try {
    await expectAgentError(
      conversation.processAgentMessage(failedIncomeContext, {
        message: "si",
        proposalId: failedIncomeProposal.proposalId,
      }),
      "PERSISTENCE_ERROR",
    );
  } finally {
    confirmationFailure = false;
  }
  const failedIncomeRow = proposals.find(
    (row) => row.id === failedIncomeProposal.proposalId,
  );
  assert.equal(failedIncomeRow.status, "AWAITING_CONFIRMATION");
  assert.equal(failedIncomeRow.income_id ?? null, null);
  assert.equal(createdIncomes.length, beforeFailedIncomeCount);
  console.log("PASS income confirmation failure preserves pending proposal");

  const rejectedIncomeProposal = {
    id: "62000000-0000-4000-8000-000000000096",
    household_id: householdA,
    conversation_key: "agent-income-rejected-terminal",
    operation_type: "CREATE_INCOME",
    payload: {
      actorMemberId: memberA,
      source: "WEB",
      income: {
        memberId: memberA,
        amount: 40,
        incomeDate: "2026-08-12",
        description: "Rejected income",
        categoryId: null,
      },
    },
    status: "REJECTED",
    resolved_at: "2026-08-12T12:00:00.000Z",
    expense_id: null,
    income_id: null,
  };
  proposals.push(rejectedIncomeProposal);
  const beforeRejectedIncomeCount = createdIncomes.length;
  const rejectedIncomeConfirmation =
    await createIncome.confirmCreateIncomeTool(
      { ...contextA, conversationKey: rejectedIncomeProposal.conversation_key },
      rejectedIncomeProposal.id,
    );
  assert.equal(rejectedIncomeConfirmation.status, "REJECTED");
  assert.equal(createdIncomes.length, beforeRejectedIncomeCount);
  await expectAgentError(
    tool.rejectCreateExpenseTool(
      { ...contextA, conversationKey: rejectedIncomeProposal.conversation_key },
      rejectedIncomeProposal.id,
    ),
    "PROPOSAL_NOT_AVAILABLE",
  );
  assert.equal(rejectedIncomeProposal.status, "REJECTED");
  console.log("PASS rejected terminal income proposal does not create Income");

  const incomeRejectionContext = {
    ...contextA,
    conversationKey: "agent-income-rejection-terminal-transition",
  };
  const beforeIncomeRejectionCount = createdIncomes.length;
  const incomeProposalToReject = await createIncome.createIncomeTool(
    incomeRejectionContext,
    {
      memberId: memberA,
      amount: 55,
      incomeDate: "2026-08-12",
      description: "Rejected income",
      categoryId: "category-income-salary",
    },
  );
  const incomeRejected = await createIncome.rejectCreateIncomeTool(
    incomeRejectionContext,
    incomeProposalToReject.proposalId,
  );
  assert.equal(incomeRejected.status, "REJECTED");
  const incomeRejectedRow = proposals.find(
    (row) => row.id === incomeProposalToReject.proposalId,
  );
  assert.equal(incomeRejectedRow.status, "REJECTED");
  assert.equal(typeof incomeRejectedRow.resolved_at, "string");
  assert.equal(incomeRejectedRow.expense_id, null);
  assert.equal(incomeRejectedRow.income_id, null);
  const incomeRejectedResolvedAt = incomeRejectedRow.resolved_at;
  const incomeRejectedUpdatedAt = incomeRejectedRow.updated_at;
  const repeatedIncomeRejection = await createIncome.rejectCreateIncomeTool(
    incomeRejectionContext,
    incomeProposalToReject.proposalId,
  );
  assert.equal(repeatedIncomeRejection.status, "REJECTED");
  assert.equal(incomeRejectedRow.resolved_at, incomeRejectedResolvedAt);
  assert.equal(incomeRejectedRow.updated_at, incomeRejectedUpdatedAt);
  assert.equal(createdIncomes.length, beforeIncomeRejectionCount);
  console.log("PASS rejection persists terminal Income proposal idempotently");

  const contextualRejected = await conversation.processAgentMessage(
    incomeRejectionContext,
    { message: "no" },
  );
  assert.equal(contextualRejected.type, "CLARIFICATION_REQUIRED");
  assert.deepEqual(contextualRejected.missingFields, ["proposalId"]);
  console.log("PASS rejected proposals are not returned by contextual lookup");

  const rejectionIsolationContext = {
    ...contextA,
    conversationKey: "agent-rejection-isolation",
  };
  const rejectionIsolationProposal = await tool.createExpenseTool(
    rejectionIsolationContext,
    expenseInput,
  );
  const rejectionIsolationRow = proposals.find(
    (row) => row.id === rejectionIsolationProposal.proposalId,
  );
  for (const invalidContext of [
    { ...rejectionIsolationContext, householdId: householdB },
    withWhatsAppExecution({ ...rejectionIsolationContext, source: "WHATSAPP" }),
  ]) {
    await expectAgentError(
      tool.rejectCreateExpenseTool(
        invalidContext,
        rejectionIsolationProposal.proposalId,
      ),
      "PROPOSAL_NOT_AVAILABLE",
    );
    assert.equal(rejectionIsolationRow.status, "AWAITING_CONFIRMATION");
  }
  await expectAgentError(
    tool.rejectCreateExpenseTool(
      rejectionIsolationContext,
      "62000000-0000-4000-8000-000000000097",
    ),
    "PROPOSAL_NOT_AVAILABLE",
  );
  const isolatedRejected = await tool.rejectCreateExpenseTool(
    rejectionIsolationContext,
    rejectionIsolationProposal.proposalId,
  );
  assert.equal(isolatedRejected.status, "REJECTED");
  assert.equal(rejectionIsolationRow.status, "REJECTED");
  console.log("PASS rejection enforces context, not found and idempotent state");

  const failedRejectionContext = {
    ...contextA,
    conversationKey: "agent-terminal-rejection-failure",
  };
  const failedRejectionProposal = await tool.createExpenseTool(
    failedRejectionContext,
    expenseInput,
  );
  rejectionFailure = true;
  await expectAgentError(
    tool.rejectCreateExpenseTool(
      failedRejectionContext,
      failedRejectionProposal.proposalId,
    ),
    "PERSISTENCE_ERROR",
  );
  rejectionFailure = false;
  const failedRejectionRow = proposals.find(
    (row) => row.id === failedRejectionProposal.proposalId,
  );
  assert.equal(failedRejectionRow.status, "AWAITING_CONFIRMATION");
  console.log("PASS rejection persistence failure preserves pending proposal");

  const noSessionRejectContext = {
    ...contextA,
    conversationKey: "agent-web-reject-no-session",
  };
  const noSessionRejectProposal = await tool.createExpenseTool(
    noSessionRejectContext,
    expenseInput,
  );
  const noSessionAdminRejectCalls = operations.filter(
    ({ type, name }) => type === "rpc" && name === "fn_reject_pending_proposal",
  ).length;
  authClientCreationFailure = true;
  try {
    await expectAgentError(
      tool.rejectCreateExpenseTool(
        noSessionRejectContext,
        noSessionRejectProposal.proposalId,
      ),
      "PERSISTENCE_ERROR",
    );
  } finally {
    authClientCreationFailure = false;
  }
  assert.equal(
    proposals.find((row) => row.id === noSessionRejectProposal.proposalId)?.status,
    "AWAITING_CONFIRMATION",
  );
  assert.equal(
    operations.filter(
      ({ type, name }) => type === "rpc" && name === "fn_reject_pending_proposal",
    ).length,
    noSessionAdminRejectCalls,
  );
  console.log("PASS missing Web session fails closed without privileged proposal rejection");

  const expenseRead = await getExpenses.getExpensesTool(contextA, {
    from: "2026-08-01",
    memberId: memberA,
  });
  assert.deepEqual(expenseRead, [{ id: "expense-read-1", totalAmount: 12 }]);
  const expenseReadOperation = operations.find(
    ({ type }) => type === "expense-list",
  );
  assert.equal(expenseReadOperation.context.householdId, householdA);
  assert.equal(expenseReadOperation.filters.memberId, memberA);
  console.log("PASS get_expenses delegates controlled context and filters");

  const incomeRead = await getIncomes.getIncomesTool(contextA, {
    categoryId: "category-1",
  });
  assert.equal(incomeRead.summary.totalIncome, 25);
  assert.equal(
    operations.find(({ type }) => type === "income-list").context.householdId,
    householdA,
  );
  console.log("PASS get_incomes delegates controlled context and filters");

  const balanceRead = await getBalance.getBalanceTool(contextA);
  assert.equal(balanceRead.members[0].memberId, memberA);
  assert.equal(
    operations.find(({ type }) => type === "balance-read").context.householdId,
    householdA,
  );
  console.log("PASS get_balance delegates without recalculating");

  const categoryRead = await getCategories.getCategoriesTool(contextA);
  assert.deepEqual(categoryRead, [
    { id: "category-1", name: "Food" },
    { id: "category-salud", name: "Salud" },
    { id: "category-vivienda", name: "Vivienda" },
    { id: "category-transporte", name: "Transporte" },
    { id: "category-mascotas", name: "Mascotas" },
    { id: "category-ocio", name: "Ocio" },
  ]);
  console.log(
    "PASS get_categories delegates without context or persistence access",
  );

  const expenseCategories = await getCategories.getCategoriesTool(
    contextA,
    "EXPENSE",
  );
  assert.equal(
    expenseCategories.length,
    7 +
      createdAgentCategories.filter(
        (category) => category.movementType === "EXPENSE",
      ).length,
  );
  assert.equal(expenseCategories[0].id, "category-1");
  assert.equal(expenseCategories[0].path, "Household → Food");
  assert.ok(
    expenseCategories.some(
      (category) => category.path === "Pets → Veterinaria",
    ),
  );
  assert.ok(
    expenseCategories.some(
      (category) =>
        category.path === "Pets → Gasolina",
    ),
  );
  assert.equal(
    operations.at(-1).type,
    "category-hierarchical-read",
  );
  assert.equal(operations.at(-1).movementType, "EXPENSE");
  assert.equal(
    expenseCategories.every(
      (category) =>
        category.movementType === "EXPENSE" &&
        category.level === "MICRO" &&
        category.isActive === true,
    ),
    true,
  );
  console.log(
    "PASS typed expense categories preserve hierarchy and IDs",
  );

  duplicateCategoryNames = true;
  const duplicateExpenseCategories = await getCategories.getCategoriesTool(
    contextA,
    "EXPENSE",
  );
  assert.equal(
    duplicateExpenseCategories.length,
    expenseCategories.length + 1,
  );
  assert.notEqual(
    duplicateExpenseCategories.find(({ id }) => id === "category-1").path,
    duplicateExpenseCategories.find(({ id }) => id === "category-food-duplicate").path,
  );
  duplicateCategoryNames = false;
  console.log("PASS duplicate category names remain distinguishable by path");

  const incomeCategories = await getCategories.getCategoriesTool(
    contextA,
    "INCOME",
  );
  assert.equal(
    incomeCategories.length,
    6 +
      createdAgentCategories.filter(
        (category) => category.movementType === "INCOME",
      ).length,
  );
  assert.equal(incomeCategories[0].id, "category-1");
  assert.equal(incomeCategories[0].path, "Household → Food");
  assert.equal(operations.at(-1).movementType, "INCOME");
  assert.equal(
    incomeCategories.every((category) => category.movementType === "INCOME"),
    true,
  );
  assert.equal(
    incomeCategories.some((category) => category.name === "Transporte"),
    false,
  );
  assert.ok(
    incomeCategories.some(
      (category) => category.id === "category-created-2" && category.path === "Household → Bono",
    ),
  );
  console.log("PASS typed income categories do not mix expense categories");

  await assert.rejects(
    getCategories.getCategoriesTool(contextA, "INVALID"),
    /Invalid category movement type/,
  );
  console.log("PASS category movement type is validated strictly");

  const sharingRead = await getSharingRules.getSharingRulesTool(contextA);
  assert.equal(sharingRead[0].id, "rule-1");
  assert.equal(
    operations.find(({ type }) => type === "sharing-rule-read").context
      .householdId,
    householdA,
  );
  console.log("PASS get_sharing_rules delegates controlled context");

  mockInterpretation = {
    kind: "GET_EXPENSES",
    filters: { memberId: memberA },
  };
  const conversationalExpenses = await conversation.processAgentMessage(
    { ...contextA, conversationKey: "agent-read-expenses" },
    { message: "Muéstrame mis gastos" },
  );
  assert.equal(conversationalExpenses.type, "READ_RESULT");
  assert.equal(conversationalExpenses.operation, "GET_EXPENSES");
  assert.equal(
    operations.filter(({ type }) => type === "expense-list").at(-1).context
      .householdId,
    householdA,
  );
  console.log("PASS textual Expense query selects get_expenses");

  mockInterpretation = {
    kind: "GET_INCOMES",
    filters: { categoryId: "category-1" },
  };
  const conversationalIncomes = await conversation.processAgentMessage(
    { ...contextA, conversationKey: "agent-read-incomes" },
    { message: "Muéstrame mis ingresos" },
  );
  assert.equal(conversationalIncomes.type, "READ_RESULT");
  assert.equal(conversationalIncomes.operation, "GET_INCOMES");
  console.log("PASS textual Income query selects get_incomes");

  mockInterpretation = { kind: "GET_BALANCE" };
  const conversationalBalance = await conversation.processAgentMessage(
    { ...contextA, conversationKey: "agent-read-balance" },
    { message: "¿Cuál es mi balance?" },
  );
  assert.equal(conversationalBalance.type, "READ_RESULT");
  assert.equal(conversationalBalance.operation, "GET_BALANCE");
  console.log("PASS textual Balance query selects get_balance");

  mockInterpretation = { kind: "GET_CATEGORIES" };
  const conversationalCategories = await conversation.processAgentMessage(
    { ...contextA, conversationKey: "agent-read-categories" },
    { message: "Lista las categorías" },
  );
  assert.equal(conversationalCategories.type, "READ_RESULT");
  assert.equal(conversationalCategories.operation, "GET_CATEGORIES");
  console.log("PASS textual Category query selects get_categories");

  mockInterpretation = { kind: "GET_SHARING_RULES" };
  const conversationalRules = await conversation.processAgentMessage(
    { ...contextA, conversationKey: "agent-read-rules" },
    { message: "Lista las reglas de reparto" },
  );
  assert.equal(conversationalRules.type, "READ_RESULT");
  assert.equal(conversationalRules.operation, "GET_SHARING_RULES");
  console.log("PASS textual Sharing Rules query selects get_sharing_rules");

  mockInterpretation = {
    kind: "CREATE_INCOME",
    amount: "125",
    incomeDate: "2026-08-12",
    description: "Bonus",
    merchant: null,
    totalAmount: null,
    expenseDate: null,
    paidBySelf: null,
    categoryName: "Food",
  };
  const conversationalIncomeProposal = await conversation.processAgentMessage(
    { ...contextA, conversationKey: "agent-income-text" },
    { message: "Recibí un bonus de 125" },
  );
  assert.equal(conversationalIncomeProposal.type, "PROPOSAL_CREATED");
  const beforeConversationalIncomeCount = createdIncomes.length;
  assert.equal(createdIncomes.length, beforeConversationalIncomeCount);
  console.log("PASS textual Income creation proposes without writing");

  const conversationalIncomeRejected = await conversation.processAgentMessage(
    { ...contextA, conversationKey: "agent-income-text" },
    { message: "no", proposalId: conversationalIncomeProposal.proposalId },
  );
  assert.equal(conversationalIncomeRejected.type, "REJECTED");
  assert.equal(createdIncomes.length, beforeConversationalIncomeCount);
  console.log("PASS textual Income rejection does not write");

  mockInterpretation = {
    kind: "CREATE_INCOME",
    amount: "3000000",
    incomeDate: "2026-08-16",
    description: "Salario",
    categoryName: "Sueldo mensual",
  };
  const directIncomeContext = {
    ...contextA,
    conversationKey: "agent-direct-income-complete",
  };
  const beforeDirectIncomeProposalCount = proposals.length;
  const beforeDirectIncomeCreatedCount = createdIncomes.length;
  const directIncomeProposal = await conversation.processAgentMessage(
    directIncomeContext,
    { message: "Recibí un sueldo mensual de 3000000 el 16/08/2026" },
  );
  assert.equal(directIncomeProposal.type, "PROPOSAL_CREATED");
  assert.equal(directIncomeProposal.operationType, "CREATE_INCOME");
  assert.deepEqual(directIncomeProposal.payload.income, {
    amount: 3000000,
    incomeDate: "2026-08-16",
    description: "Salario",
    categoryId: "category-income-salary",
    categoryPath: "Salario → Sueldo mensual",
    memberId: contextA.actorMemberId,
  });
  assert.equal("householdId" in directIncomeProposal, false);
  assert.equal("conversationKey" in directIncomeProposal, false);
  assert.equal("draftId" in directIncomeProposal.payload.income, false);
  assert.equal(proposals.length, beforeDirectIncomeProposalCount + 1);
  assert.equal(createdIncomes.length, beforeDirectIncomeCreatedCount);
  const directIncomeStored = proposals.find(
    (row) => row.id === directIncomeProposal.proposalId,
  );
  assert.equal(directIncomeStored.payload.income.amount, 3000000);
  assert.equal(directIncomeStored.payload.income.incomeDate, "2026-08-16");
  assert.equal(directIncomeStored.payload.income.description, "Salario");
  assert.equal(directIncomeStored.payload.income.categoryId, "category-income-salary");
  const directIncomeConfirmation = await conversation.processAgentMessage(
    directIncomeContext,
    { message: "sí" },
  );
  assert.equal(directIncomeConfirmation.type, "CONFIRMED");
  assert.equal(createdIncomes.length, beforeDirectIncomeCreatedCount + 1);
  assert.equal(createdIncomes.at(-1).input.amount, 3000000);
  console.log(
    "PASS direct CREATE_INCOME reaches PendingProposal and writes only after confirmation",
  );

  mockInterpretation = {
    kind: "CREATE_INCOME",
    amount: "2750000",
    incomeDate: "2026-08-20",
    description: "Salario de agosto",
    categoryName: null,
  };
  const incomeWithoutCategoryContext = {
    ...contextA,
    conversationKey: "agent-income-complete-without-category",
  };
  const beforeIncomeWithoutCategoryProposals = proposals.length;
  const beforeIncomeWithoutCategoryCount = createdIncomes.length;
  const categoryReadsBeforeUncategorizedIncome = operations.filter(
    ({ type }) => type === "category-hierarchical-read",
  ).length;
  const completeIncomeWithoutCategory =
    await conversation.processAgentMessage(incomeWithoutCategoryContext, {
      message: "Recibí 2750000 el 20 de agosto de 2026, salario de agosto",
    });
  assert.equal(completeIncomeWithoutCategory.type, "CLARIFICATION_REQUIRED");
  assert.deepEqual(completeIncomeWithoutCategory.missingFields, ["categoryId"]);
  const categorizedIncomeWithoutCategory = await finishRequiredCategory(incomeWithoutCategoryContext, completeIncomeWithoutCategory, "Salario", "Sueldo mensual");
  assert.equal(categorizedIncomeWithoutCategory.type, "PROPOSAL_CREATED");
  assert.equal(categorizedIncomeWithoutCategory.payload.income.categoryId, "category-income-salary");
  assert.equal(proposals.length, beforeIncomeWithoutCategoryProposals + 1);
  assert.ok(operations.filter(({ type }) => type === "category-hierarchical-read").length > categoryReadsBeforeUncategorizedIncome);
  assert.equal(createdIncomes.length, beforeIncomeWithoutCategoryCount);
  const completeIncomeCategoryStoredProposal = proposals.find(
    (row) => row.id === categorizedIncomeWithoutCategory.proposalId,
  );
  assert.equal(
    completeIncomeCategoryStoredProposal.payload.income.amount,
    2750000,
  );
  assert.equal(
    completeIncomeCategoryStoredProposal.payload.income.incomeDate,
    "2026-08-20",
  );
  assert.equal(
    completeIncomeCategoryStoredProposal.payload.income.description,
    "Salario de agosto",
  );
  assert.equal(createdIncomes.length, beforeIncomeWithoutCategoryCount);
  const completeIncomeCategoryConfirmation =
    await conversation.processAgentMessage(incomeWithoutCategoryContext, {
      message: "sí",
    });
  assert.equal(completeIncomeCategoryConfirmation.type, "CONFIRMED");
  assert.equal(createdIncomes.length, beforeIncomeWithoutCategoryCount + 1);
  assert.equal(createdIncomes.at(-1).input.amount, 2750000);
  assert.equal(createdIncomes.at(-1).input.categoryId, "category-income-salary");
  console.log(
    "PASS complete CREATE_INCOME requires a category before confirmation",
  );

  mockInterpretation = {
    kind: "CREATE_INCOME",
    amount: "1500000",
    incomeDate: null,
    description: "Salario",
    categoryName: "Ingreso de salario",
  };
  const completeSalaryMacroContext = {
    ...contextA,
    conversationKey: "agent-income-complete-salary-macro",
  };
  const completeSalaryMacro = await conversation.processAgentMessage(
    completeSalaryMacroContext,
    { message: "Recibí un millón y medio de salario" },
  );
  assert.equal(completeSalaryMacro.type, "CLARIFICATION_REQUIRED");
  assert.deepEqual(completeSalaryMacro.missingFields, ["categoryId"]);
  assert.match(completeSalaryMacro.message, /categoría principal Salario/);
  assert.match(completeSalaryMacro.message, /Sueldo mensual/);
  assert.doesNotMatch(completeSalaryMacro.message, /Ingresos por Capital/);
  assert.doesNotMatch(completeSalaryMacro.message, /No tengo esa categoría disponible/);
  const completeSalaryMacroDraft = categoryDrafts.find(
    (row) => row.conversation_key === completeSalaryMacroContext.conversationKey,
  );
  assert.equal(completeSalaryMacroDraft.status, "AWAITING_CATEGORY");
  assert.equal(completeSalaryMacroDraft.payload.selectedMacroId, "income-salary");
  assert.equal(
    completeSalaryMacroDraft.payload.income.incomeDate,
    bogotaDate(),
  );
  assert.equal(completeSalaryMacroDraft.payload.income.description, "Salario");
  await conversation.processAgentMessage(completeSalaryMacroContext, {
    message: "cancelar",
  });
  console.log(
    "PASS complete CREATE_INCOME derives a mentioned salary macro",
  );

  mockInterpretation = {
    kind: "CREATE_INCOME",
    amount: "200000",
    incomeDate: "2026-08-20",
    description: "Subsidio",
    categoryName: "Household",
  };
  const incomeMacroContext = {
    ...contextA,
    conversationKey: "agent-income-macro-initial-selection",
  };
  const incomeMacroReply = await conversation.processAgentMessage(
    incomeMacroContext,
    { message: "Recibí 200000 por subsidio" },
  );
  assert.equal(incomeMacroReply.type, "CLARIFICATION_REQUIRED");
  assert.match(incomeMacroReply.message, /microcategoría/);
  const incomeMacroDraft = categoryDrafts.find(
    (row) => row.conversation_key === incomeMacroContext.conversationKey,
  );
  assert.equal(incomeMacroDraft.payload.selectedMacroId, "Household");
  assert.ok(incomeMacroReply.options.some(({ name }) => name.includes("Food")));
  const incomeMacroProposal = await conversation.processAgentMessage(
    incomeMacroContext,
    { message: "Food" },
  );
  assert.equal(incomeMacroProposal.type, "PROPOSAL_CREATED");
  await conversation.processAgentMessage(incomeMacroContext, {
    message: "no",
  });
  console.log(
    "PASS initial income macro selection preserves details and narrows micro options",
  );

  mockInterpretation = {
    kind: "CREATE_INCOME",
    amount: "3000000",
    incomeDate: null,
    description: null,
    categoryName: "Ingreso",
  };
  const missingIncomeDateContext = {
    ...contextA,
    conversationKey: "agent-direct-income-missing-date",
  };
  const beforeMissingIncomeDateProposals = proposals.length;
  const beforeMissingIncomeDateIncomes = createdIncomes.length;
  const missingIncomeDate = await conversation.processAgentMessage(
    missingIncomeDateContext,
    { message: "Recibí un salario de 3000000" },
  );
  assert.equal(missingIncomeDate.type, "CLARIFICATION_REQUIRED");
  assert.deepEqual(missingIncomeDate.missingFields, ["description"]);
  const missingIncomeDateDraft = categoryDrafts.find(
    (row) => row.conversation_key === missingIncomeDateContext.conversationKey,
  );
  assert.equal(missingIncomeDateDraft.status, "AWAITING_DETAILS");
  assert.equal(
    missingIncomeDateDraft.payload.date,
    bogotaDate(),
  );
  assert.equal(missingIncomeDateDraft.payload.dateProvided, false);
  assert.equal(missingIncomeDateDraft.payload.description, null);
  assert.equal(missingIncomeDateDraft.payload.categoryName, "Salario");
  assert.equal(proposals.length, beforeMissingIncomeDateProposals);
  assert.equal(createdIncomes.length, beforeMissingIncomeDateIncomes);
  const describedIncome = await conversation.processAgentMessage(
    missingIncomeDateContext,
    { message: "Nómina de octubre" },
    async () => {
      throw new Error("OpenAI must not receive persisted income details");
    },
  );
  assert.equal(describedIncome.type, "CLARIFICATION_REQUIRED");
  assert.deepEqual(describedIncome.missingFields, ["categoryId"]);
  assert.match(describedIncome.message, /Sueldo mensual/);
  assert.doesNotMatch(describedIncome.message, /Ingresos por Capital/);
  await conversation.processAgentMessage(missingIncomeDateContext, {
    message: "cancelar",
  });
  mockInterpretation = {
    ...mockInterpretation,
    incomeDate: "2025-01-01",
  };
  const retriedMissingIncomeDate = await conversation.processAgentMessage(
    missingIncomeDateContext,
    { message: "Recibí un salario de 3000000" },
  );
  assert.equal(retriedMissingIncomeDate.type, "CLARIFICATION_REQUIRED");
  assert.deepEqual(retriedMissingIncomeDate.missingFields, ["description"]);
  const retriedIncomeDraft = categoryDrafts.find(
    (row) => row.conversation_key === missingIncomeDateContext.conversationKey,
  );
  assert.equal(
    retriedIncomeDraft.payload.date,
    bogotaDate(),
  );
  assert.equal(retriedIncomeDraft.payload.dateProvided, false);
  assert.equal(retriedIncomeDraft.payload.categoryName, "Salario");
  await conversation.processAgentMessage(missingIncomeDateContext, {
    message: "cancelar",
  });
  console.log(
    "PASS CREATE_INCOME derives the salary macro and defaults its date after cancellation",
  );

  mockInterpretation = {
    kind: "CREATE_INCOME",
    amount: "3000000",
    incomeDate: "2026-08-16",
    description: null,
    categoryName: "Food",
  };
  const missingIncomeDescriptionContext = {
    ...contextA,
    conversationKey: "agent-direct-income-missing-description",
  };
  const beforeMissingIncomeDescriptionProposals = proposals.length;
  const beforeMissingIncomeDescriptionIncomes = createdIncomes.length;
  const missingIncomeDescription = await conversation.processAgentMessage(
    missingIncomeDescriptionContext,
    { message: "Recibí un salario de 3000000" },
  );
  assert.equal(missingIncomeDescription.type, "CLARIFICATION_REQUIRED");
  assert.deepEqual(missingIncomeDescription.missingFields, ["description"]);
  assert.equal(proposals.length, beforeMissingIncomeDescriptionProposals);
  const describedCategorizedIncome = await conversation.processAgentMessage(
    missingIncomeDescriptionContext,
    { message: "Ingreso de prueba" },
    async () => {
      throw new Error("OpenAI must not receive persisted income details");
    },
  );
  const completedCategorizedIncome =
    describedCategorizedIncome.type === "CLARIFICATION_REQUIRED"
      ? await finishRequiredCategory(
          missingIncomeDescriptionContext,
          describedCategorizedIncome,
          "Household",
          "Food",
        )
      : describedCategorizedIncome;
  assert.equal(completedCategorizedIncome.type, "PROPOSAL_CREATED");
  assert.equal(
    completedCategorizedIncome.payload.income.description,
    "Ingreso de prueba",
  );
  assert.equal(
    completedCategorizedIncome.payload.income.categoryId,
    "category-1",
  );
  assert.equal(proposals.length, beforeMissingIncomeDescriptionProposals + 1);
  assert.equal(createdIncomes.length, beforeMissingIncomeDescriptionIncomes);
  await conversation.processAgentMessage(missingIncomeDescriptionContext, {
    message: "no",
  });
  console.log(
    "PASS CREATE_INCOME keeps its category clue separate from the required description",
  );

  mockInterpretation = {
    kind: "CREATE_INCOME",
    amount: null,
    incomeDate: null,
    description: null,
    categoryName: null,
  };
  const incompleteIncomeContext = {
    ...contextA,
    conversationKey: "agent-direct-income-incomplete",
  };
  const beforeIncompleteIncomeProposals = proposals.length;
  const beforeIncompleteIncomeCount = createdIncomes.length;
  const incompleteIncome = await conversation.processAgentMessage(
    incompleteIncomeContext,
    { message: "Recibí algo" },
  );
  assert.equal(incompleteIncome.type, "CLARIFICATION_REQUIRED");
  assert.deepEqual(incompleteIncome.missingFields, [
    "amount",
    "description",
  ]);
  assert.match(incompleteIncome.message, /ingreso/);
  assert.doesNotMatch(incompleteIncome.message, /gasto/);
  assert.equal(proposals.length, beforeIncompleteIncomeProposals);
  assert.equal(createdIncomes.length, beforeIncompleteIncomeCount);
  const incompleteIncomeDraft = categoryDrafts.find(
    (row) => row.conversation_key === incompleteIncomeContext.conversationKey,
  );
  assert.equal(incompleteIncomeDraft.status, "AWAITING_DETAILS");
  assert.equal(incompleteIncomeDraft.operation_type, "CREATE_INCOME");
  assert.equal(incompleteIncomeDraft.payload.amount, null);
  assert.equal(
    incompleteIncomeDraft.payload.date,
    bogotaDate(),
  );
  console.log("PASS fully incomplete CREATE_INCOME remains non-financially persistent");

  mockInterpretation = {
    kind: "CREATE_INCOME",
    amount: "3000000",
    incomeDate: null,
    description: null,
    categoryName: null,
  };
  const incomeDetailsContext = {
    ...contextA,
    conversationKey: "agent-income-details-continuation",
  };
  const beforeIncomeDetailsProposals = proposals.length;
  const beforeIncomeDetailsIncomes = createdIncomes.length;
  const incomeDetailsInitial = await conversation.processAgentMessage(
    incomeDetailsContext,
    { message: "Recibí un salario de 3000000" },
  );
  assert.equal(incomeDetailsInitial.type, "CLARIFICATION_REQUIRED");
  assert.deepEqual(incomeDetailsInitial.missingFields, ["description"]);
  const incomeDetailsDraft = categoryDrafts.find(
    (row) => row.conversation_key === incomeDetailsContext.conversationKey,
  );
  assert.equal(incomeDetailsDraft.status, "AWAITING_DETAILS");
  assert.equal(incomeDetailsDraft.operation_type, "CREATE_INCOME");
  assert.equal(incomeDetailsDraft.payload.amount, "3000000");
  const incomeDetailsCompleted = await conversation.processAgentMessage(
    incomeDetailsContext,
    { message: "salario" },
    async () => {
      throw new Error("OpenAI must not receive persisted income details");
    },
  );
  const categorizedIncompleteIncomeDetails = await finishRequiredCategory(incomeDetailsContext, incomeDetailsCompleted, "Salario", "Sueldo mensual");
  assert.equal(categorizedIncompleteIncomeDetails.type, "PROPOSAL_CREATED");
  assert.equal(categorizedIncompleteIncomeDetails.payload.income.categoryId, "category-income-salary");
  assert.equal(proposals.length, beforeIncomeDetailsProposals + 1);
  assert.equal(createdIncomes.length, beforeIncomeDetailsIncomes);
  const incomeDetailsStoredProposal = proposals.find(
    (row) => row.id === categorizedIncompleteIncomeDetails.proposalId,
  );
  assert.equal(incomeDetailsStoredProposal.payload.income.amount, 3000000);
  assert.equal(incomeDetailsStoredProposal.payload.income.categoryId, "category-income-salary");
  assert.equal(
    incomeDetailsStoredProposal.payload.income.incomeDate,
    bogotaDate(),
  );
  assert.equal(incomeDetailsStoredProposal.payload.income.description, "salario");
  assert.equal(createdIncomes.length, beforeIncomeDetailsIncomes);
  const incomeDetailsConfirmation = await conversation.processAgentMessage(
    incomeDetailsContext,
    { message: "sí" },
  );
  assert.equal(incomeDetailsConfirmation.type, "CONFIRMED");
  assert.equal(createdIncomes.length, beforeIncomeDetailsIncomes + 1);
  assert.equal(createdIncomes.at(-1).input.amount, 3000000);
  assert.equal(createdIncomes.at(-1).input.categoryId, "category-income-salary");
  const repeatedIncomeDetailsConfirmation = await conversation.processAgentMessage(
    incomeDetailsContext,
    { message: "sí" },
  );
  assert.equal(repeatedIncomeDetailsConfirmation.type, "CONFIRMED");
  assert.equal(
    repeatedIncomeDetailsConfirmation.expenseId ??
      repeatedIncomeDetailsConfirmation.incomeId,
    incomeDetailsConfirmation.incomeId,
  );
  assert.equal(createdIncomes.length, beforeIncomeDetailsIncomes + 1);
  console.log(
    "PASS incomplete CREATE_INCOME preserves amount through category selection and confirmation",
  );

  mockInterpretation = {
    kind: "CREATE_INCOME",
    amount: null,
    incomeDate: null,
    description: null,
    categoryName: null,
  };
  const multiFieldIncomeContext = {
    ...contextA,
    conversationKey: "agent-income-multi-field-details",
  };
  const multiFieldIncomeInitial = await conversation.processAgentMessage(
    multiFieldIncomeContext,
    { message: "Recibí un ingreso" },
  );
  assert.deepEqual(multiFieldIncomeInitial.missingFields, [
    "amount",
    "description",
  ]);
  const multiFieldIncomeCompleted = await conversation.processAgentMessage(
    multiFieldIncomeContext,
    { message: "3000000, hoy, salario" },
    async () => {
      throw new Error("OpenAI must not receive multi-field draft details");
    },
  );
  const categorizedMultiFieldIncome = await finishRequiredCategory(multiFieldIncomeContext, multiFieldIncomeCompleted, "Salario", "Sueldo mensual");
  assert.equal(categorizedMultiFieldIncome.type, "PROPOSAL_CREATED");
  assert.equal(categorizedMultiFieldIncome.payload.income.categoryId, "category-income-salary");
  const multiFieldIncomeProposal = proposals.find(
    (row) => row.id === categorizedMultiFieldIncome.proposalId,
  );
  assert.equal(multiFieldIncomeProposal.payload.income.amount, 3000000);
  assert.equal(multiFieldIncomeProposal.payload.income.categoryId, "category-income-salary");
  assert.equal(
    multiFieldIncomeProposal.payload.income.incomeDate,
    bogotaDate(),
  );
  assert.equal(multiFieldIncomeProposal.payload.income.description, "salario");
  await conversation.processAgentMessage(multiFieldIncomeContext, {
    message: "no",
  });
  console.log("PASS multi-field income details merge in one turn");

  mockInterpretation = {
    kind: "CREATE_INCOME",
    amount: "500000",
    incomeDate: "hoy",
    description: "Honorarios",
    categoryName: "Food",
  };
  const naturalIncomeDateContext = {
    ...contextA,
    conversationKey: "agent-direct-income-natural-date",
  };
  const naturalIncomeDateProposal = await conversation.processAgentMessage(
    naturalIncomeDateContext,
    { message: "Recibí honorarios" },
  );
  const categorizedNaturalDateIncome = naturalIncomeDateProposal.type === "CLARIFICATION_REQUIRED"
    ? await finishRequiredCategory(naturalIncomeDateContext, naturalIncomeDateProposal, "Household", "Food")
    : naturalIncomeDateProposal;
  assert.equal(categorizedNaturalDateIncome.type, "PROPOSAL_CREATED");
  const naturalIncomeDateStored = proposals.find(
    (row) => row.id === categorizedNaturalDateIncome.proposalId,
  );
  assert.equal(
    naturalIncomeDateStored.payload.income.incomeDate,
    bogotaDate(),
  );
  await conversation.processAgentMessage(naturalIncomeDateContext, {
    message: "no",
  });
  console.log("PASS direct CREATE_INCOME normalizes natural dates");

  const validConversationalIncomeDates = [
    ["03/09/2026", "2026-09-03"],
    ["31/12/2026", "2026-12-31"],
    ["01/01/2027", "2027-01-01"],
  ];
  for (const [inputDate, expectedDate] of validConversationalIncomeDates) {
    mockInterpretation = {
      kind: "CREATE_INCOME",
      amount: "357000",
      incomeDate: inputDate,
      description: "Subsidio Sismo",
      categoryName: "Food",
    };
    const conversationalDateContext = {
      ...contextA,
      conversationKey: `agent-income-date-${inputDate.replaceAll("/", "-")}`,
    };
    const conversationalDateProposal = await conversation.processAgentMessage(
      conversationalDateContext,
      { message: `Recibí un ingreso el ${inputDate}` },
    );
    const categorizedDateProposal = conversationalDateProposal.type === "CLARIFICATION_REQUIRED"
      ? await finishRequiredCategory(conversationalDateContext, conversationalDateProposal, "Household", "Food")
      : conversationalDateProposal;
    assert.equal(categorizedDateProposal.type, "PROPOSAL_CREATED");
    const conversationalDateStored = proposals.find(
      (row) => row.id === categorizedDateProposal.proposalId,
    );
    assert.equal(
      conversationalDateStored.payload.income.incomeDate,
      expectedDate,
    );
    await conversation.processAgentMessage(conversationalDateContext, {
      message: "no",
    });
  }
  console.log("PASS CREATE_INCOME normalizes valid DD/MM/YYYY dates");

  mockInterpretation = {
    kind: "CREATE_INCOME",
    amount: null,
    incomeDate: null,
    description: "Subsidio Sismo",
    categoryName: null,
  };
  const labeledConversationalDateContext = {
    ...contextA,
    conversationKey: "agent-income-labeled-date-continuation",
  };
  const labeledDateInitial = await conversation.processAgentMessage(
    labeledConversationalDateContext,
    { message: "Recibí un ingreso por concepto de Subsidio Sismo" },
  );
  assert.deepEqual(labeledDateInitial.missingFields, ["amount"]);
  const labeledDateCompleted = await conversation.processAgentMessage(
    labeledConversationalDateContext,
    { message: "Monto: 357000\nFecha: 03/09/2026" },
    async () => {
      throw new Error("OpenAI must not receive labeled draft details");
    },
  );
  const categorizedLabeledDate = await finishRequiredCategory(labeledConversationalDateContext, labeledDateCompleted, "Household", "Food");
  assert.equal(categorizedLabeledDate.type, "PROPOSAL_CREATED");
  assert.equal(categorizedLabeledDate.payload.income.categoryId, "category-1");
  const labeledDateProposal = proposals.find(
    (row) => row.id === categorizedLabeledDate.proposalId,
  );
  assert.equal(labeledDateProposal.payload.income.amount, 357000);
  assert.equal(labeledDateProposal.payload.income.categoryId, "category-1");
  assert.equal(labeledDateProposal.payload.income.incomeDate, "2026-09-03");
  assert.equal(labeledDateProposal.payload.income.description, "Subsidio Sismo");
  await conversation.processAgentMessage(labeledConversationalDateContext, {
    message: "no",
  });
  console.log("PASS labeled DD/MM/YYYY details complete income draft date");

  const invalidConversationalIncomeDates = [
    "03/09/206",
    "31/02/2026",
    "00/09/2026",
    "03/13/2026",
    "03/09/26",
    "2026-02-31",
  ];
  for (const [index, invalidDate] of invalidConversationalIncomeDates.entries()) {
    mockInterpretation = {
      kind: "CREATE_INCOME",
      amount: "357000",
      incomeDate: invalidDate,
      description: "Subsidio Sismo",
      categoryName: null,
    };
    const invalidDateContext = {
      ...contextA,
      conversationKey: `agent-income-invalid-date-${index}`,
    };
    const invalidDateInitial = await conversation.processAgentMessage(
      invalidDateContext,
      { message: `Recibí un ingreso de 357000 el ${invalidDate}` },
    );
    assert.deepEqual(invalidDateInitial.missingFields, ["incomeDate"]);
    const invalidDateDraft = categoryDrafts.find(
      (row) => row.conversation_key === invalidDateContext.conversationKey,
    );
    const proposalsBeforeInvalidDate = proposals.length;
    const incomesBeforeInvalidDate = createdIncomes.length;
    assert.equal(invalidDateDraft.status, "AWAITING_DETAILS");
    assert.equal(invalidDateDraft.payload.date, null);
    assert.equal(proposals.length, proposalsBeforeInvalidDate);
    assert.equal(createdIncomes.length, incomesBeforeInvalidDate);
    await conversation.processAgentMessage(invalidDateContext, {
      message: "cancelar",
    });
  }
  console.log("PASS invalid conversational income dates stay in details");

  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Comercio de prueba",
    description: "Compra de prueba",
    totalAmount: "120000",
    expenseDate: "03/09/2026",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: "Food",
  };
  const expenseConversationalDateContext = {
    ...contextA,
    conversationKey: "agent-expense-conversational-date-regression",
  };
  const expenseConversationalDateProposal =
    await conversation.processAgentMessage(expenseConversationalDateContext, {
      message: "Gasté 120000 el 03/09/2026, todo para mí",
    });
  const categorizedExpenseDateProposal = expenseConversationalDateProposal.type === "CLARIFICATION_REQUIRED"
    ? await finishRequiredCategory(expenseConversationalDateContext, expenseConversationalDateProposal, "Household", "Food")
    : expenseConversationalDateProposal;
  assert.equal(categorizedExpenseDateProposal.type, "PROPOSAL_CREATED");
  const expenseConversationalDateStored = proposals.find(
    (row) => row.id === categorizedExpenseDateProposal.proposalId,
  );
  assert.equal(
    expenseConversationalDateStored.payload.expense.expenseDate,
    "2026-09-03",
  );
  await conversation.processAgentMessage(expenseConversationalDateContext, {
    message: "no",
  });
  console.log("PASS Expense conversational date normalization regression");

  const reportedIncomePhrases = [
    "Recibí un salario de 3000000",
    "Me consignaron 3000000",
    "Recibí honorarios",
    "Entró un ingreso de 500000",
  ];
  for (const [index, phrase] of reportedIncomePhrases.entries()) {
    mockInterpretation = {
      kind: "CREATE_INCOME",
      amount: "500000",
      incomeDate: "2026-08-16",
      description: "Ingreso de prueba",
      categoryName: "Food",
    };
    const phraseContext = {
      ...contextA,
      conversationKey: `agent-reported-income-phrase-${index}`,
    };
    const beforePhraseIncomes = createdIncomes.length;
    const phraseResult = await conversation.processAgentMessage(
      phraseContext,
      { message: phrase },
    );
    const categorizedPhraseResult = phraseResult.type === "CLARIFICATION_REQUIRED"
      ? await finishRequiredCategory(phraseContext, phraseResult, index === 0 ? "Salario" : "Household", index === 0 ? "Sueldo mensual" : "Food")
      : phraseResult;
    assert.equal(categorizedPhraseResult.type, "PROPOSAL_CREATED");
    assert.equal(createdIncomes.length, beforePhraseIncomes);
    await conversation.processAgentMessage(phraseContext, { message: "no" });
  }
  console.log(
    "PASS reported Income phrases exercise the flow with a controlled CREATE_INCOME result",
  );

  const correctionContext = {
    ...contextA,
    conversationKey: "agent-pending-correction-flow",
  };
  const correctionExpenseBefore = createdExpenses.length;
  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Éxito",
    description: "Compra original",
    totalAmount: "50000",
    expenseDate: "2026-09-14",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: "Food",
  };
  const correctionProposal = await conversation.processAgentMessage(
    correctionContext,
    { message: "Pagué 50000 en Éxito, todo para mí" },
  );
  assert.equal(correctionProposal.type, "PROPOSAL_CREATED");
  const correctionStored = proposals.find(
    (row) => row.id === correctionProposal.proposalId,
  );
  assert.ok(correctionStored);
  const correctionProposalId = correctionStored.id;
  const correctionDraft = {
    id: "63000000-0000-4000-8000-000000000001",
    household_id: correctionContext.householdId,
    actor_member_id: correctionContext.actorMemberId,
    conversation_key: correctionContext.conversationKey,
    operation_type: "CREATE_EXPENSE",
    status: "AWAITING_DETAILS",
    payload: {
      amount: "50000",
      date: "2026-09-14",
      merchant: "Éxito",
      description: "Compra original",
      paidBySelf: true,
      paidByMemberName: null,
      categoryName: "Food",
    },
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  categoryDrafts.push(correctionDraft);
  const correctionDraftSnapshot = JSON.stringify(correctionDraft);
  const correctionCases = [
    ["fueron 70000", "amount", "70000"],
    ["en realidad fue 2026-09-15", "date", "2026-09-15"],
    ["era mercado de septiembre", "description", "mercado de septiembre"],
    ["la categoría correcta es Vivienda", "category", "Vivienda"],
    ["pagó Alejandra", "payer", "Alejandra"],
  ];
  for (const [message, field, value] of correctionCases) {
    mockInterpretation = { kind: "CORRECTION", field, value };
    const updated = await conversation.processAgentMessage(correctionContext, {
      message,
    });
    assert.equal(updated.type, "PROPOSAL_UPDATED");
    assert.equal(updated.proposalId, correctionProposalId);
    assert.equal(updated.operationType, "CREATE_EXPENSE");
    assert.equal(updated.payload.actorMemberId, correctionContext.actorMemberId);
    assert.equal(updated.payload.source, correctionContext.source);
    assert.equal(updated.payload.expense.merchant, "Éxito");
    if (field === "amount") assert.equal(updated.payload.expense.totalAmount, 70000);
    if (field === "date") assert.equal(updated.payload.expense.expenseDate, "2026-09-15");
    if (field === "description") {
      assert.equal(updated.payload.expense.description, "mercado de septiembre");
    }
    if (field === "category") {
      assert.equal(updated.payload.expense.categoryId, "category-vivienda");
    }
    if (field === "payer") {
      assert.equal(updated.payload.expense.paidByMemberId, memberB);
    }
    assert.equal(updated.status, "AWAITING_CONFIRMATION");
    assert.equal(createdExpenses.length, correctionExpenseBefore);
    assert.equal(JSON.stringify(correctionDraft), correctionDraftSnapshot);
  }
  mockInterpretation = { kind: "CORRECTION", field: "amount", value: "80000" };
  const negatedCorrection = await conversation.processAgentMessage(
    correctionContext,
    { message: "No, fueron 80000" },
  );
  assert.equal(negatedCorrection.type, "PROPOSAL_UPDATED");
  assert.equal(negatedCorrection.proposalId, correctionProposalId);
  assert.equal(negatedCorrection.payload.expense.totalAmount, 80000);
  const macroCorrectionContext = {
    ...contextA,
    conversationKey: "agent-pending-macro-correction",
  };
  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Macro Correction Market",
    description: "Original macro correction",
    totalAmount: "80000",
    expenseDate: "2026-09-14",
    paidBySelf: true,
    categoryName: "Food",
  };
  const macroCorrectionProposal = await tool.createExpenseTool(
    macroCorrectionContext,
    {
      paidByMemberId: memberA,
      totalAmount: 80000,
      expenseDate: "2026-09-14",
      description: "Original macro correction",
      categoryId: "category-1",
      splits: [{ householdMemberId: memberA, percentage: 100 }],
    },
  );
  const categoryBeforeMacroCorrection = "category-1";
  mockInterpretation = { kind: "CORRECTION", field: "category", value: "Mobility" };
  const proposalMacroCorrection = await conversation.processAgentMessage(
    macroCorrectionContext,
    { message: "Cámbialo a Transporte" },
  );
  assert.equal(proposalMacroCorrection.type, "CLARIFICATION_REQUIRED");
  assert.match(proposalMacroCorrection.message, /Mobility → Transporte/);
  assert.equal(
    proposals.find((row) => row.id === macroCorrectionProposal.proposalId).payload.expense.categoryId,
    categoryBeforeMacroCorrection,
  );
  mockInterpretation = { kind: "CORRECTION", field: "category", value: "Transporte" };
  const proposalMicroCorrection = await conversation.processAgentMessage(
    macroCorrectionContext,
    { message: "Transporte" },
  );
  assert.equal(proposalMicroCorrection.type, "PROPOSAL_UPDATED");
  assert.equal(proposalMicroCorrection.proposalId, macroCorrectionProposal.proposalId);
  assert.equal(proposalMicroCorrection.payload.expense.categoryId, "category-transporte");
  assert.equal(createdExpenses.length, correctionExpenseBefore);
  await conversation.processAgentMessage(macroCorrectionContext, { message: "no" });
  const correctionConfirmed = await conversation.processAgentMessage(
    correctionContext,
    { message: "sí" },
  );
  assert.equal(correctionConfirmed.type, "CONFIRMED");
  assert.equal(createdExpenses.length, correctionExpenseBefore + 1);
  assert.equal(createdExpenses.at(-1).input.totalAmount, 80000);
  assert.equal(createdExpenses.at(-1).input.paidByMemberId, memberB);
  assert.equal(createdExpenses.at(-1).input.categoryId, "category-vivienda");
  assert.equal(
    categoryDrafts.some((row) => row.id === correctionDraft.id),
    true,
  );
  assert.equal(
    proposals.find((row) => row.id === correctionProposalId)?.status,
    "COMPLETED",
  );
  console.log(
    "PASS expense correction updates one proposal, preserves draft and confirms once",
  );

  const rejectionCorrectionContext = {
    ...contextA,
    conversationKey: "agent-pending-correction-rejection",
  };
  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Mercado",
    description: "Original",
    totalAmount: "25000",
    expenseDate: "2026-09-14",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: "Food",
  };
  const rejectionCorrectionProposal = await conversation.processAgentMessage(
    rejectionCorrectionContext,
    { message: "Pagué 25000 en Mercado, todo para mí" },
  );
  mockInterpretation = {
    kind: "CORRECTION",
    field: "description",
    value: "Compra cancelada",
  };
  const rejectedCorrection = await conversation.processAgentMessage(
    rejectionCorrectionContext,
    { message: "era compra cancelada" },
  );
  assert.equal(rejectedCorrection.type, "PROPOSAL_UPDATED");
  const beforeCorrectionRejectionExpenses = createdExpenses.length;
  const rejectedAfterCorrection = await conversation.processAgentMessage(
    rejectionCorrectionContext,
    { message: "no" },
  );
  assert.equal(rejectedAfterCorrection.type, "REJECTED");
  assert.equal(createdExpenses.length, beforeCorrectionRejectionExpenses);
  assert.equal(
    proposals.find((row) => row.id === rejectionCorrectionProposal.proposalId)
      ?.status,
    "REJECTED",
  );
  console.log("PASS corrected proposal can be rejected without financial writes");

  const incomeCorrectionContext = {
    ...contextA,
    conversationKey: "agent-pending-income-correction",
  };
  const beforeIncomeCorrection = createdIncomes.length;
  const incomeCorrectionProposal = await createIncome.createIncomeTool(
    incomeCorrectionContext,
    {
      memberId: memberA,
      amount: 300,
      incomeDate: "2026-09-14",
      description: "Ingreso original",
      categoryId: "category-1",
    },
  );
  mockInterpretation = { kind: "CORRECTION", field: "amount", value: "600" };
  const incomeCorrection = await conversation.processAgentMessage(
    incomeCorrectionContext,
    { message: "fueron 600" },
  );
  assert.equal(incomeCorrection.type, "PROPOSAL_UPDATED");
  assert.equal(incomeCorrection.proposalId, incomeCorrectionProposal.proposalId);
  assert.equal(incomeCorrection.operationType, "CREATE_INCOME");
  assert.equal(incomeCorrection.payload.income.amount, 600);
  assert.equal(incomeCorrection.payload.income.description, "Ingreso original");
  assert.equal(createdIncomes.length, beforeIncomeCorrection);
  mockInterpretation = {
    kind: "CORRECTION",
    field: "category",
    value: "Health",
  };
  const incomeMacroCorrection = await conversation.processAgentMessage(
    incomeCorrectionContext,
    { message: "cambia la categoría a Health" },
  );
  assert.equal(incomeMacroCorrection.type, "CLARIFICATION_REQUIRED");
  assert.match(incomeMacroCorrection.message, /Health → Salud/);
  assert.equal(
    proposals.find((row) => row.id === incomeCorrectionProposal.proposalId)
      .payload.income.categoryId,
    "category-1",
  );
  mockInterpretation = {
    kind: "CORRECTION",
    field: "category",
    value: "Salud",
  };
  const incomeMicroCorrection = await conversation.processAgentMessage(
    incomeCorrectionContext,
    { message: "Salud" },
  );
  assert.equal(incomeMicroCorrection.type, "PROPOSAL_UPDATED");
  assert.equal(incomeMicroCorrection.proposalId, incomeCorrectionProposal.proposalId);
  assert.equal(incomeMicroCorrection.payload.income.categoryId, "category-salud");
  assert.equal(createdIncomes.length, beforeIncomeCorrection);
  const incomeCorrectionConfirmed = await conversation.processAgentMessage(
    incomeCorrectionContext,
    { message: "sí" },
  );
  assert.equal(incomeCorrectionConfirmed.type, "CONFIRMED");
  assert.equal(createdIncomes.length, beforeIncomeCorrection + 1);
  assert.equal(createdIncomes.at(-1).input.amount, 600);
  assert.equal(createdIncomes.at(-1).input.categoryId, "category-salud");
  console.log("PASS income correction preserves operation and confirms once");

  const incompatibleIncomeContext = {
    ...contextA,
    conversationKey: "agent-income-correction-incompatible",
  };
  const incompatibleIncomeProposal = await createIncome.createIncomeTool(
    incompatibleIncomeContext,
    {
      memberId: memberA,
      amount: 700,
      incomeDate: "2026-09-14",
      description: "Income payer test",
      categoryId: "category-1",
    },
  );
  const incompatibleIncomeRow = proposals.find(
    (row) => row.id === incompatibleIncomeProposal.proposalId,
  );
  const incompatibleIncomeUpdatedAt = incompatibleIncomeRow.updated_at;
  mockInterpretation = { kind: "CORRECTION", field: "payer", value: "Felipe" };
  const incompatibleIncomeCorrection = await conversation.processAgentMessage(
    incompatibleIncomeContext,
    { message: "pagó Felipe" },
  );
  assert.equal(incompatibleIncomeCorrection.type, "CLARIFICATION_REQUIRED");
  assert.notEqual(incompatibleIncomeRow.updated_at, incompatibleIncomeUpdatedAt);
  assert.ok(incompatibleIncomeRow.payload.income.pendingCorrection);
  assert.equal(incompatibleIncomeRow.payload.income.amount, 700);
  await conversation.processAgentMessage(incompatibleIncomeContext, {
    message: "no",
  });
  console.log("PASS payer correction is rejected for CREATE_INCOME");

  const noPendingCorrectionContext = {
    ...contextA,
    conversationKey: "agent-correction-without-pending",
  };
  const noPendingDraft = {
    ...correctionDraft,
    id: "63000000-0000-4000-8000-000000000002",
    conversation_key: noPendingCorrectionContext.conversationKey,
    payload: { ...correctionDraft.payload, splitRequested: true, splitInstructions: [{ participant: "SELF", name: null, percentage: "100", equalShare: false }] },
  };
  categoryDrafts.push(noPendingDraft);
  const beforeNoPending = {
    proposals: proposals.length,
    expenses: createdExpenses.length,
    draftPayload: JSON.stringify(noPendingDraft.payload),
  };
  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Éxito",
    description: "Compra original",
    totalAmount: "50000",
    expenseDate: "2026-09-14",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: "Food",
  };
  const noPendingCorrection = await conversation.processAgentMessage(
    noPendingCorrectionContext,
    { message: "fueron 70000" },
  );
  assert.equal(noPendingCorrection.type, "PROPOSAL_CREATED");
  assert.equal(proposals.length, beforeNoPending.proposals + 1);
  assert.equal(createdExpenses.length, beforeNoPending.expenses);
  assert.equal(JSON.stringify(noPendingDraft.payload), beforeNoPending.draftPayload);
  await conversation.processAgentMessage(noPendingCorrectionContext, {
    message: "no",
  });
  assert.equal(proposals.length, beforeNoPending.proposals + 1);
  assert.equal(
    proposals.find((row) => row.conversation_key === noPendingCorrectionContext.conversationKey)
      ?.status,
    "REJECTED",
  );
  assert.equal(createdExpenses.length, beforeNoPending.expenses);
  assert.equal(
    categoryDrafts.some((row) => row.id === noPendingDraft.id),
    false,
  );
  console.log("PASS correction-like input continues active draft without pending proposal");

  const noPendingWithoutDraftContext = {
    ...contextA,
    conversationKey: "agent-correction-without-pending-no-draft",
  };
  const beforeNoPendingWithoutDraft = {
    proposals: proposals.length,
    expenses: createdExpenses.length,
  };
  mockInterpretation = { kind: "CORRECTION", field: "amount", value: "70000" };
  const noPendingWithoutDraft = await conversation.processAgentMessage(
    noPendingWithoutDraftContext,
    { message: "fueron 70000" },
  );
  assert.equal(noPendingWithoutDraft.type, "CLARIFICATION_REQUIRED");
  assert.match(noPendingWithoutDraft.message, /propuesta activa/);
  assert.equal(proposals.length, beforeNoPendingWithoutDraft.proposals);
  assert.equal(createdExpenses.length, beforeNoPendingWithoutDraft.expenses);
  console.log("PASS correction without pending proposal remains non-mutating");

  const invalidCorrectionContext = {
    ...contextA,
    conversationKey: "agent-invalid-pending-correction",
  };
  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Invalid Correction Market",
    description: "Original",
    totalAmount: "1000",
    expenseDate: "2026-09-14",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: "Food",
  };
  const invalidCorrectionProposal = await conversation.processAgentMessage(
    invalidCorrectionContext,
    { message: "Pagué 1000, todo para mí" },
  );
  const invalidCorrectionRow = proposals.find(
    (row) => row.id === invalidCorrectionProposal.proposalId,
  );
  const invalidCorrectionUpdatedAt = invalidCorrectionRow.updated_at;
  const invalidCorrectionCases = [
    { field: "amount", value: "-5", message: "fueron -5" },
    { field: "date", value: "fecha inválida", message: "fue fecha inválida" },
    { field: "category", value: "No existe", message: "la categoría correcta es No existe" },
    { field: "payer", value: "No existe", message: "pagó No existe" },
    { field: "unknown", value: "valor", message: "corrige valor" },
  ];
  for (const testCase of invalidCorrectionCases) {
    mockInterpretation = {
      kind: "CORRECTION",
      field: testCase.field,
      value: testCase.value,
    };
    const invalidResult = await conversation.processAgentMessage(
      invalidCorrectionContext,
      { message: testCase.message },
    );
    assert.equal(invalidResult.type, "CLARIFICATION_REQUIRED");
    assert.notEqual(invalidCorrectionRow.updated_at, invalidCorrectionUpdatedAt);
    assert.ok(invalidCorrectionRow.payload.expense.pendingCorrection);
    assert.equal(invalidCorrectionRow.payload.expense.totalAmount, 1000);
  }
  await conversation.processAgentMessage(invalidCorrectionContext, {
    message: "no",
  });
  console.log("PASS invalid and incompatible corrections preserve financial proposal data and block confirmation");

  mockInterpretation = { kind: "UNSUPPORTED" };
  const shortInputContext = {
    ...contextA,
    conversationKey: "agent-short-input-with-pending",
  };
  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Short Input Market",
    description: "Original",
    totalAmount: "900",
    expenseDate: "2026-09-14",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: "Food",
  };
  const shortInputProposal = await conversation.processAgentMessage(
    shortInputContext,
    { message: "Pagué 900, todo para mí" },
  );
  const shortInputRow = proposals.find(
    (row) => row.id === shortInputProposal.proposalId,
  );
  const shortInputUpdatedAt = shortInputRow.updated_at;
  mockInterpretation = { kind: "UNSUPPORTED" };
  for (const message of ["70000", "Ayer", "Comida"]) {
    const shortResult = await conversation.processAgentMessage(
      shortInputContext,
      { message },
    );
    assert.equal(shortResult.type, "UNSUPPORTED");
    assert.equal(shortInputRow.updated_at, shortInputUpdatedAt);
  }
  await conversation.processAgentMessage(shortInputContext, { message: "no" });
  console.log("PASS short ambiguous messages do not trigger corrections");

  const paymentVerbContext = {
    ...contextA,
    conversationKey: "agent-payment-verb-without-pending",
  };
  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Carulla",
    description: null,
    totalAmount: "10000",
    expenseDate: "2026-09-15",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: "Food",
  };
  const paymentVerbResult = await conversation.processAgentMessage(
    paymentVerbContext,
    { message: "Pago 10000 en Carulla, todo para mí" },
  );
  assert.equal(paymentVerbResult.type, "PROPOSAL_CREATED");
  assert.notEqual(paymentVerbResult.message, "No hay una propuesta activa para corregir.");
  await conversation.processAgentMessage(paymentVerbContext, { message: "no" });

  const paymentVerbPendingContext = {
    ...contextA,
    conversationKey: "agent-payment-verb-with-pending",
  };
  const paymentVerbPending = await conversation.processAgentMessage(
    paymentVerbPendingContext,
    { message: "Pagué 20000 en Carulla, todo para mí" },
  );
  const paymentVerbPendingRow = proposals.find(
    (row) => row.id === paymentVerbPending.proposalId,
  );
  assert.ok(paymentVerbPendingRow);
  const paymentVerbPendingSnapshot = JSON.stringify(paymentVerbPendingRow);
  const proposalsBeforePaymentVerb = proposals.length;
  const expensesBeforePaymentVerb = createdExpenses.length;
  const paymentVerbConflict = await expectAgentError(
    conversation.processAgentMessage(paymentVerbPendingContext, {
      message: "Pago 10000 en Carulla, todo para mí",
    }),
    "PENDING_PROPOSAL_EXISTS",
  );
  assert.equal(paymentVerbConflict, undefined);
  assert.equal(proposals.length, proposalsBeforePaymentVerb);
  assert.equal(createdExpenses.length, expensesBeforePaymentVerb);
  assert.equal(JSON.stringify(paymentVerbPendingRow), paymentVerbPendingSnapshot);
  await conversation.processAgentMessage(paymentVerbPendingContext, {
    message: "no",
  });
  console.log("PASS payment verb is not treated as correction");

  const correctionPrefixContext = {
    ...contextA,
    conversationKey: "agent-correction-prefixes",
  };
  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Prefix Market",
    description: "Original",
    totalAmount: "50000",
    expenseDate: "2026-09-15",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: "Food",
  };
  const correctionPrefixProposal = await conversation.processAgentMessage(
    correctionPrefixContext,
    { message: "Pagué 50000 en Prefix Market, todo para mí" },
  );
  const correctionPrefixBeforeExpenses = createdExpenses.length;
  const correctionPrefixCases = [
    ["No, eran 70000", "70000"],
    ["No, fueron 80000", "80000"],
    ["No fueron 81000", "81000"],
    ["No eran 82000", "82000"],
    ["Quiero corregir el monto a 83000", "83000"],
    ["El monto debe ser 84000", "84000"],
    ["Fueron 90000", "90000"],
    ["Eran 91000", "91000"],
  ];
  for (const [message, value] of correctionPrefixCases) {
    mockInterpretation = { kind: "CORRECTION", field: "amount", value };
    const corrected = await conversation.processAgentMessage(
      correctionPrefixContext,
      { message },
    );
    assert.equal(corrected.type, "PROPOSAL_UPDATED");
    assert.equal(corrected.proposalId, correctionPrefixProposal.proposalId);
    assert.equal(corrected.payload.expense.totalAmount, Number(value));
    assert.equal(createdExpenses.length, correctionPrefixBeforeExpenses);
  }
  const naturalCorrectionCases = [
    {
      message: "La categoría debe ser Salud",
      field: "category",
      value: "Salud",
      assertPayload: (expense) =>
        assert.equal(expense.categoryId, "category-salud"),
    },
    {
      message: "La fecha correcta es ayer",
      field: "date",
      value: "ayer",
      assertPayload: (expense) =>
        assert.equal(
          expense.expenseDate,
          bogotaDate(new Date(Date.now() - 24 * 60 * 60 * 1000)),
        ),
    },
    {
      message: "La descripción correcta es supermercado",
      field: "description",
      value: "supermercado",
      assertPayload: (expense) =>
        assert.equal(expense.description, "supermercado"),
    },
  ];
  for (const testCase of naturalCorrectionCases) {
    mockInterpretation = {
      kind: "CORRECTION",
      field: testCase.field,
      value: testCase.value,
    };
    const corrected = await conversation.processAgentMessage(
      correctionPrefixContext,
      { message: testCase.message },
    );
    assert.equal(corrected.type, "PROPOSAL_UPDATED");
    assert.equal(corrected.proposalId, correctionPrefixProposal.proposalId);
    assert.equal(createdExpenses.length, correctionPrefixBeforeExpenses);
    testCase.assertPayload(corrected.payload.expense);
  }
  mockInterpretation = {
    kind: "CORRECTION",
    field: "category",
    value: "Health",
  };
  const beforeMacroCorrectionProposals = proposals.length;
  const macroCorrection = await conversation.processAgentMessage(
    correctionPrefixContext,
    { message: "La categoría principal es Health" },
  );
  assert.equal(macroCorrection.type, "CLARIFICATION_REQUIRED");
  assert.equal(proposals.length, beforeMacroCorrectionProposals);
  assert.equal(createdExpenses.length, correctionPrefixBeforeExpenses);
  const macroBlocked = await conversation.processAgentMessage(correctionPrefixContext, { message: "Sí" });
  assert.equal(macroBlocked.type, "CLARIFICATION_REQUIRED");
  const macroResolved = await conversation.processAgentMessage(correctionPrefixContext, { message: "Salud" });
  assert.equal(macroResolved.type, "PROPOSAL_UPDATED");
  assert.equal(macroResolved.payload.expense.categoryId, "category-salud");
  console.log("PASS category correction blocks confirmation until the microcategory is selected");
  mockInterpretation = {
    kind: "CORRECTION",
    field: "payer",
    value: "Felipe",
  };
  const payerCorrection = await conversation.processAgentMessage(
    correctionPrefixContext,
    { message: "Pagó Felipe" },
  );
  assert.equal(payerCorrection.type, "PROPOSAL_UPDATED");
  assert.equal(payerCorrection.proposalId, correctionPrefixProposal.proposalId);
  assert.equal(payerCorrection.payload.expense.paidByMemberId, memberA);
  assert.equal(createdExpenses.length, correctionPrefixBeforeExpenses);
  mockInterpretation = {
    kind: "CORRECTION",
    field: "payer",
    value: "Felipe",
  };
  const negatedPayerCorrection = await conversation.processAgentMessage(
    correctionPrefixContext,
    { message: "No, pagó Felipe" },
  );
  assert.equal(negatedPayerCorrection.type, "PROPOSAL_UPDATED");
  assert.equal(negatedPayerCorrection.proposalId, correctionPrefixProposal.proposalId);
  assert.equal(negatedPayerCorrection.payload.expense.paidByMemberId, memberA);
  assert.equal(createdExpenses.length, correctionPrefixBeforeExpenses);
  await conversation.processAgentMessage(correctionPrefixContext, {
    message: "no",
  });
  console.log("PASS correction prefixes and payer correction remain supported");

  const explicitRejectionMessages = [
    "No",
    "No gracias",
    "Rechazo",
    "Rechazar",
    "Cancelar",
    "Cancelo",
    "No quiero confirmar",
  ];
  for (const [index, message] of explicitRejectionMessages.entries()) {
    const rejectionContext = {
      ...contextA,
      conversationKey: `agent-explicit-rejection-${index}`,
    };
    mockInterpretation = {
      kind: "CREATE_EXPENSE",
      merchant: "Rejection Market",
      description: null,
      totalAmount: "1000",
      expenseDate: "2026-09-15",
      paidBySelf: true,
      paidByMemberName: null,
      categoryName: "Food",
    };
    const proposal = await conversation.processAgentMessage(rejectionContext, {
      message: "Pagué 1000 en Rejection Market, todo para mí",
    });
    const rejected = await conversation.processAgentMessage(rejectionContext, {
      message,
    });
    assert.equal(rejected.type, "REJECTED");
    assert.equal(
      proposals.find((row) => row.id === proposal.proposalId)?.status,
      "REJECTED",
    );
  }
  console.log("PASS explicit rejection messages remain prioritized");

  const d3Results = [];
  function recordD3Case(name, result) {
    d3Results.push({ name, result });
    console.log(`PASS D3 ${name}: ${result}`);
  }

  const d3ExpenseRecognitionCases = [
    ["Gasté 70000 en comida", "PROPOSAL_CREATED"],
    ["Pagué 70000 en comida", "PROPOSAL_CREATED"],
    ["Fueron 70000 en comida", "PROPOSAL_CREATED"],
    ["Fueron 70000", "PROPOSAL_CREATED"],
    ["Fueron 70000 ayer", "PROPOSAL_CREATED"],
    ["Fueron 70000 de comida", "PROPOSAL_CREATED"],
    ["Hoy gasté 70000 en comida", "PROPOSAL_CREATED"],
  ];
  for (const [message, expectedType] of d3ExpenseRecognitionCases) {
    const conversationKey = `d3-expense-${d3Results.length}`;
    const d3Context = { ...contextA, conversationKey };
    mockInterpretation = {
      kind: "CREATE_EXPENSE",
      merchant: "D3 Market",
      description: null,
      totalAmount: "70000",
      expenseDate: "2026-08-16",
      paidBySelf: true,
      paidByMemberName: null,
      categoryName: "Food",
    };
    const beforeProposalCount = proposals.length;
    const beforeExpenseCount = createdExpenses.length;
    let result = await conversation.processAgentMessage(d3Context, {
      message,
    });
    if (result.type === "CLARIFICATION_REQUIRED" && result.missingFields.includes("splits")) {
      result = await conversation.processAgentMessage(d3Context, { message: "todo para mí" });
    }
    assert.equal(result.type, expectedType);
    if (expectedType === "PROPOSAL_CREATED") {
      assert.equal(proposals.length, beforeProposalCount + 1);
      assert.equal(createdExpenses.length, beforeExpenseCount);
      const stored = proposals.find((row) => row.conversation_key === conversationKey);
      assert.equal(stored.operation_type, "CREATE_EXPENSE");
      assert.equal(stored.status, "AWAITING_CONFIRMATION");
      assert.equal(stored.payload.expense.totalAmount, 70000);
      await conversation.processAgentMessage(d3Context, { message: "no" });
      assert.equal(createdExpenses.length, beforeExpenseCount);
    } else {
      assert.equal(proposals.length, beforeProposalCount);
      assert.equal(createdExpenses.length, beforeExpenseCount);
    }
    recordD3Case(`expense ${message}`, `${result.type}${expectedType === "PROPOSAL_CREATED" ? "; rejected without write" : "; observed current correction guard"}`);
  }

  const d3IncomeRecognitionCases = [
    "Recibí 3000000 de salario",
    "Hoy recibí 3000000 de salario",
    "Me consignaron 3000000 por salario",
  ];
  for (const message of d3IncomeRecognitionCases) {
    const conversationKey = `d3-income-${d3Results.length}`;
    const d3Context = { ...contextA, conversationKey };
    mockInterpretation = {
      kind: "CREATE_INCOME",
      amount: "3000000",
      incomeDate: "2026-08-16",
      description: "Salario",
      categoryName: "Food",
    };
    const beforeProposalCount = proposals.length;
    const beforeIncomeCount = createdIncomes.length;
    let result = await conversation.processAgentMessage(d3Context, {
      message,
    });
    if (result.type === "CLARIFICATION_REQUIRED") result = await finishRequiredCategory(d3Context, result, "Salario", "Sueldo mensual");
    assert.equal(result.type, "PROPOSAL_CREATED");
    assert.equal(proposals.length, beforeProposalCount + 1);
    assert.equal(createdIncomes.length, beforeIncomeCount);
    const stored = proposals.find((row) => row.conversation_key === conversationKey);
    assert.equal(stored.operation_type, "CREATE_INCOME");
    assert.equal(stored.status, "AWAITING_CONFIRMATION");
    assert.equal(stored.payload.income.amount, 3000000);
    await conversation.processAgentMessage(d3Context, { message: "no" });
    assert.equal(createdIncomes.length, beforeIncomeCount);
    recordD3Case(`income ${message}`, "PROPOSAL_CREATED; rejected without write");
  }

  const d3ConfirmationCases = ["sí", "confirmar"];
  for (const confirmationMessage of d3ConfirmationCases) {
    const conversationKey = `d3-confirm-${d3Results.length}`;
    const d3Context = { ...contextA, conversationKey };
    mockInterpretation = {
      kind: "CREATE_EXPENSE",
      merchant: "Confirmation Market",
      description: null,
      totalAmount: "71000",
      expenseDate: "2026-08-16",
      paidBySelf: true,
      paidByMemberName: null,
      categoryName: "Food",
    };
    const proposalResult = await conversation.processAgentMessage(d3Context, {
      message: "Pagué 71000 en Confirmation Market, todo para mí",
    });
    assert.equal(proposalResult.type, "PROPOSAL_CREATED");
    const beforeExpenseCount = createdExpenses.length;
    const confirmed = await conversation.processAgentMessage(d3Context, {
      message: confirmationMessage,
    });
    assert.equal(confirmed.type, "CONFIRMED");
    assert.equal(createdExpenses.length, beforeExpenseCount + 1);
    const repeated = await conversation.processAgentMessage(d3Context, {
      message: confirmationMessage,
    });
    assert.equal(repeated.type, "CONFIRMED");
    assert.equal(createdExpenses.length, beforeExpenseCount + 1);
    recordD3Case(`confirmation ${confirmationMessage}`, "CONFIRMED once; duplicate ignored");
  }

  const d3RejectionCases = ["no", "rechazar"];
  for (const rejectionMessage of d3RejectionCases) {
    const conversationKey = `d3-reject-${d3Results.length}`;
    const d3Context = { ...contextA, conversationKey };
    mockInterpretation = {
      kind: "CREATE_INCOME",
      amount: "72000",
      incomeDate: "2026-08-16",
      description: "D3 rejection",
      categoryName: "Food",
    };
    const proposalResult = await conversation.processAgentMessage(d3Context, {
      message: "Recibí 72000",
    });
    assert.equal(proposalResult.type, "PROPOSAL_CREATED");
    const beforeIncomeCount = createdIncomes.length;
    const rejected = await conversation.processAgentMessage(d3Context, {
      message: rejectionMessage,
    });
    assert.equal(rejected.type, "REJECTED");
    assert.equal(createdIncomes.length, beforeIncomeCount);
    assert.equal(
      proposals.find((row) => row.conversation_key === conversationKey)?.status,
      "REJECTED",
    );
    recordD3Case(`rejection ${rejectionMessage}`, "REJECTED without write");
  }

  const d3NoProposalContext = {
    ...contextA,
    conversationKey: "d3-no-active-proposal",
  };
  const d3NoProposalBeforeWrites = {
    expenses: createdExpenses.length,
    incomes: createdIncomes.length,
  };
  const d3NoProposalConfirmation = await conversation.processAgentMessage(
    d3NoProposalContext,
    { message: "confirmar" },
  );
  assert.equal(d3NoProposalConfirmation.type, "CLARIFICATION_REQUIRED");
  assert.deepEqual(d3NoProposalConfirmation.missingFields, []);
  assert.equal(d3NoProposalConfirmation.message, "No tienes ninguna operación pendiente por confirmar.");
  const d3NoProposalRejection = await conversation.processAgentMessage(
    d3NoProposalContext,
    { message: "rechazar" },
  );
  assert.equal(d3NoProposalRejection.type, "CLARIFICATION_REQUIRED");
  assert.deepEqual(d3NoProposalRejection.missingFields, ["proposalId"]);
  assert.equal(createdExpenses.length, d3NoProposalBeforeWrites.expenses);
  assert.equal(createdIncomes.length, d3NoProposalBeforeWrites.incomes);
  recordD3Case("confirmation/rejection without proposal", "clarification without writes");

  for (const message of ["70000", "Ayer", "Comida"]) {
    const d3Context = {
      ...contextA,
      conversationKey: `d3-isolated-${message.toLowerCase()}`,
    };
    mockInterpretation = { kind: "UNSUPPORTED" };
    const beforeProposalCount = proposals.length;
    const isolatedResult = await conversation.processAgentMessage(d3Context, {
      message,
    });
    assert.equal(isolatedResult.type, "UNSUPPORTED");
    assert.equal(proposals.length, beforeProposalCount);
    assert.equal(
      categoryDrafts.some((row) => row.conversation_key === d3Context.conversationKey),
      false,
    );
    recordD3Case(`isolated input ${message}`, "UNSUPPORTED without mutation");
  }

  const d3CorrectionContext = {
    ...contextA,
    conversationKey: "d3-correction-matrix",
  };
  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "D3 Correction Market",
    description: "Original description",
    totalAmount: "73000",
    expenseDate: "2026-08-16",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: "Food",
  };
  const d3CorrectionProposal = await conversation.processAgentMessage(
    d3CorrectionContext,
    { message: "Pagué 73000 en D3 Correction Market, todo para mí" },
  );
  assert.equal(d3CorrectionProposal.type, "PROPOSAL_CREATED");
  const d3CorrectionRow = proposals.find(
    (row) => row.id === d3CorrectionProposal.proposalId,
  );
  const d3CorrectionProposalCount = proposals.length;
  const d3CorrectionExpenseCount = createdExpenses.length;
  const d3CorrectionCases = [
    {
      field: "amount",
      value: "80000",
      message: "No, fueron 80000",
      assertPayload: (expense) => assert.equal(expense.totalAmount, 80000),
    },
    {
      field: "date",
      value: "ayer",
      message: "No, fue ayer",
      assertPayload: (expense) =>
        assert.equal(
          expense.expenseDate,
          bogotaDate(new Date(Date.now() - 24 * 60 * 60 * 1000)),
        ),
    },
    {
      field: "description",
      value: "restaurante",
      message: "No, era restaurante",
      assertPayload: (expense) => assert.equal(expense.description, "restaurante"),
    },
    {
      field: "category",
      value: "Transporte",
      message: "No, la categoría era Transporte",
      assertPayload: (expense) =>
        assert.equal(expense.categoryId, "category-transporte"),
    },
    {
      field: "payer",
      value: "Alejandra",
      message: "No, pagó Alejandra",
      assertPayload: (expense) => assert.equal(expense.paidByMemberId, memberB),
    },
  ];
  for (const testCase of d3CorrectionCases) {
    mockInterpretation = {
      kind: "CORRECTION",
      field: testCase.field,
      value: testCase.value,
    };
    const corrected = await conversation.processAgentMessage(
      d3CorrectionContext,
      { message: testCase.message },
    );
    assert.equal(corrected.type, "PROPOSAL_UPDATED");
    assert.equal(corrected.proposalId, d3CorrectionProposal.proposalId);
    assert.equal(corrected.operationType, "CREATE_EXPENSE");
    assert.equal(corrected.status, "AWAITING_CONFIRMATION");
    assert.equal(proposals.length, d3CorrectionProposalCount);
    assert.equal(createdExpenses.length, d3CorrectionExpenseCount);
    testCase.assertPayload(corrected.payload.expense);
    assert.equal(d3CorrectionRow.household_id, householdA);
    assert.equal(d3CorrectionRow.conversation_key, d3CorrectionContext.conversationKey);
    assert.equal(
      categoryDrafts.some(
        (row) => row.conversation_key === d3CorrectionContext.conversationKey,
      ),
      false,
    );
    recordD3Case(`correction ${testCase.field}`, "same proposal; AWAITING_CONFIRMATION; no write");
  }
  await conversation.processAgentMessage(d3CorrectionContext, { message: "no" });

  const d3ConfirmCorrectionContext = {
    ...contextA,
    conversationKey: "d3-correction-confirm",
  };
  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "D3 Confirm Market",
    description: "Original",
    totalAmount: "74000",
    expenseDate: "2026-08-16",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: "Food",
  };
  const d3ConfirmProposal = await conversation.processAgentMessage(
    d3ConfirmCorrectionContext,
    { message: "Pagué 74000 en D3 Confirm Market, todo para mí" },
  );
  const d3ConfirmBeforeExpenses = createdExpenses.length;
  mockInterpretation = { kind: "CORRECTION", field: "amount", value: "84000" };
  const d3ConfirmedCorrection = await conversation.processAgentMessage(
    d3ConfirmCorrectionContext,
    { message: "No, fueron 84000" },
  );
  assert.equal(d3ConfirmedCorrection.type, "PROPOSAL_UPDATED");
  const d3Confirmed = await conversation.processAgentMessage(
    d3ConfirmCorrectionContext,
    { message: "sí" },
  );
  assert.equal(d3Confirmed.type, "CONFIRMED");
  assert.equal(createdExpenses.length, d3ConfirmBeforeExpenses + 1);
  assert.equal(createdExpenses.at(-1).input.totalAmount, 84000);
  assert.equal(
    proposals.find((row) => row.id === d3ConfirmProposal.proposalId)?.status,
    "COMPLETED",
  );
  assert.equal(
    categoryDrafts.some(
      (row) => row.conversation_key === d3ConfirmCorrectionContext.conversationKey,
    ),
    false,
  );
  recordD3Case("confirmation after correction", "corrected payload persisted once");

  const d3RejectCorrectionContext = {
    ...contextA,
    conversationKey: "d3-correction-reject",
  };
  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "D3 Reject Market",
    description: "Original",
    totalAmount: "75000",
    expenseDate: "2026-08-16",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: "Food",
  };
  const d3RejectProposal = await conversation.processAgentMessage(
    d3RejectCorrectionContext,
    { message: "Pagué 75000 en D3 Reject Market, todo para mí" },
  );
  const d3RejectBeforeExpenses = createdExpenses.length;
  mockInterpretation = { kind: "CORRECTION", field: "amount", value: "85000" };
  const d3RejectedCorrection = await conversation.processAgentMessage(
    d3RejectCorrectionContext,
    { message: "No, fueron 85000" },
  );
  assert.equal(d3RejectedCorrection.type, "PROPOSAL_UPDATED");
  const d3Rejected = await conversation.processAgentMessage(
    d3RejectCorrectionContext,
    { message: "no" },
  );
  assert.equal(d3Rejected.type, "REJECTED");
  assert.equal(createdExpenses.length, d3RejectBeforeExpenses);
  assert.equal(
    proposals.find((row) => row.id === d3RejectProposal.proposalId)?.status,
    "REJECTED",
  );
  recordD3Case("rejection after correction", "corrected payload rejected without write");

  const d3ResolvedCases = [
    { key: "d3-correction-after-confirm", resolution: "sí" },
    { key: "d3-correction-after-reject", resolution: "no" },
  ];
  for (const { key, resolution } of d3ResolvedCases) {
    const d3Context = { ...contextA, conversationKey: key };
    mockInterpretation = {
      kind: "CREATE_EXPENSE",
      merchant: "D3 Resolved Market",
      description: "Original",
      totalAmount: "76000",
      expenseDate: "2026-08-16",
      paidBySelf: true,
      paidByMemberName: null,
      categoryName: "Food",
    };
    await conversation.processAgentMessage(d3Context, {
      message: "Pagué 76000 en D3 Resolved Market, todo para mí",
    });
    const beforeProposalCount = proposals.length;
    const beforeExpenseCount = createdExpenses.length;
    await conversation.processAgentMessage(d3Context, { message: resolution });
    assert.equal(
      proposals.length,
      beforeProposalCount,
    );
    assert.equal(
      createdExpenses.length,
      beforeExpenseCount + (resolution === "sí" ? 1 : 0),
    );
    mockInterpretation = { kind: "CORRECTION", field: "amount", value: "86000" };
    const correctedAfterResolution = await conversation.processAgentMessage(
      d3Context,
      { message: "No, fueron 86000" },
    );
    assert.equal(correctedAfterResolution.type, "CLARIFICATION_REQUIRED");
    assert.match(correctedAfterResolution.message, /propuesta activa/);
    assert.equal(
      proposals.length,
      beforeProposalCount,
    );
    assert.equal(
      createdExpenses.length,
      beforeExpenseCount + (resolution === "sí" ? 1 : 0),
    );
    recordD3Case(`correction after ${resolution === "sí" ? "confirmation" : "rejection"}`, "no mutation");
  }

  const d3IsolationContext = {
    ...contextA,
    conversationKey: "d3-correction-isolation",
  };
  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "D3 Isolation Market",
    description: "Original",
    totalAmount: "77000",
    expenseDate: "2026-08-16",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: "Food",
  };
  const d3IsolationProposal = await conversation.processAgentMessage(
    d3IsolationContext,
    { message: "Pagué 77000 en D3 Isolation Market, todo para mí" },
  );
  const d3IsolationRow = proposals.find(
    (row) => row.id === d3IsolationProposal.proposalId,
  );
  const d3IsolationSnapshot = JSON.stringify(d3IsolationRow);
  const d3IsolationBeforeExpenses = createdExpenses.length;
  for (const foreignContext of [
    { ...d3IsolationContext, conversationKey: "d3-foreign-conversation" },
    { ...d3IsolationContext, householdId: householdB },
  ]) {
    mockInterpretation = { kind: "CORRECTION", field: "amount", value: "87000" };
    const isolatedCorrection = await conversation.processAgentMessage(
      foreignContext,
      { message: "No, fueron 87000" },
    );
    assert.equal(isolatedCorrection.type, "CLARIFICATION_REQUIRED");
    assert.equal(JSON.stringify(d3IsolationRow), d3IsolationSnapshot);
    assert.equal(createdExpenses.length, d3IsolationBeforeExpenses);
  }
  await conversation.processAgentMessage(d3IsolationContext, { message: "no" });
  recordD3Case("correction isolation", "foreign household/conversation cannot mutate proposal");

  assert.equal(d3Results.length, 28);
  console.log(`PASS D3 regression matrix completed (${d3Results.length} cases)`);

  const correctionLikeDraftMessages = [
    "Fueron 70000",
    "No, fueron 80000",
    "Quiero corregir el monto a 80000",
    "El monto debe ser 80000",
  ];
  const operationDraftContext = {
    ...contextA,
    conversationKey: "d3-correction-like-operation-draft",
  };
  mockInterpretation = {
    kind: "AMBIGUOUS_MOVEMENT",
    amount: "1000",
    date: null,
    merchant: "Draft Market",
    description: null,
    paidBySelf: null,
    paidByMemberName: null,
    categoryName: null,
  };
  await conversation.processAgentMessage(operationDraftContext, {
    message: "Registra 1000 en Draft Market",
  });
  const operationDraftRow = categoryDrafts.find(
    (row) => row.conversation_key === operationDraftContext.conversationKey,
  );
  const operationDraftPayload = JSON.stringify(operationDraftRow.payload);
  for (const message of correctionLikeDraftMessages) {
    const result = await conversation.processAgentMessage(
      operationDraftContext,
      { message },
      async () => {
        throw new Error("OpenAI must not receive operation draft replies");
      },
    );
    assert.equal(result.type, "CLARIFICATION_REQUIRED");
    assert.equal(operationDraftRow.status, "AWAITING_OPERATION");
    assert.equal(JSON.stringify(operationDraftRow.payload), operationDraftPayload);
  }
  await conversation.processAgentMessage(operationDraftContext, {
    message: "cancelar",
  });

  const categoryDraftContext = {
    ...contextA,
    conversationKey: "d3-correction-like-category-draft",
  };
  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Category Draft Market",
    description: null,
    totalAmount: "1000",
    expenseDate: "2026-09-15",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: "Household",
  };
  await conversation.processAgentMessage(categoryDraftContext, {
    message: "Pagué 1000 en Category Draft Market, categoría Household, todo para mí",
  });
  const categoryDraftRow = categoryDrafts.find(
    (row) => row.conversation_key === categoryDraftContext.conversationKey,
  );
  const categoryDraftPayload = JSON.stringify(categoryDraftRow.payload);
  for (const message of correctionLikeDraftMessages) {
    const result = await conversation.processAgentMessage(
      categoryDraftContext,
      { message },
      async () => {
        throw new Error("OpenAI must not receive category draft replies");
      },
    );
    assert.equal(result.type, "CLARIFICATION_REQUIRED");
    assert.equal(categoryDraftRow.status, "AWAITING_CATEGORY");
    assert.equal(JSON.stringify(categoryDraftRow.payload), categoryDraftPayload);
  }
  await conversation.processAgentMessage(categoryDraftContext, {
    message: "cancelar",
  });

  const detailsDraftContext = {
    ...contextA,
    conversationKey: "d3-correction-like-details-draft",
  };
  mockInterpretation = {
    kind: "AMBIGUOUS_MOVEMENT",
    amount: "1000",
    date: null,
    merchant: "Details Draft Market",
    description: null,
    paidBySelf: false,
    paidByMemberName: null,
    categoryName: null,
  };
  await conversation.processAgentMessage(detailsDraftContext, {
    message: "Registra 1000 en Details Draft Market",
  });
  await conversation.processAgentMessage(detailsDraftContext, {
    message: "gasto",
  });
  const detailsDraftRow = categoryDrafts.find(
    (row) => row.conversation_key === detailsDraftContext.conversationKey,
  );
  const detailsDraftPayload = JSON.stringify(detailsDraftRow.payload);
  for (const message of correctionLikeDraftMessages) {
    const result = await conversation.processAgentMessage(
      detailsDraftContext,
      { message },
      async () => {
        throw new Error("OpenAI must not receive details draft replies");
      },
    );
    assert.equal(result.type, "CLARIFICATION_REQUIRED");
    assert.equal(detailsDraftRow.status, "AWAITING_DETAILS");
    assert.equal(JSON.stringify(detailsDraftRow.payload), detailsDraftPayload);
  }
  await conversation.processAgentMessage(detailsDraftContext, {
    message: "cancelar",
  });
  console.log("PASS correction-like messages preserve AgentDraft states without pending proposals");

  const fallbackPendingContext = {
    ...contextA,
    conversationKey: "d3-correction-fallback-pending",
  };
  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Fallback Market",
    description: "Original",
    totalAmount: "50000",
    expenseDate: "2026-09-15",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: "Food",
  };
  const fallbackProposal = await conversation.processAgentMessage(
    fallbackPendingContext,
    { message: "Pagué 50000 en Fallback Market, todo para mí" },
  );
  assert.equal(fallbackProposal.type, "PROPOSAL_CREATED");
  const fallbackRow = proposals.find(
    (row) => row.id === fallbackProposal.proposalId,
  );
  assert.ok(fallbackRow);
  const fallbackBefore = {
    proposalCount: proposals.length,
    expenseCount: createdExpenses.length,
    incomeCount: createdIncomes.length,
    createdAt: fallbackRow.created_at,
  };
  const fallbackOperationStart = operations.length;
  mockInterpretation = {
    kind: "CORRECTION",
    field: "amount",
    value: "80000",
  };
  const fallbackUpdated = await conversation.processAgentMessage(
    fallbackPendingContext,
    { message: "La cantidad fue 80000" },
  );
  assert.equal(fallbackUpdated.type, "PROPOSAL_UPDATED");
  assert.equal(fallbackUpdated.proposalId, fallbackProposal.proposalId);
  assert.equal(fallbackUpdated.operationType, "CREATE_EXPENSE");
  assert.equal(fallbackUpdated.status, "AWAITING_CONFIRMATION");
  assert.equal(fallbackUpdated.payload.expense.totalAmount, 80000);
  assert.equal(fallbackRow.created_at, fallbackBefore.createdAt);
  assert.equal(proposals.length, fallbackBefore.proposalCount);
  assert.equal(createdExpenses.length, fallbackBefore.expenseCount);
  assert.equal(createdIncomes.length, fallbackBefore.incomeCount);
  const fallbackOperations = operations.slice(fallbackOperationStart);
  assert.equal(
    fallbackOperations.filter(
      ({ type, name }) => type === "auth_rpc" && name === "fn_get_web_active_pending_proposal",
    ).length,
    1,
  );
  assert.equal(
    fallbackOperations.filter(
      ({ type, name }) => type === "auth_rpc" && name === "fn_update_web_pending_proposal",
    ).length,
    1,
  );
  assert.equal(fallbackOperations.some(
    ({ type, table }) => type === "from" && table === "tb_pending_proposals",
  ), false);
  assert.equal(fallbackOperations.some(
    ({ type, table }) => type === "update" && table === "tb_pending_proposals",
  ), false);
  assert.equal(fallbackOperations.some(
    ({ type, table }) => type === "insert" && table === "tb_pending_proposals",
  ), false);
  assert.equal(fallbackOperations.some(
    ({ type, table }) => type === "delete" && table === "tb_pending_proposals",
  ), false);
  await conversation.processAgentMessage(fallbackPendingContext, {
    message: "no",
  });
  console.log("PASS contextual CORRECTION fallback updates one pending proposal");

  const fallbackWithoutPendingContext = {
    ...contextA,
    conversationKey: "d3-correction-fallback-without-pending",
  };
  const noPendingBefore = {
    proposalCount: proposals.length,
    expenseCount: createdExpenses.length,
    incomeCount: createdIncomes.length,
  };
  const noPendingOperationStart = operations.length;
  mockInterpretation = {
    kind: "CORRECTION",
    field: "amount",
    value: "80000",
  };
  const noPendingFallback = await conversation.processAgentMessage(
    fallbackWithoutPendingContext,
    { message: "La cantidad fue 80000" },
  );
  assert.equal(noPendingFallback.type, "CLARIFICATION_REQUIRED");
  assert.match(noPendingFallback.message, /propuesta activa/);
  assert.equal(proposals.length, noPendingBefore.proposalCount);
  assert.equal(createdExpenses.length, noPendingBefore.expenseCount);
  assert.equal(createdIncomes.length, noPendingBefore.incomeCount);
  const noPendingOperations = operations.slice(noPendingOperationStart);
  assert.equal(
    noPendingOperations.filter(
      ({ type, name }) => type === "auth_rpc" && name === "fn_get_web_active_pending_proposal",
    ).length,
    1,
  );
  assert.equal(noPendingOperations.some(
    ({ type, table }) => type === "from" && table === "tb_pending_proposals",
  ), false);
  console.log("PASS contextual CORRECTION fallback without proposal is non-mutating");

  const normalNoFallbackContext = {
    ...contextA,
    conversationKey: "d3-correction-fallback-normal-expense",
  };
  const normalNoFallbackOperationStart = operations.length;
  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Normal Market",
    description: null,
    totalAmount: "70000",
    expenseDate: "2026-09-15",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: "Food",
  };
  const normalNoFallback = await conversation.processAgentMessage(
    normalNoFallbackContext,
    { message: "Registré 70000 en Normal Market, todo para mí" },
  );
  assert.equal(normalNoFallback.type, "PROPOSAL_CREATED");
  const normalNoFallbackOperations = operations.slice(normalNoFallbackOperationStart);
  assert.equal(normalNoFallbackOperations.filter(
    ({ type, name }) => type === "auth_rpc" && name === "fn_create_web_pending_proposal",
  ).length, 1);
  assert.equal(normalNoFallbackOperations.some(
    ({ type, name }) => type === "auth_rpc" && name === "fn_get_web_active_pending_proposal",
  ), true);
  assert.equal(normalNoFallbackOperations.some(
    ({ type, table }) => type === "from" && table === "tb_pending_proposals",
  ), false);
  await conversation.processAgentMessage(normalNoFallbackContext, {
    message: "no",
  });
  console.log("PASS normal creation checks for persisted corrections without direct proposal table access");

  const fallbackIsolationContext = {
    ...contextA,
    conversationKey: "d3-correction-fallback-isolation",
  };
  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Fallback Isolation Market",
    description: "Original",
    totalAmount: "50000",
    expenseDate: "2026-09-15",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: "Food",
  };
  const fallbackIsolationProposal = await conversation.processAgentMessage(
    fallbackIsolationContext,
    { message: "Pagué 50000 en Fallback Isolation Market, todo para mí" },
  );
  const fallbackIsolationRow = proposals.find(
    (row) => row.id === fallbackIsolationProposal.proposalId,
  );
  const fallbackIsolationSnapshot = JSON.stringify(fallbackIsolationRow);
  const fallbackIsolationBeforeExpenses = createdExpenses.length;
  for (const foreignContext of [
    {
      ...fallbackIsolationContext,
      conversationKey: "d3-correction-fallback-foreign-conversation",
    },
    {
      ...fallbackIsolationContext,
      householdId: householdB,
      actorMemberId: memberB,
    },
  ]) {
    mockInterpretation = {
      kind: "CORRECTION",
      field: "amount",
      value: "81000",
    };
    const isolatedFallback = await conversation.processAgentMessage(
      foreignContext,
      { message: "La cantidad fue 81000" },
    );
    assert.equal(isolatedFallback.type, "CLARIFICATION_REQUIRED");
    assert.match(isolatedFallback.message, /propuesta activa/);
    assert.equal(JSON.stringify(fallbackIsolationRow), fallbackIsolationSnapshot);
    assert.equal(createdExpenses.length, fallbackIsolationBeforeExpenses);
  }
  await conversation.processAgentMessage(fallbackIsolationContext, {
    message: "no",
  });
  console.log("PASS contextual CORRECTION fallback preserves household and conversation isolation");

  const regression2I = [];
  function record2ICase(name) {
    regression2I.push(name);
    console.log(`PASS 2I ${name}`);
  }

  mockInterpretation = {
    kind: "CREATE_INCOME",
    amount: "357000",
    incomeDate: "2026-09-03",
    description: "Subsidio",
    categoryName: "Food",
  };
  const completeIncome2IContext = {
    ...contextA,
    conversationKey: "agent-2i-income-complete",
  };
  const completeIncome2IProposal = await conversation.processAgentMessage(
    completeIncome2IContext,
    { message: "Recibí 357000 hoy por concepto de Subsidio" },
    undefined,
    new Date("2026-09-03T12:00:00Z"),
  );
  const categorizedCompleteIncome2I = completeIncome2IProposal.type === "CLARIFICATION_REQUIRED"
    ? await finishRequiredCategory(completeIncome2IContext, completeIncome2IProposal, "Household", "Food")
    : completeIncome2IProposal;
  assert.equal(categorizedCompleteIncome2I.type, "PROPOSAL_CREATED");
  const completeIncome2IStored = proposals.find(
    (row) => row.id === categorizedCompleteIncome2I.proposalId,
  );
  assert.equal(completeIncome2IStored.operation_type, "CREATE_INCOME");
  assert.equal(completeIncome2IStored.payload.income.amount, 357000);
  assert.equal(completeIncome2IStored.payload.income.incomeDate, "2026-09-03");
  assert.equal(completeIncome2IStored.payload.income.description, "Subsidio");
  const completeIncome2IBeforeWrites = createdIncomes.length;
  await conversation.processAgentMessage(completeIncome2IContext, {
    message: "no",
  });
  assert.equal(createdIncomes.length, completeIncome2IBeforeWrites);
  record2ICase("complete income data stays complete and asks no redundant fields");

  mockInterpretation = {
    kind: "CREATE_INCOME",
    amount: "357000",
    incomeDate: null,
    description: null,
    categoryName: null,
  };
  const splitIncome2IContext = {
    ...contextA,
    conversationKey: "agent-2i-income-two-turn",
  };
  const splitIncome2IInitial = await conversation.processAgentMessage(
    splitIncome2IContext,
    { message: "Recibí 357000" },
  );
  assert.deepEqual(splitIncome2IInitial.missingFields, ["description"]);
  const splitIncome2IDraft = categoryDrafts.find(
    (row) => row.conversation_key === splitIncome2IContext.conversationKey,
  );
  assert.equal(splitIncome2IDraft.payload.amount, "357000");
  const splitIncome2ICompleted = await conversation.processAgentMessage(
    splitIncome2IContext,
    { message: "subsidio" },
    async () => {
      throw new Error("OpenAI must not receive persisted income details");
    },
  );
  const categorizedSplitIncome2I = await finishRequiredCategory(splitIncome2IContext, splitIncome2ICompleted, "Salario", "Sueldo mensual");
  assert.equal(categorizedSplitIncome2I.type, "PROPOSAL_CREATED");
  assert.equal(categorizedSplitIncome2I.payload.income.categoryId, "category-income-salary");
  const splitIncome2IStored = proposals.find(
    (row) => row.id === categorizedSplitIncome2I.proposalId,
  );
  assert.equal(splitIncome2IStored.payload.income.amount, 357000);
  assert.equal(splitIncome2IStored.payload.income.description, "subsidio");
  assert.equal(splitIncome2IStored.payload.income.categoryId, "category-income-salary");
  assert.equal(
    splitIncome2IStored.payload.income.incomeDate,
    bogotaDate(),
  );
  const splitIncome2IBeforeWrites = createdIncomes.length;
  await conversation.processAgentMessage(splitIncome2IContext, {
    message: "no",
  });
  assert.equal(createdIncomes.length, splitIncome2IBeforeWrites);
  record2ICase("income details merge across two turns");

  const threeTurnIncome2IContext = {
    ...contextA,
    conversationKey: "agent-2i-income-three-turn",
  };
  const threeTurnIncome2IInitial = await conversation.processAgentMessage(
    threeTurnIncome2IContext,
    { message: "Recibí 357000" },
  );
  assert.deepEqual(threeTurnIncome2IInitial.missingFields, ["description"]);
  const threeTurnIncome2IDescription = await conversation.processAgentMessage(
    threeTurnIncome2IContext,
    { message: "Subsidio" },
    async () => {
      throw new Error("OpenAI must not receive persisted income details");
    },
  );
  const categorizedThreeTurnIncome2I = await finishRequiredCategory(threeTurnIncome2IContext, threeTurnIncome2IDescription, "Salario", "Sueldo mensual");
  assert.equal(categorizedThreeTurnIncome2I.type, "PROPOSAL_CREATED");
  assert.equal(categorizedThreeTurnIncome2I.payload.income.categoryId, "category-income-salary");
  const threeTurnIncome2IProposal = proposals.find(
    (row) => row.id === categorizedThreeTurnIncome2I.proposalId,
  );
  assert.equal(threeTurnIncome2IProposal.payload.income.amount, 357000);
  assert.equal(threeTurnIncome2IProposal.payload.income.categoryId, "category-income-salary");
  assert.equal(
    threeTurnIncome2IProposal.payload.income.incomeDate,
    bogotaDate(),
  );
  assert.equal(threeTurnIncome2IProposal.payload.income.description, "Subsidio");
  await conversation.processAgentMessage(threeTurnIncome2IContext, {
    message: "no",
  });
  record2ICase("income details preserve amount and default date without repetition");

  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Restaurante 2I",
    description: "restaurante",
    totalAmount: "45000",
    expenseDate: "2026-09-02",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: "Food",
  };
  const completeExpense2IContext = {
    ...contextA,
    conversationKey: "agent-2i-expense-complete",
  };
  const completeExpense2IProposal = await conversation.processAgentMessage(
    completeExpense2IContext,
    { message: "Gasté 45000 ayer en un restaurante, todo para mí" },
    undefined,
    new Date("2026-09-03T12:00:00Z"),
  );
  const categorizedCompleteExpense2I = completeExpense2IProposal.type === "CLARIFICATION_REQUIRED"
    ? await finishRequiredCategory(completeExpense2IContext, completeExpense2IProposal, "Household", "Food")
    : completeExpense2IProposal;
  assert.equal(categorizedCompleteExpense2I.type, "PROPOSAL_CREATED");
  assert.equal(categorizedCompleteExpense2I.operationType, "CREATE_EXPENSE");
  assert.equal(
    categorizedCompleteExpense2I.payload.expense.totalAmount,
    45000,
  );
  assert.equal(
    categorizedCompleteExpense2I.payload.expense.expenseDate,
    "2026-09-02",
  );
  assert.equal(
    categorizedCompleteExpense2I.payload.expense.categoryPath,
    "Household → Food",
  );
  assert.equal(
    categorizedCompleteExpense2I.payload.expense.paidByMemberId,
    contextA.actorMemberId,
  );
  assert.equal("householdId" in categorizedCompleteExpense2I, false);
  const completeExpense2IStored = proposals.find(
    (row) => row.id === categorizedCompleteExpense2I.proposalId,
  );
  assert.equal(completeExpense2IStored.payload.expense.totalAmount, 45000);
  assert.equal(completeExpense2IStored.payload.expense.expenseDate, "2026-09-02");
  assert.equal(completeExpense2IStored.payload.expense.description, "restaurante");
  const completeExpense2IBeforeWrites = createdExpenses.length;
  await conversation.processAgentMessage(completeExpense2IContext, {
    message: "no",
  });
  assert.equal(createdExpenses.length, completeExpense2IBeforeWrites);
  record2ICase("complete expense data stays complete and asks no redundant fields");

  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: null,
    description: null,
    totalAmount: "45000",
    expenseDate: null,
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: null,
  };
  const splitExpense2IContext = {
    ...contextA,
    conversationKey: "agent-2i-expense-two-turn",
  };
  const splitExpense2IInitial = await conversation.processAgentMessage(
    splitExpense2IContext,
    { message: "Gasté 45000 el 31/02/2026, todo para mí" },
  );
  assert.deepEqual(splitExpense2IInitial.missingFields, ["expenseDate"]);
  const splitExpense2IDraft = categoryDrafts.find(
    (row) => row.conversation_key === splitExpense2IContext.conversationKey,
  );
  assert.equal(splitExpense2IDraft.payload.amount, "45000");
  const splitExpense2ICompleted = await conversation.processAgentMessage(
    splitExpense2IContext,
    { message: "Ayer, restaurante" },
    async () => {
      throw new Error("OpenAI must not receive persisted expense details");
    },
  );
  const categorizedSplitExpense2I = await finishRequiredCategory(splitExpense2IContext, splitExpense2ICompleted, "Household", "Food");
  assert.equal(categorizedSplitExpense2I.type, "PROPOSAL_CREATED");
  assert.equal(
    categorizedSplitExpense2I.payload.expense.categoryId,
    "category-expense-restaurants",
  );
  const splitExpense2IStored = proposals.find(
    (row) => row.id === categorizedSplitExpense2I.proposalId,
  );
  assert.equal(splitExpense2IStored.payload.expense.totalAmount, 45000);
  assert.equal(splitExpense2IStored.payload.expense.description, "restaurante");
  assert.equal(
    splitExpense2IStored.payload.expense.categoryId,
    "category-expense-restaurants",
  );
  assert.equal(
    splitExpense2IStored.payload.expense.expenseDate,
    bogotaDate(new Date(Date.now() - 24 * 60 * 60 * 1000)),
  );
  const splitExpense2IBeforeWrites = createdExpenses.length;
  await conversation.processAgentMessage(splitExpense2IContext, {
    message: "no",
  });
  assert.equal(createdExpenses.length, splitExpense2IBeforeWrites);
  record2ICase("expense details merge across two turns");

  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Macro Expense 2I",
    description: "restaurante",
    totalAmount: "45000",
    expenseDate: "2026-09-02",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: "Household",
  };
  const expenseMacro2IContext = {
    ...contextA,
    conversationKey: "agent-2i-expense-macro",
  };
  const expenseMacro2IReply = await conversation.processAgentMessage(
    expenseMacro2IContext,
    { message: "Gasté 45000 ayer, todo para mí" },
  );
  assert.equal(expenseMacro2IReply.type, "CLARIFICATION_REQUIRED");
  assert.match(expenseMacro2IReply.message, /microcategoría/);
  const expenseMacro2IDraft = categoryDrafts.find(
    (row) => row.conversation_key === expenseMacro2IContext.conversationKey,
  );
  assert.equal(expenseMacro2IDraft.payload.selectedMacroId, "Household");
  const expenseMacro2IProposal = await conversation.processAgentMessage(
    expenseMacro2IContext,
    { message: "Food" },
  );
  assert.equal(expenseMacro2IProposal.type, "PROPOSAL_CREATED");
  const expenseMacro2IStored = proposals.find(
    (row) => row.id === expenseMacro2IProposal.proposalId,
  );
  assert.equal(expenseMacro2IStored.payload.expense.categoryId, "category-1");
  const expenseMacro2IBeforeWrites = createdExpenses.length;
  await conversation.processAgentMessage(expenseMacro2IContext, {
    message: "no",
  });
  assert.equal(createdExpenses.length, expenseMacro2IBeforeWrites);
  record2ICase("expense macro to micro preserves movement and details");

  mockInterpretation = {
    kind: "CREATE_INCOME",
    amount: "200000",
    incomeDate: "2026-09-02",
    description: "Subsidio",
    categoryName: "Household",
  };
  const incomeMacro2IContext = {
    ...contextA,
    conversationKey: "agent-2i-income-macro",
  };
  const incomeMacro2IReply = await conversation.processAgentMessage(
    incomeMacro2IContext,
    { message: "Recibí 200000 por subsidio" },
  );
  assert.equal(incomeMacro2IReply.type, "CLARIFICATION_REQUIRED");
  const incomeMacro2IDraft = categoryDrafts.find(
    (row) => row.conversation_key === incomeMacro2IContext.conversationKey,
  );
  assert.equal(incomeMacro2IDraft.payload.selectedMacroId, "Household");
  const incomeMacro2IProposal = await conversation.processAgentMessage(
    incomeMacro2IContext,
    { message: "Food" },
  );
  assert.equal(incomeMacro2IProposal.type, "PROPOSAL_CREATED");
  const incomeMacro2IStored = proposals.find(
    (row) => row.id === incomeMacro2IProposal.proposalId,
  );
  assert.equal(incomeMacro2IStored.payload.income.categoryId, "category-1");
  assert.equal(incomeMacro2IStored.payload.income.amount, 200000);
  const incomeMacro2IBeforeWrites = createdIncomes.length;
  await conversation.processAgentMessage(incomeMacro2IContext, {
    message: "no",
  });
  assert.equal(createdIncomes.length, incomeMacro2IBeforeWrites);
  record2ICase("income macro to micro preserves movement and details");

  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Invalid Date 2I",
    description: "restaurante",
    totalAmount: "45000",
    expenseDate: "31 de febrero",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: null,
  };
  const invalidExpenseDate2IContext = {
    ...contextA,
    conversationKey: "agent-2i-expense-invalid-date",
  };
  const invalidExpenseDate2IInitial = await conversation.processAgentMessage(
    invalidExpenseDate2IContext,
    { message: "Gasté 45000 el 31 de febrero en un restaurante, todo para mí" },
  );
  assert.deepEqual(invalidExpenseDate2IInitial.missingFields, ["expenseDate"]);
  const invalidExpenseDate2IDraft = categoryDrafts.find(
    (row) => row.conversation_key === invalidExpenseDate2IContext.conversationKey,
  );
  const invalidExpenseDate2IProposals = proposals.length;
  const invalidExpenseDate2IExpenses = createdExpenses.length;
  const invalidExpenseDate2IResult = await conversation.processAgentMessage(
    invalidExpenseDate2IContext,
    { message: "31 de febrero" },
    async () => {
      throw new Error("OpenAI must not receive invalid expense dates");
    },
  );
  assert.equal(invalidExpenseDate2IResult.type, "CLARIFICATION_REQUIRED");
  assert.deepEqual(invalidExpenseDate2IResult.missingFields, ["expenseDate"]);
  assert.equal(invalidExpenseDate2IDraft.status, "AWAITING_DETAILS");
  assert.equal(invalidExpenseDate2IDraft.payload.date, null);
  assert.equal(proposals.length, invalidExpenseDate2IProposals);
  assert.equal(createdExpenses.length, invalidExpenseDate2IExpenses);
  await conversation.processAgentMessage(invalidExpenseDate2IContext, {
    message: "cancelar",
  });
  record2ICase("invalid expense date remains pending without financial write");

  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Wrong Category Expense 2I",
    description: "Compra",
    totalAmount: "1000",
    expenseDate: "2026-09-02",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: "Household",
  };
  const wrongExpenseCategory2IContext = {
    ...contextA,
    conversationKey: "agent-2i-expense-wrong-category",
  };
  await conversation.processAgentMessage(wrongExpenseCategory2IContext, {
    message: "Gasté 1000 en categoría Household, todo para mí",
  });
  const wrongExpenseCategory2IResult = await conversation.processAgentMessage(
    wrongExpenseCategory2IContext,
    { message: "Salario" },
  );
  assert.equal(wrongExpenseCategory2IResult.type, "CLARIFICATION_REQUIRED");
  assert.doesNotMatch(wrongExpenseCategory2IResult.message, /Salario/);
  assert.equal(
    categoryDrafts.find(
      (row) =>
        row.conversation_key === wrongExpenseCategory2IContext.conversationKey,
    ).payload.pendingCategoryCreation,
    null,
  );
  await conversation.processAgentMessage(wrongExpenseCategory2IContext, {
    message: "cancelar",
  });

  mockInterpretation = {
    kind: "CREATE_INCOME",
    amount: "1000",
    incomeDate: "2026-09-02",
    description: "Ingreso",
    categoryName: "Household",
  };
  const wrongIncomeCategory2IContext = {
    ...contextA,
    conversationKey: "agent-2i-income-wrong-category",
  };
  await conversation.processAgentMessage(wrongIncomeCategory2IContext, {
    message: "Recibí 1000 en categoría Household",
  });
  const wrongIncomeCategory2IResult = await conversation.processAgentMessage(
    wrongIncomeCategory2IContext,
    { message: "Restaurantes" },
  );
  assert.equal(wrongIncomeCategory2IResult.type, "CLARIFICATION_REQUIRED");
  assert.doesNotMatch(wrongIncomeCategory2IResult.message, /Restaurantes/);
  assert.equal(
    categoryDrafts.find(
      (row) =>
        row.conversation_key === wrongIncomeCategory2IContext.conversationKey,
    ).payload.pendingCategoryCreation,
    null,
  );
  await conversation.processAgentMessage(wrongIncomeCategory2IContext, {
    message: "cancelar",
  });
  record2ICase("wrong movement categories stay rejected");

  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Idempotent 2I",
    description: "Compra original",
    totalAmount: "50000",
    expenseDate: "2026-09-02",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: "Household",
  };
  const idempotent2IContext = {
    ...contextA,
    conversationKey: "agent-2i-idempotency",
  };
  const idempotent2IStartProposals = proposals.length;
  const idempotent2IStartExpenses = createdExpenses.length;
  await conversation.processAgentMessage(idempotent2IContext, {
    message: "Gasté 50000 en categoría Household, todo para mí",
  });
  const idempotent2IDraft = categoryDrafts.find(
    (row) => row.conversation_key === idempotent2IContext.conversationKey,
  );
  const firstMacro2I = await conversation.processAgentMessage(
    idempotent2IContext,
    { message: "Household" },
  );
  assert.equal(firstMacro2I.type, "CLARIFICATION_REQUIRED");
  const repeatedMacro2I = await conversation.processAgentMessage(
    idempotent2IContext,
    { message: "Household" },
  );
  assert.equal(repeatedMacro2I.type, "CLARIFICATION_REQUIRED");
  assert.equal(idempotent2IDraft.payload.selectedMacroId, "Household");
  const idempotent2IProposal = await conversation.processAgentMessage(
    idempotent2IContext,
    { message: "Food" },
  );
  assert.equal(idempotent2IProposal.type, "PROPOSAL_CREATED");
  assert.equal(proposals.length, idempotent2IStartProposals + 1);
  assert.equal(createdExpenses.length, idempotent2IStartExpenses);
  let repeatedMicro2IResult;
  try {
    repeatedMicro2IResult = await conversation.processAgentMessage(
      idempotent2IContext,
      { message: "Food" },
    );
  } catch (error) {
    assert.equal(error?.code, "PENDING_PROPOSAL_EXISTS");
  }
  if (repeatedMicro2IResult) {
    assert.notEqual(repeatedMicro2IResult.type, "PROPOSAL_CREATED");
  }
  assert.equal(proposals.length, idempotent2IStartProposals + 1);
  assert.equal(createdExpenses.length, idempotent2IStartExpenses);
  await conversation.processAgentMessage(idempotent2IContext, {
    message: "no",
  });
  record2ICase("repeated macro and micro selections do not duplicate proposals");

  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Correction 2I",
    description: "Compra original",
    totalAmount: "50000",
    expenseDate: "2026-09-02",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: "Food",
  };
  const duplicateCorrection2IContext = {
    ...contextA,
    conversationKey: "agent-2i-duplicate-correction",
  };
  const duplicateCorrection2IProposal = await conversation.processAgentMessage(
    duplicateCorrection2IContext,
    { message: "Gasté 50000, todo para mí" },
  );
  mockInterpretation = {
    kind: "CORRECTION",
    field: "amount",
    value: "60000",
  };
  const duplicateCorrection2IFirst = await conversation.processAgentMessage(
    duplicateCorrection2IContext,
    { message: "En realidad fueron 60000" },
  );
  const duplicateCorrection2ISecond = await conversation.processAgentMessage(
    duplicateCorrection2IContext,
    { message: "En realidad fueron 60000" },
  );
  assert.equal(duplicateCorrection2IFirst.type, "PROPOSAL_UPDATED");
  assert.equal(duplicateCorrection2ISecond.type, "PROPOSAL_UPDATED");
  assert.equal(
    duplicateCorrection2IFirst.proposalId,
    duplicateCorrection2IProposal.proposalId,
  );
  assert.equal(
    duplicateCorrection2ISecond.proposalId,
    duplicateCorrection2IProposal.proposalId,
  );
  assert.equal(proposals.filter((row) => row.id === duplicateCorrection2IProposal.proposalId).length, 1);
  assert.equal(createdExpenses.length, idempotent2IStartExpenses);
  await conversation.processAgentMessage(duplicateCorrection2IContext, {
    message: "no",
  });
  record2ICase("repeated identical corrections keep one proposal and no write");

  const ownershipHardeningOwnContext = {
    ...contextA,
    conversationKey: "agent-2o-own-proposal-draft",
  };
  const ownershipHardeningDraftTimestamp = new Date().toISOString();
  const ownershipHardeningOwnProposal = {
    id: "72000000-0000-4000-8000-000000000001",
    household_id: ownershipHardeningOwnContext.householdId,
    conversation_key: ownershipHardeningOwnContext.conversationKey,
    operation_type: "CREATE_EXPENSE",
    status: "AWAITING_CONFIRMATION",
    payload: {
      actorMemberId: ownershipHardeningOwnContext.actorMemberId,
      source: ownershipHardeningOwnContext.source,
      expense: expenseInput,
    },
    created_at: ownershipHardeningDraftTimestamp,
    updated_at: ownershipHardeningDraftTimestamp,
    resolved_at: null,
    expense_id: null,
    income_id: null,
  };
  const ownershipHardeningOwnDraft = {
    id: "72000000-0000-4000-8000-000000000002",
    household_id: ownershipHardeningOwnContext.householdId,
    actor_member_id: ownershipHardeningOwnContext.actorMemberId,
    conversation_key: ownershipHardeningOwnContext.conversationKey,
    operation_type: "CREATE_EXPENSE",
    status: "AWAITING_DETAILS",
    payload: {
      amount: "100",
      date: "2026-08-12",
      merchant: "Draft residual",
      description: null,
      paidBySelf: true,
      paidByMemberName: null,
      categoryName: null,
    },
    created_at: ownershipHardeningDraftTimestamp,
    updated_at: ownershipHardeningDraftTimestamp,
  };
  proposals.push(ownershipHardeningOwnProposal);
  categoryDrafts.push(ownershipHardeningOwnDraft);
  const ownershipHardeningOwnExpenses = createdExpenses.length;
  const ownershipHardeningOwnIncomes = createdIncomes.length;
  const ownershipHardeningOwnResult = await conversation.processAgentMessage(
    ownershipHardeningOwnContext,
    { message: "" },
  );
  assert.equal(ownershipHardeningOwnResult.type, "CLARIFICATION_REQUIRED");
  assert.equal(
    categoryDrafts.some((row) => row.id === ownershipHardeningOwnDraft.id),
    true,
  );
  assert.equal(
    proposals.find((row) => row.id === ownershipHardeningOwnProposal.id).status,
    "AWAITING_CONFIRMATION",
  );
  assert.equal(createdExpenses.length, ownershipHardeningOwnExpenses);
  assert.equal(createdIncomes.length, ownershipHardeningOwnIncomes);

  const ownershipHardeningForeignActorContext = {
    ...contextA,
    conversationKey: "agent-2o-foreign-actor",
  };
  const ownershipHardeningForeignActorProposal = {
    id: "72000000-0000-4000-8000-000000000003",
    household_id: ownershipHardeningForeignActorContext.householdId,
    conversation_key: ownershipHardeningForeignActorContext.conversationKey,
    operation_type: "CREATE_EXPENSE",
    status: "AWAITING_CONFIRMATION",
    payload: {
      actorMemberId: memberB,
      source: ownershipHardeningForeignActorContext.source,
      expense: expenseInput,
    },
    created_at: "2026-08-12T12:00:00.000Z",
    updated_at: "2026-08-12T12:00:00.000Z",
    resolved_at: null,
    expense_id: null,
    income_id: null,
  };
  const ownershipHardeningForeignActorDraft = {
    ...ownershipHardeningOwnDraft,
    id: "72000000-0000-4000-8000-000000000004",
    household_id: ownershipHardeningForeignActorContext.householdId,
    actor_member_id: ownershipHardeningForeignActorContext.actorMemberId,
    conversation_key: ownershipHardeningForeignActorContext.conversationKey,
  };
  proposals.push(ownershipHardeningForeignActorProposal);
  categoryDrafts.push(ownershipHardeningForeignActorDraft);
  const ownershipHardeningForeignActorExpenses = createdExpenses.length;
  const ownershipHardeningForeignActorIncomes = createdIncomes.length;
  const ownershipHardeningForeignActorResult =
    await conversation.processAgentMessage(
      ownershipHardeningForeignActorContext,
      { message: "" },
    );
  assert.equal(
    ownershipHardeningForeignActorResult.type,
    "CLARIFICATION_REQUIRED",
  );
  assert.equal(
    categoryDrafts.some(
      (row) => row.id === ownershipHardeningForeignActorDraft.id,
    ),
    true,
  );
  assert.equal(
    proposals.find(
      (row) => row.id === ownershipHardeningForeignActorProposal.id,
    ).status,
    "AWAITING_CONFIRMATION",
  );
  assert.equal(createdExpenses.length, ownershipHardeningForeignActorExpenses);
  assert.equal(createdIncomes.length, ownershipHardeningForeignActorIncomes);

  const ownershipHardeningForeignSourceContext = withWhatsAppExecution({
    ...contextA,
    source: "WHATSAPP",
    conversationKey: "agent-2o-foreign-source",
  });
  const ownershipHardeningForeignSourceProposal = {
    id: "72000000-0000-4000-8000-000000000005",
    household_id: ownershipHardeningForeignSourceContext.householdId,
    conversation_key: ownershipHardeningForeignSourceContext.conversationKey,
    operation_type: "CREATE_EXPENSE",
    status: "AWAITING_CONFIRMATION",
    payload: {
      actorMemberId: ownershipHardeningForeignSourceContext.actorMemberId,
      source: "WEB",
      expense: expenseInput,
    },
    created_at: "2026-08-12T12:00:00.000Z",
    updated_at: "2026-08-12T12:00:00.000Z",
    resolved_at: null,
    expense_id: null,
    income_id: null,
  };
  const ownershipHardeningForeignSourceDraft = {
    ...ownershipHardeningOwnDraft,
    id: "72000000-0000-4000-8000-000000000006",
    household_id: ownershipHardeningForeignSourceContext.householdId,
    actor_member_id: ownershipHardeningForeignSourceContext.actorMemberId,
    conversation_key: ownershipHardeningForeignSourceContext.conversationKey,
  };
  proposals.push(ownershipHardeningForeignSourceProposal);
  categoryDrafts.push(ownershipHardeningForeignSourceDraft);
  const ownershipHardeningForeignSourceResult =
    await conversation.processAgentMessage(
      ownershipHardeningForeignSourceContext,
      { message: "" },
    );
  assert.equal(ownershipHardeningForeignSourceResult.type, "UNSUPPORTED");
  assert.equal(
    categoryDrafts.some(
      (row) => row.id === ownershipHardeningForeignSourceDraft.id,
    ),
    true,
  );
  assert.equal(
    proposals.find(
      (row) => row.id === ownershipHardeningForeignSourceProposal.id,
    ).status,
    "AWAITING_CONFIRMATION",
  );

  const ownershipHardeningConfirmationContext = {
    ...contextA,
    conversationKey: "agent-2o-foreign-confirmation",
  };
  const ownershipHardeningConfirmationProposal = {
    id: "72000000-0000-4000-8000-000000000007",
    household_id: ownershipHardeningConfirmationContext.householdId,
    conversation_key: ownershipHardeningConfirmationContext.conversationKey,
    operation_type: "CREATE_EXPENSE",
    status: "AWAITING_CONFIRMATION",
    payload: {
      actorMemberId: memberB,
      source: ownershipHardeningConfirmationContext.source,
      expense: expenseInput,
    },
    created_at: "2026-08-12T12:00:00.000Z",
    updated_at: "2026-08-12T12:00:00.000Z",
    resolved_at: null,
    expense_id: null,
    income_id: null,
  };
  const ownershipHardeningConfirmationDraft = {
    ...ownershipHardeningOwnDraft,
    id: "72000000-0000-4000-8000-000000000008",
    household_id: ownershipHardeningConfirmationContext.householdId,
    actor_member_id: ownershipHardeningConfirmationContext.actorMemberId,
    conversation_key: ownershipHardeningConfirmationContext.conversationKey,
  };
  proposals.push(ownershipHardeningConfirmationProposal);
  categoryDrafts.push(ownershipHardeningConfirmationDraft);
  const ownershipHardeningConfirmationExpenses = createdExpenses.length;
  await expectAgentError(
    conversation.processAgentMessage(ownershipHardeningConfirmationContext, {
      message: "si",
      proposalId: ownershipHardeningConfirmationProposal.id,
    }),
    "HOUSEHOLD_MISMATCH",
  );
  assert.equal(
    categoryDrafts.some(
      (row) => row.id === ownershipHardeningConfirmationDraft.id,
    ),
    true,
  );
  assert.equal(
    proposals.find(
      (row) => row.id === ownershipHardeningConfirmationProposal.id,
    ).status,
    "AWAITING_CONFIRMATION",
  );
  assert.equal(createdExpenses.length, ownershipHardeningConfirmationExpenses);
  console.log("PASS pending proposal ownership hardening regressions");

  function makeCausalDraft(context, id, operationType = "CREATE_EXPENSE") {
    const timestamp = new Date().toISOString();
    return {
      id,
      household_id: context.householdId,
      actor_member_id: context.actorMemberId,
      conversation_key: context.conversationKey,
      source: context.source,
      operation_type: operationType,
      status: "AWAITING_DETAILS",
      payload:
        operationType === "CREATE_INCOME"
          ? {
              amount: "321",
              date: "2026-08-12",
              merchant: null,
              description: "Causal income",
              paidBySelf: null,
              paidByMemberName: null,
              categoryName: "Salario",
            }
          : {
              amount: "321",
              date: "2026-08-12",
              merchant: "Causal Market",
              description: "Causal expense",
              paidBySelf: true,
              paidByMemberName: null,
              categoryName: "Food",
            },
      created_at: timestamp,
      updated_at: timestamp,
    };
  }

  function makeCausalExpenseProposal(context, id, draftId, status = "AWAITING_CONFIRMATION") {
    const proposal = {
      id,
      household_id: context.householdId,
      conversation_key: context.conversationKey,
      operation_type: "CREATE_EXPENSE",
      status,
      payload: {
        actorMemberId: context.actorMemberId,
        source: context.source,
        ...(draftId ? { draftId } : {}),
        expense: {
          ...expenseInput,
          description: "Causal proposal",
        },
      },
      created_at: "2026-08-12T12:00:00.000Z",
      updated_at: "2026-08-12T12:00:00.000Z",
      resolved_at: status === "AWAITING_CONFIRMATION" ? null : "2026-08-12T12:01:00.000Z",
      expense_id: status === "COMPLETED" ? `expense-${id}` : null,
      income_id: null,
    };
    if (context.source === "WEB") {
      const presented = proposal.payload.expense;
      proposal.payload._web_confirmation = {
        presented,
        persistence: {
          householdId: context.householdId,
          createdBy: context.actorMemberId,
          paidByMemberId: presented.paidByMemberId,
          categoryId: presented.categoryId ?? null,
          receiptId: presented.receiptId ?? null,
          merchant: presented.merchant ?? null,
          totalAmount: presented.totalAmount,
          expenseDate: presented.expenseDate,
          description: presented.description ?? null,
          source: "WEB",
          items: presented.items ?? [],
          distributions: presented.splits.map((split) => ({
            householdMemberId: split.householdMemberId,
            amount: (presented.totalAmount * split.percentage) / 100,
            percentage: split.percentage,
          })),
        },
      };
    }
    return proposal;
  }

  function makeCausalIncomeProposal(
    context,
    id,
    draftId,
    status = "AWAITING_CONFIRMATION",
  ) {
    const proposal = {
      id,
      household_id: context.householdId,
      conversation_key: context.conversationKey,
      operation_type: "CREATE_INCOME",
      status,
      payload: {
        actorMemberId: context.actorMemberId,
        source: context.source,
        ...(draftId ? { draftId } : {}),
        income: {
          memberId: context.actorMemberId,
          amount: 321000,
          incomeDate: "2026-08-12",
          description: "Causal income proposal",
          categoryId: "category-income-salary",
        },
      },
      created_at: "2026-08-12T12:00:00.000Z",
      updated_at: "2026-08-12T12:00:00.000Z",
      resolved_at: status === "AWAITING_CONFIRMATION" ? null : "2026-08-12T12:01:00.000Z",
      expense_id: null,
      income_id: status === "COMPLETED" ? `income-${id}` : null,
    };
    if (context.source === "WEB") {
      const presented = proposal.payload.income;
      proposal.payload._web_confirmation = {
        presented,
        persistence: {
          householdId: context.householdId,
          createdBy: context.actorMemberId,
          memberId: presented.memberId,
          amount: presented.amount,
          incomeDate: presented.incomeDate,
          description: presented.description,
          categoryId: presented.categoryId,
        },
      };
    }
    return proposal;
  }

  const causalMismatchContext = {
    ...contextA,
    conversationKey: "agent-2p-independent-draft-confirm",
  };
  const causalMismatchDraft = makeCausalDraft(
    causalMismatchContext,
    "82000000-0000-4000-8000-000000000001",
  );
  const causalMismatchProposal = makeCausalExpenseProposal(
    causalMismatchContext,
    "82000000-0000-4000-8000-000000000002",
    "82000000-0000-4000-8000-000000000003",
  );
  categoryDrafts.push(causalMismatchDraft);
  proposals.push(causalMismatchProposal);
  const causalMismatchExpenses = createdExpenses.length;
  const causalMismatchConfirmed = await conversation.processAgentMessage(
    causalMismatchContext,
    { message: "si" },
  );
  assert.equal(causalMismatchConfirmed.type, "CONFIRMED");
  assert.equal(causalMismatchProposal.status, "COMPLETED");
  assert.equal(createdExpenses.length, causalMismatchExpenses + 1);
  assert.equal(
    categoryDrafts.some((row) => row.id === causalMismatchDraft.id),
    true,
  );

  const causalMismatchRejectContext = {
    ...contextA,
    conversationKey: "agent-2p-independent-draft-reject",
  };
  const causalMismatchRejectDraft = makeCausalDraft(
    causalMismatchRejectContext,
    "82000000-0000-4000-8000-000000000004",
  );
  const causalMismatchRejectProposal = makeCausalExpenseProposal(
    causalMismatchRejectContext,
    "82000000-0000-4000-8000-000000000005",
    "82000000-0000-4000-8000-000000000006",
  );
  categoryDrafts.push(causalMismatchRejectDraft);
  proposals.push(causalMismatchRejectProposal);
  const causalMismatchRejectExpenses = createdExpenses.length;
  const causalMismatchRejected = await conversation.processAgentMessage(
    causalMismatchRejectContext,
    { message: "no" },
  );
  assert.equal(causalMismatchRejected.type, "REJECTED");
  assert.equal(causalMismatchRejectProposal.status, "REJECTED");
  assert.equal(createdExpenses.length, causalMismatchRejectExpenses);
  assert.equal(
    categoryDrafts.some((row) => row.id === causalMismatchRejectDraft.id),
    true,
  );
  console.log("PASS proposal resolution never deletes an unrelated active draft");

  const causalConfirmFailureContext = {
    ...contextA,
    conversationKey: "agent-2p-causal-confirm-failure",
  };
  const causalConfirmFailureDraft = makeCausalDraft(
    causalConfirmFailureContext,
    "82000000-0000-4000-8000-000000000007",
  );
  const causalConfirmFailureProposal = makeCausalExpenseProposal(
    causalConfirmFailureContext,
    "82000000-0000-4000-8000-000000000008",
    causalConfirmFailureDraft.id,
  );
  categoryDrafts.push(causalConfirmFailureDraft);
  proposals.push(causalConfirmFailureProposal);
  const causalConfirmFailureExpenses = createdExpenses.length;
  categoryDraftDeletionFailure = true;
  try {
    await expectAgentError(
      conversation.processAgentMessage(causalConfirmFailureContext, {
        message: "si",
      }),
      "PERSISTENCE_ERROR",
    );
  } finally {
    categoryDraftDeletionFailure = false;
  }
  assert.equal(createdExpenses.length, causalConfirmFailureExpenses + 1);
  assert.equal(causalConfirmFailureProposal.status, "COMPLETED");
  assert.equal(
    categoryDrafts.some((row) => row.id === causalConfirmFailureDraft.id),
    true,
  );
  const causalConfirmFailureRetry = await conversation.processAgentMessage(
    causalConfirmFailureContext,
    { message: "si" },
  );
  assert.equal(causalConfirmFailureRetry.type, "CONFIRMED");
  assert.equal(createdExpenses.length, causalConfirmFailureExpenses + 1);
  assert.equal(
    categoryDrafts.some((row) => row.id === causalConfirmFailureDraft.id),
    false,
  );

  const causalRejectFailureContext = {
    ...contextA,
    conversationKey: "agent-2p-causal-reject-failure",
  };
  const causalRejectFailureDraft = makeCausalDraft(
    causalRejectFailureContext,
    "82000000-0000-4000-8000-000000000009",
  );
  const causalRejectFailureProposal = makeCausalExpenseProposal(
    causalRejectFailureContext,
    "82000000-0000-4000-8000-000000000010",
    causalRejectFailureDraft.id,
  );
  categoryDrafts.push(causalRejectFailureDraft);
  proposals.push(causalRejectFailureProposal);
  const causalRejectFailureExpenses = createdExpenses.length;
  categoryDraftDeletionFailure = true;
  try {
    await expectAgentError(
      conversation.processAgentMessage(causalRejectFailureContext, {
        message: "no",
      }),
      "PERSISTENCE_ERROR",
    );
  } finally {
    categoryDraftDeletionFailure = false;
  }
  assert.equal(createdExpenses.length, causalRejectFailureExpenses);
  assert.equal(causalRejectFailureProposal.status, "REJECTED");
  assert.equal(
    categoryDrafts.some((row) => row.id === causalRejectFailureDraft.id),
    true,
  );
  const causalRejectFailureRetry = await conversation.processAgentMessage(
    causalRejectFailureContext,
    { message: "no" },
  );
  assert.equal(causalRejectFailureRetry.type, "CLARIFICATION_REQUIRED");
  assert.equal(
    categoryDrafts.some((row) => row.id === causalRejectFailureDraft.id),
    false,
  );
  assert.equal(createdExpenses.length, causalRejectFailureExpenses);
  console.log("PASS causal cleanup retries preserve idempotent resolution");

  mockInterpretation = {
    kind: "AMBIGUOUS_MOVEMENT",
    merchant: "Operation Draft Market",
    description: "Operation draft",
    totalAmount: "45000",
    expenseDate: "2026-08-12",
    amount: "45000",
    date: "2026-08-12",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: null,
  };
  const operationCausalContext = {
    ...contextA,
    conversationKey: "agent-2p-operation-causal-expense",
  };
  const operationStart = await conversation.processAgentMessage(
    operationCausalContext,
    { message: "Registra un movimiento de 45000" },
  );
  assert.equal(operationStart.type, "CLARIFICATION_REQUIRED");
  const operationCausalDraft = categoryDrafts.find(
    (row) => row.conversation_key === operationCausalContext.conversationKey,
  );
  assert.ok(operationCausalDraft);
  assert.equal(operationCausalDraft.status, "AWAITING_OPERATION");
  operationCausalDraft.payload.categoryName = null;
  const operationChoice = await conversation.processAgentMessage(operationCausalContext, {
    message: "gasto",
  });
  const categorizedOperationCausalChoice = await finishRequiredCategory(operationCausalContext, operationChoice, "Household", "Food");
  assert.equal(categorizedOperationCausalChoice.type, "PROPOSAL_CREATED");
  assert.equal(categorizedOperationCausalChoice.payload.expense.categoryId, "category-1");
  const operationStored = proposals.find(
    (row) => row.id === categorizedOperationCausalChoice.proposalId,
  );
  assert.equal(operationStored.payload.draftId, operationCausalDraft.id);
  await conversation.processAgentMessage(operationCausalContext, {
    message: "si",
  });
  assert.equal(
    categoryDrafts.some((row) => row.id === operationCausalDraft.id),
    false,
  );

  mockInterpretation = {
    kind: "AMBIGUOUS_MOVEMENT",
    merchant: "Operation Compensation Market",
    description: "Operation compensation",
    totalAmount: "46000",
    expenseDate: "2026-08-12",
    amount: "46000",
    date: "2026-08-12",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: "Food",
  };
  const operationCompensationContext = {
    ...contextA,
    conversationKey: "agent-2p-operation-compensation",
  };
  const operationCompensationStart = await conversation.processAgentMessage(
    operationCompensationContext,
    { message: "Registra un movimiento de 46000" },
  );
  assert.equal(operationCompensationStart.type, "CLARIFICATION_REQUIRED");
  const operationCompensationDraft = categoryDrafts.find(
    (row) => row.conversation_key === operationCompensationContext.conversationKey,
  );
  assert.ok(operationCompensationDraft);
  const operationCompensationSplit = await conversation.processAgentMessage(operationCompensationContext, { message: "gasto" });
  assert.deepEqual(operationCompensationSplit.missingFields, ["splits"]);
  categoryDraftDeletionFailure = true;
  try {
    await expectAgentError(
      conversation.processAgentMessage(operationCompensationContext, {
        message: "todo para mí",
      }),
      "PERSISTENCE_ERROR",
    );
  } finally {
    categoryDraftDeletionFailure = false;
  }
  assert.equal(
    proposals.some(
      (row) => row.conversation_key === operationCompensationContext.conversationKey,
    ),
    false,
  );
  assert.equal(
    categoryDrafts.some((row) => row.id === operationCompensationDraft.id),
    true,
  );
  const operationCompensationExpensesBeforeRetry = createdExpenses.length;
  const operationCompensationRetry = await conversation.processAgentMessage(
    operationCompensationContext,
    { message: "todo para mí" },
  );
  assert.equal(operationCompensationRetry.type, "PROPOSAL_CREATED");
  const operationCompensationStored = proposals.find(
    (row) => row.id === operationCompensationRetry.proposalId,
  );
  assert.equal(operationCompensationStored.payload.draftId, operationCompensationDraft.id);
  assert.equal(
    categoryDrafts.some((row) => row.id === operationCompensationDraft.id),
    false,
  );
  assert.equal(
    createdExpenses.length,
    operationCompensationExpensesBeforeRetry,
  );
  const operationCompensationConfirmation = await conversation.processAgentMessage(
    operationCompensationContext,
    { message: "si" },
  );
  assert.equal(operationCompensationConfirmation.type, "CONFIRMED");
  assert.equal(
    createdExpenses.length,
    operationCompensationExpensesBeforeRetry + 1,
  );
  const operationCompensationRepeatedConfirmation =
    await conversation.processAgentMessage(operationCompensationContext, {
      message: "si",
    });
  assert.equal(operationCompensationRepeatedConfirmation.type, "CONFIRMED");
  assert.equal(
    operationCompensationRepeatedConfirmation.expenseId,
    operationCompensationConfirmation.expenseId,
  );
  assert.equal(
    createdExpenses.length,
    operationCompensationExpensesBeforeRetry + 1,
  );
  console.log("PASS operation draft cleanup failure compensates proposal without duplication");

  mockInterpretation = {
    kind: "CREATE_INCOME",
    amount: "300000",
    incomeDate: "2026-08-12",
    description: "Income causal",
    categoryName: "Household",
  };
  const incomeCausalContext = {
    ...contextA,
    conversationKey: "agent-2p-causal-income",
  };
  const incomeCausalCategoryClarification = await conversation.processAgentMessage(
    incomeCausalContext,
    { message: "Recibí 300000 en categoría Household" },
  );
  assert.equal(incomeCausalCategoryClarification.type, "CLARIFICATION_REQUIRED");
  const incomeCausalDraft = categoryDrafts.find(
    (row) => row.conversation_key === incomeCausalContext.conversationKey,
  );
  const incomeCausalProposal = await selectCategory(
    incomeCausalContext,
    "Household",
    "Food",
  );
  assert.equal(incomeCausalProposal.type, "PROPOSAL_CREATED");
  const incomeCausalStored = proposals.find(
    (row) => row.id === incomeCausalProposal.proposalId,
  );
  assert.equal(incomeCausalStored.payload.draftId, incomeCausalDraft.id);
  await conversation.processAgentMessage(incomeCausalContext, {
    message: "si",
  });
  assert.equal(
    categoryDrafts.some((row) => row.id === incomeCausalDraft.id),
    false,
  );
  assert.equal(createdIncomes.at(-1).input.amount, 300000);
  console.log("PASS Expense and Income proposals preserve their originating draft");

  const causalOwnershipProposalContext = {
    ...contextA,
    conversationKey: "agent-2p-causal-ownership",
  };
  const causalOwnershipDraft = makeCausalDraft(
    causalOwnershipProposalContext,
    "82000000-0000-4000-8000-000000000011",
  );
  const causalOwnershipProposal = makeCausalExpenseProposal(
    causalOwnershipProposalContext,
    "82000000-0000-4000-8000-000000000012",
    causalOwnershipDraft.id,
  );
  categoryDrafts.push(causalOwnershipDraft);
  proposals.push(causalOwnershipProposal);
  const causalOwnershipContext = {
    ...causalOwnershipProposalContext,
    actorMemberId: memberB,
  };
  const beforeCausalOwnershipExpenses = createdExpenses.length;
  await expectAgentError(
    conversation.processAgentMessage(causalOwnershipContext, {
      message: "si",
      proposalId: causalOwnershipProposal.id,
    }),
    "HOUSEHOLD_MISMATCH",
  );
  assert.equal(createdExpenses.length, beforeCausalOwnershipExpenses);
  assert.equal(causalOwnershipProposal.status, "AWAITING_CONFIRMATION");
  assert.equal(
    categoryDrafts.some((row) => row.id === causalOwnershipDraft.id),
    true,
  );
  console.log("PASS draftId cannot bypass proposal ownership or context isolation");

  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Foreign guard market",
    description: null,
    totalAmount: "12000",
    expenseDate: "2026-09-22",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: "Household",
  };
  const foreignGuardContext = {
    ...contextA,
    conversationKey: "agent-2p-foreign-proposal-guard",
    source: "WEB",
  };
  const foreignGuardProposal = makeCausalExpenseProposal(
    foreignGuardContext,
    "82000000-0000-4000-8000-000000000013",
    "82000000-0000-4000-8000-000000000014",
  );
  const foreignGuardCurrentContext = withWhatsAppExecution({
    ...foreignGuardContext,
    actorMemberId: memberB,
    source: "WHATSAPP",
  });
  proposals.push(foreignGuardProposal);
  const foreignGuardResult = await conversation.processAgentMessage(
    foreignGuardCurrentContext,
    { message: "Registra 12000 en categoría Household, todo para mí" },
  );
  assert.equal(foreignGuardResult.type, "CLARIFICATION_REQUIRED");
  const foreignGuardDraft = categoryDrafts.find(
    (row) =>
      row.household_id === foreignGuardCurrentContext.householdId &&
      row.actor_member_id === foreignGuardCurrentContext.actorMemberId &&
      row.conversation_key === foreignGuardCurrentContext.conversationKey,
  );
  assert.ok(foreignGuardDraft);
  const persistedForeignGuardProposal = proposals.find(
    (proposal) => proposal.id === foreignGuardProposal.id,
  );
  assert.ok(persistedForeignGuardProposal);
  assert.equal(persistedForeignGuardProposal.status, "AWAITING_CONFIRMATION");
  assert.equal(
    categoryDrafts.filter(
      (row) =>
        row.conversation_key === foreignGuardCurrentContext.conversationKey,
    ).length,
    1,
  );
  console.log("PASS foreign active proposal does not block a new contextual draft");

  const terminalGuardContext = {
    ...contextA,
    conversationKey: "agent-2p-terminal-proposal-guard",
  };
  const terminalGuardProposal = makeCausalExpenseProposal(
    terminalGuardContext,
    "82000000-0000-4000-8000-000000000015",
    "82000000-0000-4000-8000-000000000016",
    "COMPLETED",
  );
  proposals.push(terminalGuardProposal);
  const terminalGuardResult = await conversation.processAgentMessage(
    terminalGuardContext,
    { message: "Registra 12000" },
  );
  assert.equal(terminalGuardResult.type, "CLARIFICATION_REQUIRED");
  const persistedTerminalGuardProposal = proposals.find(
    (proposal) => proposal.id === terminalGuardProposal.id,
  );
  assert.ok(persistedTerminalGuardProposal);
  assert.equal(persistedTerminalGuardProposal.status, "COMPLETED");
  assert.ok(
    categoryDrafts.some(
      (row) => row.conversation_key === terminalGuardContext.conversationKey,
    ),
  );

  const rejectedGuardContext = {
    ...contextA,
    conversationKey: "agent-2p-rejected-proposal-guard",
  };
  const rejectedGuardProposal = makeCausalExpenseProposal(
    rejectedGuardContext,
    "82000000-0000-4000-8000-000000000017",
    "82000000-0000-4000-8000-000000000018",
    "REJECTED",
  );
  proposals.push(rejectedGuardProposal);
  const rejectedGuardResult = await conversation.processAgentMessage(
    rejectedGuardContext,
    { message: "Registra 12000" },
  );
  assert.equal(rejectedGuardResult.type, "CLARIFICATION_REQUIRED");
  const persistedRejectedGuardProposal = proposals.find(
    (proposal) => proposal.id === rejectedGuardProposal.id,
  );
  assert.ok(persistedRejectedGuardProposal);
  assert.equal(persistedRejectedGuardProposal.status, "REJECTED");
  assert.ok(
    categoryDrafts.some(
      (row) => row.conversation_key === rejectedGuardContext.conversationKey,
    ),
  );
  console.log("PASS terminal proposals do not block new contextual drafts");

  const ownedTerminalSelectionContext = withWhatsAppExecution({
    ...contextA,
    conversationKey: "agent-2p-terminal-owned-selection",
    source: "WHATSAPP",
  });
  const ownedTerminalDraft = makeCausalDraft(
    ownedTerminalSelectionContext,
    "82000000-0000-4000-8000-000000000031",
  );
  const foreignTerminalContext = {
    ...ownedTerminalSelectionContext,
    actorMemberId: memberB,
    source: "WEB",
  };
  const foreignTerminalDraft = makeCausalDraft(
    foreignTerminalContext,
    "82000000-0000-4000-8000-000000000032",
  );
  const ownedTerminalProposal = makeCausalExpenseProposal(
    ownedTerminalSelectionContext,
    "82000000-0000-4000-8000-000000000033",
    ownedTerminalDraft.id,
    "REJECTED",
  );
  ownedTerminalProposal.resolved_at = "2026-09-22T10:00:00.000Z";
  const foreignTerminalProposal = makeCausalExpenseProposal(
    foreignTerminalContext,
    "82000000-0000-4000-8000-000000000034",
    foreignTerminalDraft.id,
    "REJECTED",
  );
  foreignTerminalProposal.resolved_at = "2026-09-22T11:00:00.000Z";
  categoryDrafts.push(ownedTerminalDraft, foreignTerminalDraft);
  proposals.push(ownedTerminalProposal, foreignTerminalProposal);
  const ownedTerminalSelectionExpenses = createdExpenses.length;
  const ownedTerminalSelectionResult =
    await conversation.processAgentMessage(ownedTerminalSelectionContext, {
      message: "si",
    });
  assert.equal(ownedTerminalSelectionResult.type, "REJECTED");
  assert.equal(createdExpenses.length, ownedTerminalSelectionExpenses);
  assert.equal(
    categoryDrafts.some((row) => row.id === ownedTerminalDraft.id),
    false,
  );
  assert.equal(
    categoryDrafts.some((row) => row.id === foreignTerminalDraft.id),
    true,
  );
  assert.equal(ownedTerminalProposal.status, "REJECTED");
  assert.equal(foreignTerminalProposal.status, "REJECTED");
  assert.equal(
    proposals.find((proposal) => proposal.id === foreignTerminalProposal.id)
      ?.resolved_at,
    "2026-09-22T11:00:00.000Z",
  );
  console.log("PASS terminal reconciliation filters foreign actor and source before ordering");

  const foreignOnlyTerminalContext = withWhatsAppExecution({
    ...contextA,
    conversationKey: "agent-2p-terminal-foreign-only",
    source: "WHATSAPP",
  });
  const foreignOnlyDraft = makeCausalDraft(
    foreignOnlyTerminalContext,
    "82000000-0000-4000-8000-000000000035",
  );
  const foreignOnlyProposal = makeCausalExpenseProposal(
    {
      ...foreignOnlyTerminalContext,
      source: "WEB",
    },
    "82000000-0000-4000-8000-000000000036",
    foreignOnlyDraft.id,
    "REJECTED",
  );
  categoryDrafts.push(foreignOnlyDraft);
  proposals.push(foreignOnlyProposal);
  const foreignOnlyResult = await conversation.processAgentMessage(
    foreignOnlyTerminalContext,
    { message: "si" },
  );
  assert.equal(foreignOnlyResult.type, "CLARIFICATION_REQUIRED");
  assert.equal(
    categoryDrafts.some((row) => row.id === foreignOnlyDraft.id),
    true,
  );
  assert.equal(foreignOnlyProposal.status, "REJECTED");
  console.log("PASS foreign-only terminal proposal does not reconcile current draft");

  const latestOwnedTerminalContext = withWhatsAppExecution({
    ...contextA,
    conversationKey: "agent-2p-terminal-latest-owned",
    source: "WHATSAPP",
  });
  const latestOwnedDraft = makeCausalDraft(
    latestOwnedTerminalContext,
    "82000000-0000-4000-8000-000000000037",
  );
  const olderOwnedProposal = makeCausalExpenseProposal(
    latestOwnedTerminalContext,
    "82000000-0000-4000-8000-000000000038",
    null,
    "REJECTED",
  );
  olderOwnedProposal.resolved_at = "2026-09-22T12:00:00.000Z";
  const latestOwnedProposal = makeCausalExpenseProposal(
    latestOwnedTerminalContext,
    "82000000-0000-4000-8000-000000000039",
    latestOwnedDraft.id,
    "REJECTED",
  );
  latestOwnedProposal.resolved_at = "2026-09-22T13:00:00.000Z";
  categoryDrafts.push(latestOwnedDraft);
  proposals.push(olderOwnedProposal, latestOwnedProposal);
  const latestOwnedResult = await conversation.processAgentMessage(
    latestOwnedTerminalContext,
    { message: "si" },
  );
  assert.equal(latestOwnedResult.type, "REJECTED");
  assert.equal(
    categoryDrafts.some((row) => row.id === latestOwnedDraft.id),
    false,
  );
  assert.equal(olderOwnedProposal.status, "REJECTED");
  assert.equal(latestOwnedProposal.status, "REJECTED");
  console.log("PASS latest terminal proposal wins among owned context");

  const sameActorSourceContext = withWhatsAppExecution({
    ...contextA,
    conversationKey: "agent-2p-terminal-source-isolation",
    source: "WHATSAPP",
  });
  const sameActorSourceDraft = makeCausalDraft(
    sameActorSourceContext,
    "82000000-0000-4000-8000-000000000040",
  );
  const sameActorOwnedProposal = makeCausalExpenseProposal(
    sameActorSourceContext,
    "82000000-0000-4000-8000-000000000041",
    sameActorSourceDraft.id,
    "REJECTED",
  );
  sameActorOwnedProposal.resolved_at = "2026-09-22T14:00:00.000Z";
  const sameActorForeignSourceProposal = makeCausalExpenseProposal(
    { ...sameActorSourceContext, source: "WEB" },
    "82000000-0000-4000-8000-000000000042",
    null,
    "REJECTED",
  );
  sameActorForeignSourceProposal.resolved_at = "2026-09-22T15:00:00.000Z";
  categoryDrafts.push(sameActorSourceDraft);
  proposals.push(sameActorOwnedProposal, sameActorForeignSourceProposal);
  const sameActorSourceResult = await conversation.processAgentMessage(
    sameActorSourceContext,
    { message: "si" },
  );
  assert.equal(sameActorSourceResult.type, "REJECTED");
  assert.equal(
    categoryDrafts.some((row) => row.id === sameActorSourceDraft.id),
    false,
  );
  assert.equal(sameActorOwnedProposal.status, "REJECTED");
  assert.equal(sameActorForeignSourceProposal.status, "REJECTED");
  console.log("PASS terminal reconciliation isolates source for the same actor");

  const incomeMismatchConfirmContext = {
    ...contextA,
    conversationKey: "agent-2p-income-independent-confirm",
  };
  const incomeMismatchConfirmCausalDraft = makeCausalDraft(
    incomeMismatchConfirmContext,
    "82000000-0000-4000-8000-000000000021",
    "CREATE_INCOME",
  );
  const incomeMismatchConfirmDraft = makeCausalDraft(
    incomeMismatchConfirmContext,
    "82000000-0000-4000-8000-000000000019",
    "CREATE_INCOME",
  );
  const incomeMismatchConfirmDraftPayload = structuredClone(
    incomeMismatchConfirmDraft.payload,
  );
  const incomeMismatchConfirmProposal = makeCausalIncomeProposal(
    incomeMismatchConfirmContext,
    "82000000-0000-4000-8000-000000000020",
    incomeMismatchConfirmCausalDraft.id,
  );
  categoryDrafts.push(
    incomeMismatchConfirmCausalDraft,
    incomeMismatchConfirmDraft,
  );
  proposals.push(incomeMismatchConfirmProposal);
  const incomeMismatchConfirmBefore = createdIncomes.length;
  const incomeMismatchConfirmed = await conversation.processAgentMessage(
    incomeMismatchConfirmContext,
    { message: "si" },
  );
  assert.equal(incomeMismatchConfirmed.type, "CONFIRMED");
  assert.equal(incomeMismatchConfirmProposal.status, "COMPLETED");
  assert.equal(createdIncomes.length, incomeMismatchConfirmBefore + 1);
  assert.ok(incomeMismatchConfirmProposal.income_id);
  assert.equal(
    incomeMismatchConfirmProposal.payload.draftId,
    incomeMismatchConfirmCausalDraft.id,
  );
  assert.equal(
    categoryDrafts.some((row) => row.id === incomeMismatchConfirmCausalDraft.id),
    false,
  );
  const persistedIncomeConfirmIndependentDraft = categoryDrafts.find(
    (row) => row.id === incomeMismatchConfirmDraft.id,
  );
  assert.ok(persistedIncomeConfirmIndependentDraft);
  assert.equal(
    JSON.stringify(persistedIncomeConfirmIndependentDraft.payload),
    JSON.stringify(incomeMismatchConfirmDraftPayload),
  );
  const incomeMismatchRepeatedConfirmation =
    await conversation.processAgentMessage(incomeMismatchConfirmContext, {
      message: "si",
      proposalId: incomeMismatchConfirmProposal.id,
    });
  assert.equal(incomeMismatchRepeatedConfirmation.type, "CONFIRMED");
  assert.equal(
    incomeMismatchRepeatedConfirmation.incomeId,
    incomeMismatchConfirmed.incomeId,
  );
  assert.equal(createdIncomes.length, incomeMismatchConfirmBefore + 1);
  assert.ok(
    categoryDrafts.some((row) => row.id === incomeMismatchConfirmDraft.id),
  );

  const incomeMismatchRejectContext = {
    ...contextA,
    conversationKey: "agent-2p-income-independent-reject",
  };
  const incomeMismatchRejectCausalDraft = makeCausalDraft(
    incomeMismatchRejectContext,
    "82000000-0000-4000-8000-000000000024",
    "CREATE_INCOME",
  );
  const incomeMismatchRejectDraft = makeCausalDraft(
    incomeMismatchRejectContext,
    "82000000-0000-4000-8000-000000000022",
    "CREATE_INCOME",
  );
  const incomeMismatchRejectDraftPayload = structuredClone(
    incomeMismatchRejectDraft.payload,
  );
  const incomeMismatchRejectProposal = makeCausalIncomeProposal(
    incomeMismatchRejectContext,
    "82000000-0000-4000-8000-000000000023",
    incomeMismatchRejectCausalDraft.id,
  );
  categoryDrafts.push(
    incomeMismatchRejectCausalDraft,
    incomeMismatchRejectDraft,
  );
  proposals.push(incomeMismatchRejectProposal);
  const incomeMismatchRejectBefore = createdIncomes.length;
  const incomeMismatchRejected = await conversation.processAgentMessage(
    incomeMismatchRejectContext,
    { message: "no" },
  );
  assert.equal(incomeMismatchRejected.type, "REJECTED");
  assert.equal(incomeMismatchRejectProposal.status, "REJECTED");
  assert.equal(createdIncomes.length, incomeMismatchRejectBefore);
  assert.equal(
    incomeMismatchRejectProposal.payload.draftId,
    incomeMismatchRejectCausalDraft.id,
  );
  assert.equal(
    categoryDrafts.some((row) => row.id === incomeMismatchRejectCausalDraft.id),
    false,
  );
  const persistedIncomeRejectIndependentDraft = categoryDrafts.find(
    (row) => row.id === incomeMismatchRejectDraft.id,
  );
  assert.ok(persistedIncomeRejectIndependentDraft);
  assert.equal(
    JSON.stringify(persistedIncomeRejectIndependentDraft.payload),
    JSON.stringify(incomeMismatchRejectDraftPayload),
  );
  const incomeMismatchRepeatedRejection =
    await conversation.processAgentMessage(incomeMismatchRejectContext, {
      message: "no",
      proposalId: incomeMismatchRejectProposal.id,
    });
  assert.equal(incomeMismatchRepeatedRejection.type, "REJECTED");
  assert.equal(createdIncomes.length, incomeMismatchRejectBefore);
  assert.equal(
    proposals.find((proposal) => proposal.id === incomeMismatchRejectProposal.id)
      ?.status,
    "REJECTED",
  );
  assert.ok(
    categoryDrafts.some((row) => row.id === incomeMismatchRejectDraft.id),
  );
  console.log("PASS Income proposal resolution never deletes an unrelated draft");

  const draftCasContext = {
    ...contextA,
    conversationKey: "agent-2r-draft-cas",
  };
  const draftCasV1 = "2026-08-12T12:00:00.000Z";
  const draftCasV2 = "2026-08-12T12:01:00.000Z";
  const draftCasRow = {
    id: "83000000-0000-4000-8000-000000000001",
    household_id: draftCasContext.householdId,
    actor_member_id: draftCasContext.actorMemberId,
    conversation_key: draftCasContext.conversationKey,
    source: draftCasContext.source,
    operation_type: null,
    status: "AWAITING_OPERATION",
    payload: {
      amount: null,
      date: null,
      merchant: null,
      description: "v1",
      paidBySelf: null,
      paidByMemberName: null,
      categoryName: null,
    },
    created_at: draftCasV1,
    updated_at: draftCasV1,
  };
  categoryDrafts.push(draftCasRow);
  draftCasRow.payload.description = "v2";
  draftCasRow.updated_at = draftCasV2;
  const staleDeleteResult = await categoryDraftService.deleteAgentDraft(
    draftCasContext,
    draftCasRow.id,
    draftCasV1,
  );
  assert.equal(staleDeleteResult, "VERSION_CONFLICT");
  assert.equal(categoryDrafts.find((row) => row.id === draftCasRow.id)?.updated_at, draftCasV2);
  const currentDeleteResult = await categoryDraftService.deleteAgentDraft(
    draftCasContext,
    draftCasRow.id,
    draftCasV2,
  );
  assert.equal(currentDeleteResult, "DELETED");
  assert.equal(categoryDrafts.some((row) => row.id === draftCasRow.id), false);

  const draftCasOwned = {
    ...draftCasRow,
    id: "83000000-0000-4000-8000-000000000002",
    updated_at: draftCasV1,
  };
  const draftCasForeign = {
    ...draftCasRow,
    id: "83000000-0000-4000-8000-000000000003",
    actor_member_id: memberB,
    updated_at: draftCasV1,
  };
  categoryDrafts.push(draftCasOwned, draftCasForeign);
  const foreignDraftContext = {
    ...draftCasContext,
    actorMemberId: memberB,
  };
  const foreignDeleteResult = await categoryDraftService.deleteAgentDraft(
    foreignDraftContext,
    draftCasOwned.id,
    draftCasV1,
  );
  assert.equal(foreignDeleteResult, "NOT_FOUND");
  assert.equal(categoryDrafts.some((row) => row.id === draftCasOwned.id), true);
  assert.equal(categoryDrafts.some((row) => row.id === draftCasForeign.id), true);
  console.log("PASS AgentDraft delete uses expected updated_at and context");

  const staleExpirationContext = {
    ...contextA,
    conversationKey: "agent-2r-expiration-cas",
  };
  const staleExpirationDraft = {
    ...draftCasRow,
    id: "83000000-0000-4000-8000-000000000004",
    household_id: staleExpirationContext.householdId,
    actor_member_id: staleExpirationContext.actorMemberId,
    conversation_key: staleExpirationContext.conversationKey,
    updated_at: "2026-08-12T12:00:00.000Z",
  };
  categoryDrafts.push(staleExpirationDraft);
  categoryDraftStaleDelete = true;
  const staleExpirationResult = await categoryDraftService.getActiveAgentDraft(
    staleExpirationContext,
  );
  assert.equal(staleExpirationResult, null);
  assert.equal(
    categoryDrafts.some((row) => row.id === staleExpirationDraft.id),
    true,
  );
  assert.equal(
    categoryDrafts.find((row) => row.id === staleExpirationDraft.id)?.updated_at,
    "2026-08-12T12:03:00.000Z",
  );
  console.log("PASS expired AgentDraft cleanup preserves a concurrent update");

  const staleConfirmContext = {
    ...contextA,
    conversationKey: "agent-2r-confirm-cleanup-cas",
  };
  const staleConfirmDraft = {
    ...draftCasRow,
    id: "83000000-0000-4000-8000-000000000005",
    household_id: staleConfirmContext.householdId,
    actor_member_id: staleConfirmContext.actorMemberId,
    conversation_key: staleConfirmContext.conversationKey,
    status: "AWAITING_DETAILS",
    operation_type: "CREATE_EXPENSE",
    payload: {
      amount: "321",
      date: "2026-08-12",
      merchant: "CAS Market",
      description: "CAS expense",
      paidBySelf: true,
      paidByMemberName: null,
      categoryName: "Food",
    },
    updated_at: new Date().toISOString(),
  };
  const staleConfirmProposal = makeCausalExpenseProposal(
    staleConfirmContext,
    "83000000-0000-4000-8000-000000000006",
    staleConfirmDraft.id,
  );
  categoryDrafts.push(staleConfirmDraft);
  proposals.push(staleConfirmProposal);
  const staleConfirmExpenses = createdExpenses.length;
  categoryDraftStaleDelete = true;
  const staleConfirmResult = await conversation.processAgentMessage(
    staleConfirmContext,
    { message: "si" },
  );
  assert.equal(staleConfirmResult.type, "CONFIRMED");
  assert.equal(staleConfirmProposal.status, "COMPLETED");
  assert.equal(createdExpenses.length, staleConfirmExpenses + 1);
  assert.equal(categoryDrafts.some((row) => row.id === staleConfirmDraft.id), true);
  console.log("PASS stale confirmation cleanup preserves the newer AgentDraft");

  const staleRejectContext = {
    ...contextA,
    conversationKey: "agent-2r-reject-cleanup-cas",
  };
  const staleRejectDraft = {
    ...staleConfirmDraft,
    id: "83000000-0000-4000-8000-000000000007",
    conversation_key: staleRejectContext.conversationKey,
    updated_at: new Date().toISOString(),
  };
  const staleRejectProposal = makeCausalExpenseProposal(
    staleRejectContext,
    "83000000-0000-4000-8000-000000000008",
    staleRejectDraft.id,
  );
  categoryDrafts.push(staleRejectDraft);
  proposals.push(staleRejectProposal);
  categoryDraftStaleDelete = true;
  const staleRejectResult = await conversation.processAgentMessage(
    staleRejectContext,
    { message: "no" },
  );
  assert.equal(staleRejectResult.type, "REJECTED");
  assert.equal(staleRejectProposal.status, "REJECTED");
  assert.equal(categoryDrafts.some((row) => row.id === staleRejectDraft.id), true);
  console.log("PASS stale rejection cleanup preserves the newer AgentDraft");

  assert.equal(regression2I.length, 11);
  console.log(`PASS 2I regression matrix completed (${regression2I.length} cases)`);

  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Mercado",
    description: "Reparto directo",
    totalAmount: "120000",
    expenseDate: "2026-08-12",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: "Food",
    splitInstructions: [
      { participant: "SELF", name: null, percentage: "70", equalShare: false },
      { participant: "NAME", name: "Alejandra", percentage: "30", equalShare: false },
    ],
  };
  const directSplitContext = { ...contextA, conversationKey: "agent-direct-split" };
  const directSplitProposal = await conversation.processAgentMessage(
    directSplitContext,
    { message: "Gasté 120000, 70% mío y 30% de Alejandra" },
  );
  assert.equal(directSplitProposal.type, "PROPOSAL_CREATED");
  const directSplitStored = proposals.find((row) => row.id === directSplitProposal.proposalId);
  assert.deepEqual(directSplitStored.payload.expense.splits, [
    { householdMemberId: memberA, percentage: 70 },
    { householdMemberId: memberB, percentage: 30 },
  ]);
  assert.deepEqual(directSplitProposal.payload.expense.splits, directSplitStored.payload.expense.splits);
  assert.equal(directSplitStored.payload.expense.paidByMemberId, memberA);
  const directSplitConfirmed = await conversation.processAgentMessage(directSplitContext, { message: "si" });
  assert.equal(directSplitConfirmed.type, "CONFIRMED");
  assert.deepEqual(createdExpenses.at(-1).input.splits, directSplitStored.payload.expense.splits);
  console.log("PASS Agent resolves declarative direct splits without member IDs from the model");

  const initialNamedSplitContext = {
    ...contextA,
    conversationKey: "agent-initial-named-split",
  };
  const callsBeforeInitialNamedSplit = interpreterCalls;
  const initialNamedSplit = await conversation.processAgentMessage(
    initialNamedSplitContext,
    { message: "Gasté $50.000 y quiero repartirlo entre Felipe y Alejandra" },
  );
  assert.equal(initialNamedSplit.type, "CLARIFICATION_REQUIRED");
  const initialNamedSplitDraft = categoryDrafts.find(
    (row) =>
      row.conversation_key === initialNamedSplitContext.conversationKey &&
      row.status === "AWAITING_DETAILS",
  );
  assert.ok(initialNamedSplitDraft);
  assert.equal(initialNamedSplitDraft.payload.splitRequested, true);
  assert.deepEqual(
    initialNamedSplitDraft.payload.splitInstructions,
    [
      { participant: "NAME", name: "Felipe", percentage: null, equalShare: false },
      { participant: "NAME", name: "Alejandra", percentage: null, equalShare: false },
    ],
  );
  assert.equal(proposals.some((row) => row.actor_member_id === memberA && row.conversation_key === initialNamedSplitContext.conversationKey), false);
  assert.equal(interpreterCalls, callsBeforeInitialNamedSplit);
  const initialNamedSplitReply = await conversation.processAgentMessage(
    initialNamedSplitContext,
    { message: "50% y 50%" },
  );
  assert.equal(initialNamedSplitReply.type, "CLARIFICATION_REQUIRED");
  assert.equal(interpreterCalls, callsBeforeInitialNamedSplit);
  assert.deepEqual(
    categoryDrafts.find((row) => row.id === initialNamedSplitDraft.id).payload.expense.splitInstructions,
    [
      { participant: "NAME", name: "Felipe", percentage: "50", equalShare: false },
      { participant: "NAME", name: "Alejandra", percentage: "50", equalShare: false },
    ],
  );
  console.log("PASS initial named direct split preserves participants before percentages");

  const equalPartsContext = {
    ...contextA,
    conversationKey: "agent-initial-equal-parts-split",
  };
  const equalPartsInitial = await conversation.processAgentMessage(
    equalPartsContext,
    { message: "Gasté $50.000 y quiero repartirlo entre yo y Alejandra" },
  );
  assert.equal(equalPartsInitial.type, "CLARIFICATION_REQUIRED");
  const equalPartsReply = await conversation.processAgentMessage(
    equalPartsContext,
    { message: "en partes iguales" },
  );
  assert.equal(equalPartsReply.type, "CLARIFICATION_REQUIRED");
  const equalPartsDraft = categoryDrafts.find(
    (row) => row.conversation_key === equalPartsContext.conversationKey,
  );
  assert.ok(equalPartsDraft);
  assert.deepEqual(equalPartsDraft.payload.expense.splitInstructions, [
    { participant: "SELF", name: null, percentage: null, equalShare: true },
    { participant: "NAME", name: "Alejandra", percentage: null, equalShare: true },
  ]);
  await conversation.processAgentMessage(equalPartsContext, { message: "cancelar" });
  console.log("PASS multi-turn direct split accepts en partes iguales");

  const genericSplitContext = {
    ...contextA,
    conversationKey: "agent-generic-direct-split",
  };
  const callsBeforeGenericSplit = interpreterCalls;
  const proposalsBeforeGenericSplit = proposals.length;
  const expensesBeforeGenericSplit = createdExpenses.length;
  const genericSplit = await conversation.processAgentMessage(
    genericSplitContext,
    { message: "Gasté $50.000 y quiero repartirlo" },
  );
  assert.equal(genericSplit.type, "CLARIFICATION_REQUIRED");
  assert.equal(interpreterCalls, callsBeforeGenericSplit);
  assert.equal(proposals.length, proposalsBeforeGenericSplit);
  assert.equal(createdExpenses.length, expensesBeforeGenericSplit);
  const genericSplitDraft = categoryDrafts.find(
    (row) => row.conversation_key === genericSplitContext.conversationKey,
  );
  assert.ok(genericSplitDraft);
  assert.equal(genericSplitDraft.status, "AWAITING_DETAILS");
  assert.equal(genericSplitDraft.payload.amount, "50000");
  assert.equal(genericSplitDraft.payload.splitRequested, true);
  assert.deepEqual(genericSplitDraft.payload.splitInstructions, []);
  await conversation.processAgentMessage(genericSplitContext, { message: "cancelar" });
  console.log("PASS generic direct split is deterministic without interpreter fallback");

  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Mercado sin categoría",
    description: "Compra compartida",
    totalAmount: "20000",
    expenseDate: "2026-08-12",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: null,
    splitRequested: true,
    splitInstructions: null,
  };
  const uncategorizedSplitContext = {
    ...contextA,
    conversationKey: "agent-uncategorized-split",
  };
  const uncategorizedSplitWrites = createdExpenses.length;
  const uncategorizedSplitInitial = await conversation.processAgentMessage(
    uncategorizedSplitContext,
    { message: "Gasté 20000 en una compra compartida y quiero repartirla" },
  );
  assert.equal(uncategorizedSplitInitial.type, "CLARIFICATION_REQUIRED");
  assert.deepEqual(uncategorizedSplitInitial.missingFields, ["splits"]);
  const uncategorizedSplitProposal = await conversation.processAgentMessage(
    uncategorizedSplitContext,
    { message: "50% yo y 50% Alejandra" },
    async () => {
      throw new Error("OpenAI must not receive persisted split details");
    },
  );
  const categorizedSplitProposal = await finishRequiredCategory(uncategorizedSplitContext, uncategorizedSplitProposal, "Household", "Food");
  assert.equal(categorizedSplitProposal.type, "PROPOSAL_CREATED");
  assert.equal(categorizedSplitProposal.payload.expense.categoryId, "category-1");
  const uncategorizedSplitStored = proposals.find(
    (row) => row.id === categorizedSplitProposal.proposalId,
  );
  assert.equal(uncategorizedSplitStored.payload.expense.categoryId, "category-1");
  assert.deepEqual(uncategorizedSplitStored.payload.expense.splits, [
    { householdMemberId: memberA, percentage: 50 },
    { householdMemberId: memberB, percentage: 50 },
  ]);
  assert.equal(createdExpenses.length, uncategorizedSplitWrites);
  const uncategorizedSplitConfirmation = await conversation.processAgentMessage(
    uncategorizedSplitContext,
    { message: "sí" },
  );
  assert.equal(uncategorizedSplitConfirmation.type, "CONFIRMED");
  assert.equal(createdExpenses.length, uncategorizedSplitWrites + 1);
  assert.equal(createdExpenses.at(-1).input.categoryId, "category-1");
  console.log("PASS split proposal requires category and preserves explicit confirmation");

  mockInterpretation = {
    kind: "AMBIGUOUS_MOVEMENT",
    amount: "120000",
    date: "2026-08-12",
    merchant: "Mercado",
    description: "Reparto multi-turno",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: null,
    splitRequested: true,
    splitInstructions: null,
  };
  const multiTurnSplitContext = { ...contextA, conversationKey: "agent-multi-turn-split" };
  const multiTurnOperation = await conversation.processAgentMessage(
    multiTurnSplitContext,
    { message: "Quiero registrar un gasto compartido" },
  );
  assert.equal(multiTurnOperation.type, "CLARIFICATION_REQUIRED");
  const multiTurnExpense = await conversation.processAgentMessage(
    multiTurnSplitContext,
    { message: "gasto" },
  );
  assert.equal(multiTurnExpense.type, "CLARIFICATION_REQUIRED");
  assert.deepEqual(multiTurnExpense.missingFields, ["splits"]);
  const multiTurnSplitDraft = categoryDrafts.find(
    (row) => row.conversation_key === multiTurnSplitContext.conversationKey,
  );
  assert.equal(multiTurnSplitDraft.status, "AWAITING_DETAILS");
  assert.equal(multiTurnSplitDraft.payload.categoryName, null);
  const callsBeforeDeterministicReply = interpreterCalls;
  const multiTurnProposal = await conversation.processAgentMessage(
    multiTurnSplitContext,
    { message: "70% yo y 30% Alejandra" },
  );
  const categorizedMultiTurnProposal = await finishRequiredCategory(multiTurnSplitContext, multiTurnProposal, "Household", "Food");
  assert.equal(categorizedMultiTurnProposal.type, "PROPOSAL_CREATED");
  assert.equal(categorizedMultiTurnProposal.payload.expense.categoryId, "category-1");
  const multiTurnStored = proposals.find((row) => row.id === categorizedMultiTurnProposal.proposalId);
  assert.deepEqual(multiTurnStored.payload.expense.splits, [
    { householdMemberId: memberA, percentage: 70 },
    { householdMemberId: memberB, percentage: 30 },
  ]);
  assert.equal(interpreterCalls, callsBeforeDeterministicReply);
  console.log("PASS multi-turn direct split survives operation, details and category drafts");

  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Transporte",
    description: "Reparto propio",
    totalAmount: "10000",
    expenseDate: "2026-08-12",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: "Food",
    splitRequested: true,
    splitInstructions: [
      { participant: "SELF", name: null, percentage: "100", equalShare: false },
    ],
  };
  const selfOnlySplit = await conversation.processAgentMessage(
    { ...contextA, conversationKey: "agent-direct-split-self-only" },
    { message: "100% yo" },
  );
  assert.equal(selfOnlySplit.type, "PROPOSAL_CREATED");
  assert.deepEqual(
    proposals.find((row) => row.id === selfOnlySplit.proposalId).payload.expense.splits,
    [{ householdMemberId: memberA, percentage: 100 }],
  );

  mockInterpretation = {
    kind: "CREATE_EXPENSE",
    merchant: "Mercado",
    description: "Mitad y mitad",
    totalAmount: "20000",
    expenseDate: "2026-08-12",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: "Food",
    splitRequested: true,
    splitInstructions: [
      { participant: "SELF", name: null, percentage: null, equalShare: true },
      { participant: "NAME", name: "Alejandra", percentage: null, equalShare: true },
    ],
  };
  const equalSplit = await conversation.processAgentMessage(
    { ...contextA, conversationKey: "agent-direct-split-equal" },
    { message: "mitad y mitad" },
  );
  assert.equal(equalSplit.type, "PROPOSAL_CREATED");
  assert.deepEqual(
    proposals.find((row) => row.id === equalSplit.proposalId).payload.expense.splits,
    [
      { householdMemberId: memberA, percentage: 50 },
      { householdMemberId: memberB, percentage: 50 },
    ],
  );
  console.log("PASS direct split supports 100% self and equal sharing");

  const openaiSource = fs.readFileSync(openaiAdapterModule, "utf8");
  const createExpenseTypeStart = openaiSource.indexOf('kind: "CREATE_EXPENSE"');
  const createIncomeTypeStart = openaiSource.indexOf('kind: "CREATE_INCOME"');
  const createExpenseTypeSource = openaiSource.slice(
    createExpenseTypeStart,
    createIncomeTypeStart,
  );
  assert.ok(createExpenseTypeSource.includes("paidByMemberName"));
  assert.ok(!createExpenseTypeSource.includes("paidByMemberId"));
  assert.ok(!createExpenseTypeSource.includes("householdId"));
  assert.ok(!createExpenseTypeSource.includes("memberId"));
  assert.ok(
    openaiSource.replace(/\r\n/g, "\n").includes(
      "Never return household identifier, actor,\ncreatedBy, source, member ids",
    ),
  );
  console.log("PASS payer model contract exposes only a member name");
  for(const channel of ["WEB","WHATSAPP"]){
    const base={...contextA,personal:true,householdName:"Mis finanzas",source:channel,conversationKey:"C35-personal-"+channel};
    const context=channel==="WHATSAPP"?withWhatsAppExecution(base):base;
    const result=await conversation.processAgentMessage(context,{message:"Mi balance"},async()=>({kind:"GET_BALANCE"}));
    assert.equal(result.operation,"GET_PERSONAL_FINANCES");
    assert.equal(result.data.expense,"600000");
    assert.equal(result.data.income,"3500000");
    assert.equal(result.data.result,"2900000");
    const query=operations.findLast(entry=>entry.name===(channel==="WEB"?"fn_agent_web_personal_report":"fn_agent_whatsapp_personal_report"));
    assert.ok(query);
    assert.ok(!Object.keys(query.args).includes("p_user_id"),"No model or caller supplied actor");
    const filteredBalance=await conversation.processAgentMessage(context,{message:"Mi balance en Familia"},async()=>({kind:"GET_BALANCE",filters:{originName:"Familia",from:"2026-12-01",to:"2026-12-31"}}));
    assert.equal(filteredBalance.operation,"GET_PERSONAL_FINANCES");
    const filteredCall=operations.findLast(entry=>entry.name===(channel==="WEB"?"fn_agent_web_personal_report":"fn_agent_whatsapp_personal_report"));
    assert.equal(filteredCall.args.p_origin,"Familia");
    assert.equal(filteredCall.args.p_from,"2026-12-01");
    assert.equal(filteredCall.args.p_to,"2026-12-31");
    const otherUser=await conversation.processAgentMessage(context,{message:"Balance de otro integrante"},async()=>({kind:"GET_BALANCE",filters:{memberId:memberB}}));
    assert.equal(otherUser.type,"CLARIFICATION_REQUIRED");
    const now = new Date("2026-12-22T01:46:00Z"); // 21 Dec in Bogotá.
    const wrongPeriod = {kind:"GET_PERIOD_FINANCIAL_SUMMARY_TOOL_CALL",responseId:"fake",callId:"fake",arguments:{from:"2023-12-01",to:"2023-12-22",categoryLevel:null,categoryName:null,originName:"Prueba"}};
    for (const [message, expectedKind] of [["¿Cuánto he gastado este mes en el hogar Prueba?","expense"],["¿Cuánto he recibido de ingresos este mes?","income"],["¿Cuál es mi balance de este mes?",null]]) {
      const actual=await conversation.processAgentMessage(context,{message},async()=>wrongPeriod,now);
      assert.equal(actual.operation,"GET_PERSONAL_FINANCES");
      const call=operations.findLast(entry=>entry.name===(channel==="WEB"?"fn_agent_web_personal_report":"fn_agent_whatsapp_personal_report"));
      assert.equal(call.args.p_kind,expectedKind);
      assert.equal(call.args.p_from,"2026-12-01");
      assert.equal(call.args.p_to,"2026-12-31");
      if(expectedKind==="expense") {assert.match(actual.message,/Tus gastos atribuibles/);assert.doesNotMatch(actual.message,/Tus ingresos|Resultado económico/);assert.equal(call.args.p_origin,"Prueba");assert.equal(actual.data.expense,"700000");}
      if(expectedKind==="income") {assert.match(actual.message,/Tus ingresos/);assert.doesNotMatch(actual.message,/Tus gastos atribuibles|Resultado económico/);}
      if(expectedKind===null) assert.match(actual.message,/Resultado económico/);
    }
    await conversation.processAgentMessage(context,{message:"¿Cuánto gasté en diciembre de 2023?"},async()=>wrongPeriod,now);
    const historicalCall=operations.findLast(entry=>entry.name===(channel==="WEB"?"fn_agent_web_personal_report":"fn_agent_whatsapp_personal_report"));
    assert.equal(historicalCall.args.p_from,"2023-12-01");
    const namedCategory=await conversation.processAgentMessage(context,{message:"¿Cuánto gasté este mes en categoria historica?"},async()=>({kind:"GET_PERIOD_EXPENSE_CATEGORY_SUMMARY_TOOL_CALL",responseId:"fake",callId:"fake",arguments:{from:"2023-12-01",to:"2023-12-31",level:"MICRO",categoryName:"categoria historica",originName:null}}),now);
    assert.equal(namedCategory.operation,"GET_PERSONAL_FINANCES");
    assert.equal(namedCategory.data.expense,"100000");
    const namedCall=operations.findLast(entry=>entry.name===(channel==="WEB"?"fn_agent_web_personal_report":"fn_agent_whatsapp_personal_report"));
    assert.equal(namedCall.args.p_category_id,historicMacroId);
    assert.equal(namedCall.args.p_level,"MACRO");
    personalCategoryAmbiguous = true;
    const ambiguousPersonal=await conversation.processAgentMessage(context,{message:"¿Cuánto gasté este mes en categoria historica?"},async()=>({kind:"GET_PERIOD_EXPENSE_CATEGORY_SUMMARY_TOOL_CALL",responseId:"fake",callId:"fake",arguments:{from:"2023-12-01",to:"2023-12-31",level:"MICRO",categoryName:"categoria historica",originName:null}}),now);
    assert.equal(ambiguousPersonal.type,"CLARIFICATION_REQUIRED");
    assert.match(ambiguousPersonal.message,/más de una categoría/);
    personalCategoryAmbiguous = false;
    const collectiveBase = {...base,personal:false,householdName:"Prueba",conversationKey:"C431-collective-"+channel};
    const collective=channel==="WHATSAPP"?withWhatsAppExecution(collectiveBase):collectiveBase;
    const incomeCategory=await conversation.processAgentMessage(collective,{message:"¿Cuánto recibí de ingresos este mes en salario?"},async()=>({kind:"GET_INCOMES",filters:{from:"2023-12-01",to:"2023-12-22",categoryName:" SALARIO "}}),now);
    assert.equal(incomeCategory.operation,"GET_INCOMES");
    assert.match(incomeCategory.message,/Ingresos en Salario:/);
    const selectedIncome=operations.findLast(entry=>entry.type==="income-list");
    assert.equal(selectedIncome.filters.macroId,"income-salary");
    assert.equal(selectedIncome.filters.from,"2026-12-01");
    const target=await conversation.processAgentMessage(context,{message:"Registra en Otro"},async()=>({kind:"CREATE_EXPENSE",targetHouseholdName:"Otro",totalAmount:"100"}));
    assert.equal(target.type,"CLARIFICATION_REQUIRED");
  }
  const { relativeFinancialPeriod } = load(path.join(root,"modules/agent/financial-query-intent.ts"));
  const clock=new Date("2026-12-22T01:46:00Z");
  for(const [phrase,from,to] of [["hoy","2026-12-21","2026-12-21"],["ayer","2026-12-20","2026-12-20"],["esta semana","2026-12-21","2026-12-27"],["semana pasada","2026-12-14","2026-12-20"],["mes pasado","2026-11-01","2026-11-30"],["este año","2026-01-01","2026-12-31"],["año pasado","2025-01-01","2025-12-31"],["últimos 7 días","2026-12-15","2026-12-21"],["últimos 30 días","2026-11-22","2026-12-21"]]) assert.deepEqual(relativeFinancialPeriod(phrase,clock),{from,to});
  assert.deepEqual(relativeFinancialPeriod("mes pasado",new Date("2027-01-01T06:00:00Z")),{from:"2026-12-01",to:"2026-12-31"});
  assert.equal(relativeFinancialPeriod("del 5 al 10 de este mes",clock),null);
  console.log("PASS C4.3.1 relative calendar, Bogotá rollover and explicit dates");
  console.log("PASS personal totals for Web and WhatsApp and explicit foreign write destination blocked");
  for (const source of ["WEB","WHATSAPP"]) {
    const base = {...contextA, source, personal:true, householdName:"Mis finanzas", conversationKey:"C35-write-"+source};
    const context=source==="WHATSAPP"?withWhatsAppExecution(base):base;
    await expectAgentError(agentService.createExpenseProposal(context,{...expenseInput,paidByMemberId:memberB}),"VALIDATION_ERROR");
    const beforeExpenses=createdExpenses.length;
    const expense=await agentService.createExpenseProposal(context, expenseInput);
    const stored=proposals.find(p=>p.id===expense.proposalId);
    assert.equal(stored.household_id,context.householdId);
    assert.deepEqual(stored.payload.expense.splits,[{householdMemberId:memberA,percentage:100}]);
    assert.equal(createdExpenses.length,beforeExpenses);
    const foreignBase={...base,householdId:householdB,actorMemberId:memberB,personal:false,conversationKey:"C35-foreign-"+source};
    const foreign=source==="WHATSAPP"?withWhatsAppExecution(foreignBase):foreignBase;
    await assert.rejects(agentService.confirmAgentProposal(foreign,expense.proposalId));
    const confirmed=await agentService.confirmAgentProposal(context,expense.proposalId);
    assert.equal(confirmed.status,"CONFIRMED");
    await agentService.confirmAgentProposal(context,expense.proposalId);
    assert.equal(createdExpenses.length,beforeExpenses+1);
    const incomeContextBase={...base,conversationKey:"C35-income-"+source};
    const incomeContext=source==="WHATSAPP"?withWhatsAppExecution(incomeContextBase):incomeContextBase;
    const incomeBefore=createdIncomes.length;
    const income=await agentService.createIncomeProposal(incomeContext,{memberId:memberA,amount:100,incomeDate:"2026-08-12",description:"Ingreso personal",categoryId:"category-income-salary"});
    assert.equal(proposals.find(p=>p.id===income.proposalId).household_id,householdA);
    await agentService.confirmAgentProposal(incomeContext,income.proposalId);
    await agentService.confirmAgentProposal(incomeContext,income.proposalId);
    assert.equal(createdIncomes.length,incomeBefore+1);
  }
  console.log("PASS personal expense and income destinations, 100%, cross-context rejection and idempotent confirmation for both channels");

  for (const source of [
    fs.readFileSync(conversationModule, "utf8"),
    fs.readFileSync(openaiAdapterModule, "utf8"),
    fs.readFileSync(incomeToolModule, "utf8"),
    fs.readFileSync(getExpensesToolModule, "utf8"),
    fs.readFileSync(getIncomesToolModule, "utf8"),
    fs.readFileSync(getBalanceToolModule, "utf8"),
    fs.readFileSync(getCategoriesToolModule, "utf8"),
    fs.readFileSync(getSharingRulesToolModule, "utf8"),
  ]) {
    for (const forbidden of [
      "getSupabaseAdminClient",
      ".from(",
      ".rpc(",
      ".insert(",
      ".update(",
      ".delete(",
    ]) {
      assert.ok(
        !source.includes(forbidden),
        `Agent adapter contains ${forbidden}`,
      );
    }
  }
  console.log("PASS Agent/OpenAI adapter has no direct persistence access");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
