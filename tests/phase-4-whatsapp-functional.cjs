const assert = require("node:assert/strict");
const { createHmac } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");
const clientModule = path.join(root, "infrastructure", "database", "client.ts");
const routeModule = path.join(
  root,
  "app",
  "api",
  "webhooks",
  "whatsapp",
  "route.ts",
);
const conversationModule = path.join(
  root,
  "modules",
  "agent",
  "conversation.service.ts",
);
const agentServiceModule = path.join(
  root,
  "modules",
  "agent",
  "agent.service.ts",
);

const householdId = "42000000-0000-4000-8000-000000000001";
const secondHouseholdId = "42000000-0000-4000-8000-000000000002";
const memberId = "42000000-0000-4000-8000-000000000011";
const secondMemberId = "42000000-0000-4000-8000-000000000012";
const secondHouseholdMemberId = "42000000-0000-4000-8000-000000000021";
const sender = "573001234567";
const unknownSender = "573009999999";
const proposalId = "52000000-0000-4000-8000-000000000001";
const appSecret = "whatsapp-app-secret";

const processedEvents = new Set();
const receipts = new Map();
const beginOutcomes = new Map();
const whatsappUserContext = {
  selected_household_id: null,
  selected_member_id: null,
  menu_household_ids: null,
  menu_phone_number_id: null,
  menu_expires_at: null,
  processing_lease_id: null,
  processing_epoch: 0,
  processing_expires_at: null,
};
let activeWhatsAppHouseholds = [
  {
    householdId,
    householdName: "Casa principal",
    memberId,
  },
];
let fakeActiveAgentDraft = null;
let fakePendingProposal = null;
const operations = [];
const agentCalls = [];
const sentMessages = [];
let agentMode = "proposal";
let agentStarted;
let agentGate = Promise.resolve();
let outboundMode = "success";
let outboundStarted;
let outboundGate = Promise.resolve();
let operationStep = 0;
let updatedProposalAmount = 70000;
let updatedProposalDate = "2026-08-16";
let updatedProposalDescription = "Mercado de la semana";
let updatedProposalCategoryId = "category-food";
let updatedProposalPayerId = secondMemberId;

const proposalCategories = [
  { id: "category-food", name: "Alimentación" },
  { id: "category-salary", name: "Salario" },
];

async function captureInfo(action) {
  const entries = [];
  const originalInfo = console.info;
  console.info = (...args) => entries.push(args);
  try {
    const result = await action();
    return { result, entries };
  } finally {
    console.info = originalInfo;
  }
}

function outboundDiagnostics(entries) {
  return entries
    .filter(([label]) => label === "[whatsapp-outbound-diagnostic]")
    .map(([, diagnostic]) => diagnostic);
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

  eq(column, value) {
    this.filters.push({ column, value });
    operations.push({ type: "filter", table: this.table, column, value });
    return this;
  }

  insert(payload) {
    this.insertPayload = payload;
    operations.push({ type: "insert", table: this.table, payload });
    return this;
  }

  maybeSingle() {
    return Promise.resolve(this.resolveSingle());
  }

  then(resolve, reject) {
    return Promise.resolve(this.execute()).then(resolve, reject);
  }

  resolveSingle() {
    if (this.table === "tb_users") {
      const identifier = this.filters.find(
        ({ column }) => column === "external_identifier",
      )?.value;
      return {
        data: identifier === sender ? { id: "user-1" } : null,
        error: null,
      };
    }
    if (this.table === "tb_household_members") {
      const household = this.filters.find(
        ({ column }) => column === "household_id",
      )?.value;
      const user = this.filters.find(
        ({ column }) => column === "user_id",
      )?.value;
      return {
        data:
          household === householdId && user === "user-1"
            ? { id: memberId }
            : null,
        error: null,
      };
    }
    if (this.table === "tb_whatsapp_user_contexts") {
      return { data: { ...whatsappUserContext }, error: null };
    }
    if (this.table === "tb_agent_category_drafts") {
      return {
        data:
          fakeActiveAgentDraft &&
          this.filters.every(
            ({ column, value }) => fakeActiveAgentDraft[column] === value,
          )
            ? fakeActiveAgentDraft
            : null,
        error: null,
      };
    }
    if (this.table === "tb_pending_proposals") {
      return {
        data: fakePendingProposal && this.filters.every(({ column, value }) =>
          fakePendingProposal[column] === value,
        ) ? fakePendingProposal : null,
        error: null,
      };
    }
    throw new Error(`Unexpected maybeSingle table: ${this.table}`);
  }

  execute() {
    if (this.table === "tb_categories") {
      return { data: proposalCategories, error: null };
    }
    if (this.table === "tb_household_members") {
      const userFilter = this.filters.find(({ column }) => column === "user_id");
      if (userFilter) {
        return {
          data: activeWhatsAppHouseholds.map((household) => ({
            id: household.memberId,
            household_id: household.householdId,
            display_name: "Felipe",
            status: "ACTIVE",
            user_id: "user-1",
          })).filter((row) =>
            this.filters.every((filter) => row[filter.column] === filter.value),
          ),
          error: null,
        };
      }
      return {
        data: [
          {
            id: memberId,
            household_id: householdId,
            display_name: "Felipe",
            status: "ACTIVE",
          },
          {
            id: secondMemberId,
            household_id: householdId,
            display_name: "Alejandra",
            status: "ACTIVE",
          },
        ].filter((row) =>
          this.filters.every((filter) => row[filter.column] === filter.value),
        ),
        error: null,
      };
    }
    if (this.table === "tb_households") {
      return {
        data: activeWhatsAppHouseholds
          .filter((household) => this.inFilters?.every(({ column, values }) =>
            column !== "id" || values.includes(household.householdId),
          ))
          .map((household) => ({ id: household.householdId, name: household.householdName, individual_owner_user_id: household.individual ? "user-1" : null })),
        error: null,
      };
    }
    if (this.table === "tb_agent_category_drafts" || this.table === "tb_pending_proposals") {
      return { data: [], error: null };
    }
    if (this.table !== "tb_processed_whatsapp_events") {
      throw new Error(`Unexpected table: ${this.table}`);
    }
    const eventId = this.insertPayload.external_event_id;
    if (processedEvents.has(eventId)) {
      return { data: null, error: { code: "23505" } };
    }
    processedEvents.add(eventId);
    return { data: null, error: null };
  }

  in(column, values) {
    this.inFilters ??= [];
    this.inFilters.push({ column, values });
    return this;
  }
}

const fakeClient = {
  from(table) {
    operations.push({ type: "from", table });
    return new FakeQuery(table);
  },
  async rpc(name, args) {
    operations.push({ type: "rpc", name, args });
    const reply = (data) => ({ data, error: null });
    const event = receipts.get(args.p_event_id);
    const fingerprint = JSON.stringify([
      args.p_sender,
      args.p_phone_number_id,
      args.p_message_digest,
    ]);
    if (name === "fn_claim_whatsapp_event") {
      if (event) {
        if (event.fingerprint !== fingerprint)
          return reply({ status: "CONFLICT" });
        if (event.state === "PAUSED") return reply({ status: "PAUSED" });
        return reply({
          status:
            event.state === "COMPLETED" &&
            ["READY", "RETRYABLE"].includes(event.delivery)
              ? "READY"
              : event.state === "RUNNING"
                ? "BUSY"
                : "DUPLICATE",
        });
      }
      if (processedEvents.has(args.p_event_id))
        return reply({ status: "HISTORICAL" });
      if (args.p_sender !== sender) return reply({ status: "UNAVAILABLE" });
      if (
        Date.parse(whatsappUserContext.processing_expires_at ?? "") > Date.now()
      )
        return reply({ status: "BUSY" });
      whatsappUserContext.processing_lease_id = args.p_new_token;
      whatsappUserContext.processing_epoch++;
      whatsappUserContext.processing_expires_at = new Date(
        Date.now() + 120000,
      ).toISOString();
      receipts.set(args.p_event_id, {
        fingerprint,
        state: "RESERVED",
        delivery: "NONE",
        token: args.p_new_token,
        epoch: 1,
        leaseId: args.p_new_token,
        contextEpoch: whatsappUserContext.processing_epoch,
      });
      processedEvents.add(args.p_event_id);
      return reply({
        status: "CLAIMED",
        userId: "user-1",
        leaseId: args.p_new_token,
        epoch: 1,
        contextEpoch: whatsappUserContext.processing_epoch,
      });
    }
    if (name === "fn_complete_whatsapp_link_event") {
      if (event)
        return reply({
          status: event.fingerprint === fingerprint ? "READY" : "CONFLICT",
        });
      receipts.set(args.p_event_id, {
        fingerprint,
        state: "COMPLETED",
        delivery: "READY",
        text: "Solicitud de vinculación procesada. Consulta el estado en la aplicación.",
      });
      processedEvents.add(args.p_event_id);
      return reply({ status: "READY" });
    }
    if (name === "fn_prepare_whatsapp_delivery") {
      if (!event || event.fingerprint !== fingerprint)
        return reply({ status: "CONFLICT" });
      if (!["READY", "RETRYABLE"].includes(event.delivery))
        return reply({ status: event.delivery });
      if (
        event.householdId &&
        !activeWhatsAppHouseholds.some(
          (h) => h.householdId === event.householdId,
        )
      ) {
        event.delivery = "BLOCKED";
        return reply({ status: "BLOCKED" });
      }
      if (
        event.menuExpiresAt &&
        Date.parse(event.menuExpiresAt) <= Date.now()
      ) {
        event.delivery = "EXPIRED";
        return reply({ status: "EXPIRED" });
      }
      Object.assign(event, {
        delivery: "SENDING",
        deliveryToken: args.p_new_token,
        deliveryEpoch: (event.deliveryEpoch ?? 0) + 1,
      });
      return reply({
        status: "SEND",
        epoch: event.deliveryEpoch,
        text: event.text,
      });
    }
    if (name === "fn_finish_whatsapp_delivery") {
      assert.ok(
        event &&
          event.deliveryToken === args.p_token &&
          event.deliveryEpoch === args.p_epoch,
      );
      event.delivery = args.p_outcome;
      return reply({ status: args.p_outcome });
    }
    if (args.p_event_id) {
      if (
        !event ||
        event.token !== args.p_token ||
        event.epoch !== args.p_epoch
      )
        return { data: null, error: { code: "40001" } };
      if (name === "fn_begin_whatsapp_event") {
        const outcome = beginOutcomes.get(args.p_event_id);
        if (outcome === "PAUSED") {
          // Simulate a drain that committed after the claim.
          event.state = "PAUSED";
          event.token = null;
          whatsappUserContext.processing_lease_id = null;
          whatsappUserContext.processing_expires_at = null;
          whatsappUserContext.processing_epoch++;
          return reply({ status: "PAUSED" });
        }
        if (outcome === "RPC_ERROR")
          return { data: null, error: { code: "08006" } };
        if (outcome === "DUPLICATE") return reply({ status: "DUPLICATE" });
        if (outcome === "ALREADY_STARTED") event.state = "RUNNING";
        if (event.state === "RUNNING")
          return reply({ status: "ALREADY_STARTED" });
        event.state = "RUNNING";
        return reply({ status: "STARTED" });
      }
      if (name === "fn_assert_whatsapp_event")
        return reply(event.state === "RUNNING");
      if (name === "fn_renew_whatsapp_event")
        return reply(event.state === "RUNNING");
      if (name === "fn_bind_whatsapp_event_context") {
        event.householdId = whatsappUserContext.selected_household_id;
        return reply({ status: "BOUND" });
      }
      if (name === "fn_finish_whatsapp_event") {
        Object.assign(event, {
          state: "COMPLETED",
          delivery: "READY",
          text: args.p_reply_text,
          menuExpiresAt: whatsappUserContext.menu_expires_at,
        });
        return reply({ status: "COMPLETED" });
      }
      if (name === "fn_fail_whatsapp_event") {
        event.state = "UNCERTAIN";
        return reply({ status: "UNCERTAIN" });
      }
      if (name === "fn_transition_whatsapp_event_context") {
        args = {
          ...args,
          p_lease_id: event.leaseId,
          p_lease_epoch: event.contextEpoch,
        };
        name = "fn_transition_whatsapp_household_context";
      }
    }
    const leaseMatches = () =>
      whatsappUserContext.processing_lease_id === args.p_lease_id &&
      whatsappUserContext.processing_epoch === args.p_lease_epoch &&
      Date.parse(whatsappUserContext.processing_expires_at ?? "") > Date.now();
    const activeMembership = (householdId, memberId) =>
      activeWhatsAppHouseholds.find((household) =>
        household.householdId === householdId &&
        household.memberId === memberId,
      );
    if (name === "fn_acquire_whatsapp_context_lease") {
      if (Date.parse(whatsappUserContext.processing_expires_at ?? "") > Date.now()) {
        return { data: { acquired: false, epoch: null }, error: null };
      }
      whatsappUserContext.processing_lease_id = args.p_lease_id;
      whatsappUserContext.processing_epoch += 1;
      whatsappUserContext.processing_expires_at = new Date(Date.now() + 120000).toISOString();
      return { data: { acquired: true, epoch: whatsappUserContext.processing_epoch }, error: null };
    }
    if (name === "fn_renew_whatsapp_context_lease") {
      if (!leaseMatches()) return { data: false, error: null };
      whatsappUserContext.processing_expires_at = new Date(Date.now() + 120000).toISOString();
      return { data: true, error: null };
    }
    if (name === "fn_assert_whatsapp_context_lease") {
      return { data: leaseMatches(), error: null };
    }
    if (name === "fn_assert_whatsapp_active_context") {
      return {
        data: leaseMatches() &&
          whatsappUserContext.selected_household_id === args.p_household_id &&
          whatsappUserContext.selected_member_id === args.p_actor_member_id &&
          Boolean(activeMembership(args.p_household_id, args.p_actor_member_id)),
        error: null,
      };
    }
    if (name === "fn_release_whatsapp_context_lease") {
      if (whatsappUserContext.processing_lease_id === args.p_lease_id &&
          whatsappUserContext.processing_epoch === args.p_lease_epoch) {
        whatsappUserContext.processing_lease_id = null;
        whatsappUserContext.processing_expires_at = null;
        return { data: true, error: null };
      }
      return { data: false, error: null };
    }
    if (name === "fn_transition_whatsapp_household_context") {
      if (!leaseMatches()) return { data: null, error: { code: "40001" } };
      if (args.p_action === "SET_SELECTION") {
        if (!activeMembership(args.p_household_id, args.p_member_id)) {
          return { data: { status: "MEMBERSHIP_UNAVAILABLE" }, error: null };
        }
        whatsappUserContext.selected_household_id = args.p_household_id;
        whatsappUserContext.selected_member_id = args.p_member_id;
        whatsappUserContext.menu_household_ids = null;
        whatsappUserContext.menu_phone_number_id = null;
        whatsappUserContext.menu_expires_at = null;
        return { data: { status: "SELECTED", household_id: args.p_household_id, member_id: args.p_member_id }, error: null };
      }
      if (args.p_action === "OPEN_MENU") {
        whatsappUserContext.menu_household_ids = args.p_household_ids;
        whatsappUserContext.menu_phone_number_id = args.p_phone_number_id;
        whatsappUserContext.menu_expires_at = new Date(Date.now() + 1800000).toISOString();
        return { data: { status: "MENU_OPENED" }, error: null };
      }
      if (args.p_action === "CHOOSE_OPTION") {
        if (!whatsappUserContext.menu_household_ids ||
            whatsappUserContext.menu_phone_number_id !== args.p_phone_number_id) {
          return { data: { status: "NO_CURRENT_MENU" }, error: null };
        }
        if (Date.parse(whatsappUserContext.menu_expires_at) <= Date.now()) {
          whatsappUserContext.menu_household_ids = null;
          whatsappUserContext.menu_phone_number_id = null;
          whatsappUserContext.menu_expires_at = null;
          return { data: { status: "MENU_EXPIRED" }, error: null };
        }
        const chosenId = whatsappUserContext.menu_household_ids[args.p_option_number - 1];
        const chosen = activeWhatsAppHouseholds.find((household) => household.householdId === chosenId);
        if (!chosen) {
          whatsappUserContext.menu_household_ids = null;
          whatsappUserContext.menu_phone_number_id = null;
          whatsappUserContext.menu_expires_at = null;
          return { data: { status: "MEMBERSHIP_UNAVAILABLE" }, error: null };
        }
        whatsappUserContext.selected_household_id = chosen.householdId;
        whatsappUserContext.selected_member_id = chosen.memberId;
        whatsappUserContext.menu_household_ids = null;
        whatsappUserContext.menu_phone_number_id = null;
        whatsappUserContext.menu_expires_at = null;
        return { data: { status: "SELECTED", household_id: chosen.householdId, member_id: chosen.memberId }, error: null };
      }
      if (args.p_action === "CANCEL_MENU") {
        whatsappUserContext.menu_household_ids = null;
        whatsappUserContext.menu_phone_number_id = null;
        whatsappUserContext.menu_expires_at = null;
        return { data: { status: "MENU_CANCELLED" }, error: null };
      }
      if (args.p_action === "CLEAR_SELECTION") {
        whatsappUserContext.selected_household_id = null;
        whatsappUserContext.selected_member_id = null;
        whatsappUserContext.menu_household_ids = null;
        whatsappUserContext.menu_phone_number_id = null;
        whatsappUserContext.menu_expires_at = null;
        return { data: { status: "SELECTION_CLEARED" }, error: null };
      }
    }
    throw new Error(`Unexpected RPC: ${name}`);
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

function incomingPayload(id, text, from = sender, phoneNumberId = "phone-1") {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            field: "messages",
            value: {
              metadata: { phone_number_id: phoneNumberId },
              messages: [
                {
                  id,
                  from,
                  type: "text",
                  text: { body: text },
                },
              ],
            },
          },
        ],
      },
    ],
  };
}

function rawBody(payload) {
  return typeof payload === "string" ? payload : JSON.stringify(payload);
}

function signatureFor(body) {
  return `sha256=${createHmac("sha256", appSecret)
    .update(body, "utf8")
    .digest("hex")}`;
}

function signedRequest(body, signature = signatureFor(body)) {
  return new Request("https://example.test/api/webhooks/whatsapp", {
    method: "POST",
    body,
    headers: {
      "Content-Type": "application/json",
      "X-Hub-Signature-256": signature,
    },
  });
}

function unsignedRequest(body) {
  return new Request("https://example.test/api/webhooks/whatsapp", {
    method: "POST",
    body,
    headers: { "Content-Type": "application/json" },
  });
}

async function runHarness() {
  delete process.env.HOUSEMATE_MVP_HOUSEHOLD_ID;
  process.env.WHATSAPP_VERIFY_TOKEN = "verify-token";
  process.env.WHATSAPP_APP_SECRET = appSecret;
  process.env.WHATSAPP_ACCESS_TOKEN = "access-token";
  process.env.WHATSAPP_PHONE_NUMBER_ID = "phone-1";

  global.fetch = async (url, init) => {
    sentMessages.push({ url, init });
    assert.equal(url, "https://graph.facebook.com/v25.0/phone-1/messages");
    assert.equal(init.method, "POST");
    assert.equal(init.headers.Authorization, "Bearer access-token");
    const payload = JSON.parse(init.body);
    assert.equal(payload.messaging_product, "whatsapp");
    assert.equal(payload.type, "text");
    assert.ok(init.signal, "Outbound must have a bounded timeout");
    if (outboundMode === "delay") {
      outboundStarted?.();
      await outboundGate;
    }
    if (outboundMode === "timeout")
      throw new DOMException("private-timeout-detail", "TimeoutError");
    if (outboundMode === "network") {
      throw new Error("private-network-message");
    }
    if (outboundMode === "http-numeric-code") {
      return {
        ok: false,
        status: 400,
        json: async () => ({
          error: { code: 131047, message: "private-response-body" },
        }),
      };
    }
    if (outboundMode === "http-invalid-code") {
      return {
        ok: false,
        status: 403,
        json: async () => ({
          error: {
            code: "not-a-numeric-code",
            message: "private-response-body",
          },
        }),
      };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };

  const fakeConversation = {
    async processAgentMessage(context, input) {
      agentCalls.push({ context, input });
      if (agentMode === "delay") {
        agentStarted?.();
        await agentGate;
      }
      if (agentMode === "error") throw new Error("internal agent details");
      if (agentMode === "confirmed") {
        return {
          type: "CONFIRMED",
          proposalId: input.proposalId,
          status: "CONFIRMED",
          incomeId: "income-1",
          income: {},
        };
      }
      if (agentMode === "read-expenses") {
        return {
          type: "READ_RESULT",
          operation: "GET_EXPENSES",
          data: [
            {
              id: "expense-1",
              merchant: "Carulla",
              totalAmount: 80000,
              expenseDate: "2026-08-16",
              category: { id: "category-1", name: "Alimentación" },
            },
            {
              id: "expense-2",
              merchant: null,
              totalAmount: 50000,
              expenseDate: "2026-08-15",
              category: null,
            },
          ],
        };
      }
      if (agentMode === "read-expenses-large-total") {
        return {
          type: "READ_RESULT",
          operation: "GET_EXPENSES",
          data: [
            {
              id: "expense-large-1",
              merchant: "Compra grande 1",
              totalAmount: 90071992547409.9,
              expenseDate: "2026-08-16",
              category: null,
            },
            {
              id: "expense-large-2",
              merchant: "Compra grande 2",
              totalAmount: 90071992547409.9,
              expenseDate: "2026-08-15",
              category: null,
            },
          ],
        };
      }
      if (agentMode === "read-expenses-empty") {
        return {
          type: "READ_RESULT",
          operation: "GET_EXPENSES",
          data: [],
        };
      }
      if (agentMode === "read-incomes") {
        return {
          type: "READ_RESULT",
          operation: "GET_INCOMES",
          data: {
            incomes: [
              {
                id: "income-1",
                amount: 1250500,
                incomeDate: "2026-10-01",
                description: "Salario",
              },
            ],
            pagination: { page: 1, pageSize: 10, total: 1, totalPages: 1 },
            summary: { totalIncome: 1250500 },
          },
        };
      }
      if (agentMode === "read-balance") {
        return {
          type: "READ_RESULT",
          operation: "GET_BALANCE",
          data: {
            members: [
              {
                memberId,
                paid: 2000000,
                share: 749499.5,
                balance: 1250500.5,
              },
              {
                memberId: secondMemberId,
                paid: 0,
                share: 1250500.5,
                balance: -1250500.5,
              },
            ],
          },
        };
      }
      if (agentMode === "read-period-summary") {
        return {
          type: "READ_RESULT",
          operation: "GET_PERIOD_FINANCIAL_SUMMARY",
          message: [
            "Período 2026-10-01 a 2026-10-31 (fechas incluidas).",
            "Ingresos: $ 6. Gastos confirmados: $ 5,01. Neto financiero (ingresos menos gastos): $ 0,99. Movimientos: 503.",
            "Los ingresos superaron a los gastos confirmados del período.",
          ].join("\n"),
          data: {
            from: "2026-10-01",
            to: "2026-10-31",
            complete: true,
            totalIncome: 6,
            totalSpent: 5.01,
            netAmount: 0.99,
            incomeCount: 2,
            expenseCount: 501,
            movementCount: 503,
          },
        };
      }
      if (agentMode === "read-period-combined-summary") {
        return {
          type: "READ_RESULT",
          operation: "GET_PERIOD_FINANCIAL_SUMMARY",
          message: [
            "Período 2026-01-01 a 2026-10-16 (fechas incluidas).",
            "Ingresos: $ 1.250. Gastos confirmados: $ 1.589. Neto financiero (ingresos menos gastos): -$ 339. Movimientos: 505.",
            "Mayor gasto por categoría: Alimentación ($ 1.589).",
            "Ranking: Alimentación $ 1.589.",
            "Los gastos confirmados superaron a los ingresos del período.",
          ].join("\n"),
          data: {
            from: "2026-01-01",
            to: "2026-10-16",
            complete: true,
            totalIncome: 1250,
            totalSpent: 1589,
            netAmount: -339,
            incomeCount: 1,
            expenseCount: 504,
            movementCount: 505,
            categorySummary: {
              from: "2026-01-01",
              to: "2026-10-16",
              level: "MACRO",
              categoryName: null,
              complete: true,
              totalSpent: 1589,
              expenseCount: 504,
              categories: [
                { categoryName: "Alimentación", amount: 1589, isActive: true },
              ],
              topCategory: {
                categoryName: "Alimentación",
                amount: 1589,
                isActive: true,
              },
              matchedCategory: null,
              uncategorizedAmount: 0,
              unmappedAmount: 0,
            },
          },
        };
      }
      if (agentMode === "read-category-summary") {
        return {
          type: "READ_RESULT",
          operation: "GET_PERIOD_EXPENSE_CATEGORY_SUMMARY",
          message: [
            "Período 2026-10-01 a 2026-10-31 (fechas incluidas).",
            "Total de gastos confirmados: $ 1.505.",
            "Mayor gasto por categoría: Alimentación ($ 1.504).",
            "Ranking: Alimentación $ 1.504.",
            "Sin categoría: $ 1.",
          ].join("\n"),
          data: {
            from: "2026-10-01",
            to: "2026-10-31",
            level: "MACRO",
            categoryName: null,
            complete: true,
            totalSpent: 1505,
            expenseCount: 503,
            categories: [
              { categoryName: "Alimentación", amount: 1504, isActive: true },
            ],
            topCategory: {
              categoryName: "Alimentación",
              amount: 1504,
              isActive: true,
            },
            matchedCategory: null,
            uncategorizedAmount: 1,
            unmappedAmount: 0,
          },
        };
      }
      if (agentMode === "category-candidate-clarification") {
        return {
          type: "CLARIFICATION_REQUIRED",
          missingFields: ["categoryId"],
          message:
            '¿Lo clasifico como Alimentación → Supermercado? Responde "sí" para aceptar o "no" para elegir otra categoría.',
          options: [
            { id: "category-market", name: "Alimentación → Supermercado" },
          ],
        };
      }
      if(agentMode==="budget-read")return {type:"READ_RESULT",operation:"GET_BUDGET",message:"Presupuesto global del mes",data:[]};
      if (agentMode === "proposal-uncategorized-expense") {
        return {
          type: "PROPOSAL_CREATED",
          proposalId,
          budgetNotice:"Exceso calculado para prueba",
          status: "AWAITING_CONFIRMATION",
          operationType: "CREATE_EXPENSE",
          payload: {
            expense: {
              totalAmount: 85000,
              expenseDate: "2026-10-17",
              description: "Compra general",
              categoryId: null,
              categoryPath: null,
            },
          },
        };
      }
      if (agentMode === "proposal-uncategorized-income") {
        return {
          type: "PROPOSAL_CREATED",
          proposalId,
          status: "AWAITING_CONFIRMATION",
          operationType: "CREATE_INCOME",
          payload: {
            income: {
              amount: 1500000,
              incomeDate: "2026-10-17",
              description: "Pago general",
              categoryId: null,
              categoryPath: null,
            },
          },
        };
      }
      if (agentMode === "proposal-updated-uncategorized-expense") {
        return {
          type: "PROPOSAL_UPDATED",
          proposalId,
          operationType: "CREATE_EXPENSE",
          status: "AWAITING_CONFIRMATION",
          payload: {
            actorMemberId: memberId,
            source: "WHATSAPP",
            expense: {
              totalAmount: 25000,
              expenseDate: "2026-10-17",
              description: "Compra corregida",
              paidByMemberId: memberId,
              categoryId: null,
            },
          },
        };
      }
      if (agentMode === "proposal-updated-uncategorized-income") {
        return {
          type: "PROPOSAL_UPDATED",
          proposalId,
          operationType: "CREATE_INCOME",
          status: "AWAITING_CONFIRMATION",
          payload: {
            actorMemberId: memberId,
            source: "WHATSAPP",
            income: {
              amount: 90000,
              incomeDate: "2026-10-17",
              description: "Pago corregido",
              memberId,
              categoryId: null,
            },
          },
        };
      }
      if (agentMode === "proposal-missing-category") {
        return {
          type: "PROPOSAL_CREATED",
          proposalId,
          status: "AWAITING_CONFIRMATION",
          operationType: "CREATE_EXPENSE",
          payload: {
            expense: {
              totalAmount: 25000,
              expenseDate: "2026-10-17",
              description: "Datos incompletos",
            },
          },
        };
      }
      if (agentMode === "proposal-updated-expense") {
        return {
          type: "PROPOSAL_UPDATED",
          proposalId,
          operationType: "CREATE_EXPENSE",
          status: "AWAITING_CONFIRMATION",
          payload: {
            actorMemberId: memberId,
            source: "WHATSAPP",
            expense: {
              merchant: "Éxito",
              description: updatedProposalDescription,
              totalAmount: updatedProposalAmount,
              expenseDate: updatedProposalDate,
              paidByMemberId: updatedProposalPayerId,
              splits: [
                { householdMemberId: updatedProposalPayerId, percentage: 50 },
                { householdMemberId: memberId, percentage: 50 },
              ],
              categoryId: updatedProposalCategoryId,
            },
          },
        };
      }
      if (agentMode === "proposal-updated-income") {
        return {
          type: "PROPOSAL_UPDATED",
          proposalId,
          operationType: "CREATE_INCOME",
          status: "AWAITING_CONFIRMATION",
          payload: {
            actorMemberId: memberId,
            source: "WHATSAPP",
            income: {
              memberId,
              amount: updatedProposalAmount,
              incomeDate: updatedProposalDate,
              description: updatedProposalDescription,
              categoryId: updatedProposalCategoryId,
            },
          },
        };
      }
      if (agentMode === "clarification") {
        return {
          type: "CLARIFICATION_REQUIRED",
          missingFields: ["totalAmount"],
          message: "¿Cuál fue el monto del gasto?",
        };
      }
      if (agentMode === "ambiguous") {
        return {
          type: "CLARIFICATION_REQUIRED",
          missingFields: ["operation"],
          message: "¿Quieres registrar un gasto o un ingreso?",
        };
      }
      if (agentMode === "operation") {
        if (operationStep === 0) {
          assert.equal(input.message, "Registra 50000 en Éxito");
          operationStep = 1;
          return {
            type: "CLARIFICATION_REQUIRED",
            missingFields: ["operation"],
            message: "¿Quieres registrar un gasto o un ingreso?",
          };
        }
        if (operationStep === 1) {
          assert.equal(input.message, "gasto");
          operationStep = 2;
          return {
            type: "CLARIFICATION_REQUIRED",
            missingFields: ["categoryId"],
            message: "¿En qué categoría lo quieres registrar?",
          };
        }
        if (operationStep === 2) {
          assert.equal(input.message, "Food");
          operationStep = 3;
          return {
            type: "PROPOSAL_CREATED",
            proposalId,
            status: "AWAITING_CONFIRMATION",
            operationType: "CREATE_EXPENSE",
            payload: {
              expense: {
                totalAmount: 50000,
                expenseDate: "2026-08-16",
                description: "Mercado de la semana",
                categoryId: "category-food",
                categoryPath: "Alimentación → Mercado",
                merchant: "Éxito",
                paidByMemberId: secondMemberId,
                splits: [
                  { householdMemberId: secondMemberId, percentage: 70 },
                  { householdMemberId: memberId, percentage: 30 },
                ],
              },
            },
          };
        }
        assert.equal(input.message, "Sí");
        return {
          type: "CONFIRMED",
          proposalId,
          status: "CONFIRMED",
          expenseId: "expense-operation-1",
          expense: {},
        };
      }
      if (agentMode === "operation-income") {
        if (operationStep === 0) {
          assert.equal(input.message, "Registra 50000 en Éxito");
          operationStep = 1;
          return {
            type: "CLARIFICATION_REQUIRED",
            missingFields: ["operation"],
            message: "¿Quieres registrar un gasto o un ingreso?",
          };
        }
        if (operationStep === 1) {
          assert.equal(input.message, "ingreso");
          operationStep = 2;
          return {
            type: "CLARIFICATION_REQUIRED",
            missingFields: ["incomeDate", "description"],
            message: "Necesito la fecha y descripción del ingreso.",
          };
        }
        if (operationStep === 2) {
          assert.equal(
            input.message,
            "fecha: 2026-08-16; descripción: trabajo",
          );
          operationStep = 3;
          return {
            type: "CLARIFICATION_REQUIRED",
            missingFields: ["categoryId"],
            message: "¿En qué categoría quieres registrar el ingreso?",
          };
        }
        if (operationStep === 3) {
          assert.equal(input.message, "Salario");
          operationStep = 4;
          return {
            type: "PROPOSAL_CREATED",
            proposalId,
            status: "AWAITING_CONFIRMATION",
            operationType: "CREATE_INCOME",
            payload: {
              income: {
                amount: 50000,
                incomeDate: "2026-08-16",
                description: "Trabajo",
                categoryId: "category-salary",
                categoryPath: "Salario → Sueldo mensual",
                memberId,
              },
            },
          };
        }
        assert.equal(input.message, "Sí");
        return {
          type: "CONFIRMED",
          proposalId,
          status: "CONFIRMED",
          incomeId: "income-operation-1",
          income: {},
        };
      }
      if (agentMode === "h013-confirm-repeat") {
        assert.equal(input.message, "Sí");
        return operationStep++ === 0
          ? { type: "CONFIRMED", proposalId, status: "CONFIRMED", expenseId: "expense-h013", expense: {}, message: "✅ Este gasto ya fue registrado correctamente. No necesitas confirmarlo de nuevo." }
          : { type: "CONFIRMED", proposalId, status: "CONFIRMED", incomeId: "income-h013", income: {}, message: "✅ Este ingreso ya fue registrado correctamente. No necesitas confirmarlo de nuevo." };
      }
      if (agentMode === "h013-confirm-idle") {
        return { type: "CLARIFICATION_REQUIRED", missingFields: [], message: "No tienes ninguna operación pendiente por confirmar." };
      }
      if (agentMode === "h013-confirm-rejected") {
        return { type: "REJECTED", proposalId, status: "REJECTED", message: "Esta operación fue cancelada y ya no puede confirmarse." };
      }
      if (agentMode === "h012-cancel-idle") {
        assert.equal(input.message, "Cancelar");
        return { type: "CLARIFICATION_REQUIRED", missingFields: [], message: "No tienes ninguna operación pendiente por cancelar." };
      }
      if (agentMode === "h012-split-format") {
        return {
          type: "CLARIFICATION_REQUIRED",
          missingFields: ["splits"],
          message: "*👥 ¿Cómo quieres distribuir el gasto?*\n\n💰 Monto: $ 50.000\n\n*Integrantes del hogar:*\n• Felipe\n• Luis\n\n*Puedes responder:*\n• 50/50",
        };
      }
      if (agentMode === "operation-cancel") {
        if (operationStep === 0) {
          assert.equal(input.message, "Registra 50000 en Éxito");
          operationStep = 1;
          return {
            type: "CLARIFICATION_REQUIRED",
            missingFields: ["operation"],
            message: "¿Quieres registrar un gasto o un ingreso?",
          };
        }
        assert.equal(input.message, "cancelar");
        return {
          type: "REJECTED",
          proposalId,
          status: "REJECTED",
          message: "Operación cancelada.",
        };
      }
      if (agentMode === "category-create") {
        if (operationStep === 0) {
          assert.equal(input.message, "Gasté 120000 en veterinaria");
          operationStep = 1;
          return {
            type: "CLARIFICATION_REQUIRED",
            missingFields: ["categoryCreation"],
            message:
              'Actualmente no existe la categoría Mascota → Veterinaria. ¿Quieres crearla? Responde "sí" para crearla o "no" para elegir otra categoría.',
          };
        }
        if (operationStep === 1) {
          assert.equal(input.message, "Sí, créala");
          operationStep = 2;
          return {
            type: "PROPOSAL_CREATED",
            proposalId,
            status: "AWAITING_CONFIRMATION",
            operationType: "CREATE_EXPENSE",
            payload: {
              expense: {
                totalAmount: 120000,
                expenseDate: "2026-09-24",
                description: "Consulta",
                categoryId: "category-veterinaria",
                categoryPath: "Mascota → Veterinaria",
                merchant: "Veterinaria",
                paidByMemberId: memberId,
              },
            },
          };
        }
        assert.equal(input.message, "sí");
        operationStep = 3;
        return {
          type: "CONFIRMED",
          proposalId,
          status: "CONFIRMED",
          expenseId: "expense-veterinaria-1",
          expense: {},
        };
      }
      if (agentMode === "category-create-reject") {
        if (operationStep === 0) {
          assert.equal(input.message, "Gasté 120000 en veterinaria");
          operationStep = 1;
          return {
            type: "CLARIFICATION_REQUIRED",
            missingFields: ["categoryCreation"],
            message:
              'Actualmente no existe la categoría Mascota → Veterinaria. ¿Quieres crearla? Responde "sí" para crearla o "no" para elegir otra categoría.',
          };
        }
        assert.equal(input.message, "No, no la crees");
        return {
          type: "CLARIFICATION_REQUIRED",
          missingFields: ["categoryId"],
          message: "Está bien. Elige una categoría existente:",
        };
      }
      return {
        type: "PROPOSAL_CREATED",
        proposalId,
        status: "AWAITING_CONFIRMATION",
        operationType: "CREATE_EXPENSE",
        payload: {
          expense: {
            totalAmount: 100,
            expenseDate: "2026-08-16",
            description: null,
            categoryId: "category-food",
            categoryPath: "Alimentación → Mercado",
            merchant: null,
            paidByMemberId: memberId,
          },
        },
      };
    },
  };
  const fakeAgentService = {
    async findActiveProposalId(context) {
      assert.equal(context.householdId, householdId);
      assert.equal(context.actorMemberId, memberId);
      return proposalId;
    },
  };
  const load = createLoader(
    new Map([
      [conversationModule, fakeConversation],
      [agentServiceModule, fakeAgentService],
    ]),
  );
  const route = load(routeModule);

  const verified = await route.GET(
    new Request(
      "https://example.test/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=verify-token&hub.challenge=challenge-123",
    ),
  );
  assert.equal(verified.status, 200);
  assert.equal(await verified.text(), "challenge-123");
  console.log("PASS WhatsApp webhook verification succeeds");

  const invalidVerification = await route.GET(
    new Request(
      "https://example.test/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=challenge-123",
    ),
  );
  assert.equal(invalidVerification.status, 403);
  assert.ok(!(await invalidVerification.text()).includes("verify-token"));
  console.log("PASS invalid webhook verification is sanitized");

  const unsignedBody = rawBody(incomingPayload("event-unsigned", "Pagué 100"));
  const unsigned = await route.POST(unsignedRequest(unsignedBody));
  assert.equal(unsigned.status, 403);
  assert.equal(agentCalls.length, 0);
  assert.equal(sentMessages.length, 0);
  console.log("PASS unsigned webhook event is rejected before Agent");

  const invalidSignatureBody = rawBody(
    incomingPayload("event-invalid-signature", "Pagué 100"),
  );
  const validSignature = signatureFor(invalidSignatureBody);
  const invalidSignatureValue =
    validSignature.slice(0, -1) + (validSignature.endsWith("0") ? "1" : "0");
  const invalidSignature = await route.POST(
    signedRequest(invalidSignatureBody, invalidSignatureValue),
  );
  assert.equal(invalidSignature.status, 403);
  assert.equal(agentCalls.length, 0);
  assert.equal(sentMessages.length, 0);
  console.log("PASS invalid webhook signature is rejected before Agent");

  const malformedSignatureBody = rawBody(
    incomingPayload("event-malformed-signature", "Pagué 100"),
  );
  const malformedSignature = await route.POST(
    signedRequest(malformedSignatureBody, "invalid-signature"),
  );
  assert.equal(malformedSignature.status, 403);
  assert.equal(agentCalls.length, 0);
  assert.equal(sentMessages.length, 0);
  console.log("PASS malformed webhook signature is rejected");

  const originalBody = rawBody(incomingPayload("event-tampered", "Pagué 100"));
  const tamperedBody = originalBody.replace("Pagué 100", "Pagué 900");
  const tampered = await route.POST(
    signedRequest(tamperedBody, signatureFor(originalBody)),
  );
  assert.equal(tampered.status, 403);
  assert.equal(agentCalls.length, 0);
  assert.equal(sentMessages.length, 0);
  console.log("PASS modified webhook body is rejected");

  const claimAndBegin = ["fn_claim_whatsapp_event", "fn_begin_whatsapp_event"];
  const firstBody = rawBody(incomingPayload("event-1", "Pagué 100"));
  const first = await route.POST(signedRequest(firstBody));
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), { ok: true, status: "PROCESSED" });
  assert.equal(agentCalls.length, 1);
  assert.equal(agentCalls[0].context.householdId, householdId);
  assert.equal(agentCalls[0].context.actorMemberId, memberId);
  assert.equal(agentCalls[0].context.source, "WHATSAPP");
  assert.equal(agentCalls[0].context.whatsappExecution.userId, "user-1");
  assert.equal(agentCalls[0].context.whatsappExecution.epoch, 1);
  assert.equal(
    agentCalls[0].context.conversationKey,
    `whatsapp:phone-1:${sender}`,
  );
  assert.equal(agentCalls[0].input.message, "Pagué 100");
  assert.equal(sentMessages.length, 1);
  const firstProposalText = JSON.parse(sentMessages[0].init.body).text.body;
  assert.match(firstProposalText, /Voy a guardar este gasto/);
  assert.match(firstProposalText, /100/);
  assert.match(firstProposalText, /16\/08\/2026/);
  assert.match(firstProposalText, /Alimentación → Mercado/);
  assert.equal(
    (firstProposalText.match(/Categoría: Alimentación → Mercado/g) ?? [])
      .length,
    1,
  );
  assert.match(firstProposalText, /Descripción: Sin descripción/);
  assert.doesNotMatch(firstProposalText, /42000000-/);
  assert.equal(operations.filter(({ type }) => type === "insert").length, 0);
  assert.deepEqual(
    operations
      .filter(
        ({ type, args }) => type === "rpc" && args.p_event_id === "event-1",
      )
      .slice(0, 2)
      .map(({ name }) => name),
    claimAndBegin,
  );
  console.log(
    "PASS text message resolves controlled context and delegates to Agent",
  );

  const duplicate = await route.POST(signedRequest(firstBody));
  assert.equal(duplicate.status, 200);
  assert.deepEqual(await duplicate.json(), { ok: true, status: "DUPLICATE" });
  assert.equal(agentCalls.length, 1);
  assert.equal(sentMessages.length, 1);
  console.log("PASS duplicate event does not invoke Agent or send again");

  const databaseCallsSince = (start) =>
    operations
      .slice(start)
      .map(({ type, name }) => (type === "rpc" ? name : type));
  const agentCallsBeforeBeginChecks = agentCalls.length;
  const sentMessagesBeforeBeginChecks = sentMessages.length;

  const pausedEventId = "event-paused-at-begin";
  beginOutcomes.set(pausedEventId, "PAUSED");
  const pausedBody = rawBody(incomingPayload(pausedEventId, "Pagué 100"));
  const beforePausedBegin = operations.length;
  const pausedAtBegin = await route.POST(signedRequest(pausedBody));
  assert.equal(pausedAtBegin.status, 200);
  const pausedAcknowledgement = await pausedAtBegin.text();
  assert.deepEqual(JSON.parse(pausedAcknowledgement), {
    ok: true,
    status: "DUPLICATE",
  });
  assert.deepEqual(databaseCallsSince(beforePausedBegin), claimAndBegin);
  assert.equal(receipts.get(pausedEventId).state, "PAUSED");
  assert.equal(receipts.get(pausedEventId).token, null);
  assert.ok(processedEvents.has(pausedEventId));

  const beforePausedClaim = operations.length;
  const pausedAtClaim = await route.POST(signedRequest(pausedBody));
  assert.equal(pausedAtClaim.status, 200);
  assert.equal(await pausedAtClaim.text(), pausedAcknowledgement);
  assert.deepEqual(databaseCallsSince(beforePausedClaim), [
    "fn_claim_whatsapp_event",
  ]);
  console.log(
    "PASS claim and begin PAUSED acknowledge identically without follow-up RPCs",
  );

  beginOutcomes.set("event-already-started", "ALREADY_STARTED");
  const beforeAlreadyStarted = operations.length;
  const alreadyStarted = await route.POST(
    signedRequest(
      rawBody(incomingPayload("event-already-started", "Pagué 100")),
    ),
  );
  assert.equal(alreadyStarted.status, 200);
  assert.equal(await alreadyStarted.text(), pausedAcknowledgement);
  assert.deepEqual(databaseCallsSince(beforeAlreadyStarted), [
    ...claimAndBegin,
    "fn_release_whatsapp_context_lease",
  ]);

  for (const outcome of ["RPC_ERROR", "DUPLICATE"]) {
    const eventId = `event-invalid-begin-${outcome}`;
    beginOutcomes.set(eventId, outcome);
    const beforeError = operations.length;
    const response = await route.POST(
      signedRequest(rawBody(incomingPayload(eventId, "Pagué 100"))),
    );
    assert.equal(response.status, 500, outcome);
    assert.deepEqual(await response.json(), {
      error: {
        code: "INTERNAL_ERROR",
        message: "No fue posible procesar el mensaje.",
      },
    });
    assert.deepEqual(databaseCallsSince(beforeError), [
      ...claimAndBegin,
      "fn_fail_whatsapp_event",
      "fn_release_whatsapp_context_lease",
    ]);
  }
  assert.equal(agentCalls.length, agentCallsBeforeBeginChecks);
  assert.equal(sentMessages.length, sentMessagesBeforeBeginChecks);
  console.log(
    "PASS already-started, invalid begin status and begin error preserve their handling",
  );

  agentMode = "category-candidate-clarification";
  const candidateResponse = await route.POST(
    signedRequest(
      rawBody(
        incomingPayload(
          "event-category-candidate-clarification",
          "Gasté 85 mil en mercado",
        ),
      ),
    ),
  );
  assert.equal(candidateResponse.status, 200);
  const candidateVisibleText = JSON.parse(sentMessages.at(-1).init.body).text
    .body;
  assert.match(candidateVisibleText, /Alimentación → Supermercado/);
  assert.match(
    candidateVisibleText,
    /"sí" para aceptar o "no" para elegir otra categoría/,
  );
  assert.doesNotMatch(
    candidateVisibleText,
    /Sí para confirmar|Operación confirmada/,
  );
  console.log(
    "PASS WhatsApp renders candidate clarification without a confirmable proposal",
  );

  const uncategorizedProposalScenarios = [
    {
      mode: "proposal-uncategorized-expense",
      eventId: "event-proposal-uncategorized-expense",
      text: "Gasté 85 mil en una compra general",
      expected: /Categoría: Sin categoría/,
      expectedAmount: /\$ 85\.000/,
    },
    {
      mode: "proposal-uncategorized-income",
      eventId: "event-proposal-uncategorized-income",
      text: "Recibí un millón y medio de salario",
      expected: /Categoría: Sin categoría/,
      expectedAmount: /\$ 1\.500\.000/,
    },
    {
      mode: "proposal-updated-uncategorized-expense",
      eventId: "event-proposal-updated-uncategorized-expense",
      text: "Corrige el gasto general",
      expected: /Categoría: Sin categoría/,
    },
    {
      mode: "proposal-updated-uncategorized-income",
      eventId: "event-proposal-updated-uncategorized-income",
      text: "Corrige el ingreso general",
      expected: /Categoría: Sin categoría/,
    },
  ];
  agentMode="budget-read";
  const budgetResponse=await route.POST(signedRequest(rawBody(incomingPayload("event-budget-report","Ver presupuesto"))));
  assert.equal(budgetResponse.status,200);
  assert.match(JSON.parse(sentMessages.at(-1).init.body).text.body,/Presupuesto global del mes/);
  console.log("PASS WhatsApp budget query rendering");
  const presentationAgentCallsBefore = agentCalls.length;
  const presentationMessagesBefore = sentMessages.length;
  for (const scenario of uncategorizedProposalScenarios) {
    agentMode = scenario.mode;
    const response = await route.POST(
      signedRequest(rawBody(incomingPayload(scenario.eventId, scenario.text))),
    );
    assert.equal(response.status, 200);
    const visibleText = JSON.parse(sentMessages.at(-1).init.body).text.body;
    assert.match(visibleText, scenario.expected);
    if(scenario.mode==="proposal-uncategorized-expense")assert.match(visibleText,/Exceso calculado para prueba/);
    if (scenario.expectedAmount)
      assert.match(visibleText, scenario.expectedAmount);
    assert.equal(
      (visibleText.match(/Categoría: Sin categoría/g) ?? []).length,
      1,
    );
    assert.match(
      visibleText,
      /Escribe Sí para confirmar, No para cancelar o indica qué dato quieres modificar/i,
    );
  }
  assert.equal(agentCalls.length, presentationAgentCallsBefore + 4);
  assert.equal(sentMessages.length, presentationMessagesBefore + 4);

  agentMode = "proposal-missing-category";
  const missingCategoryResponse = await route.POST(
    signedRequest(
      rawBody(
        incomingPayload(
          "event-proposal-missing-category",
          "Registra gasto con información incompleta",
        ),
      ),
    ),
  );
  assert.equal(missingCategoryResponse.status, 200);
  const missingCategoryText = JSON.parse(sentMessages.at(-1).init.body).text
    .body;
  assert.doesNotMatch(missingCategoryText, /Categoría: Sin categoría/);

  agentMode = "clarification";
  const clarificationResponse = await route.POST(
    signedRequest(
      rawBody(incomingPayload("event-proposal-clarification", "¿Cuánto fue?")),
    ),
  );
  assert.equal(clarificationResponse.status, 200);
  const clarificationText = JSON.parse(sentMessages.at(-1).init.body).text.body;
  assert.equal(clarificationText, "¿Cuál fue el monto del gasto?");
  assert.doesNotMatch(clarificationText, /Categoría: Sin categoría/);
  assert.equal(
    operations.filter(
      ({ type, table }) =>
        type === "insert" &&
        ["tb_expenses", "tb_incomes", "tb_pending_proposals"].includes(table),
    ).length,
    0,
  );
  console.log(
    "PASS WhatsApp renders explicit uncategorized proposals without bypassing confirmation",
  );

  agentMode = "read-expenses";
  const expenseRead = await route.POST(
    signedRequest(
      rawBody(incomingPayload("event-read-expenses", "¿Cuánto gasté?")),
    ),
  );
  assert.equal(expenseRead.status, 200);
  const expenseReadBody = JSON.parse(sentMessages.at(-1).init.body).text.body;
  assert.ok(expenseReadBody.includes("Encontré 2 gastos:"));
  assert.ok(expenseReadBody.includes("1. Carulla"));
  assert.ok(expenseReadBody.includes("2. Gasto"));
  assert.ok(expenseReadBody.includes("Alimentación"));
  assert.ok(expenseReadBody.includes("Sin categoría"));
  assert.ok(expenseReadBody.includes("16/08/2026"));
  assert.ok(expenseReadBody.includes("15/08/2026"));
  assert.ok(expenseReadBody.includes("Carulla — $ 80.000"));
  assert.ok(expenseReadBody.includes("Total: $ 130.000"));
  console.log("PASS WhatsApp expense reads render details and total");

  agentMode = "read-expenses-large-total";
  const largeExpenseRead = await route.POST(
    signedRequest(
      rawBody(
        incomingPayload("event-read-expenses-large-total", "¿Cuánto gasté?"),
      ),
    ),
  );
  assert.equal(largeExpenseRead.status, 200);
  const largeExpenseReadBody = JSON.parse(sentMessages.at(-1).init.body).text
    .body;
  assert.ok(
    largeExpenseReadBody.includes("Compra grande 1 — $ 90.071.992.547.409,90"),
  );
  assert.ok(largeExpenseReadBody.includes("Total: $ 180.143.985.094.819,80"));
  console.log(
    "PASS WhatsApp expense total stays exact above Number safe cents",
  );

  agentMode = "read-expenses-empty";
  const emptyExpenseRead = await route.POST(
    signedRequest(
      rawBody(incomingPayload("event-read-expenses-empty", "¿Cuánto gasté?")),
    ),
  );
  assert.equal(emptyExpenseRead.status, 200);
  assert.equal(
    JSON.parse(sentMessages.at(-1).init.body).text.body,
    "No encontré gastos con esos criterios.",
  );
  console.log("PASS empty WhatsApp expense reads are rendered clearly");

  const previousIncomeMode = agentMode;
  agentMode = "read-incomes";
  try {
    const incomeRead = await route.POST(
      signedRequest(
        rawBody(incomingPayload("event-read-incomes", "¿Cuánto recibí?")),
      ),
    );
    assert.equal(incomeRead.status, 200);
    assert.equal(
      JSON.parse(sentMessages.at(-1).init.body).text.body,
      "Ingresos encontrados: 1. Total: $ 1.250.500.",
    );
  } finally {
    agentMode = previousIncomeMode;
  }
  console.log("PASS WhatsApp income reads render grouped COP totals");

  const previousBalanceMode = agentMode;
  agentMode = "read-balance";
  try {
    const balanceRead = await route.POST(
      signedRequest(
        rawBody(
          incomingPayload(
            "event-read-balance",
            "¿Cuál es el balance del hogar?",
          ),
        ),
      ),
    );
    assert.equal(balanceRead.status, 200);
    const balanceReadText = JSON.parse(sentMessages.at(-1).init.body).text.body;
    assert.equal(
      balanceReadText,
      [
        "Balance del hogar:",
        "• Integrante 1: $ 1.250.500,50",
        "• Integrante 2: -$ 1.250.500,50",
      ].join("\n"),
    );
    assert.doesNotMatch(balanceReadText, /Balance consultado correctamente/);
  } finally {
    agentMode = previousBalanceMode;
  }
  console.log("PASS WhatsApp balance reads render signed grouped COP amounts");

  const previousSummaryMode = agentMode;
  agentMode = "read-period-summary";
  try {
    const periodSummary = await route.POST(
      signedRequest(
        rawBody(
          incomingPayload(
            "event-read-period-summary",
            "Resume el período financiero.",
          ),
        ),
      ),
    );
    assert.equal(periodSummary.status, 200);
    assert.equal(
      JSON.parse(sentMessages.at(-1).init.body).text.body,
      [
        "Período 2026-10-01 a 2026-10-31 (fechas incluidas).",
        "Ingresos: $ 6. Gastos confirmados: $ 5,01. Neto financiero (ingresos menos gastos): $ 0,99. Movimientos: 503.",
        "Los ingresos superaron a los gastos confirmados del período.",
      ].join("\n"),
    );
  } finally {
    agentMode = previousSummaryMode;
  }
  console.log("PASS WhatsApp period summary preserves formatted COP amounts");

  const previousCombinedSummaryMode = agentMode;
  agentMode = "read-period-combined-summary";
  try {
    const combinedSummary = await route.POST(
      signedRequest(
        rawBody(
          incomingPayload(
            "event-read-period-combined-summary",
            "Resume ingresos, gastos y el desglose por categoría de enero a octubre.",
          ),
        ),
      ),
    );
    assert.equal(combinedSummary.status, 200);
    const combinedSummaryText = JSON.parse(sentMessages.at(-1).init.body).text
      .body;
    assert.equal(
      combinedSummaryText,
      [
        "Período 2026-01-01 a 2026-10-16 (fechas incluidas).",
        "Ingresos: $ 1.250. Gastos confirmados: $ 1.589. Neto financiero (ingresos menos gastos): -$ 339. Movimientos: 505.",
        "Mayor gasto por categoría: Alimentación ($ 1.589).",
        "Ranking: Alimentación $ 1.589.",
        "Los gastos confirmados superaron a los ingresos del período.",
      ].join("\n"),
    );
  } finally {
    agentMode = previousCombinedSummaryMode;
  }
  console.log(
    "PASS WhatsApp combined financial and category summary preserves Agent output",
  );

  const previousAgentMode = agentMode;
  agentMode = "read-category-summary";
  try {
    const categorySummary = await route.POST(
      signedRequest(
        rawBody(
          incomingPayload(
            "event-read-category-summary",
            "¿Cuál fue nuestra categoría de mayor gasto?",
          ),
        ),
      ),
    );
    assert.equal(categorySummary.status, 200);
    const categorySummaryText = JSON.parse(sentMessages.at(-1).init.body).text
      .body;
    assert.equal(
      categorySummaryText,
      [
        "Período 2026-10-01 a 2026-10-31 (fechas incluidas).",
        "Total de gastos confirmados: $ 1.505.",
        "Mayor gasto por categoría: Alimentación ($ 1.504).",
        "Ranking: Alimentación $ 1.504.",
        "Sin categoría: $ 1.",
      ].join("\n"),
    );
    assert.doesNotMatch(
      categorySummaryText,
      /Balance consultado correctamente/,
    );
  } finally {
    agentMode = previousAgentMode;
  }
  console.log(
    "PASS WhatsApp category summary renders the Agent summary message",
  );

  agentMode = "clarification";
  const clarification = await route.POST(
    signedRequest(
      rawBody(incomingPayload("event-clarification", "Pagué algo")),
    ),
  );
  assert.equal(clarification.status, 200);
  assert.equal(
    JSON.parse(sentMessages.at(-1).init.body).text.body,
    "¿Cuál fue el monto del gasto?",
  );
  console.log("PASS WhatsApp clarification preserves Agent message");

  agentMode = "proposal-updated-expense";
  updatedProposalAmount = 70000;
  updatedProposalDate = "2026-08-16";
  updatedProposalDescription = "Mercado de la semana";
  updatedProposalCategoryId = "category-food";
  updatedProposalPayerId = secondMemberId;
  const updatedExpense = await route.POST(
    signedRequest(
      rawBody(
        incomingPayload("event-proposal-updated-expense", "Fueron 70000"),
      ),
    ),
  );
  assert.equal(updatedExpense.status, 200);
  const updatedExpenseText = JSON.parse(sentMessages.at(-1).init.body).text
    .body;
  assert.match(updatedExpenseText, /Propuesta actualizada/);
  assert.match(updatedExpenseText, /Monto: \$ 70\.000/);
  assert.match(updatedExpenseText, /16\/08\/2026/);
  assert.match(updatedExpenseText, /Mercado de la semana/);
  assert.match(updatedExpenseText, /Alimentación/);
  assert.equal((updatedExpenseText.match(/Categoría:/g) ?? []).length, 1);
  assert.match(updatedExpenseText, /Alejandra/);
  assert.match(updatedExpenseText, /Reparto:/);
  assert.match(updatedExpenseText, /50\.00%/);
  assert.match(updatedExpenseText, /Escribe Sí para confirmar|Responde "sí" para confirmar/);
  assert.doesNotMatch(updatedExpenseText, /42000000-/);
  console.log(
    "PASS WhatsApp corrected Expense proposal renders updated fields",
  );

  updatedProposalAmount = 80000;
  updatedProposalDescription = "Mercado actualizado";
  const secondUpdatedExpense = await route.POST(
    signedRequest(
      rawBody(
        incomingPayload("event-proposal-updated-expense-2", "Fueron 80000"),
      ),
    ),
  );
  assert.equal(secondUpdatedExpense.status, 200);
  const secondUpdatedExpenseText = JSON.parse(sentMessages.at(-1).init.body)
    .text.body;
  assert.match(secondUpdatedExpenseText, /80[.,]000/);
  assert.doesNotMatch(secondUpdatedExpenseText, /70[.,]000/);
  assert.match(secondUpdatedExpenseText, /Mercado actualizado/);
  console.log(
    "PASS consecutive WhatsApp corrections render the latest proposal",
  );

  agentMode = "proposal-updated-income";
  updatedProposalAmount = 3000000;
  updatedProposalDate = "2026-08-20";
  updatedProposalDescription = "Salario de agosto";
  updatedProposalCategoryId = "category-salary";
  const updatedIncome = await route.POST(
    signedRequest(
      rawBody(
        incomingPayload("event-proposal-updated-income", "Fueron 3000000"),
      ),
    ),
  );
  assert.equal(updatedIncome.status, 200);
  const updatedIncomeText = JSON.parse(sentMessages.at(-1).init.body).text.body;
  assert.match(updatedIncomeText, /Propuesta actualizada/);
  assert.match(updatedIncomeText, /Monto: \$ 3\.000\.000/);
  assert.match(updatedIncomeText, /20\/08\/2026/);
  assert.match(updatedIncomeText, /Salario de agosto/);
  assert.match(updatedIncomeText, /Salario/);
  assert.equal((updatedIncomeText.match(/Categoría:/g) ?? []).length, 1);
  assert.match(updatedIncomeText, /Felipe/);
  assert.doesNotMatch(updatedIncomeText, /Comercio:/);
  assert.doesNotMatch(updatedIncomeText, /Pagador:/);
  assert.doesNotMatch(updatedIncomeText, /42000000-/);
  console.log("PASS WhatsApp corrected Income proposal renders updated fields");

  agentMode = "ambiguous";
  const ambiguous = await route.POST(
    signedRequest(
      rawBody(
        incomingPayload("event-ambiguous-movement", "Registra 50000 en Éxito"),
      ),
    ),
  );
  assert.equal(ambiguous.status, 200);
  assert.equal(
    JSON.parse(sentMessages.at(-1).init.body).text.body,
    "¿Quieres registrar un gasto o un ingreso?",
  );
  console.log("PASS WhatsApp ambiguous registrations ask for operation");

  agentMode = "confirmed";
  const confirmationBody = rawBody(incomingPayload("event-2", "Sí"));
  const confirmation = await route.POST(signedRequest(confirmationBody));
  assert.equal(confirmation.status, 200);
  assert.equal(agentCalls.at(-1).input.proposalId, proposalId);
  console.log(
    "PASS confirmation resolves PendingProposal.id from controlled conversation",
  );

  const agentCallsBeforeIgnoredEvents = agentCalls.length;
  const unsupported = await route.POST(
    signedRequest(rawBody({ object: "whatsapp_business_account", entry: [] })),
  );
  assert.deepEqual(await unsupported.json(), { ok: true, ignored: true });
  assert.equal(agentCalls.length, agentCallsBeforeIgnoredEvents);
  console.log("PASS unsupported event is ignored safely");

  const invalidJson = await route.POST(signedRequest("not-json"));
  assert.equal(invalidJson.status, 400);
  console.log("PASS invalid JSON is rejected");

  const unknown = await route.POST(
    signedRequest(
      rawBody(incomingPayload("event-unknown", "Hola", unknownSender)),
    ),
  );
  assert.equal(unknown.status, 500);
  assert.equal(agentCalls.length, agentCallsBeforeIgnoredEvents);
  console.log("PASS unknown sender cannot select a household or actor");

  agentMode = "error";
  const agentError = await route.POST(
    signedRequest(rawBody(incomingPayload("event-agent-error", "Hola"))),
  );
  assert.equal(agentError.status, 500);
  assert.ok(!(await agentError.text()).includes("internal agent details"));
  console.log("PASS Agent errors are sanitized");

  agentMode = "proposal";
  const savedAccessToken = process.env.WHATSAPP_ACCESS_TOKEN;
  delete process.env.WHATSAPP_ACCESS_TOKEN;
  const missingConfiguration = await captureInfo(() =>
    route.POST(
      signedRequest(
        rawBody(
          incomingPayload("event-provider-missing-configuration", "Hola"),
        ),
      ),
    ),
  );
  process.env.WHATSAPP_ACCESS_TOKEN = savedAccessToken;
  assert.equal(missingConfiguration.result.status, 500);
  assert.deepEqual(outboundDiagnostics(missingConfiguration.entries), [
    { stage: "whatsapp_outbound", failureKind: "missing_configuration" },
  ]);

  outboundMode = "network";
  const networkFailure = await captureInfo(() =>
    route.POST(
      signedRequest(rawBody(incomingPayload("event-provider-network", "Hola"))),
    ),
  );
  assert.equal(networkFailure.result.status, 500);
  assert.deepEqual(outboundDiagnostics(networkFailure.entries), [
    { stage: "whatsapp_outbound", failureKind: "network" },
  ]);

  outboundMode = "http-numeric-code";
  const numericHttpFailure = await captureInfo(() =>
    route.POST(
      signedRequest(
        rawBody(incomingPayload("event-provider-http-numeric", "Hola")),
      ),
    ),
  );
  assert.equal(numericHttpFailure.result.status, 500);
  assert.deepEqual(outboundDiagnostics(numericHttpFailure.entries), [
    {
      stage: "whatsapp_outbound",
      failureKind: "http",
      httpStatus: 400,
      providerCode: 131047,
    },
  ]);

  outboundMode = "http-invalid-code";
  const invalidHttpFailure = await captureInfo(() =>
    route.POST(
      signedRequest(
        rawBody(incomingPayload("event-provider-http-invalid", "Hola")),
      ),
    ),
  );
  assert.equal(invalidHttpFailure.result.status, 500);
  assert.deepEqual(outboundDiagnostics(invalidHttpFailure.entries), [
    { stage: "whatsapp_outbound", failureKind: "http", httpStatus: 403 },
  ]);

  outboundMode = "success";
  const successfulOutbound = await captureInfo(() =>
    route.POST(
      signedRequest(rawBody(incomingPayload("event-provider-success", "Hola"))),
    ),
  );
  assert.equal(successfulOutbound.result.status, 200);
  assert.deepEqual(outboundDiagnostics(successfulOutbound.entries), []);

  const providerDiagnosticText = JSON.stringify([
    ...missingConfiguration.entries,
    ...networkFailure.entries,
    ...numericHttpFailure.entries,
    ...invalidHttpFailure.entries,
    ...successfulOutbound.entries,
  ]);
  for (const forbidden of [
    savedAccessToken,
    process.env.WHATSAPP_PHONE_NUMBER_ID,
    sender,
    "graph.facebook.com",
    "private-network-message",
    "private-response-body",
  ]) {
    assert.equal(providerDiagnosticText.includes(forbidden), false);
  }
  assert.doesNotMatch(
    await networkFailure.result.text(),
    /access-token|phone-1/,
  );
  assert.doesNotMatch(
    await numericHttpFailure.result.text(),
    /private-response-body/,
  );
  console.log(
    "PASS WhatsApp outbound diagnostics classify failures without sensitive data",
  );

  const beforeRecoveryAgent = agentCalls.length,
    beforeRecoverySends = sentMessages.length;
  assert.equal(
    receipts.get("event-provider-missing-configuration").delivery,
    "RETRYABLE",
  );
  const recoveredReply = receipts.get(
    "event-provider-missing-configuration",
  ).text;
  const recovery = await route.POST(
    signedRequest(
      rawBody(incomingPayload("event-provider-missing-configuration", "Hola")),
    ),
  );
  assert.equal(recovery.status, 200);
  assert.equal(agentCalls.length, beforeRecoveryAgent);
  assert.equal(sentMessages.length, beforeRecoverySends + 1);
  assert.equal(
    JSON.parse(sentMessages.at(-1).init.body).text.body,
    recoveredReply,
  );
  assert.equal(
    receipts.get("event-provider-missing-configuration").delivery,
    "ACCEPTED",
  );
  for (const id of [
    "event-provider-network",
    "event-provider-http-numeric",
    "event-provider-http-invalid",
  ]) {
    const sends = sentMessages.length;
    assert.equal(receipts.get(id).delivery, "UNKNOWN");
    assert.equal(
      (await route.POST(signedRequest(rawBody(incomingPayload(id, "Hola")))))
        .status,
      200,
    );
    assert.equal(sentMessages.length, sends);
    assert.equal(agentCalls.length, beforeRecoveryAgent);
  }
  outboundMode = "timeout";
  assert.equal(
    (
      await route.POST(
        signedRequest(
          rawBody(incomingPayload("event-timeout-recovery", "Hola")),
        ),
      )
    ).status,
    500,
  );
  assert.equal(receipts.get("event-timeout-recovery").delivery, "UNKNOWN");
  const afterTimeoutAgent = agentCalls.length,
    afterTimeoutSends = sentMessages.length;
  outboundMode = "success";
  assert.equal(
    (
      await route.POST(
        signedRequest(
          rawBody(incomingPayload("event-timeout-recovery", "Hola")),
        ),
      )
    ).status,
    200,
  );
  assert.equal(agentCalls.length, afterTimeoutAgent);
  assert.equal(sentMessages.length, afterTimeoutSends);
  console.log(
    "PASS persisted reply retries only proven pre-HTTP failure; network/HTTP/timeout UNKNOWN never resend or invoke Agent",
  );

  let releaseOutbound;
  outboundGate = new Promise((resolve) => {
    releaseOutbound = resolve;
  });
  const startedOutbound = new Promise((resolve) => {
    outboundStarted = resolve;
  });
  outboundMode = "delay";
  const concurrentBody = rawBody(
    incomingPayload("event-concurrent-outbound", "Hola"),
  );
  const sending = route.POST(signedRequest(concurrentBody));
  await startedOutbound;
  const concurrentAgent = agentCalls.length,
    concurrentSends = sentMessages.length;
  assert.equal((await route.POST(signedRequest(concurrentBody))).status, 200);
  assert.equal(agentCalls.length, concurrentAgent);
  assert.equal(sentMessages.length, concurrentSends);
  releaseOutbound();
  assert.equal((await sending).status, 200);
  outboundMode = "success";
  outboundStarted = undefined;
  outboundGate = Promise.resolve();
  console.log(
    "PASS simultaneous redelivery while SENDING makes one outbound call",
  );

  const beforeLinkAgent = agentCalls.length;
  for (const text of [
    "VINCULAR malformed",
    `VINCULAR 52000000-0000-4000-8000-000000000001 ${"a".repeat(43)}`,
  ]) {
    const linkBody = rawBody(
      incomingPayload(`event-link-${text.length}`, text, unknownSender),
    );
    const capture = await captureInfo(() =>
      route.POST(signedRequest(linkBody)),
    );
    assert.equal(capture.result.status, 200);
    assert.equal(agentCalls.length, beforeLinkAgent);
    assert.ok(!JSON.stringify(capture.entries).includes("a".repeat(43)));
    assert.match(
      JSON.parse(sentMessages.at(-1).init.body).text.body,
      /Consulta el estado en la aplicación/,
    );
    const sends = sentMessages.length;
    await route.POST(signedRequest(linkBody));
    assert.equal(sentMessages.length, sends);
  }
  console.log(
    "PASS reserved linking commands bypass ordinary identity and Agent, disclose no secret and deduplicate delivery",
  );

  agentMode = "operation";
  operationStep = 0;
  const operationEvents = [
    ["event-operation-start", "Registra 50000 en Éxito"],
    ["event-operation-choice", "gasto"],
    ["event-operation-category", "Food"],
    ["event-operation-confirm", "Sí"],
  ];
  for (const [eventId, text] of operationEvents) {
    const response = await route.POST(
      signedRequest(rawBody(incomingPayload(eventId, text))),
    );
    assert.equal(response.status, 200);
    if (eventId === "event-operation-category") {
      var operationProposalText = JSON.parse(sentMessages.at(-1).init.body).text
        .body;
    }
  }
  const operationCalls = agentCalls.slice(-4);
  assert.deepEqual(
    operationCalls.map(({ input }) => input.message),
    operationEvents.map(([, text]) => text),
  );
  assert.equal(
    new Set(operationCalls.map(({ context }) => context.conversationKey)).size,
    1,
  );
  assert.equal(operationStep, 3);
  assert.match(operationProposalText, /Alejandra/);
  assert.match(operationProposalText, /70\.00%/);
  assert.match(operationProposalText, /30\.00%/);
  assert.match(operationProposalText, /Reparto:/);
  console.log(
    "PASS WhatsApp operation continuation preserves context through category and confirmation",
  );

  agentMode = "operation-income";
  operationStep = 0;
  const incomeOperationEvents = [
    ["event-income-operation-start", "Registra 50000 en Éxito"],
    ["event-income-operation-choice", "ingreso"],
    [
      "event-income-operation-details",
      "fecha: 2026-08-16; descripción: trabajo",
    ],
    ["event-income-operation-category", "Salario"],
    ["event-income-operation-confirm", "Sí"],
  ];
  let incomeOperationProposalText = "";
  for (const [eventId, text] of incomeOperationEvents) {
    const response = await route.POST(
      signedRequest(rawBody(incomingPayload(eventId, text))),
    );
    assert.equal(response.status, 200);
    if (text === "Salario")
      incomeOperationProposalText = JSON.parse(sentMessages.at(-1).init.body)
        .text.body;
  }
  const incomeOperationCalls = agentCalls.slice(-5);
  assert.deepEqual(
    incomeOperationCalls.map(({ input }) => input.message),
    incomeOperationEvents.map(([, text]) => text),
  );
  assert.equal(operationStep, 4);
  assert.match(incomeOperationProposalText, /Voy a guardar este ingreso/);
  assert.match(incomeOperationProposalText, /50[.,]000/);
  assert.match(incomeOperationProposalText, /16\/08\/2026/);
  assert.match(incomeOperationProposalText, /Trabajo/);
  assert.match(incomeOperationProposalText, /Salario → Sueldo mensual/);
  console.log(
    "PASS WhatsApp income operation continuation reaches confirmation",
  );

  agentMode = "operation-cancel";
  operationStep = 0;
  const cancelOperationEvents = [
    ["event-cancel-operation-start", "Registra 50000 en Éxito"],
    ["event-cancel-operation", "cancelar"],
  ];
  for (const [eventId, text] of cancelOperationEvents) {
    const response = await route.POST(
      signedRequest(rawBody(incomingPayload(eventId, text))),
    );
    assert.equal(response.status, 200);
  }
  console.log("PASS WhatsApp operation cancellation preserves safe flow");

  const activeHouseholdBeforeCancel = whatsappUserContext.selected_household_id;
  agentMode = "h012-cancel-idle";
  for (const eventId of ["event-h012-idle-cancel", "event-h012-idle-cancel-repeat"]) {
    const response = await route.POST(signedRequest(rawBody(incomingPayload(eventId, "Cancelar"))));
    assert.equal(response.status, 200);
    assert.equal(JSON.parse(sentMessages.at(-1).init.body).text.body, "No tienes ninguna operación pendiente por cancelar.");
    assert.equal(whatsappUserContext.selected_household_id, activeHouseholdBeforeCancel);
  }
  agentMode = "h012-split-format";
  const splitFormatResponse = await route.POST(signedRequest(rawBody(incomingPayload("event-h012-split-format", "Gasté 50.000"))));
  assert.equal(splitFormatResponse.status, 200);
  assert.equal(JSON.parse(sentMessages.at(-1).init.body).text.body, "*👥 ¿Cómo quieres distribuir el gasto?*\n\n💰 Monto: $ 50.000\n\n*Integrantes del hogar:*\n• Felipe\n• Luis\n\n*Puedes responder:*\n• 50/50");
  assert.equal(whatsappUserContext.selected_household_id, activeHouseholdBeforeCancel);
  console.log("PASS H0.1.2 WhatsApp preserves cancellation response, selection and native bold formatting");

  agentMode = "h013-confirm-repeat";
  operationStep = 0;
  for (const [kind, expected] of [
    ["expense", "✅ Este gasto ya fue registrado correctamente. No necesitas confirmarlo de nuevo."],
    ["income", "✅ Este ingreso ya fue registrado correctamente. No necesitas confirmarlo de nuevo."],
  ]) {
    const event = incomingPayload("event-h013-confirm-" + kind, "Sí");
    const response = await route.POST(signedRequest(rawBody(event)));
    assert.equal(response.status, 200);
    assert.equal(JSON.parse(sentMessages.at(-1).init.body).text.body, expected);
    const deliveries = sentMessages.length;
    const callsBeforeDuplicate = agentCalls.length;
    const duplicate = await route.POST(signedRequest(rawBody(event)));
    assert.equal(duplicate.status, 200);
    assert.equal(sentMessages.length, deliveries);
    assert.equal(agentCalls.length, callsBeforeDuplicate);
  }
  for (const [mode, expected] of [
    ["h013-confirm-idle", "No tienes ninguna operación pendiente por confirmar."],
    ["h013-confirm-rejected", "Esta operación fue cancelada y ya no puede confirmarse."],
  ]) {
    agentMode = mode;
    const response = await route.POST(signedRequest(rawBody(incomingPayload("event-" + mode, "Confirmar"))));
    assert.equal(response.status, 200);
    assert.equal(JSON.parse(sentMessages.at(-1).init.body).text.body, expected);
    assert.equal(whatsappUserContext.selected_household_id, activeHouseholdBeforeCancel);
  }
  console.log("PASS H0.1.3 WhatsApp renders repeated and terminal confirmation results while deduplicating events");

  agentMode = "category-create";
  operationStep = 0;
  const categoryCreationEvents = [
    ["event-category-create-start", "Gasté 120000 en veterinaria"],
    ["event-category-create-confirm", "Sí, créala"],
    ["event-category-financial-confirm", "sí"],
  ];
  const categoryCreationMessages = [];
  for (const [eventId, text] of categoryCreationEvents) {
    const response = await route.POST(
      signedRequest(rawBody(incomingPayload(eventId, text))),
    );
    assert.equal(response.status, 200);
    categoryCreationMessages.push(
      JSON.parse(sentMessages.at(-1).init.body).text.body,
    );
  }
  assert.match(categoryCreationMessages[0], /Mascota → Veterinaria/);
  assert.match(categoryCreationMessages[0], /Responde "sí"|Escribe Sí para confirmar/);
  assert.match(categoryCreationMessages[1], /Mascota → Veterinaria/);
  assert.match(categoryCreationMessages[1], /Escribe Sí para confirmar|Responde "sí" para confirmar/);
  assert.equal(categoryCreationMessages[2], "Destino: Casa principal\nOperación confirmada.");
  console.log(
    "PASS WhatsApp category creation presents separate category and financial confirmations",
  );

  agentMode = "category-create-reject";
  operationStep = 0;
  const categoryRejectStart = await route.POST(
    signedRequest(
      rawBody(
        incomingPayload(
          "event-category-create-reject-start",
          "Gasté 120000 en veterinaria",
        ),
      ),
    ),
  );
  assert.equal(categoryRejectStart.status, 200);
  const categoryReject = await route.POST(
    signedRequest(
      rawBody(
        incomingPayload("event-category-create-reject", "No, no la crees"),
      ),
    ),
  );
  assert.equal(categoryReject.status, 200);
  assert.equal(
    JSON.parse(sentMessages.at(-1).init.body).text.body,
    "Está bien. Elige una categoría existente:",
  );
  console.log(
    "PASS WhatsApp category creation rejection preserves selection flow",
  );

  agentMode = "proposal";
  activeWhatsAppHouseholds = [
    { householdId, householdName: "Casa principal", memberId },
    {
      householdId: secondHouseholdId,
      householdName: "Casa compartida",
      memberId: secondHouseholdMemberId,
    },
  ];
  const callsBeforeHouseholdCommands = agentCalls.length;
  const listHomes = await route.POST(
    signedRequest(rawBody(incomingPayload("event-households-list", "Ver hogares"))),
  );
  assert.equal(listHomes.status, 200);
  const listHomesText = JSON.parse(sentMessages.at(-1).init.body).text.body;
  assert.match(listHomesText, /Casa principal/);
  assert.match(listHomesText, /Casa compartida/);
  assert.equal(whatsappUserContext.selected_household_id, householdId);
  assert.equal(agentCalls.length, callsBeforeHouseholdCommands);
  console.log("PASS WhatsApp Ver hogares lists active homes without changing selection");

  const openHomeMenu = await route.POST(
    signedRequest(rawBody(incomingPayload("event-households-change", "Cambiar hogar"))),
  );
  assert.equal(openHomeMenu.status, 200);
  const homeMenuText = JSON.parse(sentMessages.at(-1).init.body).text.body;
  assert.match(homeMenuText, /1\. Casa principal/);
  assert.match(homeMenuText, /2\. Casa compartida/);
  assert.equal(whatsappUserContext.menu_phone_number_id, "phone-1");
  assert.equal(agentCalls.length, callsBeforeHouseholdCommands);
  console.log("PASS WhatsApp change command opens an owned, expiring numeric menu");

  const wrongPhoneOption = await route.POST(
    signedRequest(
      rawBody(incomingPayload("event-households-wrong-phone", "2", sender, "phone-2")),
    ),
  );
  assert.equal(wrongPhoneOption.status, 200);
  assert.equal(whatsappUserContext.selected_household_id, householdId);
  assert.equal(whatsappUserContext.menu_phone_number_id, "phone-1");
  assert.equal(agentCalls.length, callsBeforeHouseholdCommands);
  console.log("PASS WhatsApp numeric selection cannot consume another phone context's menu");

  const chooseSecondHome = await route.POST(
    signedRequest(rawBody(incomingPayload("event-households-choose-second", "2"))),
  );
  assert.equal(chooseSecondHome.status, 200);
  assert.equal(whatsappUserContext.selected_household_id, secondHouseholdId);
  assert.equal(whatsappUserContext.selected_member_id, secondHouseholdMemberId);
  assert.equal(whatsappUserContext.menu_household_ids, null);
  assert.match(JSON.parse(sentMessages.at(-1).init.body).text.body, /Casa compartida/);
  assert.equal(agentCalls.length, callsBeforeHouseholdCommands);
  console.log("PASS WhatsApp accepts a valid menu option and persists the selected household");

  const numericWithoutMenu = await route.POST(
    signedRequest(rawBody(incomingPayload("event-households-number-no-menu", "1"))),
  );
  assert.equal(numericWithoutMenu.status, 200);
  assert.equal(agentCalls.length, callsBeforeHouseholdCommands);
  assert.match(
    JSON.parse(sentMessages.at(-1).init.body).text.body,
    /No hay una selección pendiente/,
  );
  console.log("PASS WhatsApp numeric text without a live menu never reaches the Agent");

  const selectedHouseQuery = await route.POST(
    signedRequest(rawBody(incomingPayload("event-households-persisted-query", "Pagué 100"))),
  );
  assert.equal(selectedHouseQuery.status, 200);
  assert.equal(agentCalls.at(-1).context.householdId, secondHouseholdId);
  assert.equal(agentCalls.at(-1).context.actorMemberId, secondHouseholdMemberId);
  console.log("PASS WhatsApp reuses the persisted household on later messages");

  const reopenForExpiry = await route.POST(
    signedRequest(rawBody(incomingPayload("event-households-expiry-open", "Cambiar hogar"))),
  );
  assert.equal(reopenForExpiry.status, 200);
  whatsappUserContext.menu_expires_at = new Date(Date.now() - 1000).toISOString();
  const expiredOption = await route.POST(
    signedRequest(rawBody(incomingPayload("event-households-expired-option", "1"))),
  );
  assert.equal(expiredOption.status, 200);
  assert.equal(whatsappUserContext.selected_household_id, secondHouseholdId);
  assert.ok(whatsappUserContext.menu_expires_at);
  assert.equal(agentCalls.length, callsBeforeHouseholdCommands + 1);
  console.log("PASS WhatsApp expired numeric option is rejected and a fresh menu is issued");

  const cancelMenu = await route.POST(
    signedRequest(rawBody(incomingPayload("event-households-cancel-menu", "Cancelar"))),
  );
  assert.equal(cancelMenu.status, 200);
  assert.equal(whatsappUserContext.selected_household_id, secondHouseholdId);
  assert.equal(whatsappUserContext.menu_household_ids, null);
  assert.match(JSON.parse(sentMessages.at(-1).init.body).text.body, /El hogar activo no cambió/);
  console.log("PASS WhatsApp Cancelar clears only the menu and preserves the selected household");

  const openBeforeRevocation = await route.POST(
    signedRequest(rawBody(incomingPayload("event-households-revoke-open", "Cambiar hogar"))),
  );
  assert.equal(openBeforeRevocation.status, 200);
  activeWhatsAppHouseholds = [activeWhatsAppHouseholds[1]];
  const chooseRevokedHome = await route.POST(
    signedRequest(rawBody(incomingPayload("event-households-revoked-choice", "1"))),
  );
  assert.equal(chooseRevokedHome.status, 200);
  assert.equal(whatsappUserContext.selected_household_id, secondHouseholdId);
  assert.equal(whatsappUserContext.selected_member_id, secondHouseholdMemberId);
  assert.equal(agentCalls.length, callsBeforeHouseholdCommands + 1);
  console.log("PASS WhatsApp revalidates membership before consuming a menu choice");

  activeWhatsAppHouseholds = [];
  const noActiveHome = await route.POST(
    signedRequest(rawBody(incomingPayload("event-households-zero-active", "Muéstrame los gastos"))),
  );
  assert.equal(noActiveHome.status, 200);
  assert.equal(agentCalls.length, callsBeforeHouseholdCommands + 1);
  assert.equal(whatsappUserContext.selected_household_id, null);
  assert.match(JSON.parse(sentMessages.at(-1).init.body).text.body, /No tienes hogares activos/);
  console.log("PASS WhatsApp with zero active memberships does not invoke Agent tools");

  activeWhatsAppHouseholds = [
    { householdId: secondHouseholdId, householdName: "Casa compartida", memberId: secondHouseholdMemberId },
  ];
  const soleHomeQuery = await route.POST(
    signedRequest(rawBody(incomingPayload("event-households-one-active", "Muéstrame los gastos"))),
  );
  assert.equal(soleHomeQuery.status, 200);
  assert.equal(whatsappUserContext.selected_household_id, secondHouseholdId);
  assert.equal(agentCalls.at(-1).context.householdId, secondHouseholdId);
  console.log("PASS WhatsApp automatically persists its only active membership");
  activeWhatsAppHouseholds = [
    {householdId,householdName:"Mis finanzas",memberId,individual:true},
    {householdId:secondHouseholdId,householdName:"Casa compartida",memberId:secondHouseholdMemberId},
  ];
  whatsappUserContext.selected_household_id=null;whatsappUserContext.selected_member_id=null;
  assert.equal((await route.POST(signedRequest(rawBody(incomingPayload("event-personal-default","Muéstrame los gastos"))))).status,200);
  assert.equal(whatsappUserContext.selected_household_id,householdId);
  assert.equal(agentCalls.at(-1).context.personal,true);
  whatsappUserContext.selected_household_id=secondHouseholdId;whatsappUserContext.selected_member_id=secondHouseholdMemberId;
  assert.equal((await route.POST(signedRequest(rawBody(incomingPayload("event-personal-preserve-shared","Muéstrame los gastos"))))).status,200);
  assert.equal(agentCalls.at(-1).context.householdId,secondHouseholdId);
  assert.equal(agentCalls.at(-1).context.personal,false);
  console.log("PASS structural personal default and existing collective selection preserved");

  activeWhatsAppHouseholds = [
    { householdId, householdName: "Casa principal", memberId },
    { householdId: secondHouseholdId, householdName: "Casa compartida", memberId: secondHouseholdMemberId },
  ];
  whatsappUserContext.selected_household_id = null;
  whatsappUserContext.selected_member_id = null;
  const callsBeforeMultiHomePrompt = agentCalls.length;
  const multiHomeWithoutSelection = await route.POST(
    signedRequest(rawBody(incomingPayload("event-households-multiple-no-selection", "Muéstrame los gastos"))),
  );
  assert.equal(multiHomeWithoutSelection.status, 200);
  assert.equal(agentCalls.length, callsBeforeMultiHomePrompt);
  assert.deepEqual(whatsappUserContext.menu_household_ids, [householdId, secondHouseholdId]);
  assert.match(JSON.parse(sentMessages.at(-1).init.body).text.body, /Selecciona un hogar activo/);
  console.log("PASS WhatsApp re-prompts for selection before processing without a valid saved home");

  const chooseHomeBeforeDraftChecks = await route.POST(
    signedRequest(
      rawBody(
        incomingPayload("event-households-choose-before-draft-checks", "2"),
      ),
    ),
  );
  assert.equal(chooseHomeBeforeDraftChecks.status, 200);
  assert.equal(whatsappUserContext.selected_household_id, secondHouseholdId);
  assert.equal(whatsappUserContext.selected_member_id, secondHouseholdMemberId);
  assert.equal(whatsappUserContext.menu_household_ids, null);
  assert.equal(agentCalls.length, callsBeforeMultiHomePrompt);
  console.log("PASS WhatsApp selects a valid current household before pending-work checks");

  const detailsDraftPayload = {
    amount: "100",
    date: "2026-10-21",
    dateProvided: true,
    merchant: null,
    description: "Compra",
    paidBySelf: true,
    paidByMemberName: null,
    categoryName: null,
  };
  const draftStates = [
    ["AWAITING_OPERATION", null, detailsDraftPayload],
    ["AWAITING_DETAILS", "CREATE_EXPENSE", detailsDraftPayload],
    ["AWAITING_CATEGORY", "CREATE_EXPENSE", {
      actorMemberId: secondHouseholdMemberId,
      source: "WHATSAPP",
      expense: {
        paidByMemberId: secondHouseholdMemberId,
        totalAmount: 100,
        expenseDate: "2026-10-21",
        categoryId: "category-food",
        splits: [],
      },
    }],
  ];
  for (const [status, operationType, payload] of draftStates) {
    fakeActiveAgentDraft = {
      id: `draft-${status}`,
      household_id: secondHouseholdId,
      actor_member_id: secondHouseholdMemberId,
      conversation_key: `whatsapp:phone-1:${sender}`,
      source: "WHATSAPP",
      operation_type: operationType,
      payload,
      status,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    const beforeBlockedChange = agentCalls.length;
    const blockedChange = await route.POST(
      signedRequest(rawBody(incomingPayload(`event-households-block-${status}`, "Cambiar hogar"))),
    );
    assert.equal(blockedChange.status, 200);
    assert.equal(agentCalls.length, beforeBlockedChange);
    assert.equal(whatsappUserContext.selected_household_id, secondHouseholdId);
    assert.match(JSON.parse(sentMessages.at(-1).init.body).text.body, /borrador o propuesta pendiente/);
  }
  fakeActiveAgentDraft = null;
  console.log("PASS WhatsApp household switching is blocked by every live AgentDraft state");

  const [, categoryOperation, categoryPayload] = draftStates[2];
  for (const [step, selectedMacroId] of [["macro", null], ["micro", "vivienda"]]) {
    fakeActiveAgentDraft = {
      id: `draft-category-${step}`,
      household_id: secondHouseholdId,
      actor_member_id: secondHouseholdMemberId,
      conversation_key: `whatsapp:phone-1:${sender}`,
      source: "WHATSAPP",
      operation_type: categoryOperation,
      payload: { ...categoryPayload, selectedMacroId },
      status: "AWAITING_CATEGORY",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    const beforeCategoryChoice = agentCalls.length;
    const response = await route.POST(
      signedRequest(rawBody(incomingPayload(`event-category-number-${step}`, "1"))),
    );
    assert.equal(response.status, 200);
    assert.equal(agentCalls.length, beforeCategoryChoice + 1);
    assert.equal(agentCalls.at(-1).input.message, "1");
    assert.equal(agentCalls.at(-1).context.householdId, secondHouseholdId);
    assert.equal(whatsappUserContext.selected_household_id, secondHouseholdId);
  }
  fakeActiveAgentDraft.conversation_key = `whatsapp:other-phone:${sender}`;
  const beforeForeignCategoryChoice = agentCalls.length;
  const foreignCategoryChoice = await route.POST(
    signedRequest(rawBody(incomingPayload("event-category-number-other-chat", "1"))),
  );
  assert.equal(foreignCategoryChoice.status, 200);
  assert.equal(agentCalls.length, beforeForeignCategoryChoice);
  assert.match(JSON.parse(sentMessages.at(-1).init.body).text.body, /No hay una selección pendiente/);
  fakeActiveAgentDraft = null;
  console.log("PASS WhatsApp routes numeric macro and micro choices to the active category draft");
  console.log("PASS WhatsApp numeric category selection cannot use a draft from another conversation");

  fakeActiveAgentDraft = {
    id: "draft-other-household",
    household_id: householdId,
    actor_member_id: memberId,
    conversation_key: `whatsapp:phone-1:${sender}`,
    source: "WHATSAPP",
    operation_type: "CREATE_EXPENSE",
    payload: { actorMemberId: memberId, source: "WHATSAPP", expense: {} },
    status: "AWAITING_DETAILS",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  const beforeOtherHouseholdDraft = agentCalls.length;
  const switchWithOtherHouseholdDraft = await route.POST(
    signedRequest(rawBody(incomingPayload("event-households-other-draft", "Cambiar hogar"))),
  );
  assert.equal(switchWithOtherHouseholdDraft.status, 200);
  assert.equal(agentCalls.length, beforeOtherHouseholdDraft);
  assert.equal(whatsappUserContext.menu_household_ids?.length, 2);
  assert.match(JSON.parse(sentMessages.at(-1).init.body).text.body, /Selecciona un hogar activo/);
  const cancelAfterOtherHouseholdDraft = await route.POST(
    signedRequest(rawBody(incomingPayload("event-households-other-draft-cancel", "Cancelar"))),
  );
  assert.equal(cancelAfterOtherHouseholdDraft.status, 200);
  fakeActiveAgentDraft = null;
  console.log("PASS a draft scoped to another household does not block the current household switch");

  for (const status of ["AWAITING_CONFIRMATION", "COMPLETED", "REJECTED"]) {
    fakePendingProposal = {
      id: proposalId,
      household_id: secondHouseholdId,
      conversation_key: `whatsapp:phone-1:${sender}`,
      actor_member_id: secondHouseholdMemberId,
      source: "WHATSAPP",
      operation_type: "CREATE_EXPENSE",
      payload: { actorMemberId: secondHouseholdMemberId, source: "WHATSAPP", expense: {} },
      status,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      version: "1",
      resolved_at: status === "AWAITING_CONFIRMATION" ? null : new Date().toISOString(),
      expense_id: null,
      income_id: null,
    };
    const beforeProposalChange = agentCalls.length;
    const proposalChange = await route.POST(
      signedRequest(rawBody(incomingPayload(`event-households-proposal-${status}`, "Cambiar hogar"))),
    );
    assert.equal(proposalChange.status, 200);
    if (status === "AWAITING_CONFIRMATION") {
      assert.equal(agentCalls.length, beforeProposalChange);
      assert.match(JSON.parse(sentMessages.at(-1).init.body).text.body, /borrador o propuesta pendiente/);
    } else {
      assert.equal(whatsappUserContext.menu_household_ids?.length, 2);
    }
    whatsappUserContext.menu_household_ids = null;
    whatsappUserContext.menu_phone_number_id = null;
    whatsappUserContext.menu_expires_at = null;
  }
  fakePendingProposal = null;
  console.log("PASS only AWAITING_CONFIRMATION proposals block household switching");

  let signalAgentStarted;
  const startedAgent = new Promise((resolve) => { signalAgentStarted = resolve; });
  agentStarted = signalAgentStarted;
  let releaseAgent;
  agentGate = new Promise((resolve) => { releaseAgent = resolve; });
  agentMode = "delay";
  const callsBeforeConcurrentEvents = agentCalls.length;
  const firstConcurrent = route.POST(
    signedRequest(rawBody(incomingPayload("event-households-concurrent-1", "Pagué 100"))),
  );
  await startedAgent;
  const secondConcurrent = await route.POST(
    signedRequest(rawBody(incomingPayload("event-households-concurrent-2", "Pagué 200"))),
  );
  assert.equal(secondConcurrent.status, 500);
  assert.equal(agentCalls.length, callsBeforeConcurrentEvents + 1);
  releaseAgent();
  assert.equal((await firstConcurrent).status, 200);
  agentGate = Promise.resolve();
  agentMode = "proposal";
  agentStarted = undefined;
  console.log("PASS a per-user lease fences distinct concurrent WhatsApp events");

  for (const source of [
    fs.readFileSync(routeModule, "utf8"),
    fs.readFileSync(
      path.join(root, "infrastructure", "whatsapp", "whatsapp.adapter.ts"),
      "utf8",
    ),
    fs.readFileSync(
      path.join(root, "modules", "whatsapp", "whatsapp.service.ts"),
      "utf8",
    ),
  ]) {
    assert.ok(
      !source.includes("HOUSEMATE_MVP_HOUSEHOLD_ID"),
      "WhatsApp must not use the configured MVP household",
    );
    for (const forbidden of [
      "getSupabaseAdminClient",
      "database/client",
      "client.from(",
      "supabase.from(",
      ".rpc(",
      ".insert(",
      "client.update(",
      "supabase.update(",
      ".delete(",
    ]) {
      assert.ok(
        !source.includes(forbidden),
        `WhatsApp channel contains ${forbidden}`,
      );
    }
  }
  console.log(
    "PASS Route, Adapter and Channel have no direct persistence access",
  );
}

async function main() {
  const environmentKeys = [
    "HOUSEMATE_MVP_HOUSEHOLD_ID",
    "WHATSAPP_VERIFY_TOKEN",
    "WHATSAPP_APP_SECRET",
    "WHATSAPP_ACCESS_TOKEN",
    "WHATSAPP_PHONE_NUMBER_ID",
  ];
  const originalEnvironment = Object.fromEntries(
    environmentKeys.map((key) => [key, process.env[key]]),
  );
  const originalFetch = global.fetch;

  let watchdog;
  try {
    await Promise.race([
      runHarness(),
      new Promise((_, reject) => {
        watchdog = setTimeout(
          () => reject(new Error("WhatsApp harness did not complete")),
          15000,
        );
      }),
    ]);
  } finally {
    clearTimeout(watchdog);
    global.fetch = originalFetch;
    for (const key of environmentKeys) {
      const value = originalEnvironment[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }

  assert.equal(global.fetch, originalFetch);
  for (const key of environmentKeys) {
    assert.equal(process.env[key], originalEnvironment[key]);
  }
}

module.exports = { createLoader, incomingPayload };
if (require.main === module)
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
