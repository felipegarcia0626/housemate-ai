import type { BudgetCard, BudgetRow } from "@/modules/agent/agent.types";
import { cop } from "@/modules/budgets/budget-preview";
import "./agent-budget.css";

const states = {
  UNBUDGETED: "Sin límite propio",
  AVAILABLE: "Disponible",
  NEAR_LIMIT: "Próximo al límite",
  REACHED: "Límite alcanzado",
  EXCEEDED: "Excedido",
};
function Balance({
  value,
  projected,
}: {
  value: string | null;
  projected: boolean;
}) {
  if (value == null) return null;
  const negative = value.startsWith("-");
  return (
    <div className="ab-focus">
      <span>
        {negative ? "Exceso" : "Disponible"}
        {projected ? " proyectado" : ""}
      </span>
      <strong>{cop(negative ? value.slice(1) : value)}</strong>
    </div>
  );
}
function Limit({ row }: { row: BudgetRow }) {
  const simulated = row.projected != null;
  const percent = row.percent;
  return (
    <section className="ab-limit" data-state={row.state}>
      <div className="ab-head">
        <strong>{row.label}</strong>
        <span>
          {row.projectionLabel ??
            (row.limit === null
              ? "Sin límite propio"
              : row.state
                ? (simulated ? "Actual · " : "") + states[row.state]
                : "Estado no disponible")}
        </span>
      </div>
      {row.limit !== null && (
        <Balance
          value={simulated ? (row.projectedAvailable ?? null) : row.available}
          projected={simulated}
        />
      )}
      <div className="ab-head">
        <span>
          {simulated ? "Actual" : "Gastado"} · {cop(row.spent)}
        </span>
        <span>
          {row.limit === null
            ? "Sin presupuesto"
            : "Límite · " + cop(row.limit)}
        </span>
      </div>
      {simulated && (
        <div>
          Proyectado · <strong>{cop(row.projected!)}</strong>
        </div>
      )}
      {row.limit !== null &&
        (percent != null ? (
          <div className="ab-bar">
            <progress
              aria-label={"Consumo actual de " + row.label}
              max={100}
              aria-valuetext={percent.replace(".", ",") + "%"}
              value={Math.min(100, Number(percent))}
            />
            <strong>
              {simulated ? "Actual · " : ""}
              {percent.replace(".", ",")}%
            </strong>
          </div>
        ) : (
          <small>
            Consumo porcentual{" "}
            {row.limit && /^0(?:\.0+)?$/.test(row.limit)
              ? "no aplicable con límite cero"
              : "no disponible"}
          </small>
        ))}
    </section>
  );
}
export function AgentBudgetMessage({
  message,
  card,
}: {
  message: string;
  card?: BudgetCard;
}) {
  if (!card)
    return (
      <div className="agent-budget" style={{ whiteSpace: "pre-line" }}>
        {message.replace(/^\*\*([^*\n]+)\*\*$/gm, "$1")}
      </div>
    );
  const date = new Date(card.month + "-01T00:00:00Z");
  return (
    <div className="agent-budget ab-card">
      <header>
        <strong>{card.title}</strong>
        <div>
          {card.scope} ·{" "}
          {date.toLocaleDateString("es-CO", {
            month: "long",
            year: "numeric",
            timeZone: "UTC",
          })}{" "}
          ·{" "}
          {
            {
              ACTIVE: "Activo",
              DRAFT: "Borrador",
              NONE: "Sin presupuesto",
              TEMPLATE: "Plantilla",
            }[card.status]
          }
        </div>
      </header>
      {card.amount != null && (
        <div className="ab-focus">
          {card.kind === "impact" ? "Importe evaluado" : "Importe simulado"}{" "}
          <strong>{cop(card.amount)}</strong>
        </div>
      )}
      {card.note && <p>{card.note}</p>}
      {card.rows.map((r, i) => (
        <Limit key={i} row={r} />
      ))}
      {card.indicators && (
        <dl className="ab-details">
          {card.indicators.map((i) => (
            <div key={i.label}>
              <dt>{i.label}</dt>
              <dd>{cop(i.amount)}</dd>
            </div>
          ))}
        </dl>
      )}
      {card.kind === "simulation" && (
        <strong>Simulación · No se registró ningún movimiento.</strong>
      )}
      {card.kind === "impact" && (
        <small>Estimación informativa al preparar esta versión.</small>
      )}
    </div>
  );
}
export function AgentDetails({
  title,
  amount,
  details,
  children,
}: {
  title: string;
  amount?: string;
  details: [string, string][];
  children?: React.ReactNode;
}) {
  return (
    <section className="ab-card">
      <div className="ab-head">
        <strong>{title}</strong>
        {amount && <strong>{amount}</strong>}
      </div>
      <dl className="ab-details">
        {details.map(([label, value], i) => (
          <div key={i}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {children}
    </section>
  );
}
