"use client";

import { MovementFilterBar, MovementListSummary } from "./movement-list-controls";
import { DetailEye, MovementDetailDialog } from "./movement-detail-dialog";
import Link from "next/link";
import { type FormEvent, useEffect, useRef, useState } from "react";
import type { z } from "zod";
import type { summary, options, PersonalFinanceDetail } from "@/modules/personal-finances/personal-finances.contract";
import styles from "./personal-finances-view.module.css";

type Summary = Omit<z.infer<typeof summary>, "next_cursor"> & {
  next_cursor: string | null;
  options: z.infer<typeof options>;
};
type Item = Summary["items"][number];
type Filters = { from: string; to: string; household: string; category: string; search: string; order: string };
type Result<T> = { key: string; data?: T; status?: number };

const integer = new Intl.NumberFormat("es-CO");
const date = new Intl.DateTimeFormat("es-CO", { timeZone: "UTC" });

function money(value: string) {
  const [whole, cents = ""] = value.replace(/^-/, "").split(".");
  return `${value.startsWith("-") ? "−" : ""}$ ${integer.format(BigInt(whole))}${/[1-9]/.test(cents) ? "," + cents.padEnd(2, "0") : ""}`;
}

function initialFilters(): Filters {
  const now = new Date();
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  return { from: `${month}-01`, to: `${month}-${last}`, household: "", category: "", search: "", order: "desc" };
}

function categoryName(item: Pick<Item, "parent_name" | "category_name">) {
  return [item.parent_name, item.category_name].filter(Boolean).join(" → ") || "Sin categoría";
}

function useRead<T>(url: string | null, attempt: string | number) {
  const key = url ? `${url}#${attempt}` : "";
  const [result, setResult] = useState<Result<T>>();
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(url, { cache: "no-store", signal: controller.signal });
        const data: T | undefined = response.ok ? await response.json() : undefined;
        if (!controller.signal.aborted) setResult({ key, data, status: response.status });
      } catch {
        if (!controller.signal.aborted) setResult({ key, status: 500 });
      }
    })();
    return () => controller.abort();
  }, [url, key]);
  return { current: result?.key === key ? result : undefined, last: result };
}

function ReadError({ status, retry }: { status?: number; retry: () => void }) {
  if (status === 401 || status === 403) {
    return <p role="alert">Tu sesión no permite consultar Mis finanzas. <Link href="/">Volver a HouseMate</Link></p>;
  }
  return <div role="alert"><p>No pudimos cargar la consulta.</p><button type="button" onClick={retry}>Reintentar</button></div>;
}

export function PersonalFinancesView({ section, initialScope, onSelectOrigin, refreshVersion = 0 }: { section: "expenses" | "incomes"; initialScope?: Pick<Filters, "from" | "to" | "household">; onSelectOrigin: (id: string) => Promise<boolean>; refreshVersion?: number }) {

  const [filters, setFilters] = useState(() => ({ ...initialFilters(), ...initialScope }));
  const [draft, setDraft] = useState(filters);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const kind = section === "incomes" ? "income" : "expense";
  const [cursors, setCursors] = useState<Array<string | null>>([null]);
  const [attempt, setAttempt] = useState(0);
  const [detailAttempt, setDetailAttempt] = useState(0);
  const [selected, setSelected] = useState<Pick<Item, "kind" | "id"> | null>(null);
  const [originBusy, setOriginBusy] = useState(false);
  const [confirmHistoryDelete, setConfirmHistoryDelete] = useState(false);
  const [originError, setOriginError] = useState("");
  const opener = useRef<string | null>(null);

  const params = new URLSearchParams(Object.entries({ ...filters, kind }).filter(([, value]) => value));
  const cursor = cursors.at(-1);
  if (cursor) params.set("cursor", cursor);
  const { current: summaryResult, last: previousSummary } = useRead<Summary>(`/api/personal-finances?${params}`, `${attempt}:${refreshVersion}`);
  const { current: detailResult } = useRead<PersonalFinanceDetail>(
    selected ? `/api/personal-finances/movements/${selected.kind}/${selected.id}` : null, detailAttempt,
  );
  const data = summaryResult?.data;
  const movement = detailResult?.data;
  const unavailable = detailResult?.status === 404 || detailResult?.status === 403 || detailResult?.status === 401;
  const filterOptions = summaryResult ? data?.options : previousSummary?.data?.options;
  useEffect(() => {

    if (!selected && opener.current) document.getElementById(opener.current)?.focus();
  }, [selected]);

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFilters(draft);
    setCursors([null]);
  }

  function clearFilters() {
    const defaults = initialFilters();
    setFilters(defaults);
    setDraft(defaults);
    setCursors([null]);
  }

  const defaults = initialFilters();
  const activeCount = [filters.from !== defaults.from || filters.to !== defaults.to, !!filters.household, !!filters.category, !!filters.search.trim()].filter(Boolean).length;
  const selectedCategory = filterOptions?.categories.find((entry) => entry.id === draft.category);
  const macro = selectedCategory?.level === "MICRO" ? selectedCategory.parent_id ?? "" : draft.category;
  const count = data?.by_week?.filter((point) => point.kind === kind).reduce((total, point) => total + point.count, 0);

  function closeDetail() {
    setConfirmHistoryDelete(false);
    if (unavailable) {
      opener.current = null;
      setAttempt((value) => value + 1);
    }
    setSelected(null);
  }

  async function eraseHistory(item: PersonalFinanceDetail) {
    setOriginBusy(true);
    setOriginError("");
    try {
      const response = await fetch(`/api/personal-finances/movements/${item.kind}/${item.id}`, { method: "DELETE" });
      if (!response.ok) {
        if ([401, 403, 404].includes(response.status)) {
          setDetailAttempt((value) => value + 1);
          setAttempt((value) => value + 1);
          setConfirmHistoryDelete(false);
        }
        throw new Error();
      }
      setCursors([null]);
      setAttempt((value) => value + 1);
      closeDetail();
    } catch {
      setOriginError("No se pudo eliminar la atribución histórica.");
    } finally {
      setOriginBusy(false);
    }
  }
  async function goToOrigin(householdId: string) {
    setOriginBusy(true);
    setOriginError("");
    try {
      if (!await onSelectOrigin(householdId)) {
        setDetailAttempt((value) => value + 1);
        setOriginError("No se pudo abrir el hogar de origen.");
      }
    } catch {
      setOriginError("No se pudo abrir el hogar de origen.");
    } finally {
      setOriginBusy(false);
    }
  }

  return (
    <div className={styles.page}>
      <p className="muted">Incluye tus hogares activos y las atribuciones históricas conservadas.</p>
      {selected && (
        <MovementDetailDialog title={selected.kind === "expense" ? "Detalle de gasto" : "Detalle de ingreso"} onClose={closeDetail}>
          {!detailResult && <p role="status">Cargando movimiento…</p>}
          {detailResult?.status === 404 && <p role="alert">El movimiento ya no está disponible para tu cuenta.</p>}
          {detailResult && !movement && detailResult.status !== 404 && (
            <ReadError status={detailResult.status} retry={() => setDetailAttempt((value) => value + 1)} />
          )}
          {movement && (
            <>
              <dl className={styles.details}>
                <dt>Descripción</dt><dd>{movement.description || "Sin descripción"}</dd>
                <dt>Fecha</dt><dd>{date.format(new Date(movement.movement_date))}</dd>
                <dt>Hogar</dt><dd>{movement.household_name}{movement.historical ? " · Histórico" : ""}</dd>
                <dt>Macrocategoría</dt><dd>{movement.parent_name ?? movement.category_name ?? "Sin categoría"}</dd>
                <dt>Microcategoría</dt><dd>{movement.category_level === "MICRO" ? movement.category_name : "—"}</dd>
                <dt>{movement.kind === "expense" ? "Tu cuota" : "Tu ingreso"}</dt><dd><strong>{money(movement.amount)}</strong></dd>
                {movement.kind === "expense" ? <>
                  {movement.original_amount != null && <><dt>Importe original</dt><dd>{money(movement.original_amount)}</dd></>}
                  {movement.participation != null && <><dt>Participación</dt><dd>{movement.participation.replace(".", ",")} %</dd></>}
                  {movement.payer != null && <><dt>Pagador</dt><dd>{movement.payer}</dd></>}
                </> : movement.attributed_to != null && <><dt>Titularidad</dt><dd>{movement.attributed_to}</dd></>}
              </dl>
              {movement.historical ? (
                confirmHistoryDelete ? <div className={styles.controls}>
                  <p>Esta acción elimina tu atribución histórica y conserva el movimiento original.</p>
                  <button type="button" disabled={originBusy} onClick={() => setConfirmHistoryDelete(false)}>Cancelar</button>
                  <button type="button" disabled={originBusy} onClick={() => void eraseHistory(movement)}>Confirmar eliminación</button>
                </div> : <button type="button" className="refresh" onClick={() => setConfirmHistoryDelete(true)}>Eliminar atribución histórica</button>
              ) : <button type="button" className="refresh" disabled={originBusy} onClick={() => void goToOrigin(movement.household_id)}>Ir al hogar de origen</button>}
              {originError && <p role="alert">{originError}</p>}
            </>
          )}
        </MovementDetailDialog>
      )}
        <>
          <div className="panel expense-list-toolbar">
            <MovementFilterBar open={filtersOpen} count={activeCount} period={`${filters.from} – ${filters.to}`} onToggle={() => setFiltersOpen((value) => !value)} onClear={clearFilters} />
            <form className="expense-filter-panel" hidden={!filtersOpen} onSubmit={apply}>
              <div className="expense-list-filter-grid">
                <label>Desde<input required type="date" value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} /></label>
                <label>Hasta<input required type="date" min={draft.from} value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} /></label>
                <label>Hogar de origen<select aria-label="Hogar de origen" value={draft.household} onChange={(e) => setDraft({ ...draft, household: e.target.value })}>
                  <option value="">Todos los hogares</option>
                  {filterOptions?.households.map((value) => <option key={value.id} value={value.id}>{value.name}</option>)}
                </select></label>
                <label>Macrocategoría<select aria-label="Macrocategoría" value={macro} onChange={(e) => setDraft({ ...draft, category: e.target.value })}>
                  <option value="">Todas las categorías</option>
                  {filterOptions?.uncategorized && <option value="uncategorized">Sin categoría</option>}
                  {filterOptions?.categories.filter((entry) => entry.level === "MACRO").map((entry) =>
                    <option key={entry.id} value={entry.id}>{entry.name}{!entry.is_active ? " (histórica)" : ""}</option>)}
                </select></label>
                <label>Microcategoría<select aria-label="Microcategoría" value={selectedCategory?.level === "MICRO" ? draft.category : ""} onChange={(e) => setDraft({ ...draft, category: e.target.value || macro })}>
                  <option value="">Todas las microcategorías</option>
                  {filterOptions?.categories.filter((entry) => entry.level === "MICRO" && (!macro || entry.parent_id === macro)).map((entry) =>
                    <option key={entry.id} value={entry.id}>{entry.name}{!entry.is_active ? " (histórica)" : ""}</option>)}
                </select></label>
                <label>Buscar por descripción<input type="search" maxLength={120} value={draft.search} onChange={(e) => setDraft({ ...draft, search: e.target.value })} /></label>
                <label>Orden<select value={draft.order} onChange={(e) => setDraft({ ...draft, order: e.target.value })}><option value="desc">Más recientes</option><option value="asc">Más antiguos</option></select></label>
              </div>
              <div className="expense-filter-panel-actions">
                <button type="button" onClick={clearFilters}>Limpiar</button>
                <button className="primary" type="submit">Aplicar filtros</button>
              </div>
            </form>
          </div>
          {data && <MovementListSummary
            label={count === undefined ? (kind === "expense" ? "Gastos atribuibles" : "Ingresos propios") : `${count} ${kind === "expense" ? (count === 1 ? "gasto" : "gastos") : (count === 1 ? "ingreso" : "ingresos")}`}
            amount={money(kind === "expense" ? data.expense : data.income)}
          />}
          {!summaryResult && <p role="status">Cargando Mis finanzas…</p>}
          {summaryResult && !data && <ReadError status={summaryResult.status} retry={() => setAttempt((value) => value + 1)} />}
          <section className="panel" aria-labelledby="personal-history">
            <h2 id="personal-history">Historial personal</h2>
            {data && (data.items.length ? <ul className={styles.history}>
              <li className={styles.historyHeader} aria-hidden="true"><span>Fecha</span><span>Macrocategoría</span><span>Microcategoría</span><span>Hogar de origen</span><span>Importe</span><span>Acciones</span></li>
              {data.items.map((item) => <li key={item.id} className={styles.row}>
                <time className={styles.rowDate} dateTime={item.movement_date}>{date.format(new Date(item.movement_date))}</time>
                <strong className={styles.macro}>{item.parent_name ?? item.category_name ?? "Sin categoría"}</strong>
                <span className={styles.micro}>{item.category_level === "MICRO" ? item.category_name : "—"}</span>
                <span className={styles.origin}>{item.household_name}{item.historical ? " · Histórico" : ""}</span>
                <strong className={styles.amount}>{money(item.amount)}</strong>
                <button className="expense-icon-button" type="button" id={"movement-" + item.id}
                  aria-label={`Ver detalle: ${item.description || item.category_name || item.movement_date}`} title="Ver detalle" onClick={() => {
                    opener.current = "movement-" + item.id;
                    setOriginError("");
                    setDetailAttempt((value) => value + 1);
                    setSelected({ kind: item.kind, id: item.id });
                  }}><DetailEye /></button>
              </li>)}
            </ul> : <p>{filters.household || filters.category || filters.search ? "No hay resultados para estos filtros." : "No tienes movimientos de este tipo en el período."}</p>)}
            {data && (cursors.length > 1 || data.next_cursor) && <nav className={styles.controls} aria-label="Páginas del historial">
              <button type="button" className="refresh" disabled={cursors.length === 1} onClick={() => setCursors(cursors.slice(0, -1))}>Anterior</button>
              <span>Página {cursors.length}</span>
              <button type="button" className="refresh" disabled={!data.next_cursor} onClick={() => setCursors([...cursors, data.next_cursor])}>Siguiente</button>
            </nav>}
          </section>
        </>
    </div>
  );
}
