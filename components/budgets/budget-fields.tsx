"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { BudgetCategory } from "@/modules/budgets/budget.contract";
import { normalizeCategoryName } from "@/modules/categories/category.types";

// Keep cents as text. Dots in the control are grouping separators only.
function grouped(value: string) {
  return value.replace(/\B(?=(?:\d{3})+(?:,|$))/g, ".");
}

export function AmountInput({
  label,
  value,
  change,
  error,
  hint,
  percent = false,
}: {
  label: string;
  value: string;
  change: (raw: string) => void;
  percent?: boolean;
  error?: string;
  hint?: string;
}) {
  const help = useId();
  const input = useRef<HTMLInputElement>(null);
  const position = useRef<number | null>(null);
  const [invalid, setInvalid] = useState(false);
  const raw = value.replace(".", ",");
  const display = percent ? raw : grouped(raw);
  useLayoutEffect(() => {
    const el = input.current;
    if (el && position.current !== null && document.activeElement === el) {
      el.setSelectionRange(position.current, position.current);
    }
    position.current = null;
  });
  return (
    <div className="bp-field">
      <div className="bp-currency">
        <span aria-hidden="true">{percent ? "%" : "$"}</span>
        <input
          ref={input}
          aria-label={label}
          inputMode="decimal"
          type="text"
          autoComplete="off"
          placeholder="0,00"
          value={display}
          aria-invalid={invalid || !!error}
          aria-describedby={invalid || error || hint ? help : undefined}
          onKeyDown={(e) => {
            const field = e.currentTarget;
            const start = field.selectionStart;
            if (
              start == null ||
              start !== field.selectionEnd ||
              percent ||
              e.altKey ||
              e.metaKey ||
              e.ctrlKey
            )
              return;
            // Skip a formatting dot when deleting either adjacent digit.
            if (e.key === "Delete" && display[start] === ".")
              field.setSelectionRange(start + 1, start + 1);
            if (e.key === "Backspace" && display[start - 1] === ".")
              field.setSelectionRange(start - 1, start - 1);
          }}
          onChange={(event) => {
            const el = event.currentTarget;
            const given = el.value;
            let end = el.selectionStart ?? given.length;
            const typed = event.nativeEvent as InputEvent;
            const editing =
              (typed.inputType === "insertText" && typed.data?.length === 1) ||
              typed.inputType?.startsWith("delete");
            // A new decimal separator is distinct from the grouping marks already present.
            let text = given;
            if (editing && typed.data === ".")
              text = given.slice(0, end - 1) + "," + given.slice(end);
            if (!editing) {
              text = text
                .trim()
                .replace(/^\$\s*/, "")
                .replace(/\s*%$/, "");
              if (!percent && /^\d{1,3}(?:\.\d{3})+(?:,\d{0,2})?$/.test(text))
                text = text.replaceAll(".", "");
              text = text.replace(".", ",");
              end = text.length;
            }
            const strip = (s: string) =>
              !percent && editing ? s.replaceAll(".", "") : s;
            const next = strip(text);
            if (!/^(?:\d{1,12}(?:,\d{0,2})?)?$/.test(next)) {
              setInvalid(true);
              return;
            }
            setInvalid(false);
            const offset = strip(text.slice(0, end)).length;
            const shown = percent ? next : grouped(next);
            let cursor = 0;
            for (
              let count = 0;
              count < offset && cursor < shown.length;
              cursor++
            ) {
              if (shown[cursor] !== ".") count++;
            }
            position.current = cursor;
            if (next === raw)
              el.setSelectionRange(
                Math.min(cursor, display.length),
                Math.min(cursor, display.length),
              );
            change(next);
          }}
        />
      </div>
      {(invalid || error || hint) && (
        <small
          id={help}
          className={invalid || error ? "bp-negative" : "bp-warning"}
          aria-live="polite"
        >
          {invalid
            ? "Entrada rechazada. Usa hasta dos decimales."
            : error || hint}
        </small>
      )}
    </div>
  );
}

const compare = new Intl.Collator("es-CO", {
  sensitivity: "base",
  numeric: true,
});
export function CategoryPicker({
  categories,
  eligible,
  taken,
  current,
  choose,
  close,
}: {
  categories: BudgetCategory[];
  eligible: Set<string>;
  taken: Set<string>;
  current: string;
  choose: (id: string) => void;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [filter, setFilter] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    search.current?.focus();
    return () => el.close();
  }, []);
  const terms = normalizeCategoryName(query)
    .split(/[\s→>/›-]+/)
    .filter(Boolean);
  const sorted = categories
    .filter((c) => eligible.has(c.id))
    .sort(
      (a, b) => compare.compare(a.name, b.name) || a.id.localeCompare(b.id),
    );
  const children = new Map<string, BudgetCategory[]>();
  for (const row of sorted) {
    if (!row.parent_id) continue;
    const siblings = children.get(row.parent_id) ?? [];
    siblings.push(row);
    children.set(row.parent_id, siblings);
  }
  const groups = sorted
    .filter((c) => !c.parent_id && (!filter || c.id === filter))
    .map((parent) => {
      const visible = [parent, ...(children.get(parent.id) ?? [])].filter(
        (c) => {
          const path = normalizeCategoryName(
            c === parent ? parent.name : parent.name + " " + c.name,
          );
          return terms.every((term) => path.includes(term));
        },
      );
      return { parent, visible };
    })
    .filter((g) => g.visible.length);
  return (
    <dialog
      className="bp-picker"
      ref={dialog}
      aria-label="Categorías de gasto"
      onCancel={close}
    >
      <div className="bp-pick-head">
        <h3>Categorías de gasto</h3>
        <button className="secondary-control" type="button" onClick={close}>
          Cerrar
        </button>
      </div>
      <div className="bp-pick-filters">
        <input
          ref={search}
          aria-label="Buscar categoría o ruta"
          type="search"
          placeholder="Buscar categoría o ruta…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select
          aria-label="Filtrar por macro"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="">Todas las macros</option>
          {sorted
            .filter((c) => !c.parent_id)
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
        </select>
      </div>
      <div className="bp-pick-list">
        {!groups.length && (
          <p role="status">Sin resultados. Prueba otro nombre o filtro.</p>
        )}
        {groups.map(({ parent, visible }) => (
          <section key={parent.id} aria-label={parent.name}>
            {visible[0] !== parent && <strong>{parent.name}</strong>}
            {visible.map((c) => {
              const assigned = taken.has(c.id) && current !== c.id;
              return (
                <button
                  type="button"
                  className={c.parent_id ? "bp-micro-pick" : "bp-macro-pick"}
                  key={c.id}
                  disabled={assigned}
                  aria-pressed={current === c.id}
                  onClick={() => choose(c.id)}
                >
                  <span>{c.name}</span>
                  <small>
                    {assigned
                      ? "Ya asignada"
                      : current === c.id
                        ? "Seleccionada"
                        : c.parent_id
                          ? "Micro"
                          : "Macro"}
                  </small>
                </button>
              );
            })}
          </section>
        ))}
      </div>
    </dialog>
  );
}
