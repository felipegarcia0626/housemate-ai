import { categoryQuery } from "@/modules/categories/category-resolution";
import type {
  Category,
  CategoryMovementType,
  HierarchicalCategory,
} from "@/modules/categories/category.types";
import type { AgentCategoryCatalogGroup, AgentReadResult } from "./agent.types";

export function parseCatalogRequest(message: string) {
  const normalized = categoryQuery(message)
    .name.replace(/[¿?!.]+/g, "")
    .trim();
  const pageMatch = normalized.match(/\s+pagina\s+(\d+)$/);
  const command = pageMatch
    ? normalized.slice(0, pageMatch.index).trim()
    : normalized;
  const match = command.match(
    /^(?:ver|mostrar|listar|lista|muestrame|consultar)\s+(?:las?\s+)?(macrocategorias|microcategorias|subcategorias|categorias|catalogo completo)(?:\s+de\s+(.+))?$/,
  );
  const question = command.match(
    /^que (?:microcategorias|subcategorias) tiene (.+)$/,
  );
  const search = command.match(/^buscar categoria\s+(.+)$/);
  if (!match && !question && !search) return null;
  const target = match?.[2] ?? question?.[1] ?? search?.[1];
  const movementType: CategoryMovementType | undefined =
    target === "gastos"
      ? "EXPENSE"
      : target === "ingresos"
        ? "INCOME"
        : undefined;
  return {
    command,
    page: pageMatch ? Number(pageMatch[1]) : 1,
    movementType,
    mode: search
      ? "search"
      : question
        ? "micro"
        : match?.[1] === "catalogo completo"
          ? "full"
          : match?.[1] === "macrocategorias" ||
              (match?.[1] === "categorias" && movementType)
            ? "macro"
            : match?.[1] === "microcategorias" || match?.[1] === "subcategorias"
              ? "micro"
              : "menu",
    target: movementType ? undefined : target,
  };
}

export async function catalogResult(
  request: NonNullable<ReturnType<typeof parseCatalogRequest>>,
  load: (
    type: CategoryMovementType,
  ) => Promise<{ macros: Category[]; micros: HierarchicalCategory[] }>,
  structured = false,
): Promise<AgentReadResult> {
  const result = (message: string): AgentReadResult => ({
    type: "READ_RESULT",
    operation: "GET_CATEGORIES",
    data: [],
    message,
  });
  if (request.mode === "menu")
    return result(
      "📂 Consulta el catálogo:\n• Ver macrocategorías de gastos\n• Ver macrocategorías de ingresos\n• Ver microcategorías de Alimentación\n• Ver catálogo completo",
    );
  const types: CategoryMovementType[] = request.movementType
    ? [request.movementType]
    : ["EXPENSE", "INCOME"];
  const lines: string[] = [];
  const categoryCatalog: AgentCategoryCatalogGroup[] = [];
  for (const type of types) {
    const { macros: activeMacros, micros: categories } = await load(type);
    const activeIds = new Set(activeMacros.map((macro) => macro.id));
    if (structured && request.mode === "full" && request.page === 1) {
      categoryCatalog.push(
        ...activeMacros.map((macro) => ({
          id: macro.id,
          name: macro.name,
          movementType: type,
          micros: categories
            .filter((category) => category.macroId === macro.id)
            .map(({ id, name }) => ({ id, name })),
        })),
      );
    }
    const choices = [
      ...activeMacros.map((macro) => ({
        ...macro,
        path: macro.name,
        level: "MACRO" as const,
      })),
      ...categories.filter((c) => activeIds.has(c.macroId)),
    ];
    const title = type === "EXPENSE" ? "Gastos" : "Ingresos";
    const target = request.target
      ? categoryQuery(request.target).name
      : undefined;
    if (request.mode === "search") {
      const matches = choices.filter(
        (c) =>
          categoryQuery(c.name).name.includes(target ?? "") ||
          categoryQuery(c.path).name.includes(target ?? ""),
      );
      if (matches.length)
        lines.push(
          title,
          ...matches.map(
            (c) =>
              `• ${c.path} — ${c.level === "MACRO" ? "Macrocategoría" : "Microcategoría"}`,
          ),
          "",
        );
      continue;
    }
    const macros = choices.filter(
      (c) =>
        c.level === "MACRO" &&
        (!target || categoryQuery(c.name).name === target),
    );
    if (!macros.length) continue;
    lines.push(title);
    for (const macro of macros) {
      lines.push(`📂 ${macro.name}`);
      if (request.mode !== "macro")
        lines.push(
          ...(categories.some((c) => c.macroId === macro.id)
            ? categories
                .filter((c) => c.macroId === macro.id)
                .map((c) => `• ${c.name}`)
            : ["• Sin microcategorías disponibles"]),
        );
    }
    lines.push("");
  }
  if (!lines.length)
    return structured && request.mode === "full" && request.page === 1
      ? {
          ...result("No encontré categorías con esos criterios."),
          categoryCatalog,
        }
      : result("No encontré categorías con esos criterios.");
  const pages: string[] = [];
  let current = "";
  for (const line of lines) {
    if (current.length + line.length > 3400) {
      pages.push(current.trim());
      current = "";
    }
    current += line + "\n";
  }
  if (current.trim()) pages.push(current.trim());
  const page = request.page;
  if (!Number.isSafeInteger(page) || page < 1 || page > pages.length)
    return result("Esa página del catálogo no existe.");
  const navigation =
    pages.length > 1
      ? `\n\nPágina ${page} de ${pages.length}.${page < pages.length ? ` Escribe "${request.command} página ${page + 1}" para continuar.` : ""}`
      : "";
  const response = result(pages[page - 1] + navigation);
  return structured && request.mode === "full" && page === 1
    ? { ...response, categoryCatalog }
    : response;
}
