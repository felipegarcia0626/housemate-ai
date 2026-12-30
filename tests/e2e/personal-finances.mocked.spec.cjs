const { test, expect } = require("@playwright/test");

if (process.env.HOUSEMATE_C3_EDGE === "1") test.use({ channel: "msedge", video: "off" });

const personal = { id: "69000000-0000-4000-8000-000000000021", name: "Mis finanzas" };
const family = { id: "69000000-0000-4000-8000-000000000022", name: "Familia" };
const macro = { id: "69000000-0000-4000-8000-000000000071", name: "Vivienda", parent_id: null, movement_type: "EXPENSE", level: "MACRO", is_active: true };
const category = { id: "69000000-0000-4000-8000-000000000072", name: "Administración", parent_id: macro.id, movement_type: "EXPENSE", level: "MICRO", is_active: false };
const expense = {
  id: "69000000-0000-4000-8000-000000000041", kind: "expense", household_id: family.id,
  household_name: family.name, movement_date: "2026-12-10", description: "Administración de diciembre",
  amount: "600000.00", category_id: category.id, category_name: category.name,
  parent_id: macro.id, parent_name: macro.name, category_level: "MICRO",
};
const income = {
  ...expense, id: "69000000-0000-4000-8000-000000000051", kind: "income",
  description: "Ingreso de diciembre", amount: "3500000.00", household_id: personal.id,
  household_name: personal.name, category_id: null, category_name: null, parent_id: null, parent_name: null,
};

const collectiveExpense = {
  id: expense.id, merchant: "Comercio de prueba", description: "Descripción colectiva",
  totalAmount: 600000, expenseDate: expense.movement_date, status: "CONFIRMED",
  category: { id: category.id, name: category.name, parentName: macro.name },
  paidBy: { memberId: personal.id, name: "Pagador de prueba" }, paidByMemberId: personal.id, splits: [{ memberId: personal.id, percentage: 100 }],
  distributions: [{ memberId: personal.id, memberName: "Pagador de prueba", percentage: 100, amount: 600000 }],
};
const collectiveIncome = {
  id: income.id, memberId: personal.id, amount: 3500000, incomeDate: income.movement_date,
  description: "Ingreso colectivo", categoryId: null,
};
async function install({ context, baseURL }, testInfo) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const expires = Math.floor(Date.now() / 1000) + 3600;
  const session = {
    access_token: encode({ alg: "none" }) + "." + encode({ sub: personal.id, exp: expires }) + ".mock",
    refresh_token: "synthetic", expires_at: expires, token_type: "bearer", user: { id: personal.id },
  };
  await context.addCookies([{ name: "sb-127-auth-token", value: "base64-" + encode(session), url: baseURL }]);

  const server = testInfo.config.webServer;
  if (baseURL !== "http://127.0.0.1:3200" || server?.reuseExistingServer !== false ||
      server.env?.NODE_ENV !== "test" || server.env?.E2E_WRITE_ENABLED !== "0" ||
      server.env?.SUPABASE_URL !== "http://127.0.0.1:9") throw new Error("Readonly harness required.");
  const state = { writes: [], queries: [], revoked: false, status: 200, single: false, delay: 0, historical: false, deleted: false, deletions: [], collectiveDetails: [], unavailable: false, expensePosts: [], incomePosts: [], selected: personal.id };
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== baseURL) return route.abort();
    if (!url.pathname.startsWith("/api/")) return route.continue();
    if (url.pathname === "/api/auth/household-selection" && request.method() === "POST") {
      state.writes.push(request.postDataJSON());
      state.selected = request.postDataJSON().householdId;
      return route.fulfill({ json: { data: request.postDataJSON() } });
    }
    if (url.pathname.startsWith("/api/personal-finances/movements/")) {
      if (request.method() === "DELETE") {
        state.deletions.push(url.pathname); state.deleted = true;
        return route.fulfill({ json: { deleted: true } });
      }
      if (state.revoked) return route.fulfill({ status: 404, json: { error: { code: "NOT_FOUND" } } });
      const item = url.pathname.includes("/income/") ? income : expense;
      return route.fulfill({ json: { ...item, historical: state.historical, original_amount: item === expense ? "1200000.00" : null,
        participation: item === expense ? "50.00" : null, attributed_to: "Titular de prueba", payer: null } });
    }
    const collective = {
      "/api/auth/households": (state.single ? [personal] : [personal, family]).map((h) => ({ householdId: h.id, householdName: h.name, selected: h.id === state.selected, individual: h.id === personal.id, memberId: h.id === family.id ? family.id : personal.id })),
      "/api/dashboard/summary": { income: "3500000", expense: "600000", result: "2900000", expense_count: 5001,
        by_day: [{ day: "2026-12-10", kind: "expense", amount: "600000", count: 5001 }, { day: "2026-12-10", kind: "income", amount: "3500000", count: 1 }],
        by_category: [{ category_id: category.id, category_name: category.name, amount: "600000" }],
        member_income: [{ member_id: personal.id, amount: "3500000" }],
        members: [{ member_id: personal.id, member_name: "Pagador de prueba", paid: "600000", assigned: "600000", paid_count: 5001, assigned_count: 5001 }],
        total_assigned: "600000", expenses_without_distribution: 0 },
      "/api/categories": [], "/api/categories/hierarchical": [], "/api/household-members": state.selected === family.id ? [{ id: personal.id, displayName: "Otro integrante" }, { id: family.id, displayName: "Integrante autenticado" }] : [{ id: personal.id, displayName: "Integrante de prueba" }], "/api/sharing-rules": [],
      "/api/balance": { members: [] }, "/api/notifications": [],
    };
    if (request.method() === "GET" && url.pathname in collective) return route.fulfill({ json: { data: collective[url.pathname] } });
    if (request.method() === "GET" && ["/api/expenses", "/api/incomes"].includes(url.pathname)) {
      const item = url.pathname.endsWith("expenses") ? collectiveExpense : collectiveIncome;
      return route.fulfill({ json: { data: [item], pagination: { page: 1, pageSize: 25, total: 1, totalPages: 1 }, summary: { totalCount: 1, totalAmount: 600000, totalIncome: 3500000 } } });
    }
    if (request.method() === "POST" && url.pathname === "/api/expenses") {
      state.expensePosts.push({ data: request.postDataJSON(), household: request.headers()["x-housemate-expected-household"] });
      return route.fulfill({ status: 201, json: { data: collectiveExpense } });
    }
    if (request.method() === "POST" && url.pathname === "/api/incomes") {
      state.incomePosts.push({ data: request.postDataJSON(), household: request.headers()["x-housemate-expected-household"] });
      return route.fulfill({ status: 201, json: { data: collectiveIncome } });
    }
    if (request.method() === "GET" && /^\/api\/(expenses|incomes)\//.test(url.pathname)) {
      state.collectiveDetails.push(url.pathname);
      if (state.unavailable) return route.fulfill({ status: 404, json: { error: { code: "NOT_FOUND" } } });
      const item = url.pathname.includes("/expenses/") ? collectiveExpense : collectiveIncome;
      return route.fulfill({ json: { data: { ...item, description: "Descripción recién consultada" } } });
    }
    if (url.pathname !== "/api/personal-finances") return route.abort();
    state.queries.push(Object.fromEntries(url.searchParams));
    if (state.delay) await new Promise((resolve) => setTimeout(resolve, state.delay));
    if (state.status !== 200) return route.fulfill({ status: state.status, json: { error: {} } });
    const cursor = url.searchParams.get("cursor");
    const empty = url.searchParams.get("search") === "sin resultados";
    const kind = url.searchParams.get("kind");
    return route.fulfill({ json: {
      income: empty ? "0" : String(3500000 + state.incomePosts.length * 200), expense: empty || state.deleted ? "0" : String(600000 + state.expensePosts.length * 100),
      result: empty || state.deleted ? "0" : "2900000.00",
      by_household: empty ? [] : [expense, income], by_category: empty ? [] : [expense],
      items: empty || state.deleted ? [] : [kind === "income" ? income : cursor ? { ...expense, description: "Segundo resultado" } : expense],
      by_day: empty ? [] : [{ day: "2026-12-10", kind: "expense", amount: "600000", count: 5001 }, { day: "2026-12-10", kind: "income", amount: "3500000", count: 1 }], count: 2, by_week: empty ? [] : [{ week: "2026-12-07", kind: "expense", amount: "600000.00", count: state.deleted ? 0 : url.searchParams.get("limit") === "6" ? 5001 : 1 }, { week: "2026-12-07", kind: "income", amount: "3500000.00", count: 1 }],
    previous: { from: "2026-11-01", to: "2026-11-30", income: "0", expense: "0" },
    next_cursor: !empty && !cursor && kind === "expense" && url.searchParams.get("limit") !== "6" ? "page-two" : null,
      options: { households: state.single ? [personal] : [personal, family], categories: [macro, category], uncategorized: true },
    } });
  });
  return state;
}

test("consulta ambos historiales, mantiene página y cambia el hogar solo de forma explícita", async ({ context, page, baseURL }, testInfo) => {

  const state = await install({ context, baseURL }, testInfo);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Finanzas del hogar" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Mis finanzas", exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Hogar activo")).toHaveValue(personal.id);
  const summary = page.getByLabel("Indicadores principales del período");
  await expect(summary).toContainText("600.000");
  await expect(summary).toContainText("3.500.000");
  await expect(summary).toContainText("2.900.000");
  await expect(page.getByRole("img", { name: /Ingresos frente a gastos en el tiempo/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Por hogar de origen" })).toBeVisible();



  await page.screenshot({ path: testInfo.outputPath("mis-finanzas-escritorio.png"), fullPage: true });
  await page.getByRole("button", { name: "Gastos", exact: true }).click();
  await expect(page.locator(".expense-list-summary")).toContainText("600.000");
  await page.screenshot({ path: testInfo.outputPath("personal-gastos-escritorio.png"), fullPage: true });
  await page.getByRole("button", { name: "Siguiente" }).click();
  await expect(page.locator(".expense-list-summary")).toContainText("600.000");
  await expect(page.getByText("Página 2")).toBeVisible();
  await page.getByRole("button", { name: /Segundo resultado/ }).click();
  await expect(page.getByText("Importe original")).toBeVisible();
  await expect(page.getByText(/1.200.000/)).toBeVisible();
  await expect(page.getByText("Pagador", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Cerrar detalle" }).click();
  await expect(page.getByText("Página 2")).toBeVisible();
  await page.getByRole("button", { name: "Ingresos", exact: true }).click();
  await page.getByRole("button", { name: /Ingreso de diciembre/ }).click();
  await expect(page.getByText("Titular de prueba")).toBeVisible();
  await expect(page.locator(".expense-list-summary")).toContainText("3.500.000");
  expect(state.writes).toEqual([]);
  await page.getByRole("button", { name: "Cerrar detalle" }).click();
  await page.getByRole("button", { name: "Gastos", exact: true }).click();
  await page.getByRole("button", { name: /Administración de diciembre/ }).click();
  await page.getByRole("button", { name: "Ir al hogar de origen" }).click();
  await expect(page.getByLabel("Hogar activo")).toHaveValue(family.id);
  await expect(page.getByRole("heading", { name: "Finanzas de Familia" })).toBeVisible();
  await expect(page.getByLabel("Indicadores principales del período")).toContainText("2.900.000");
  await page.screenshot({ path: testInfo.outputPath("colectivo-escritorio.png"), fullPage: true });
  await page.getByLabel("Hogar activo").selectOption(personal.id);
  await expect(page.getByLabel("Indicadores principales del período")).toContainText("2.900.000");
  expect(state.writes).toEqual([{ householdId: family.id }, { householdId: personal.id }]);
});

test("filtros, estados y revocación en pantalla móvil", async ({ context, page, baseURL }, testInfo) => {

  const state = await install({ context, baseURL }, testInfo);
  state.single = true;
  state.delay = 300;
  await page.setViewportSize({ width: 375, height: 750 });
  await page.goto("/");
  await page.getByRole("button", { name: "Gastos", exact: true }).click();

  await expect(page.getByRole("button", { name: /Administración de diciembre/ })).toBeVisible();
  await expect(page.getByLabel("Hogar de origen", { exact: true })).toBeHidden();
  await page.getByRole("button", { name: /^Filtros/ }).click();
  await expect(page.getByLabel("Hogar de origen", { exact: true }).locator("option")).toHaveCount(2);
  await page.getByLabel("Hogar de origen", { exact: true }).selectOption(personal.id);
  await page.getByLabel("Microcategoría").selectOption(category.id);
  await page.getByLabel("Desde").fill("2026-12-01");
  await page.getByLabel("Hasta").fill("2026-12-31");
  await page.getByLabel("Buscar por descripción").fill("sin resultados");
  await page.getByLabel("Orden").selectOption("asc");
  await page.getByRole("button", { name: "Aplicar filtros" }).click();
  await expect(page.getByText("No hay resultados para estos filtros.")).toBeVisible();
  await expect(page.locator(".expense-list-summary")).toContainText("0");
  await page.getByRole("button", { name: /^Filtros/ }).click();
  await expect(page.getByRole("button", { name: /^Filtros/ })).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("button", { name: /^Filtros/ }).click();
  await expect(page.getByLabel("Buscar por descripción")).toHaveValue("sin resultados");
  expect(state.queries.at(-1)).toMatchObject({
    household: personal.id, category: category.id, from: "2026-12-01", to: "2026-12-31",
    search: "sin resultados", order: "asc",
  });
  await page.getByLabel("Buscar por descripción").fill("");
  state.status = 500;
  await page.getByRole("button", { name: "Aplicar filtros" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("No pudimos cargar");
  state.status = 200;
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByRole("button", { name: /Administración de diciembre/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.screenshot({ path: testInfo.outputPath("mis-finanzas-movil.png"), fullPage: true });
  await page.getByRole("button", { name: /^Filtros/ }).click();
  await page.screenshot({ path: testInfo.outputPath("mis-finanzas-movil-contraido.png"), fullPage: true });
  state.revoked = true;
  await page.getByRole("button", { name: /Administración de diciembre/ }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("ya no está disponible");
  await expect(page.getByText("Importe original")).toHaveCount(0);
  expect(state.writes).toEqual([]);
});


test("elimina solo la atribución histórica después de confirmar", async ({ context, page, baseURL }, testInfo) => {
  const state = await install({ context, baseURL }, testInfo);
  state.historical = true;
  await page.goto("/");
  await page.getByRole("button", { name: "Gastos", exact: true }).click();
  await page.getByRole("button", { name: /Administración de diciembre/ }).click();
  await expect(page.getByText("Familia · Histórico")).toBeVisible();
  await expect(page.getByRole("button", { name: "Ir al hogar de origen" })).toHaveCount(0);
  await page.getByRole("button", { name: "Eliminar atribución histórica" }).click();
  expect(state.deletions).toEqual([]);
  await page.getByRole("button", { name: "Confirmar eliminación" }).click();
  await expect(page.getByText("No tienes movimientos de este tipo en el período.")).toBeVisible();
  expect(state.deletions).toEqual(["/api/personal-finances/movements/expense/" + expense.id]);
  expect(state.writes).toEqual([]);
});

test("dashboard equivalente móvil y detalle colectivo revalidado", async ({ context, page, baseURL }, testInfo) => {
  const state = await install({ context, baseURL }, testInfo);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const indicators = page.getByLabel("Indicadores principales del período");
  await expect(indicators).toContainText("2.900.000");
  await page.screenshot({ path: testInfo.outputPath("personal-dashboard-movil.png"), fullPage: true });
  await page.getByLabel("Hogar activo").selectOption(family.id);
  await expect(indicators).toContainText("2.900.000");
  await expect(page.getByRole("img", { name: /Ingresos frente a gastos en el tiempo/ })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("colectivo-dashboard-movil.png"), fullPage: true });
  await page.getByRole("button", { name: "Gastos", exact: true }).click();
  await expect(page.getByText("Descripción colectiva")).toBeVisible();
  await expect(page.locator(".expense-list-summary")).toContainText("600.000");
  await page.getByRole("button", { name: /^Filtros/ }).click();
  await page.getByLabel("Buscar gastos").fill("Descripción");
  await page.getByRole("button", { name: /^Filtros/ }).click();
  await expect(page.getByRole("button", { name: /^Filtros/ })).toContainText("1");
  await page.getByRole("button", { name: /^Filtros/ }).click();
  await expect(page.getByLabel("Buscar gastos")).toHaveValue("Descripción");
  await page.getByRole("button", { name: /^Filtros/ }).click();
  await expect(page.getByText("Pagador de prueba").first()).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("colectivo-gastos-movil.png"), fullPage: true });
  expect(state.collectiveDetails).toEqual([]);
  await page.getByRole("button", { name: "Ver detalle", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("Descripción recién consultada");
  await page.screenshot({ path: testInfo.outputPath("colectivo-detalle-gasto.png") });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Ingresos", exact: true }).click();
  await expect(page.getByText("Ingreso colectivo")).toBeVisible();
  await page.getByRole("button", { name: "Ver detalle", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("Descripción recién consultada");
  await page.screenshot({ path: testInfo.outputPath("colectivo-detalle-ingreso.png") });
  await page.keyboard.press("Escape");
  state.unavailable = true;
  await page.getByRole("button", { name: "Ver detalle", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("Movimiento no disponible");
  await expect(page.getByRole("dialog")).not.toContainText("Descripción recién consultada");
  await expect(page.getByLabel("Hogar activo")).toHaveValue(family.id);
});

test("formulario de gasto con integrante único", async ({ context, page, baseURL }, testInfo) => {
  const state = await install({ context, baseURL }, testInfo);
  state.single = true;
  await page.goto("/");
  await page.getByRole("button", { name: "Gastos", exact: true }).click();
  await page.locator(".expenses-page-header").getByRole("button", { name: "+ Registrar gasto" }).click();
  const dialog = page.getByRole("dialog", { name: "Registrar gasto", exact: true });
  await expect(dialog).toContainText("Pagado y asignado al 100%");
  await expect(dialog.getByLabel("Pagado por")).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("formulario-integrante-unico.png") });
});

test("pagador autenticado y selección manual en hogar compartido", async ({ context, page, baseURL }, testInfo) => {
  await install({ context, baseURL }, testInfo);
  await page.goto("/");
  await page.getByLabel("Hogar activo").selectOption(family.id);
  await page.getByRole("button", { name: "Gastos", exact: true }).click();
  await page.locator(".expenses-page-header").getByRole("button", { name: "+ Registrar gasto" }).click();
  const dialog = page.getByRole("dialog", { name: "Registrar gasto", exact: true });
  const payer = dialog.getByLabel("Pagado por");
  await expect(payer).toHaveValue(family.id);
  await payer.selectOption(personal.id);
  await expect(payer).toHaveValue(personal.id);
  await page.screenshot({ path: testInfo.outputPath("pagador-manual-escritorio.png") });
  await dialog.getByRole("button", { name: "Cerrar formulario de gasto" }).click();
  await page.locator(".expenses-page-header").getByRole("button", { name: "+ Registrar gasto" }).click();
  await expect(payer).toHaveValue(family.id);
  await dialog.getByRole("button", { name: "Cerrar formulario de gasto" }).click();
  await page.getByRole("button", { name: /Editar gasto/ }).click();
  await expect(page.getByLabel("Pagado por")).toHaveValue(personal.id);
});
test("registros personales vuelven al historial y actualizan los totales", async ({ context, page, baseURL }, testInfo) => {
  const state = await install({ context, baseURL }, testInfo);
  state.single = true;
  await page.goto("/");
  await page.getByRole("button", { name: "Gastos", exact: true }).click();
  await expect(page.locator(".expense-list-summary")).toContainText("600.000");
  await page.getByRole("button", { name: /^Filtros/ }).click();
  await page.getByLabel("Hogar de origen").selectOption(personal.id);
  await page.getByRole("button", { name: "Aplicar filtros" }).click();
  await page.locator(".personal-finance-actions").getByRole("button", { name: "+ Registrar gasto" }).click();
  const expenseForm = page.getByRole("dialog", { name: "Registrar gasto", exact: true });
  await expenseForm.getByLabel("Total").fill("100");
  await expenseForm.getByRole("button", { name: "Crear gasto" }).click();
  await expect(page.locator(".expense-list-summary")).toContainText("600.100");
  expect(state.expensePosts[0]).toMatchObject({ household: personal.id, data: { automaticAssignment: true, totalAmount: 100 } });
  await expect(page.getByLabel("Hogar de origen")).toHaveValue(personal.id);
  await page.getByRole("button", { name: "Ingresos", exact: true }).click();
  await page.locator(".personal-finance-actions").getByRole("button", { name: "+ Registrar ingreso" }).click();
  const incomeForm = page.getByRole("dialog", { name: "Agregar ingreso", exact: true });
  await incomeForm.getByLabel("Monto").fill("200");
  await incomeForm.getByLabel("Descripción").fill("Ingreso de prueba");
  await incomeForm.getByRole("button", { name: "Crear ingreso" }).click();
  await expect(page.locator(".expense-list-summary")).toContainText("3.500.200");
  expect(state.incomePosts[0]).toMatchObject({ household: personal.id, data: { memberId: personal.id, amount: 200 } });
});

for (const viewport of [{ width: 1280, height: 900 }, { width: 375, height: 812 }]) {
  test(`gestión individual tiene una sola cabecera a ${viewport.width}px`, async ({ context, page, baseURL }, testInfo) => {
    await install({ context, baseURL }, testInfo);
    await page.setViewportSize(viewport);
    await page.goto("/");
    for (const { module, singular, registration, listTitle } of [
      { module: "Gastos", singular: "gasto", registration: "+ Registrar gasto", listTitle: "Historial de gastos" },
      { module: "Ingresos", singular: "ingreso", registration: "+ Agregar ingreso", listTitle: "Historial de ingresos" },
    ]) {
      await page.getByRole("button", { name: module, exact: true }).click();
      await expect(page.getByRole("heading", { name: "Historial personal" })).toBeVisible();
      await expect(page.locator(".expenses-page-header")).toHaveCount(1);
      await page.getByRole("button", { name: "Gestionar hogar individual" }).click();

      const header = page.locator(".expenses-page-header");
      await expect(header).toHaveCount(1);
      await expect(page.getByRole("heading", { name: module, exact: true })).toHaveCount(1);
      await expect(header).toContainText("HOGAR INDIVIDUAL");
      await expect(header.getByRole("button", { name: registration, exact: true })).toBeVisible();
      await expect(header.getByRole("button", { name: "Volver al historial consolidado" })).toBeVisible();
      await expect(page.getByRole("heading", { name: listTitle, exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: new RegExp(`Editar ${singular}`) })).toBeVisible();
      await expect(page.getByRole("button", { name: new RegExp(`Eliminar ${singular}`) })).toBeVisible();
      await expect(page.locator(".expense-list-summary:visible")).toBeVisible();
      await expect(page.getByRole("button", { name: /^Filtros/ })).toHaveAttribute("aria-expanded", "false");
      await page.getByRole("button", { name: /^Filtros/ }).click();
      await expect(page.getByRole("button", { name: /^Filtros/ })).toHaveAttribute("aria-expanded", "true");
      await page.getByRole("button", { name: /^Filtros/ }).click();
      await page.screenshot({ path: testInfo.outputPath(`gestion-individual-${singular}-${viewport.width}.png`), fullPage: true });

      await header.getByRole("button", { name: "Volver al historial consolidado" }).click();
      await expect(page.locator(".expenses-page-header")).toHaveCount(1);
      await expect(page.getByRole("heading", { name: module, exact: true })).toHaveCount(1);
      await expect(page.getByRole("heading", { name: "Historial personal" })).toBeVisible();
      await expect(page.getByLabel("Hogar activo")).toHaveValue(personal.id);
    }
    await page.getByLabel("Hogar activo").selectOption(family.id);
    await page.getByRole("button", { name: "Gastos", exact: true }).click();
    await expect(page.locator(".expenses-page-header")).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Volver al historial consolidado" })).toHaveCount(0);
    await expect(page.getByText("Descripción colectiva")).toBeVisible();
    await page.getByRole("button", { name: "Ingresos", exact: true }).click();
    await expect(page.locator(".expenses-page-header")).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Gestionar hogar individual" })).toHaveCount(0);
    await expect(page.getByText("Ingreso colectivo")).toBeVisible();
  });
}

test("P5.1.2 formato de presupuestos Web", async ({ context, page, baseURL }, info) => {
  await install({context,baseURL},info);
  const row={label:"Alimentación → Domicilios",state:"EXCEEDED",limit:"150000",spent:"180000",available:"-30000",percent:"120"};
  const model={kind:"alerts",title:"Presupuestos excedidos",scope:"Mis finanzas",month:"2026-12",status:"ACTIVE",rows:[row]};
  await context.route("**/api/agent",route=>{
  const msg=route.request().postDataJSON().message;
  const respond=data=>route.fulfill({json:{data:{type:"READ_RESULT",operation:"GET_BUDGET",data:[],message:"Respaldo histórico",...data}}});
  if(msg==="Resumen")return respond({budgetCard:{...model,kind:"summary",title:"Resumen presupuestal",rows:[{...row,label:"Presupuesto global",state:"AVAILABLE",limit:"500000",spent:"180000",available:"320000",percent:"36"}],indicators:[{label:"Ingreso real",amount:"3200000"},{label:"Ingreso esperado",amount:"4000000"},{label:"Gasto sin cobertura",amount:"0"}]}});
  if(msg==="Límite cero") return respond({budgetCard:{...model,kind:"category",title:"Por categoría",rows:[{...row,limit:"0",spent:"1",available:"-1",percent:null},{...row,label:"Transporte",limit:null,available:null,percent:null,state:"UNBUDGETED"}]}});
  if(msg==="Simular") return respond({budgetCard:{...model,kind:"simulation",title:"Simulación de gasto",amount:"40000",rows:[{...row,projected:"220000",projectedAvailable:"-70000"}]}});
  if(msg==="Anterior") return respond({});
  if(route.request().postDataJSON().message==="Preparar gasto") return route.fulfill({json:{data:{type:"PROPOSAL_CREATED",proposalId:"69000000-0000-4000-8000-000000000009",proposalVersion:"2",operationType:"CREATE_EXPENSE",message:"Propuesta pendiente",payload:{expense:{totalAmount:50000,description:"Cena",expenseDate:"2026-12-10",categoryPath:"Alimentación → Domicilios"}},budgetCard:{...model,kind:"impact",title:"Impacto presupuestal",amount:"50000",rows:[{...row,projected:"230000",projectedAvailable:"-80000"}]},budgetNotice:"**⚠️ Impacto presupuestal**\n2026-12 · Estimación actual\n\n**Límite alcanzado**\nAlimentación\n• Actual → proyectado: $100.000 → $150.000"}}});
  return respond({budgetCard:model});
  });
  await page.goto("/");
  await page.getByRole("button",{name:"Agente IA"}).click();
  await page.getByRole("textbox",{name:"Mensaje"}).fill("¿En qué categorías estoy excedido?");
  await page.getByRole("button",{name:"Enviar"}).click();
  const reply=page.locator(".agent-budget");
  await expect(reply).toContainText("$30.000");
  await expect(reply).not.toContainText("Respaldo histórico");
  await expect(reply.getByRole("progressbar")).toBeVisible();
  await expect(reply).toContainText("120%");
  await expect(reply.getByRole("progressbar")).toHaveJSProperty("value",100);
  await expect(reply.getByRole("progressbar")).toHaveAttribute("aria-valuetext","120%");
  for(const width of [1280,750,375]){
    await page.setViewportSize({width,height:830});
    await reply.scrollIntoViewIfNeeded();
    expect(await reply.evaluate(e=>e.scrollWidth<=e.clientWidth)).toBe(true);
    await page.screenshot({path:info.outputPath("agent-"+width+".png"),style:"nextjs-portal{visibility:hidden}"});
  }
  await page.getByRole("textbox",{name:"Mensaje"}).fill("Preparar gasto");
  await page.getByRole("button",{name:"Enviar"}).click();
  await expect(reply).toContainText("Impacto presupuestal")
  await expect(reply).toContainText("$80.000")
  await expect(page.locator(".ab-card").first()).toContainText("$50.000")
  await expect(page.getByText("Propuesta pendiente",{exact:true})).toBeVisible();
  await expect(page.locator(".ab-card").first()).toContainText("Versión2")
  await expect(reply).toHaveCount(1);
  for(const width of [375,1280]){
    await page.setViewportSize({width,height:884})
    await page.locator(".ab-card").first().screenshot({path:info.outputPath("impacto-"+width+".png")})
  }
  const send=async txt=>{
    await page.getByRole("textbox",{name:"Mensaje"}).fill(txt)
    await page.getByRole("button",{name:"Enviar"}).click()
  }
  await send("Límite cero")
  await expect(reply).toContainText("límite cero")
  await expect(reply).toContainText("Sin límite propio")
  await expect(reply.getByRole("progressbar")).toHaveCount(0)
  await send("Simular")
  await expect(reply).toContainText("No se registró")
  await expect(reply).toContainText("$70.000")
  await reply.screenshot({path:info.outputPath("simulacion-375.png")})
  await send("Resumen")
  await expect(reply).toContainText("$320.000")
  for(const width of [1280,750,375]){
    await page.setViewportSize({width,height:860})
    await reply.screenshot({path:info.outputPath("resumen-agent-"+width+".png")})
  }
  await send("Anterior")
  await expect(reply).toHaveText("Respaldo histórico")
  await context.route("**/api/agent",route=>route.fulfill({json:{data:{type:"PROPOSAL_UPDATED",operationType:"CREATE_INCOME",payload:{income:{amount:90000,incomeDate:"2026-12-21",description:"Prima",categoryPath:"Salario → Bonos"}}}}}))
  await send("Cambiar ingreso")
  await expect(page.locator(".ab-card")).toContainText("Prima")
  await expect(page.locator(".ab-card")).toContainText(/\$\s*90\.000/)
  await expect(page.locator(".ab-card")).not.toContainText(/Pagado por|Reparto|Impacto presupuestal/)
  await expect(reply).toHaveCount(0)
  await page.locator(".ab-card").screenshot({path:info.outputPath("ingreso-375.png")})
});

test("Agent Web catálogo interactivo, responsive, recarga y propuesta pendiente", async ({ context, page, baseURL }, testInfo) => {
  const state = await install({ context, baseURL }, testInfo);
  const groups = [
    { id: "g1", name: "Alimentación", movementType: "EXPENSE", micros: [{ id: "m1", name: "Cafeterías" }, { id: "m2", name: "Supermercado" }, { id: "m3", name: "Restaurantes" }] },
    { id: "g2", name: "Transporte", movementType: "EXPENSE", micros: [{ id: "m4", name: "Taxi" }] },
    { id: "g3", name: "Viajes", movementType: "EXPENSE", micros: [{ id: "m5", name: "Transporte" }] },
    { id: "g4", name: "Vivienda", movementType: "EXPENSE", micros: [{ id: "m6", name: "Administración" }] },
    { id: "g5", name: "Ocio", movementType: "EXPENSE", micros: [] },
    { id: "g6", name: "Salario", movementType: "INCOME", micros: [{ id: "m7", name: "Sueldo mensual" }, { id: "m8", name: "Bonos" }] },
    { id: "g7", name: "Inversiones", movementType: "INCOME", micros: [{ id: "m9", name: "Dividendos" }] },
    { id: "g8", name: "Otros ingresos", movementType: "INCOME", micros: [] },
  ];
  const requests = [];
  const proposalId = "69000000-0000-4000-8000-000000000009";
  await context.route("**/api/agent", async route => {
    const input = route.request().postDataJSON();
    requests.push(input);
    if (input.message === "Preparar propuesta") return route.fulfill({ json: { data: { type: "PROPOSAL_CREATED", proposalId, proposalVersion: "2", operationType: "CREATE_EXPENSE", message: "Propuesta de prueba pendiente" } } });
    if (input.message === "Ver catálogo completo") return route.fulfill({ json: { data: { type: "READ_RESULT", operation: "GET_CATEGORIES", message: "Catálogo textual de respaldo", data: [], categoryCatalog: groups } } });
    if (input.message === "Ver categorías anteriores") return route.fulfill({ json: { data: { type: "READ_RESULT", operation: "GET_CATEGORIES", message: "Respuesta textual anterior", data: [] } } });
    return route.fulfill({ json: { data: { type: "CLARIFICATION_REQUIRED", message: "Aclaración pendiente" } } });
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Finanzas del hogar" })).toBeVisible();
  await page.getByRole("button", { name: "Agente IA" }).click();
  const ask = async message => {
    await page.getByRole("textbox", { name: "Mensaje" }).fill(message);
    await page.getByRole("button", { name: "Enviar" }).click();
  };
  const guide=page.locator(".agent-guide");
  await expect(guide).toContainText("Guía rápida")
  await expect(guide).toContainText("presupuesto")
  await page.setViewportSize({width:375,height:840});
  await guide.screenshot({path:testInfo.outputPath("guia-375.png"),style:"nextjs-portal{display:none}"})
  await page.setViewportSize({width:1280,height:900});
  await guide.getByRole("button",{name:/^Registrar/}).click()
  await expect(page.getByRole("textbox",{name:"Mensaje"})).toHaveValue(/Registrar/)
  await guide.locator("summary").click()
  await expect(guide.getByRole("button",{name:"Ver catálogo completo"})).toBeVisible()
  expect(requests.length).toBe(0);
  await guide.locator("summary").click()
  await guide.screenshot({path:testInfo.outputPath("guia-1280.png"),style:"nextjs-portal{display:none}"})
  await ask("Preparar propuesta");
  await expect(guide).toHaveCount(0)
  await expect(page.getByText("Propuesta de prueba pendiente")).toBeVisible();
  await ask("Ver catálogo completo");
  const catalog = page.locator(".agent-catalog");
  const buttons = catalog.locator(".agent-catalog-toggle");
  await expect(catalog.getByRole("heading", { name: "Catálogo de categorías" })).toBeVisible();
  await expect(buttons).toHaveCount(8);
  await expect(catalog.locator('[aria-expanded="true"]')).toHaveCount(0);
  await expect(catalog.getByRole("status")).toHaveText("8 macrocategorías · 9 microcategorías");
  const food = catalog.getByRole("button", { name: /Alimentación/ });
  const travel = catalog.getByRole("button", { name: /Viajes/ });
  await food.focus();
  await page.keyboard.press("Enter");
  await expect(food).toHaveAttribute("aria-expanded", "true");
  await travel.click();
  await expect(food).toHaveAttribute("aria-expanded", "true");
  await expect(travel).toHaveAttribute("aria-expanded", "true");
  await food.click();
  await expect(food).toHaveAttribute("aria-expanded", "false");
  await expect(travel).toHaveAttribute("aria-expanded", "true");
  await catalog.getByRole("button", { name: "Expandir todo" }).click();
  await expect(catalog.locator('[aria-expanded="true"]')).toHaveCount(8);
  await expect(catalog.getByText("Sin microcategorías disponibles")).toHaveCount(2);
  await expect(catalog.locator(".agent-catalog-columns").first()).toHaveCSS("grid-template-columns", /px .*px .*px/);
  const desktopPath = testInfo.outputPath("catalogo-escritorio.png");
  await catalog.screenshot({ path: desktopPath });
  await catalog.getByRole("button", { name: "Contraer todo" }).click();
  await expect(catalog.locator('[aria-expanded="true"]')).toHaveCount(0);
  await catalog.getByRole("button", { name: "Ingresos", exact: true }).click();
  await expect(buttons).toHaveCount(3);
  await catalog.getByRole("button", { name: "Expandir todo" }).click();
  await expect(catalog.locator('[aria-expanded="true"]')).toHaveCount(3);
  await catalog.getByRole("button", { name: "Todas" }).click();
  await expect(catalog.locator('[aria-expanded="true"]')).toHaveCount(3);
  await catalog.getByRole("button", { name: "Contraer todo" }).click();
  const search = catalog.getByRole("searchbox");
  await search.fill("cafeterias");
  await expect(buttons).toHaveCount(1);
  await expect(food).toHaveAttribute("aria-expanded", "true");
  await expect(catalog.locator("mark")).toHaveText("Cafeterías");
  await search.fill("ALIMENTACION");
  await expect(buttons).toHaveCount(1);
  await expect(catalog.locator("mark")).toHaveText("Alimentación");
  await catalog.getByRole("button", { name: "Ingresos", exact: true }).click();
  await expect(catalog.getByText("No hay categorías que coincidan")).toBeVisible();
  await catalog.getByRole("button", { name: "Todas" }).click();
  await catalog.getByRole("button", { name: "Limpiar búsqueda" }).click();
  await expect(buttons).toHaveCount(8);
  await page.setViewportSize({ width: 750, height: 900 });
  await expect(catalog.locator(".agent-catalog-columns").first()).toHaveCSS("grid-template-columns", /^\d+(\.\d+)?px \d+(\.\d+)?px$/);
  await page.setViewportSize({ width: 375, height: 800 });
  await catalog.getByRole("button", { name: "Expandir todo" }).click();
  await expect(catalog.locator(".agent-catalog-columns").first()).toHaveCSS("grid-template-columns", /^\d+(\.\d+)?px$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await catalog.screenshot({ path: testInfo.outputPath("catalogo-movil.png") });
  expect(requests).toHaveLength(2);
  expect(state.writes).toHaveLength(0);
  await ask("Ver catálogo completo");
  await expect(catalog.locator('[aria-expanded="true"]')).toHaveCount(0);
  await ask("Sí");
  await expect(page.getByText("Aclaración pendiente")).toBeVisible();
  expect(requests.at(-1)).toMatchObject({ proposalVersion: "2", presentedProposalId: proposalId });
  await ask("Ver catálogo completo");
  await expect(catalog).toBeVisible();
  const calls=requests.length;
  await page.reload();
  await page.getByRole("button", { name: "Agente IA" }).click();
  await expect(page.locator(".agent-result")).toHaveCount(0);
  await expect(page.locator(".agent-guide details")).not.toHaveAttribute("open","");
  await page.getByText("Explorar categorías",{exact:true}).click();
  await expect(catalog).toBeVisible();
  expect(requests).toHaveLength(calls);
  await expect(buttons).toHaveCount(8);
  await expect(catalog.locator('[aria-expanded="true"]')).toHaveCount(0);
  await ask("Ver categorías anteriores");
  await expect(page.getByText("Respuesta textual anterior")).toBeVisible();
  await expect(catalog).toHaveCount(0);
});

require("./budgets-browser.cjs")(install);
