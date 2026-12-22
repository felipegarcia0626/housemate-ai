/** Calendar dates are derived from the server clock in HouseMate's financial time zone. */
export function financialToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function normalized(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function financialQueryFocus(
  message: string,
): "expense" | "income" | undefined {
  const text = normalized(message);
  if (/\b(balance|saldo|resultado|neto|resum\w*)\b/.test(text))
    return undefined;
  const expense = /\b(gast\w*|egresos?|compras?|desembolsos?)\b/.test(text);
  const income = /\b(ingres\w*|recib\w*|entradas?)\b/.test(text);
  return expense === income ? undefined : expense ? "expense" : "income";
}

export function relativeFinancialPeriod(
  message: string,
  now = new Date(),
): { from: string; to: string } | null {
  const text = normalized(message);
  // An explicit year or calendar date takes precedence over relative wording.
  if (
    /\b(?:19|20)\d{2}\b|\b\d{1,2}[/-]\d{1,2}\b|\b(?:del|desde|entre|hasta|dia)\s+\d{1,2}\b|\b\d{1,2}\s+de\s+(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b/.test(
      text,
    )
  )
    return null;
  const matches = [
    ...text.matchAll(
      /\b(hoy|ayer|esta semana|semana pasada|este mes|mes pasado|este ano|ano pasado|ultimos (?:7|30) dias)\b/g,
    ),
  ];
  const terms = new Set(matches.map((match) => match[0]));
  if (terms.size !== 1) return null;
  const term = [...terms][0];
  const today = new Date(financialToday(now) + "T00:00:00Z");
  const year = today.getUTCFullYear();
  const month = today.getUTCMonth();
  const day = today.getUTCDate();
  const iso = (value: Date) => value.toISOString().slice(0, 10);
  const date = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d));
  const shift = (days: number) => date(year, month, day + days);
  let from = today;
  let to = today;
  switch (term) {
    case "ayer":
      from = to = shift(-1);
      break;
    case "esta semana":
    case "semana pasada": {
      const monday =
        -((today.getUTCDay() + 6) % 7) - (term === "semana pasada" ? 7 : 0);
      from = shift(monday);
      to = shift(monday + 6);
      break;
    }
    case "este mes":
      from = date(year, month, 1);
      to = date(year, month + 1, 0);
      break;
    case "mes pasado":
      from = date(year, month - 1, 1);
      to = date(year, month, 0);
      break;
    case "este ano":
      from = date(year, 0, 1);
      to = date(year, 11, 31);
      break;
    case "ano pasado":
      from = date(year - 1, 0, 1);
      to = date(year - 1, 11, 31);
      break;
    case "ultimos 7 dias":
      from = shift(-6);
      break;
    case "ultimos 30 dias":
      from = shift(-29);
      break;
  }
  return { from: iso(from), to: iso(to) };
}
