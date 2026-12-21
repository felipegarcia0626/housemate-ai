import type { ReactNode } from "react";

export function MovementModuleHeader({ title, kicker, description, personal, children }: {
  title: string;
  kicker: string;
  description?: string;
  personal?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={personal ? "expenses-page-header personal-finance-actions" : "expenses-page-header"}>
      <div>
        <p className="section-kicker">{kicker}</p>
        <h2>{title}</h2>
        {description && <p className="muted">{description}</p>}
      </div>
      {personal ? <div className="personal-finance-action-buttons">{children}</div> : children}
    </div>
  );
}

export function MovementFilterBar({ open, count, period, onToggle, onClear }: {
  open: boolean;
  count: number;
  period?: string;
  onToggle: () => void;
  onClear: () => void;
}) {
  return <div className="expenses-toolbar-main movement-filter-bar">
    <button type="button" className={open ? "secondary-control is-active" : "secondary-control"} aria-expanded={open} onClick={onToggle}>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M4 6h16M7 12h10M10 18h4" /></svg>
      Filtros{count ? ` · ${count}` : ""} <span aria-hidden="true">{open ? "▴" : "▾"}</span>
    </button>
    {period && <span className="muted">{period}</span>}
    {count > 0 && <button type="button" className="secondary-control" onClick={onClear}>Limpiar filtros</button>}
  </div>;
}

export function MovementListSummary({ label, amount }: { label: ReactNode; amount: string }) {
  return <div className="panel expense-list-summary" aria-live="polite">
    <span>{label}</span><strong>{amount}</strong>
  </div>;
}
