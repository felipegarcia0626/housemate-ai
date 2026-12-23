import {
  normalizeCategoryName,
  type HierarchicalCategory,
} from "./category.types";

export type CategoryChoice = {
  id: string;
  name: string;
  level: "MACRO" | "MICRO";
  path: string;
};

export function categoryChoices(
  categories: HierarchicalCategory[],
): CategoryChoice[] {
  const macros = new Map(
    categories.map((c) => [
      c.macroId,
      {
        id: c.macroId,
        name: c.macroName,
        level: "MACRO" as const,
        path: c.macroName,
      },
    ]),
  );
  return [
    ...macros.values(),
    ...categories.map((c) => ({
      id: c.id,
      name: c.name,
      level: "MICRO" as const,
      path: c.path,
    })),
  ];
}

export function categoryQuery(value: string) {
  const normalized = normalizeCategoryName(value).replace(/\s*[→>]\s*/g, " → ");
  const prefix = normalized.match(
    /^(macro(?:categoria)?|micro(?:categoria)?|subcategoria)\s+(?:de\s+)?/,
  );
  const level = prefix
    ? prefix[1].startsWith("macro")
      ? "MACRO"
      : "MICRO"
    : undefined;
  return {
    name: prefix ? normalized.slice(prefix[0].length) : normalized,
    level,
  };
}

export function findCategoryChoices(
  categories: HierarchicalCategory[],
  value: string,
  level?: "MACRO" | "MICRO",
): CategoryChoice[] {
  const query = categoryQuery(value);
  const effectiveLevel = query.level ?? level;
  return categoryChoices(categories).filter(
    (c) =>
      (!effectiveLevel || c.level === effectiveLevel) &&
      (normalizeCategoryName(c.name) === query.name ||
        normalizeCategoryName(c.path) === query.name),
  );
}

export function categoryChoicePrompt(choices: CategoryChoice[]): string {
  return [
    "Encontré varias coincidencias. ¿Cuál quieres utilizar?",
    ...choices.map(
      (c, i) =>
        `${i + 1}. ${c.path} — ${c.level === "MACRO" ? "Macrocategoría" : "Microcategoría"}`,
    ),
  ].join("\n");
}

export function selectCategoryChoice(
  choices: CategoryChoice[],
  value: string,
  categories: HierarchicalCategory[],
): CategoryChoice | undefined {
  const selected = /^\d+$/.test(value.trim())
    ? choices[Number(value.trim()) - 1]
    : undefined;
  const matches = selected
    ? [selected]
    : findCategoryChoices(categories, value).filter((c) =>
        choices.some((option) => option.id === c.id),
      );
  return matches.length === 1
    ? categoryChoices(categories).find(
        (c) => c.id === matches[0].id && c.level === matches[0].level,
      )
    : undefined;
}
