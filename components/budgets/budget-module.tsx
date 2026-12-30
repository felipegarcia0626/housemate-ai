"use client";
import { AmountInput, CategoryPicker } from "./budget-fields";
import { BudgetHistory } from "./budget-history";

import "./budgets.css";
import "./budget-editor.css";

import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useId,
  useRef,
  useState,
} from "react";
import type {
  BudgetCategory,
  BudgetChange,
  BudgetConfig,
  BudgetMetrics,
  BudgetPlan,
  BudgetReceipt,
  BudgetView,
  Rule,
} from "@/modules/budgets/budget.contract";
import {
  budgetDraft,
  cents,
  cop,
  previewBudget,
} from "@/modules/budgets/budget-preview";
import { normalizeCategoryName } from "@/modules/categories/category.types";

const labels = {
  NONE: "Sin presupuesto",
  DRAFT: "Borrador",
  ACTIVE: "Activo",
  TEMPLATE: "Plantilla",
};
const states = {
  UNBUDGETED: "Sin presupuesto",
  AVAILABLE: "Disponible",
  NEAR_LIMIT: "Próximo al límite",
  REACHED: "Límite alcanzado",
  EXCEEDED: "Excedido",
};
const tabs = ["Resumen", "Categorías", "Configuración"] as const;
type Tab = (typeof tabs)[number];
type Api = <T>(path: string, init?: RequestInit) => Promise<T>;
type Props = {
  household: string;
  name: string;
  api: Api;
  guard: React.Ref<() => boolean>;
};
type Failure = Error & { status?: number; code?: string };

function shift(month: string, delta: number) {
  const date = new Date(month + "-01T00:00:00Z");
  date.setUTCMonth(date.getUTCMonth() + delta);
  return date.toISOString().slice(0, 7);
}
function pct(metrics: BudgetMetrics) {
  return metrics.used_percent == null
    ? ""
    : new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 }).format(
        Number(metrics.used_percent),
      ) + " %";
}
function Meter({ metrics, label }: { metrics: BudgetMetrics; label: string }) {
  return (
    <div className="bp-meter" data-state={metrics.state}>
      <div>
        <span>{states[metrics.state ?? "UNBUDGETED"]}</span>{" "}
        <strong>{pct(metrics)}</strong>
      </div>
      {metrics.limit !== null && (
        <progress
          max={100}
          value={Math.min(
            100,
            Number(
              metrics.used_percent ?? (metrics.state === "EXCEEDED" ? 100 : 0),
            ),
          )}
          aria-label={"Consumo de " + label}
        />
      )}
    </div>
  );
}
function Amount({
  label,
  value,
}: {
  label: string;
  value: string | bigint | null;
}) {
  return (
    <div className="bp-amount">
      <dt>{label}</dt>
      <dd className={String(value).startsWith("-") ? "bp-negative" : ""}>
        {cop(value)}
      </dd>
    </div>
  );
}
function Summary({ plan }: { plan: BudgetPlan }) {
  const alerts = plan.categories.filter(
    (c) =>
      c.state === "EXCEEDED" ||
      c.state === "REACHED" ||
      c.state === "NEAR_LIMIT",
  );
  const order = { EXCEEDED: 0, REACHED: 1, NEAR_LIMIT: 2 };
  alerts.sort(
    (a, b) =>
      order[a.state as keyof typeof order] -
      order[b.state as keyof typeof order],
  );
  return (
    <>
      {plan.status !== "NONE" && (
        <div className="bp-summary">
          <section className="panel bp-main">
            <h3>Presupuesto restante</h3>
            <strong className="bp-hero">{cop(plan.global.available)}</strong>
            <Meter metrics={plan.global} label="presupuesto global" />
            <p>
              Has consumido {cop(plan.covered)} de {cop(plan.assigned)} en
              categorías con límite.
            </p>
            <p className="muted">
              {plan.global.limit === null
                ? "Todavía no hay límites asignados."
                : "El gasto sin presupuesto se muestra por separado."}
            </p>
          </section>
          <section className="panel">
            <h3>Planificación</h3>
            <dl className="bp-values">
              <Amount label="Ingreso esperado" value={plan.expected_income} />
              <Amount
                label="Ahorro planificado"
                value={plan.planned_saving ?? "0"}
              />
              <Amount label="Total asignado" value={plan.assigned} />
              <Amount label="Ingreso sin asignar" value={plan.unassigned} />
            </dl>
            {plan.method === "FREE" && (
              <p className="muted">Presupuesto libre, sin ingreso base.</p>
            )}
          </section>
        </div>
      )}
      <section className="panel">
        <h3>Ejecución real</h3>
        <dl className="bp-actual">
          <Amount label="Ingreso real" value={plan.actual_income} />
          <Amount label="Gasto real total" value={plan.actual_expense} />
          <Amount label="Gasto cubierto" value={plan.covered} />
          <Amount label="Gasto sin presupuesto" value={plan.uncovered} />
        </dl>
        {plan.uncategorized && Number(plan.uncategorized) > 0 && (
          <p>
            Del gasto sin presupuesto, {cop(plan.uncategorized)} corresponde a
            gastos sin categoría.
          </p>
        )}
      </section>
      {alerts.length > 0 && (
        <section className="panel">
          <h3>Límites para revisar</h3>
          <ul className="bp-alerts">
            {alerts.slice(0, 5).map((c) => (
              <li key={c.id}>
                <span>
                  {c.parent_id &&
                    plan.categories.find((p) => p.id === c.parent_id)?.name +
                      " → "}
                  {c.name}
                </span>
                <strong>
                  {states[c.state!]} · {cop(c.available)} disponible
                </strong>
              </li>
            ))}
          </ul>
          {alerts.length > 5 && (
            <p className="muted">
              Consulta los {alerts.length} límites en Categorías.
            </p>
          )}
        </section>
      )}
    </>
  );
}

function CategoryInfo({ row }: { row: BudgetCategory }) {
  return (
    <div className="bp-info">
      <span>
        <strong>{row.name}</strong>
        {!row.active && " (inactiva)"}
        {row.inconsistent && (
          <small>Los límites de las micros superan la macro.</small>
        )}
      </span>
      <span>
        {row.limit === null ? "Sin presupuesto" : "Límite " + cop(row.limit)}
        <small>Gastado {cop(row.spent)}</small>
      </span>
      <span className={row.state === "EXCEEDED" ? "bp-negative" : ""}>
        {row.available === null ? "—" : cop(row.available)}
        {row.available !== null && (
          <small>
            {row.state === "EXCEEDED" ? "Disponible negativo" : "Disponible"}
          </small>
        )}
      </span>
      <Meter metrics={row} label={row.name} />
    </div>
  );
}

function Categories({ plan }: { plan: BudgetPlan }) {
  const [filter, setFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [opened, setOpened] = useState(new Set<string>());
  const q = normalizeCategoryName(search);
  const options = [
    ["ALL", "Todas"],
    ["YES", "Con presupuesto"],
    ["NO", "Sin presupuesto"],
    ["NEAR_LIMIT", "Próximas al límite"],
    ["REACHED", "Límite alcanzado"],
    ["EXCEEDED", "Excedidas"],
  ];
  const matches = (row: BudgetCategory) =>
    filter === "ALL" ||
    (filter === "YES" && row.limit !== null) ||
    (filter === "NO" && row.limit === null) ||
    row.state === filter;
  const groups = plan.categories
    .filter((c) => c.level === "MACRO")
    .map((macro) => {
      const named = normalizeCategoryName(macro.name).includes(q);
      const children = plan.categories.filter(
        (c) =>
          c.parent_id === macro.id &&
          matches(c) &&
          (named || normalizeCategoryName(c.name).includes(q)),
      );
      return { macro, children, named };
    })
    .filter((g) => g.children.length || (matches(g.macro) && g.named));
  function change(query: string, mode: string) {
    setSearch(query);
    setFilter(mode);
    const normalized = normalizeCategoryName(query);
    if (normalized || mode !== "ALL")
      setOpened(
        new Set(
          plan.categories.flatMap((c) =>
            c.parent_id &&
            (normalizeCategoryName(c.name).includes(normalized) ||
              normalizeCategoryName(
                plan.categories.find((p) => p.id === c.parent_id)?.name ?? "",
              ).includes(normalized))
              ? [c.parent_id]
              : [],
          ),
        ),
      );
  }
  return (
    <section className="panel">
      <h3>Consumo por categoría</h3>
      <p className="muted">
        Cada macro incluye sus gastos directos y todas sus micros. Los límites
        individuales se evalúan por separado.
      </p>
      <div className="bp-tools">
        <input
          type="search"
          aria-label="Buscar categoría o microcategoría"
          placeholder="Buscar categoría o microcategoría"
          value={search}
          onChange={(e) => change(e.target.value, filter)}
        />
        <select
          aria-label="Filtrar límites"
          value={filter}
          onChange={(e) => change(search, e.target.value)}
        >
          {options.map(([v, label]) => (
            <option key={v} value={v}>
              {label}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="secondary-control"
          onClick={() => setOpened(new Set(groups.map((g) => g.macro.id)))}
        >
          Expandir todo
        </button>
        <button
          type="button"
          className="secondary-control"
          onClick={() => setOpened(new Set())}
        >
          Contraer todo
        </button>
      </div>
      {!groups.length && (
        <p role="status">No hay categorías con estos filtros.</p>
      )}
      {groups.map(({ macro, children }) => {
        const open = opened.has(macro.id);
        return (
          <div className="bp-group" key={macro.id}>
            <button
              type="button"
              aria-expanded={open}
              className="bp-toggle"
              onClick={() => {
                const next = new Set(opened);
                if (open) next.delete(macro.id);
                else next.add(macro.id);
                setOpened(next);
              }}
            >
              <CategoryInfo row={macro} />
              <span aria-hidden="true">{open ? "▴" : "▾"}</span>
            </button>
            {open && (
              <div className="bp-children">
                {children.length ? (
                  children.map((c) => <CategoryInfo key={c.id} row={c} />)
                ) : (
                  <p className="muted">Sin microcategorías para mostrar.</p>
                )}
              </div>
            )}
          </div>
        );
      })}
      <p>Sin categoría: {cop(plan.uncategorized)}</p>
    </section>
  );
}

function LimitEditor({
  label,
  rule,
  change,
  free,
  amount,
  error,
  hint,
  savings = false,
}: {
  label: string;
  rule: Rule | null;
  change: (rule: Rule | null) => void;
  free: boolean;
  amount: bigint | null;
  error?: string;
  hint?: string;
  savings?: boolean;
}) {
  // Unit changes are explicit. Never reinterpret a peso amount as a percentage.
  const [previous, remember] = useState<Rule | null>(null);

  return (
    <div className="bp-rule">
      <select
        aria-label={"Método de " + label}
        value={rule?.kind ?? ""}
        onChange={(e) => {
          const kind = e.target.value as Rule["kind"] | "";
          remember(rule);
          change(
            kind
              ? { kind, value: previous?.kind === kind ? previous.value : "" }
              : null,
          );
        }}
      >
        {savings && <option value="">Sin meta</option>}
        <option value="FIXED">Monto fijo</option>
        <option value="PERCENT" disabled={free}>
          Porcentaje
        </option>
      </select>
      {rule && (
        <AmountInput
          label={"Valor de " + label}
          value={rule.value}
          error={error}
          hint={hint}
          percent={rule.kind === "PERCENT"}
          change={(value) => change({ ...rule, value })}
        />
      )}
      {rule &&
        (!savings || rule.kind === "PERCENT") &&
        (savings ? (
          <small>
            Equivale a {amount === null ? "Pendiente" : cop(amount)}
          </small>
        ) : (
          <div className="bp-effective">
            <span>Importe efectivo</span>
            <output aria-label={"Importe efectivo de " + label}>
              {amount === null ? "Pendiente" : cop(amount)}
            </output>
          </div>
        ))}
      {previous?.value && rule && !rule.value && (
        <small className="bp-switch-note">
          Vuelve al tipo anterior para recuperar{" "}
          {previous.kind === "FIXED"
            ? cop(cents(previous.value))
            : previous.value + " %"}
          .
        </small>
      )}
    </div>
  );
}
function Editor({
  saved,
  config,
  update,
  plan,
  eligible,
  template,
  save,
  busy,
  conflict,
  dirty,
  reset,
}: {
  saved: BudgetPlan | null;
  config: BudgetConfig;
  update: (config: BudgetConfig) => void;
  plan: BudgetPlan;
  eligible: string[];
  template: boolean;
  save: (status: BudgetConfig["status"]) => void;
  busy: boolean;
  conflict: boolean;
  dirty: boolean;
  reset: () => void;
}) {
  const [picker, setPicker] = useState<number | null>(null);
  const lines = useRef<HTMLDivElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const prefix = useId();
  const [reviewed, setReviewed] = useState(false);
  const [visited, setVisited] = useState(new Set<string>());
  function reviewFields() {
    setReviewed(true);
    requestAnimationFrame(() =>
      form.current
        ?.querySelector<HTMLElement>(
          '[aria-invalid="true"]:not(:disabled), [data-invalid="true"]:not(:disabled)',
        )
        ?.focus(),
    );
  }
  const manualBase = useRef(config.base ?? "");
  function focusRow(index: number, selector: string) {
    requestAnimationFrame(() =>
      lines.current?.children[index]
        ?.querySelector<HTMLElement>(selector)
        ?.focus(),
    );
  }
  const categories = plan.categories;
  const allowed = new Set(eligible);
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const chosen = new Set(config.allocations.map((row) => row.category_id));
  const available = eligible.some((id) => !chosen.has(id));
  const label = (row: BudgetCategory) =>
    row.parent_id
      ? (names.get(row.parent_id) ?? "Macro") + " → " + row.name
      : row.name;
  const prev = previewBudget(config, categories, eligible);
  const baseline = saved && saved.status !== "NONE" ? saved.assigned : null;
  const original = cents(baseline);
  const variation =
    original !== null && prev.assigned !== null
      ? prev.assigned - original
      : null;
  const free = config.method === "FREE";
  const invalid = prev.errors.length > 0;
  return (
    <form
      ref={form}
      onSubmit={(e) => {
        e.preventDefault();
        if (invalid && picker === null) reviewFields();
      }}
      className="bp-config"
    >
      <fieldset disabled={busy || conflict} className="bp-edit">
        <legend className="bp-heading">
          {template
            ? "Plantilla para meses futuros"
            : "Configuración del periodo"}
        </legend>
        <div className="bp-config-grid">
          <div className="panel bp-plan">
            <h3>Ingreso y ahorro</h3>
            <label>
              Base presupuestal
              <select
                value={config.method}
                onChange={(e) => {
                  if (config.base != null) manualBase.current = config.base;
                  update({
                    ...config,
                    method: e.target.value as BudgetConfig["method"],
                    base: e.target.value === "FREE" ? null : manualBase.current,
                  });
                }}
              >
                <option value="MANUAL">Ingreso esperado manual</option>
                <option value="FREE">Presupuesto libre</option>
              </select>
            </label>
            {!free && (
              <label>
                Ingreso esperado (COP)
                <AmountInput
                  label="Ingreso esperado (COP)"
                  error={prev.issues.find((i) => i.field === "base")?.message}
                  value={config.base ?? ""}
                  change={(base) => update({ ...config, base })}
                />
              </label>
            )}
            <span>Meta de ahorro</span>
            <LimitEditor
              savings
              label="ahorro"
              rule={config.saving}
              change={(saving) => update({ ...config, saving })}
              free={free}
              error={prev.issues.find((i) => i.field === "saving")?.message}
              amount={prev.saving}
            />
            <p className="muted">
              Los porcentajes se calculan sobre el ingreso esperado. La meta de
              ahorro es parte del plan.
            </p>
          </div>
          <div className="panel bp-preview" aria-live="polite">
            <h3>Vista previa</h3>
            <dl className="bp-values">
              {baseline !== null && (
                <Amount
                  label={
                    template ? "Plantilla guardada" : "Presupuesto guardado"
                  }
                  value={baseline}
                />
              )}
              <Amount label="Ingreso esperado" value={prev.base} />
              <Amount
                label={
                  baseline === null
                    ? "Total asignado"
                    : "Total tras los cambios"
                }
                value={invalid ? null : prev.assigned}
              />
              {baseline !== null && (
                <div className="bp-amount bp-snapshot">
                  <dt>Variación</dt>
                  <dd>
                    {variation === null
                      ? "—"
                      : (variation > BigInt(0) ? "+" : "") + cop(variation)}
                  </dd>
                </div>
              )}
              <Amount label="Ahorro planificado" value={prev.saving} />
              <Amount
                label={
                  prev.over ? "Exceso de asignación" : "Ingreso sin asignar"
                }
                value={invalid ? null : prev.remaining}
              />
            </dl>
            {free && <p>Sin ingreso base. Utiliza montos fijos.</p>}
            {prev.over && (
              <p className="bp-negative">
                Los límites y el ahorro superan el ingreso esperado. Reduce la
                asignación antes de activar.
              </p>
            )}
            {invalid && (
              <p className="muted">
                Total pendiente. Completa o corrige los campos indicados para
                calcular todas las asignaciones.
              </p>
            )}
          </div>
        </div>
        <section className="panel bp-limits">
          <div className="bp-limit-title">
            <h3>Límites por categoría</h3>
            <button
              className="secondary-control"
              type="button"
              disabled={!available || chosen.has("")}
              onClick={() => {
                setReviewed(false);
                setVisited((old) => {
                  const next = new Set(old);
                  next.delete("");
                  return next;
                });
                focusRow(config.allocations.length, ".bp-select-category");
                update({
                  ...config,
                  allocations: [
                    ...config.allocations,
                    { category_id: "", kind: "FIXED", value: "" },
                  ],
                });
              }}
            >
              + Añadir límite
            </button>
          </div>
          <p className="muted">
            Escribe 0 para no gastar en una categoría. Quitar elimina el límite
            al guardar.
          </p>
          {!config.allocations.length ? (
            <p className="muted">Aún no has asignado límites.</p>
          ) : (
            <div className="bp-columns" aria-hidden="true">
              <span>Categoría</span>
              <span>Tipo de límite</span>
              <span>Valor</span>
              <span>Importe efectivo</span>
            </div>
          )}
          <div ref={lines} className="bp-lines">
            {config.allocations.map((item, index) => {
              const category = categories.find(
                (c) => c.id === item.category_id,
              );
              const name = category
                ? label(category)
                : item.category_id
                  ? "Categoría no elegible"
                  : "Fila " + (index + 1);
              const issues = prev.issues.filter((i) => i.row === index);
              const show =
                reviewed || visited.has(item.category_id) || !!item.value;
              const categoryError = issues.find(
                (i) => i.field === "category" && (show || i.code !== "missing"),
              );
              const helpId = prefix + "-category-" + index;
              const parentId = category?.parent_id;
              const parentWarning =
                parentId &&
                prev.limits.has(item.category_id) &&
                prev.issues.some(
                  (i) => i.code === "hierarchy" && i.categoryId === parentId,
                );
              const replace = (rule: Rule | null) => {
                const allocations = config.allocations.slice();
                if (rule)
                  allocations[index] = {
                    ...rule,
                    category_id: item.category_id,
                  };
                else allocations.splice(index, 1);
                update({ ...config, allocations });
              };
              return (
                <div
                  key={item.category_id || "pending"}
                  onBlur={(event) => {
                    if (event.target instanceof HTMLInputElement && !item.value)
                      setVisited((old) => new Set(old).add(item.category_id));
                  }}
                  className="bp-line"
                  role="group"
                  aria-label={name}
                >
                  <div className="bp-category-control">
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      aria-label={"Categoría de " + name}
                      data-invalid={!!categoryError}
                      aria-describedby={categoryError ? helpId : undefined}
                      className="bp-select-category"
                      onClick={() => setPicker(index)}
                    >
                      <span>{category ? name : "Elegir categoría"}</span>
                      <svg
                        className="bp-chevron"
                        aria-hidden="true"
                        width="18"
                        height="18"
                        viewBox="0 0 20 20"
                        fill="none"
                      >
                        <path
                          d="M5 7.5 10 12.5 15 7.5"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </button>
                    {categoryError && (
                      <small
                        id={helpId}
                        className="bp-category-error bp-negative"
                      >
                        {categoryError.message}
                      </small>
                    )}
                  </div>
                  <LimitEditor
                    label={name}
                    rule={item}
                    error={
                      show
                        ? issues.find(
                            (i) =>
                              i.field === "value" && i.severity === "error",
                          )?.message
                        : undefined
                    }
                    hint={
                      issues.find((i) => i.severity === "warning")?.message ??
                      (parentWarning
                        ? "La suma supera el límite de " +
                          names.get(parentId) +
                          "."
                        : undefined)
                    }
                    change={replace}
                    free={free}
                    amount={prev.limits.get(item.category_id) ?? null}
                  />
                  <button
                    className="secondary-control bp-remove"
                    type="button"
                    aria-label={"Quitar límite de " + name}
                    onClick={() => replace(null)}
                  >
                    Quitar
                  </button>
                </div>
              );
            })}
          </div>
          {picker !== null && config.allocations[picker] && (
            <CategoryPicker
              categories={categories}
              eligible={allowed}
              taken={chosen}
              current={config.allocations[picker].category_id}
              close={() => setPicker(null)}
              choose={(id) => {
                if (
                  !allowed.has(id) ||
                  (chosen.has(id) &&
                    config.allocations[picker].category_id !== id)
                )
                  return;
                const allocations = config.allocations.slice();
                allocations[picker] = {
                  ...allocations[picker],
                  category_id: id,
                };
                update({ ...config, allocations });
                setPicker(null);
                focusRow(picker, "input");
              }}
            />
          )}
        </section>
        <div className="bp-save">
          <p>
            {template
              ? "Solo afecta futuras copias de la plantilla. Los meses existentes conservan sus límites."
              : "Solo cambia este mes. La plantilla permanece independiente."}
          </p>
          {invalid && (
            <button
              type="button"
              className="secondary-control"
              onClick={reviewFields}
            >
              Revisar campos pendientes
            </button>
          )}
          {dirty && (
            <button type="button" className="secondary-control" onClick={reset}>
              Descartar cambios
            </button>
          )}
          {!template && plan.status !== "ACTIVE" && (
            <button
              type="button"
              className="secondary-control"
              disabled={invalid}
              onClick={() => save("DRAFT")}
            >
              Guardar borrador
            </button>
          )}
          {plan.status === "ACTIVE" && prev.over && !template && (
            <button
              type="button"
              className="secondary-control"
              disabled={invalid}
              onClick={() => {
                if (
                  window.confirm(
                    "El presupuesto activo pasará a borrador. ¿Continuar?",
                  )
                )
                  save("DRAFT");
              }}
            >
              Pasar a borrador
            </button>
          )}
          <button
            className="primary"
            type="button"
            disabled={invalid || (!template && prev.over)}
            onClick={() => save(template ? "TEMPLATE" : "ACTIVE")}
          >
            {busy
              ? "Guardando…"
              : template
                ? "Actualizar plantilla para futuros meses"
                : plan.status === "ACTIVE"
                  ? "Aplicar cambios al periodo"
                  : "Activar presupuesto"}
          </button>
        </div>
      </fieldset>
    </form>
  );
}

export function BudgetModule({ household, name, api, guard }: Props) {
  const [period, setPeriod] = useState("current");
  const [view, setView] = useState<BudgetView | null>(null);
  const [tab, setTab] = useState<Tab>("Resumen");
  const [template, setTemplate] = useState(false);
  const [config, setConfig] = useState<BudgetConfig>(() => budgetDraft(null));
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Failure | null>(null);
  const [notice, setNotice] = useState("");
  const [reload, setReload] = useState(0);
  const inFlight = useRef(false);
  const alertRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) alertRef.current?.focus();
  }, [error]);
  const month = view?.plan.month?.slice(0, 7) ?? period;
  const url = "/api/budgets?period=";
  const headers = { "X-HouseMate-Expected-Household": household };

  useEffect(() => {
    const controller = new AbortController();
    api<BudgetView>(url + period, {
      signal: controller.signal,
      cache: "no-store",
      headers: { "X-HouseMate-Expected-Household": household },
    })
      .then((result) => {
        if (controller.signal.aborted) return;
        if (
          result.plan.household_id !== household ||
          !result.plan.month ||
          (period !== "current" && result.plan.month.slice(0, 7) !== period)
        )
          throw new Error(
            "Se recibió un periodo diferente. Actualiza la vista.",
          );
        setView(result);
        setConfig(budgetDraft(result.plan));
        setError(null);
      })
      .catch((cause) => {
        if (!controller.signal.aborted) setError(cause);
      });
    return () => controller.abort();
  }, [period, household, api, reload]);

  const allow = useCallback(() => {
    return (
      !inFlight.current &&
      (!dirty ||
        window.confirm("Tienes cambios sin guardar. ¿Quieres descartarlos?"))
    );
  }, [dirty]);
  useImperativeHandle(guard, () => allow, [allow]);
  useEffect(() => {
    function beforeUnload(e: BeforeUnloadEvent) {
      if (!dirty && !inFlight.current) return;
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
    };
  }, [dirty]);

  function load(next: string, message = "") {
    if (!allow()) return;
    setNotice(message);
    setPeriod(next);
    setError(null);
    setDirty(false);
    setTemplate(false);
    setView(null);
    setTab("Resumen");
    setReload((v) => v + 1);
  }
  function edit(next: BudgetConfig) {
    setConfig(next);
    setDirty(true);
    setNotice("");
  }
  function target(isTemplate: boolean) {
    if (!view || !allow()) return;
    setTemplate(isTemplate);
    setConfig(budgetDraft(isTemplate ? view.template : view.plan));
    setDirty(false);
    setNotice("");
    setTab("Configuración");
  }

  async function submit(body: BudgetChange, goal: string) {
    if (!view || !view.canEdit || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    setNotice("");
    try {
      const receipt = await api<BudgetReceipt>(url + goal, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      });
      const saved =
        goal === "template"
          ? "Plantilla actualizada. Los meses existentes conservan su configuración."
          : receipt.status === "ACTIVE"
            ? "Presupuesto activo."
            : "Borrador guardado.";
      setNotice(saved);
      setDirty(false);
      setView(null);
      setTemplate(false);
      setTab(goal === "template" ? "Configuración" : "Resumen");
      setPeriod(month);
      setReload((v) => v + 1);
    } catch (cause) {
      const failure = cause as Failure;
      if (
        failure.status === 401 ||
        failure.status === 403 ||
        failure.code === "HOUSEHOLD_CHANGED"
      ) {
        setView(null);
        setDirty(false);
        setConfig(budgetDraft(null));
      }
      setError(failure);
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  }

  function save(status: BudgetConfig["status"]) {
    if (!view) return;
    const version = template
      ? (view.template?.version ?? "0")
      : view.plan.version;
    const clean = (value: string) => value.replace(",", ".");
    const normalized = {
      ...config,
      status,
      base: config.base == null ? null : clean(config.base),
      saving: config.saving
        ? { ...config.saving, value: clean(config.saving.value) }
        : null,
      allocations: config.allocations.map((a) => ({
        ...a,
        value: clean(a.value),
      })),
    };
    void submit({ version, config: normalized }, template ? "template" : month);
  }

  const canEdit = view?.canEdit;
  const plan = view?.plan;
  const historical = view && month < view.currentMonth;
  const conflict = error?.status === 409;
  const history = view &&
    plan &&
    canEdit &&
    !template &&
    !busy &&
    !conflict && (
      <BudgetHistory
        key={month}
        config={config}
        categories={plan.categories}
        eligible={view.eligible}
        apply={(next) => {
          edit(next);
          setTab("Configuración");
        }}
        read={(window, excluded) =>
          api(url + month + "&action=history", {
            method: "POST",
            headers,
            body: JSON.stringify({ window, excluded }),
          })
        }
      />
    );
  return (
    <section className="budget-page" aria-labelledby="budget-title">
      <div className="expenses-page-header">
        <div>
          <p className="section-kicker">
            {plan?.scope === "PERSONAL"
              ? "MIS FINANZAS · CONSOLIDADO PERSONAL"
              : name}
          </p>
          <h2 id="budget-title">Presupuestos</h2>
        </div>
        {view && (
          <div className="bp-period">
            <button
              type="button"
              className="secondary-control"
              aria-label="Mes anterior"
              onClick={() => load(shift(month, -1))}
              disabled={busy || month === "0001-01"}
            >
              <svg
                aria-hidden="true"
                width="18"
                height="18"
                viewBox="0 0 20 20"
              >
                <path
                  d="M12 4 6 10l6 6"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
            <label>
              <input
                type="month"
                aria-label="Periodo presupuestal"
                min="0001-01"
                max="9999-12"
                value={month}
                disabled={busy}
                onChange={(e) => {
                  if (/^\d{4}-\d\d$/.test(e.target.value)) load(e.target.value);
                }}
              />
            </label>
            <button
              type="button"
              className="secondary-control"
              aria-label="Mes siguiente"
              onClick={() => load(shift(month, 1))}
              disabled={busy || month === "9999-12"}
            >
              <svg
                aria-hidden="true"
                width="18"
                height="18"
                viewBox="0 0 20 20"
              >
                <path
                  d="M8 4l6 6-6 6"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
            <button
              type="button"
              className="secondary-control"
              hidden={month === view.currentMonth}
              onClick={() => load("current")}
              disabled={busy}
            >
              Este mes
            </button>
          </div>
        )}
      </div>
      {notice && (
        <p role="status" className="bp-notice">
          {notice}
        </p>
      )}
      {error && (
        <div className="alert" role="alert" tabIndex={-1} ref={alertRef}>
          {error.message}{" "}
          {error.code === "HOUSEHOLD_CHANGED" || error.status === 401 ? (
            <button
              className="secondary-control"
              type="button"
              onClick={() => window.location.reload()}
            >
              Actualizar sesión
            </button>
          ) : (
            <button
              type="button"
              className="secondary-control"
              onClick={() => load(month)}
            >
              {conflict ? "Recargar configuración" : "Volver a consultar"}
            </button>
          )}
        </div>
      )}
      {!view && !error && <p role="status">Consultando el presupuesto…</p>}
      {view && plan && (
        <>
          <div className="bp-nav">
            <div
              className="agent-catalog-filters"
              role="group"
              aria-label="Vistas del presupuesto"
            >
              {tabs.map((t) => (
                <button
                  key={t}
                  className={
                    "secondary-control" + (t === tab ? " is-active" : "")
                  }
                  aria-pressed={t === tab}
                  type="button"
                  disabled={busy}
                  onClick={() => setTab(t)}
                >
                  {t}
                </button>
              ))}
            </div>
            <span className="bp-status" data-status={plan.status}>
              {labels[plan.status]}
              {!canEdit && " · Solo lectura"}
              {dirty && " · Cambios sin guardar"}
            </span>
          </div>
          {plan.status === "DRAFT" && (
            <p className="bp-warning">
              Estás viendo un borrador. Los límites se muestran como simulación
              hasta su activación.
            </p>
          )}
          {tab === "Resumen" && (
            <>
              {plan.status === "NONE" && (
                <section className="panel bp-empty">
                  <h3>Todavía no tienes un presupuesto para este mes.</h3>
                  {canEdit && (
                    <div className="bp-tools">
                      <button
                        type="button"
                        className="primary"
                        disabled={busy}
                        onClick={() =>
                          template ? target(false) : setTab("Configuración")
                        }
                      >
                        Crear presupuesto
                      </button>
                      {history}
                      {view.template && (
                        <button
                          type="button"
                          className="secondary-control"
                          disabled={busy}
                          onClick={() => {
                            if (allow())
                              void submit(
                                { materialize: true, version: "0" },
                                month,
                              );
                          }}
                        >
                          Crear borrador desde plantilla
                        </button>
                      )}
                    </div>
                  )}
                </section>
              )}
              <Summary plan={plan} />
            </>
          )}
          {tab === "Categorías" && <Categories plan={plan} />}
          {tab === "Configuración" &&
            (canEdit ? (
              <>
                <div className="bp-tools">
                  <button
                    className="secondary-control"
                    aria-pressed={!template}
                    type="button"
                    disabled={busy}
                    onClick={() => target(false)}
                  >
                    Este periodo
                  </button>
                  <button
                    className="secondary-control"
                    aria-pressed={template}
                    type="button"
                    disabled={busy}
                    onClick={() => target(true)}
                  >
                    Plantilla
                  </button>
                  {template && plan.status !== "NONE" && (
                    <button
                      type="button"
                      className="secondary-control"
                      disabled={busy}
                      onClick={() => {
                        if (allow()) edit(budgetDraft(plan));
                      }}
                    >
                      Copiar configuración guardada del mes
                    </button>
                  )}
                  {!template && plan.status === "NONE" && view.template && (
                    <button
                      type="button"
                      className="secondary-control"
                      disabled={busy}
                      onClick={() => {
                        if (allow())
                          void submit(
                            { version: "0", materialize: true },
                            month,
                          );
                      }}
                    >
                      Crear borrador desde plantilla
                    </button>
                  )}
                </div>
                {history}
                <Editor
                  key={String(template)}
                  config={config}
                  update={edit}
                  plan={plan}
                  eligible={view.eligible}
                  template={template}
                  save={save}
                  busy={busy}
                  conflict={conflict}
                  dirty={dirty}
                  reset={() => target(template)}
                  saved={template ? view.template : plan}
                />
              </>
            ) : (
              <section className="panel">
                <h3>{historical ? "Periodo cerrado" : "Solo lectura"}</h3>
                <p>
                  {historical
                    ? "La configuración histórica se conserva. Los movimientos retroactivos actualizan el consumo."
                    : "Solo el propietario puede realizar cambios en este hogar."}
                </p>
                <dl className="bp-values">
                  <Amount
                    label="Ingreso esperado"
                    value={plan.expected_income}
                  />
                  <Amount
                    label="Ahorro planificado"
                    value={plan.planned_saving}
                  />
                  <Amount label="Total asignado" value={plan.assigned} />
                </dl>
                {plan.categories
                  .filter((c) => c.kind)
                  .map((c) => (
                    <p key={c.id}>
                      {c.name} · {c.kind === "PERCENT" ? c.value + " % · " : ""}
                      {cop(c.limit)}
                    </p>
                  ))}
              </section>
            ))}
        </>
      )}
    </section>
  );
}
