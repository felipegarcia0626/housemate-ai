const { test, expect } = require("@playwright/test");
const path = require("node:path");
const seedId = (n) => "77000000-0000-4000-8000-" + String(n).padStart(12, "0");
const current = "2026-12";
const rows = [
  [71, "Alimentación", null, 800000, 520000, "AVAILABLE"],
  [72, "Domicilios", 71, 150000, 165000, "EXCEEDED"],
  [73, "Cafeterías", 71, 100000, 40000, "AVAILABLE"],
  [74, "Mercado", 71, null, 200000, "UNBUDGETED"],
  [75, "Restaurantes", 71, null, 90000, "UNBUDGETED"],
  [76, "Mecato", 71, null, 25000, "UNBUDGETED"],
  [77, "Mercados y compras de la semana para el hogar", 71, null, 0, "UNBUDGETED"],
  [80, "Transporte", null, 400000, 320000, "NEAR_LIMIT"],
  [81, "Ocio", null, null, 20000, "UNBUDGETED"],
  [82, "Alcohol", 81, 200000, 20000, "AVAILABLE"],
  [83, "Cultura", 81, null, 0, "UNBUDGETED"],
  [86, "Salud", null, 0, 0, "REACHED"],
  [87, "Vivienda", null, null, 60000, "UNBUDGETED"],
];
function sample(h, period, status = "ACTIVE", version = "1", personal = true) {
  const none = status === "NONE";
  return {
    household_id: h,
    scope: personal ? "PERSONAL" : "COLLECTIVE",
    month: period ? period + "-01" : null,
    version,
    status,
    template_version: null,
    method: none ? null : "MANUAL",
    expected_income: none ? null : "4000000",
    actual_income: "3500000",
    saving_kind: none ? null : "PERCENT",
    saving_value: none ? null : "15",
    planned_saving: none ? null : "600000",
    assigned: none ? "0" : "1400000",
    unassigned: none ? null : "2000000",
    actual_expense: "930000",
    covered: none ? "0" : "860000",
    uncovered: none ? "930000" : "70000",
    uncategorized: "10000",
    global: {
      limit: none ? null : "1400000",
      spent: none ? "0" : "860000",
      available: none ? null : "540000",
      used_percent: none ? null : "61.43",
      state: none ? "UNBUDGETED" : "AVAILABLE",
    },
    categories: rows.map(([n, name, parent, limit, spent, state]) => {
      const has = !none && limit !== null;
      return {
        id: seedId(n),
        name,
        parent_id: parent ? seedId(parent) : null,
        level: parent ? "MICRO" : "MACRO",
        active: true,
        kind: has ? (n === 71 ? "PERCENT" : "FIXED") : null,
        value: has ? (n === 71 ? "20" : String(limit)) : null,
        limit: has ? String(limit) : null,
        spent: String(spent),
        available: has ? String(limit - spent) : null,
        used_percent: has && limit > 0 ? String((spent * 100) / limit) : null,
        state: has ? state : "UNBUDGETED",
        micro_assigned: null,
        inconsistent: false,
      };
    }),
  };
}

module.exports = function registerBudgetTests(install) {
  test("P2 presupuestos | vistas, configuración, alcance, conflictos y responsive", async ({
    context,
    page,
    baseURL,
  }, info) => {
    test.setTimeout(90000);
    const state = await install({ context, baseURL }, info);
    const home = state.selected;
    const posted = [];
    const plans = new Map();
    let template = null,
      conflict = false,
      unavailable = false,
      revoked = false;
    await page.route("**/api/budgets?*", async (route) => {
      const req = route.request();
      const h = state.selected;
      expect(req.headers()["x-housemate-expected-household"]).toBe(h);
      const period = new URL(req.url()).searchParams.get("period");
      const d = period === "current" ? current : period;
      if (new URL(req.url()).searchParams.get("action") === "history") {
        const { window, excluded } = req.postDataJSON();
        const mean = excluded.length ? "3000000" : "4000000";
        const months = Array.from({ length: window }, (_, index) => ({
          month: "2026-" + String(12 - window + index).padStart(2, "0") + "-01",
          income:
            index === window - 1 && !excluded.length
              ? String(3000000 + window * 1000000)
              : "3000000",
          expense: "800000",
        }));
        return route.fulfill({
          json: {
            data: {
              start: months[0].month,
              end: "2026-11-30",
              count: window,
              months,
              mean,
              median: "3000000",
              p25: window >= 6 ? "3000000" : null,
              incomes: [
                {
                  id: seedId(11),
                  date: "2026-11-10",
                  name: "Bono especial",
                  amount: String(window * 1000000),
                },
              ],
              limits: [71, 72, 80].map((id, i) => ({
                id: seedId(id),
                name: rows.find((r) => r[0] === id)[1],
                parent_id: i === 1 ? seedId(71) : null,
                average: ["600000", "100000", "200000"][i],
                freq: window,
                share: [75, 12.5, 25][i],
                weight: i === 1 ? 16.67 : null,
                variation: 25,
              })),
            },
          },
        });
      }
      if (revoked)
        return route.fulfill({
          status: 403,
          json: { error: { code: "FORBIDDEN", message: "Acceso revocado." } },
        });
      if (unavailable)
        return route.fulfill({
          status: 500,
          json: {
            error: {
              code: "INTERNAL_ERROR",
              message: "Consulta no disponible.",
            },
          },
        });
      if (req.method() === "GET") {
        const canEdit = h === home && d >= current;
        const plan = plans.get(h + d) ?? sample(h, d, "NONE", "0", h === home);
        return route.fulfill({
          json: {
            data: {
              plan,
              template: canEdit ? template : null,
              canEdit,
              currentMonth: current,
              eligible: canEdit ? plan.categories.map((c) => c.id) : [],
            },
          },
        });
      }
      const body = req.postDataJSON();
      posted.push({ d, body, h });
      if (conflict)
        return route.fulfill({
          status: 409,
          json: {
            error: {
              code: "BUDGET_CONFLICT",
              message: "Otra sesión modificó el presupuesto.",
            },
          },
        });
      const v = String(Number(body.version) + 1);
      const status = body.materialize ? "DRAFT" : body.config.status;
      const plan = sample(h, d === "template" ? null : d, status, v);
      // Preserve the submitted rule and raw decimal precision across the GET after save.
      if(body.config){
        for(const category of plan.categories){
          const allocation=body.config.allocations.find(rule=>rule.category_id===category.id)
          if(allocation){
            category.kind=allocation.kind
            category.value=allocation.value
          }
        }
      }
      if (d === "template") template = plan;
      else plans.set(h + d, plan);
      return route.fulfill({
        json: {
          data: {
            id: seedId(95),
            version: v,
            status,
            created: body.version === "0",
          },
        },
      });
    });
    const shot = async (name, width) => {
      await page.setViewportSize({ width, height: width === 375 ? 812 : 930 });
      await page.evaluate(() => document.fonts.ready);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: info.outputPath(name + ".png"),
        fullPage: true,
        style: "nextjs-portal {visibility:hidden}",
      });
    };
    const button = (name) => page.getByRole("button", { name, exact: true });
    const open = async () => {
      await button("Presupuestos").click();
      await expect(
        page.getByRole("heading", { name: "Presupuestos" }),
      ).toBeVisible();
    };
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "Finanzas del hogar" }),
    ).toBeVisible();
    await open();
    await expect(button("Crear presupuesto")).toBeVisible();
    await shot("presupuesto-vacio", 1280);
    const suggest = button("Sugerir presupuesto");
    await suggest.click();
    const modal = page.getByRole("dialog", { name: "Sugerir presupuesto" });
    await expect(modal).toContainText("6 de 6");
    await modal
      .locator("summary")
      .filter({ hasText: "Excluir ingresos" })
      .click();
    await modal.getByText(/Bono especial/).click();
    await expect(modal.getByLabel("Referencia de ingreso")).toContainText(
      "3.000.000",
    );
    page.once("dialog", (dialog) => dialog.accept());
    await modal.getByLabel("Meses anteriores completos").selectOption("3");
    await expect(modal).toContainText("3 de 3");
    await expect(modal.locator("option[value=p25]")).toBeDisabled();
    await modal.getByLabel("Meses anteriores completos").selectOption("12");
    await expect(modal).toContainText("12 de 12");
    await modal.getByLabel("Referencia de ingreso").selectOption("mean");
    await modal.getByText("Alimentación · $600.000", { exact: true }).click();
    await modal.getByText(/Domicilios · /).click();
    await shot("historia-escritorio", 1280);
    await shot("historia-movil", 375);
    await expect(
      await modal.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    await page.setViewportSize({ width: 1280, height: 930 });
    await expect(modal).toContainText("Asignado $600.000");
    await button("Descartar").click();
    expect(posted).toHaveLength(0);
    await button("Crear presupuesto").click();
    const base = page.getByLabel("Ingreso esperado (COP)");
    await base.fill("0,05");
    await page.getByLabel("Método de ahorro").selectOption("PERCENT");
    await page.getByLabel("Valor de ahorro").fill("10");
    await expect(page.locator(".bp-rule").first()).toContainText("0,01");
    await base.fill("4000000");
    await page.getByLabel("Valor de ahorro").fill("15");
    const picker=page.getByRole("dialog",{name:"Categorías de gasto"})
    const add = async (n, kind, value) => {
      await button("+ Añadir límite").click();
      const row = page.locator(".bp-line").last();
      await row.locator(".bp-select-category").click();
      const name=rows.find(r=>r[0]===n)[1]
      await picker.getByRole("button",{name:new RegExp("^"+name+" ")}).click()
      await row.locator("select").selectOption(kind);
      await row.locator("input").fill(value);
    };
    await expect(base).toHaveValue("4.000.000")
    await base.fill("150000")
    await expect(base).toHaveValue("150.000")
    await base.fill("1200000,05")
    await expect(base).toHaveValue("1.200.000,05")
    await base.fill("10000000")
    await expect(base).toHaveValue("10.000.000")
    await base.fill("")
    await base.pressSequentially("150000")
    await expect(base).toHaveValue("150.000")
    // Delete the digit next to a grouping mark and keep the caret in the middle.
    await base.press("Home")
    await base.press("ArrowRight")
    await base.press("ArrowRight")
    await base.press("ArrowRight")
    await base.press("Delete")
    await expect(base).toHaveValue("15.000")
    await base.press("7")
    await expect(base).toHaveValue("150.700")
    await base.clear()
    await base.pressSequentially("4000000")
    await expect(base).toHaveValue("4.000.000")
    await page.getByLabel("Método de ahorro").selectOption("FIXED")
    await page.getByLabel("Valor de ahorro").fill("$ 150.000,08")
    await expect(page.getByLabel("Valor de ahorro")).toHaveValue("150.000,08")
    await page.getByLabel("Método de ahorro").selectOption("PERCENT")
    await expect(page.getByLabel("Valor de ahorro")).toHaveValue("15")
    await button("+ Añadir límite").click()
    const extra=page.locator(".bp-line").last()
    await expect(button("Guardar borrador")).toBeDisabled()
    await expect(extra).toContainText("Pendiente")
    await expect(extra.locator("[aria-invalid=true]")).toHaveCount(0)
    await button("Revisar campos pendientes").click()
    await expect(extra.locator(".bp-select-category")).toBeFocused()
    await expect(extra.locator(".bp-select-category")).toHaveAccessibleDescription(/Selecciona una categoría/)
    await expect(extra.locator("input")).toHaveAccessibleDescription(/valor positivo/i)
    await expect(page.locator(".bp-preview small.bp-negative")).toHaveCount(0)
    await expect(button("+ Añadir límite")).toBeDisabled()
    await extra.locator("input").fill("0")
    await expect(button("Guardar borrador")).toBeDisabled()
    await extra.locator(".bp-select-category").click()
    const search=picker.getByRole("searchbox")
    await expect(search).toBeFocused()
    const sorted=async(selector)=>{const items=await picker.locator(selector+" span").allTextContents();expect(items.length).toBeGreaterThan(1);expect(items).toEqual([...items].sort((a,b)=>a.localeCompare(b,"es-CO")))}
    await sorted(".bp-macro-pick")
    await sorted("section:first-child .bp-micro-pick")
    await search.fill("ALIMENTACION")
    await expect(picker.locator(".bp-macro-pick")).toHaveCount(1)
    await search.fill("alimentacion / CAFETERIAS")
    await expect(picker.locator(".bp-micro-pick")).toHaveCount(1)
    await picker.getByLabel("Filtrar por macro").selectOption(seedId(81))
    await expect(picker.getByRole("status")).toContainText("Sin resultados")
    await search.clear()
    await expect(picker.locator(".bp-macro-pick")).toHaveCount(1)
    await expect(picker.locator(".bp-micro-pick")).toHaveCount(2)
    await page.keyboard.press("Escape")
    await extra.locator(".bp-remove").click()
    await add(71, "PERCENT", "20");
    await add(72, "FIXED", "150000");
    await expect(extra.locator("input")).toHaveValue("150.000")
    await extra.locator("input").fill("150.000,05")
    await extra.locator("select").selectOption("PERCENT")
    await expect(extra.locator("input")).toHaveValue("")
    await expect(button("Guardar borrador")).toBeDisabled()
    await extra.locator("input").fill("3,75")
    await expect(extra.locator(".bp-effective")).toContainText("150.000")
    await extra.locator("select").selectOption("FIXED")
    await expect(extra.locator("input")).toHaveValue("150.000,05")
    await extra.locator("input").fill("150000")
    await add(73, "FIXED", "100000");
    await add(80, "FIXED", "400000");
    await add(82, "FIXED", "200000");
    await add(86, "FIXED", "0");
    const preview = page.locator(".bp-preview");
    await expect(preview).toContainText("1.400.000");
    await expect(preview).toContainText("600.000");
    await expect(preview).toContainText("2.000.000");
    await suggest.click();
    await modal.getByText("Alimentación · $600.000", { exact: true }).click();
    await modal
      .getByLabel("Tratamiento de límites existentes")
      .selectOption("fill");
    await expect(button("Incorporar al editor")).toBeDisabled();
    await modal
      .getByLabel("Tratamiento de límites existentes")
      .selectOption("replace");
    await button("Incorporar al editor").click();
    await expect(preview).toContainText("1.200.000");
    expect(posted).toHaveLength(0);
    await page
      .getByLabel("Método de Alimentación", { exact: true })
      .selectOption("PERCENT");
    await page.getByLabel("Valor de Alimentación", { exact: true }).fill("20");
    await shot("configuracion", 1280);
    await expect(page.getByRole("group",{name:"Alimentación",exact:true}).locator(".bp-effective")).toContainText("800.000")
    await page.getByRole("group",{name:"Transporte",exact:true}).locator(".bp-select-category").click()
    await expect(picker.getByRole("button",{name:/Alimentación.*Ya asignada/})).toBeDisabled()
    await shot("selector-escritorio",1280)
    await shot("selector-movil",375)
    expect(await picker.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true)
    await picker.getByRole("button",{name:"Cerrar"}).click()
    const transport=page.getByRole("group",{name:"Transporte",exact:true})
    await transport.locator(".bp-select-category").click()
    await picker.getByRole("button",{name:/^Ocio Macro/}).click()
    const leisure=page.getByRole("group",{name:"Ocio",exact:true})
    await expect(leisure.locator("input")).toHaveValue("400.000")
    await leisure.locator(".bp-select-category").click()
    await picker.getByRole("button",{name:/^Transporte Macro/}).click()
    await expect(transport.locator("input")).toHaveValue("400.000")
    await page.locator(".bp-line").first().scrollIntoViewIfNeeded()
    await shot("configuracion-tablet", 750);
    await shot("configuracion-movil", 375);
    const mobileRow=page.locator(".bp-line").first()
    await expect(mobileRow.locator("input")).toHaveValue("150.000")
    await expect(mobileRow.getByRole("button",{name:/^Quitar/})).toBeVisible()
    expect(await mobileRow.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true)
    await page.getByLabel("Valor de Alimentación → Domicilios").fill("900000");
    await expect(preview).not.toContainText("superan");
    await expect(page.getByLabel("Valor de Alimentación",{exact:true})).toHaveAccessibleDescription(/supera/)
    await expect(page.getByLabel("Valor de Alimentación → Domicilios")).toHaveAccessibleDescription(/supera/)
    await expect(button("Guardar borrador")).toBeEnabled()
    for(const width of [375,750,1280]){
      await page.setViewportSize({width,height:850})
      for(const toggle of await page.locator(".bp-select-category").all()){
        const offset = await toggle.evaluate(el=>{
          const box=el.getBoundingClientRect(),icon=el.querySelector("svg").getBoundingClientRect()
          return [Math.abs((box.top+box.bottom-icon.top-icon.bottom)/2),box.right-icon.right]
        })
        expect(offset[0]).toBeLessThan(1)
        expect(offset[1]).toBeLessThan(18)
      }
      await page.locator(".bp-lines").evaluate(el=>el.scrollIntoView({block:"start"}))
      await page.screenshot({path:info.outputPath("limites-"+width+".png"),style:"nextjs-portal{visibility:hidden}"})
    }
    await button("+ Añadir límite").click()
    const longRow=page.locator(".bp-line").last()
    await longRow.locator(".bp-select-category").click()
    await picker.getByRole("button",{name:/^Mercados y compras/}).click()
    await longRow.locator("input").fill("0")
    for(const width of [375,750,1280]){
      await page.setViewportSize({width,height:850})
      await longRow.scrollIntoViewIfNeeded()
      const toggle=longRow.locator(".bp-select-category")
      const box=await toggle.boundingBox()
      const icon=await toggle.locator("svg").boundingBox()
      if(width===375) expect(box.height).toBeGreaterThan(48)
      expect(Math.abs(box.y+box.height/2-icon.y-icon.height/2)).toBeLessThan(1)
      await longRow.screenshot({path:info.outputPath("ruta-"+width+".png")})
    }
    await longRow.locator(".bp-remove").click()
    await base.fill("")
    await expect(base).toHaveAccessibleDescription(/ingreso esperado/)
    await page.getByLabel("Valor de ahorro").fill("101")
    await expect(page.getByLabel("Valor de ahorro")).toHaveAttribute("aria-invalid","true")
    await base.fill("4000000")
    await expect(page.getByLabel("Valor de ahorro")).toHaveAccessibleDescription(/100%/)
    await page.getByLabel("Valor de ahorro").fill("15")
    await page.getByLabel("Valor de Alimentación",{exact:true}).fill("101")
    await expect(page.getByLabel("Valor de Alimentación",{exact:true})).toHaveAccessibleDescription(/100%/)
    await expect(preview).not.toContainText("100%")
    await page.getByLabel("Valor de Alimentación",{exact:true}).fill("20")
    await page.getByLabel("Valor de Alimentación → Domicilios").fill("150.000,05");
    await base.fill("100000");
    await expect(button("Activar presupuesto")).toBeDisabled();
    await expect(button("Guardar borrador")).toBeEnabled();
    await base.fill("4000000");
    await page.getByLabel("Base presupuestal").selectOption("FREE");
    await expect(preview).not.toContainText(/porcentajes/);
    await expect(page.getByLabel("Valor de Alimentación",{exact:true})).toHaveAccessibleDescription(/porcentajes/)
    await expect(button("Guardar borrador")).toBeDisabled();
    await page.getByLabel("Base presupuestal").selectOption("MANUAL");
    await base.fill("4000000");
    for (const dest of ["Mes siguiente", "Gastos", "Actualizar"]) {
      page.once("dialog", (dialog) => dialog.dismiss());
      await button(dest).click();
      await expect(base).toHaveValue("4.000.000");
    }
    page.once("dialog", (dialog) => dialog.dismiss());
    await page.getByLabel("Hogar activo").selectOption({ label: "Familia" });
    await expect(page.getByLabel("Hogar activo")).toHaveValue(home);
    expect(posted.length).toBe(0);
    await button("Guardar borrador").click();
    await expect(page.locator(".bp-status")).toContainText("Borrador");
    expect(posted[0].body.config.allocations).toHaveLength(6);
    expect(posted[0].body.config.base).toBe("4000000")
    expect(posted[0].body.config.allocations.find(a=>a.category_id===seedId(72)).value).toBe("150000.05")
    expect(
      posted[0].body.config.allocations.find(
        (a) => a.category_id === seedId(86),
      ).value,
    ).toBe("0");
    await button("Configuración").click();
    await expect(page.getByLabel("Valor de Alimentación → Domicilios")).toHaveValue("150.000,05")
    await button("Activar presupuesto").click();
    await expect(page.locator(".bp-status")).toContainText("Activo");
    expect(posted[1].body.version).toBe("1");
    await expect(page.locator(".bp-actual")).toContainText("70.000");
    await shot("resumen-escritorio", 1280);
    await shot("resumen-tablet", 750);
    await shot("resumen-movil", 375);
    await button("Categorías").click();
    const accordion = page
      .locator(".bp-toggle")
      .filter({ hasText: "Alimentación" });
    await accordion.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByText("Domicilios", { exact: true })).toBeVisible();
    await expect(page.locator(".bp-children")).toContainText("15.000");
    await shot("categorias-movil", 375);
    await shot("categorias", 1280);
    await button("Expandir todo").click();
    await expect(page.locator('.bp-toggle[aria-expanded="false"]')).toHaveCount(
      0,
    );
    await button("Contraer todo").click();
    await expect(page.locator('.bp-toggle[aria-expanded="true"]')).toHaveCount(
      0,
    );
    await page
      .getByLabel("Buscar categoría o microcategoría")
      .fill("cafeterias");
    await expect(page.getByText("Cafeterías", { exact: true })).toBeVisible();
    await page.getByLabel("Buscar categoría o microcategoría").fill("");
    await page.getByLabel("Filtrar límites").selectOption("EXCEEDED");
    await expect(page.locator(".bp-info")).toHaveCount(2);
    await shot("excedido", 1280);
    await page.getByLabel("Filtrar límites").selectOption("NO");
    await expect(
      page.locator(".bp-children").getByText("Mercado", { exact: true }),
    ).toBeVisible();
    await page.getByLabel("Filtrar límites").selectOption("YES");
    await expect(page.getByText("Mercado", { exact: true })).toHaveCount(0);
    await button("Configuración").click();
    await page.getByLabel("Quitar límite de Salud").click();
    await expect(page.getByLabel("Quitar límite de Salud")).toHaveCount(0);
    conflict = true;
    await button("Aplicar cambios al periodo").click();
    await expect(page.locator(".budget-page").getByRole("alert")).toContainText(
      "Otra sesión",
    );
    await expect(button("Aplicar cambios al periodo")).toBeDisabled();
    expect(posted.at(-1).body.config.allocations).toHaveLength(5);
    conflict = false;
    page.once("dialog", (dialog) => dialog.accept());
    await button("Recargar configuración").click();
    await expect(page.locator(".bp-status")).toContainText("Activo");
    await button("Configuración").click();
    await button("Plantilla").click();
    await button("Copiar configuración guardada del mes").click();
    await button("Actualizar plantilla para futuros meses").click();
    await expect(page.getByText(/Plantilla actualizada/)).toBeVisible();
    expect(posted.at(-1).d).toBe("template");
    await button("Mes siguiente").click();
    await button("Crear borrador desde plantilla").click();
    await expect(page.locator(".bp-status")).toContainText("Borrador");
    expect(posted.at(-1).body).toEqual({ version: "0", materialize: true });
    await button("Este mes").click();
    await expect(page.locator(".bp-status")).toContainText("Activo");
    await button("Mes anterior").click();
    await expect(page.locator(".bp-status")).toContainText("Solo lectura");
    await expect(button("Crear presupuesto")).toHaveCount(0);
    await page.getByLabel("Periodo presupuestal").fill("2025-01");
    await expect(page.getByLabel("Periodo presupuestal")).toHaveValue(
      "2025-01",
    );
    await button("Este mes").click();
    await expect(page.locator(".bp-status")).toContainText("Activo");
    unavailable = true;
    await button("Actualizar").click();
    await expect(page.locator(".budget-page").getByRole("alert")).toContainText(
      "Consulta no disponible",
    );
    await expect(page.locator(".bp-actual")).toHaveCount(0);
    unavailable = false;
    await button("Volver a consultar").click();
    await expect(page.locator(".bp-status")).toContainText("Activo");
    await page.getByLabel("Hogar activo").selectOption({ label: "Familia" });
    await expect(page.getByLabel("Hogar activo")).not.toHaveValue(home);
    await open();
    await expect(page.locator(".bp-status")).toContainText("Solo lectura");
    await button("Configuración").click();
    await expect(button("Guardar borrador")).toHaveCount(0);
    await expect(button("Activar presupuesto")).toHaveCount(0);
    await page.getByLabel("Hogar activo").selectOption(home);
    await open();
    await expect(page.locator(".bp-status")).toContainText("Activo");
    revoked = true;
    await button("Actualizar").click();
    await expect(page.locator(".budget-page").getByRole("alert")).toContainText(
      "Acceso revocado",
    );
    await expect(page.locator(".bp-actual")).toHaveCount(0);
    expect(posted.every((entry) => entry.h === home)).toBe(true);
    expect(state.expensePosts.length + state.incomePosts.length).toBe(0);
  });
};
