"use client";

import { useEffect, useRef, useState } from "react";
import type { AgentCategoryCatalogGroup } from "@/modules/agent/agent.types";
import { normalizeCategoryName } from "@/modules/categories/category.types";

type Filter = "ALL" | "EXPENSE" | "INCOME";

const filters = [
  { value: "ALL", label: "Todas" },
  { value: "EXPENSE", label: "Gastos" },
  { value: "INCOME", label: "Ingresos" },
] as const;

function matches(name: string, query: string) {
  return normalizeCategoryName(name).includes(query);
}

function CategoryName({ name, query }: { name: string; query: string }) {
  return query && matches(name, query) ? <mark>{name}</mark> : <>{name}</>;
}

export function AgentCategoryCatalog({
  groups,
}: {
  groups: AgentCategoryCatalogGroup[];
}) {
  const [filter, setFilter] = useState<Filter>("ALL");
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [columns, setColumns] = useState(1);
  const container = useRef<HTMLDivElement>(null);
  const query = normalizeCategoryName(search);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      setColumns(width >= 790 ? 3 : width >= 520 ? 2 : 1);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const visible = groups.filter(
    (group) =>
      (filter === "ALL" || group.movementType === filter) &&
      (!query ||
        matches(group.name, query) ||
        group.micros.some((micro) => matches(micro.name, query))),
  );

  function visibleMicros(group: AgentCategoryCatalogGroup) {
    return !query || matches(group.name, query)
      ? group.micros
      : group.micros.filter((micro) => matches(micro.name, query));
  }

  function updateSearch(value: string) {
    setSearch(value);
    const normalized = normalizeCategoryName(value);
    if (!normalized) return;
    setExpanded(
      (previous) =>
        new Set([
          ...previous,
          ...groups
            .filter((group) =>
              group.micros.some((micro) => matches(micro.name, normalized)),
            )
            .map((group) => group.id),
        ]),
    );
  }

  function toggle(id: string) {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="agent-catalog" ref={container}>
      <h3>Catálogo de categorías</h3>
      <div className="agent-catalog-tools">
        <div
          className="agent-catalog-filters"
          role="group"
          aria-label="Tipo de categoría"
        >
          {filters.map((item) => (
            <button
              key={item.value}
              type="button"
              className={
                filter === item.value
                  ? "secondary-control is-active"
                  : "secondary-control"
              }
              aria-pressed={filter === item.value}
              onClick={() => setFilter(item.value)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="agent-catalog-search">
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
          >
            <circle cx="10.8" cy="10.8" r="6.5" />
            <path d="m16 16 4 4" />
          </svg>
          <input
            type="search"
            aria-label="Buscar categorías y microcategorías"
            placeholder="Buscar categorías…"
            value={search}
            onChange={(event) => updateSearch(event.target.value)}
          />
          {search && (
            <button
              type="button"
              aria-label="Limpiar búsqueda"
              onClick={() => updateSearch("")}
            >
              ×
            </button>
          )}
        </div>
      </div>
      <div className="agent-catalog-summary">
        <span role="status">
          {visible.length} macrocategorías ·{" "}
          {visible.reduce((sum, group) => sum + visibleMicros(group).length, 0)}{" "}
          microcategorías
        </span>
        <div className="agent-catalog-actions">
          <button
            type="button"
            className="secondary-control"
            disabled={!visible.length}
            onClick={() =>
              setExpanded(
                (previous) =>
                  new Set([...previous, ...visible.map((group) => group.id)]),
              )
            }
          >
            Expandir todo
          </button>
          <button
            type="button"
            className="secondary-control"
            disabled={!expanded.size}
            onClick={() => setExpanded(new Set())}
          >
            Contraer todo
          </button>
        </div>
      </div>
      {!visible.length && (
        <p className="agent-catalog-empty">
          No hay categorías que coincidan con la búsqueda.
        </p>
      )}
      {(["EXPENSE", "INCOME"] as const).map((type) => {
        const items = visible.filter((group) => group.movementType === type);
        if (!items.length) return null;
        const columnCount = Math.min(columns, items.length);
        const perColumn = Math.floor(items.length / columnCount);
        const remainder = items.length % columnCount;
        return (
          <section
            key={type}
            className="agent-catalog-section"
            aria-label={type === "EXPENSE" ? "Gastos" : "Ingresos"}
          >
            <h4>
              <span className="agent-catalog-dot" aria-hidden="true" />
              {type === "EXPENSE" ? "Gastos" : "Ingresos"}{" "}
              <span className="muted">{items.length}</span>
            </h4>
            <div
              className="agent-catalog-columns"
              style={{
                gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))`,
              }}
            >
              {Array.from({ length: columnCount }, (_, index) => (
                <div className="agent-catalog-column" key={index}>
                  {items
                    .slice(
                      index * perColumn + Math.min(index, remainder),
                      (index + 1) * perColumn + Math.min(index + 1, remainder),
                    )
                    .map((group) => {
                      const open = expanded.has(group.id);
                      const micros = visibleMicros(group);
                      return (
                        <div className="agent-catalog-accordion" key={group.id}>
                          <button
                            type="button"
                            className="agent-catalog-toggle"
                            aria-expanded={open}
                            onClick={() => toggle(group.id)}
                          >
                            <span className="agent-catalog-name">
                              <CategoryName name={group.name} query={query} />
                            </span>
                            <span
                              className="agent-catalog-count"
                              aria-label={`${group.micros.length} microcategorías`}
                            >
                              {group.micros.length}
                            </span>
                            <svg
                              aria-hidden="true"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                            >
                              <path d="m6 9 6 6 6-6" />
                            </svg>
                          </button>
                          {open &&
                            (micros.length ? (
                              <ul className="agent-catalog-micros">
                                {micros.map((micro) => (
                                  <li key={micro.id}>
                                    <CategoryName
                                      name={micro.name}
                                      query={query}
                                    />
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <p className="agent-catalog-no-micros">
                                Sin microcategorías disponibles
                              </p>
                            ))}
                        </div>
                      );
                    })}
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
