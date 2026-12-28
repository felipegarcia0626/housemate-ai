import { useRef, useState } from "react";
import type {
  BudgetConfig,
  BudgetCategory,
} from "@/modules/budgets/budget.contract";
import { cop, previewBudget } from "@/modules/budgets/budget-preview";

type History = {
  start: string;
  end: string;
  count: number;
  mean: string | null;
  median: string | null;
  p25: string | null;
  months: { month: string; income: string; expense: string }[];
  incomes: { id: string; date: string; name: string | null; amount: string }[];
  limits: {
    id: string;
    name: string;
    parent_id: string | null;
    average: string;
    freq: number;
    weight: number | null;
    share: number | null;
    variation: number | null;
  }[];
};
type Method = "mean" | "median" | "p25" | "keep" | "free";
function normalize(name: string) {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}
function ratio(value: string, base: string | null) {
  if (!base || !Number(base)) return "—";
  return new Intl.NumberFormat("es-CO", {
    style: "percent",
    maximumFractionDigits: 2,
  }).format(Number(value) / Number(base));
}
export function BudgetHistory({
  read,
  config,
  categories,
  eligible,
  apply,
}: {
  read: (window: number, excluded: string[]) => Promise<History>;
  config: BudgetConfig;
  categories: BudgetCategory[];
  eligible: string[];
  apply: (next: BudgetConfig) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef(0);
  const [size, setSize] = useState(6);
  const [data, setData] = useState<History>();
  const [excluded, setExcluded] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [method, setMethod] = useState<Method>("keep");
  const [mode, setMode] = useState("");
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  async function refresh(window: number, ids: string[]) {
    const seq = ++request.current;
    setSize(window);
    setData(undefined);
    setError("");
    setSelected([]);
    setExcluded(ids);
    setMethod("keep");
    setMode("");
    setSearch("");
    try {
      const result = await read(window, ids);
      if (seq === request.current) setData(result);
    } catch {
      if (seq === request.current)
        setError(
          "No se pudo consultar el historial. Revisa tu acceso y vuelve a intentarlo.",
        );
    }
  }
  const base =
    method === "keep"
      ? config.base
      : method === "free"
        ? null
        : (data?.[method] ?? null);
  const existing = new Set(config.allocations.map((a) => a.category_id));
  const picks = (data?.limits ?? []).filter(
    (l) =>
      eligible.includes(l.id) &&
      selected.includes(l.id) &&
      (mode === "replace" || !existing.has(l.id)),
  );
  const next: BudgetConfig = {
    ...config,
    base,
    method:
      method === "keep" ? config.method : base === null ? "FREE" : "MANUAL",
    allocations: [
      ...config.allocations.filter(
        (a) => !picks.some((l) => l.id === a.category_id),
      ),
      ...picks.map((l) => ({
        category_id: l.id,
        kind: "FIXED" as const,
        value: l.average,
      })),
    ],
  };
  const review = previewBudget(next, categories, eligible);
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const percent = (n: number | null) =>
    n == null ? "Sin referencia" : n + "%";
  return (
    <>
      <button
        type="button"
        className="secondary-control"
        onClick={() => {
          dialog.current?.showModal();
          void refresh(6, []);
        }}
      >
        Sugerir presupuesto
      </button>
      <dialog
        className="bp-history"
        onClose={() => {
          request.current++;
          setData(undefined);
        }}
        ref={dialog}
        aria-label="Sugerir presupuesto"
      >
        <div className="bp-tools">
          <h3>Referencias históricas</h3>
          <button
            type="button"
            className="secondary-control"
            onClick={() => dialog.current?.close()}
          >
            Descartar
          </button>
        </div>
        <label>
          Meses anteriores completos{" "}
          <select
            value={size}
            onChange={(e) => {
              if (
                !excluded.length ||
                window.confirm(
                  "Cambiar la ventana reinicia las exclusiones temporales. ¿Continuar?",
                )
              )
                void refresh(Number(e.target.value), []);
            }}
          >
            {[3, 6, 12].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="secondary-control"
          onClick={() => {
            if (
              !(selected.length || method !== "keep") ||
              window.confirm(
                "Recalcular reinicia la selección de sugerencias. ¿Continuar?",
              )
            )
              void refresh(size, excluded);
          }}
        >
          Recalcular
        </button>
        {error ? (
          <p role="alert">{error}</p>
        ) : !data ? (
          <p role="status">Consultando historial…</p>
        ) : (
          <>
            <p>
              {data.start} a {data.end} · {data.count} de {size} meses
              analizados. Desde el primer registro se incluyen meses vacíos como
              cero. La calidad depende de que los registros estén completos.
            </p>
            <details>
              <summary>Ingresos y gastos mensuales</summary>
              {data.months.map((m) => (
                <div key={m.month}>
                  <strong>{m.month.slice(0, 7)}</strong> · Ingresos{" "}
                  {cop(m.income)} · Gastos {cop(m.expense)}
                </div>
              ))}
            </details>
            {data.count < 3 ? (
              <p>
                Historial insuficiente. Necesitas tres meses. Puedes configurar
                el mes manualmente o sin ingreso base.
              </p>
            ) : (
              <>
                <details open={excluded.length > 0}>
                  <summary>
                    Excluir ingresos extraordinarios · {excluded.length}{" "}
                    excluidos
                  </summary>
                  {data.incomes.length === 0 && "Sin ingresos registrados."}
                  {data.incomes.map((i) => (
                    <label key={i.id}>
                      <input
                        type="checkbox"
                        checked={excluded.includes(i.id)}
                        onChange={(e) =>
                          void refresh(
                            size,
                            e.target.checked
                              ? [...excluded, i.id]
                              : excluded.filter((id) => id !== i.id),
                          )
                        }
                      />
                      {i.date} · {i.name} · {cop(i.amount)}{" "}
                      {excluded.includes(i.id) && "· Excluido"}
                    </label>
                  ))}
                </details>
                <h4>Ingreso base</h4>
                <p>
                  Los ingresos mensuales{" "}
                  {data.months.some(
                    (m) => Number(m.income) !== Number(data.months[0].income),
                  )
                    ? "varían"
                    : "son constantes"}
                  . Elige una referencia para copiar su valor fijo al periodo.
                  El promedio incluye todos los meses, la mediana toma el centro
                  y el conservador usa el percentil 25. Si cambias la base, el
                  editor recalcula los porcentajes existentes.
                </p>
                <select
                  aria-label="Referencia de ingreso"
                  value={method}
                  onChange={(e) => setMethod(e.target.value as Method)}
                >
                  <option value="keep">Mantener base del editor</option>
                  <option value="free">Presupuesto libre</option>
                  <option value="mean">Promedio · {cop(data.mean)}</option>
                  <option value="median">Mediana · {cop(data.median)}</option>
                  <option value="p25" disabled={!data.p25}>
                    Conservador · {data.p25 ? cop(data.p25) : "mínimo 6 meses"}
                  </option>
                </select>
                <h4>Límites sugeridos</h4>
                {!data.limits.length && (
                  <p>Sin gastos con categorías elegibles para sugerir.</p>
                )}
                <p>
                  El límite inicial equivale al promedio mensual. Se muestran
                  hasta cinco micros por importe con peso ≥10 %, consumo en dos
                  meses o cambio absoluto ≥30 %. La variación compara con la
                  ventana anterior completa.
                </p>
                <input
                  type="search"
                  placeholder="Buscar categoría"
                  aria-label="Buscar sugerencias"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                {["Macro", "Micro"].map((level) => (
                  <details open key={level}>
                    <summary>{level}categorías</summary>
                    {data.limits
                      .filter(
                        (l) =>
                          Boolean(l.parent_id) === (level === "Micro") &&
                          eligible.includes(l.id),
                      )
                      .map((l) => {
                        const label = l.parent_id
                          ? names.get(l.parent_id) + " → " + l.name
                          : l.name;
                        if (!normalize(label).includes(normalize(search)))
                          return null;
                        return (
                          <label key={l.id}>
                            <input
                              type="checkbox"
                              checked={selected.includes(l.id)}
                              onChange={(e) =>
                                setSelected(
                                  e.target.checked
                                    ? [...selected, l.id]
                                    : selected.filter((id) => id !== l.id),
                                )
                              }
                            />
                            <strong>
                              {label} · {cop(l.average)}
                            </strong>{" "}
                            {existing.has(l.id) && "· Límite existente"}
                            <small>
                              {ratio(l.average, base)} de la base · {l.freq}/
                              {data.count} meses · {percent(l.share)} del gasto{" "}
                              {l.parent_id &&
                                " · " + percent(l.weight) + " de su macro"}{" "}
                              · Variación: {percent(l.variation)}
                            </small>
                          </label>
                        );
                      })}
                  </details>
                ))}
                {existing.size > 0 && (
                  <select
                    aria-label="Tratamiento de límites existentes"
                    value={mode}
                    onChange={(e) => setMode(e.target.value)}
                  >
                    <option value="">Elige cómo incorporar los límites</option>
                    <option value="fill">Completar solo sin presupuesto</option>
                    <option value="replace">
                      Reemplazar los seleccionados
                    </option>
                  </select>
                )}
                <section className="panel" aria-live="polite">
                  <strong>
                    Vista previa · {picks.length} límites a incorporar
                  </strong>
                  <p>
                    Base {cop(base)} ·{" "}
                    {picks.filter((p) => existing.has(p.id)).length}{" "}
                    sustituciones
                  </p>
                  {picks.map((p) => (
                    <div key={p.id}>
                      {p.parent_id ? names.get(p.parent_id) + " → " : ""}
                      {p.name} · {cop(p.average)}
                    </div>
                  ))}
                  <p>
                    Asignado {cop(review.assigned)} · Ahorro{" "}
                    {cop(review.saving)} · Sin asignar {cop(review.remaining)}
                  </p>
                  {review.over && (
                    <p>Exceso de asignación. Ajusta antes de activar.</p>
                  )}
                  {[...review.errors, ...review.warnings].map((msg) => (
                    <p key={msg}>{msg}</p>
                  ))}
                  <button
                    className="primary"
                    type="button"
                    disabled={
                      Boolean(existing.size && !mode) ||
                      (!picks.length && method === "keep") ||
                      review.errors.length > 0
                    }
                    onClick={() => {
                      apply(next);
                      dialog.current?.close();
                    }}
                  >
                    Incorporar al editor
                  </button>
                  <p>
                    Revisa importes y porcentajes en Configuración. Guardar
                    requiere otra acción.
                  </p>
                </section>
              </>
            )}
          </>
        )}
      </dialog>
    </>
  );
}
