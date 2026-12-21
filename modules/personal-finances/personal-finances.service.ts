import { cursor, detail, options, PersonalFinanceError, summary } from "./personal-finances.contract";
import type { PersonalFinanceQuery } from "./personal-finances.contract";
import { personalFinanceRepository } from "./personal-finances.repository";

export async function getPersonalFinances(query: PersonalFinanceQuery) {
  const repository = await personalFinanceRepository();
  const args = {
    p_from: query.from, p_to: query.to,
    p_household_id: query.household?.toLowerCase() ?? null,
    p_category_id: query.category === "uncategorized" ? null : query.category?.toLowerCase() ?? null,
    p_uncategorized: query.category === "uncategorized",
    p_search: query.search || null,
    p_kind: query.kind, p_order: query.order, p_limit: query.limit ?? 25,
  };

  let parsedCursor = null;
  if (query.cursor) {
    try {
      const raw = Buffer.from(query.cursor, "base64url");
      if (raw.toString("base64url") !== query.cursor) throw new Error();
      parsedCursor = cursor.parse(JSON.parse(raw.toString("utf8")));
      const expected = [
        repository.authId, args.p_from, args.p_to, args.p_household_id, args.p_category_id,
        args.p_uncategorized, args.p_search, args.p_kind, args.p_order,
      ];
      if (parsedCursor.scope.some((part, index) => part !== expected[index]) ||
          parsedCursor.date < args.p_from || parsedCursor.date > args.p_to) throw new Error();
    } catch {
      throw new PersonalFinanceError(400);
    }
  }

  const result = summary.parse(await repository.read("fn_personal_finance_summary", {
    ...args, p_cursor: parsedCursor,
  }));
  const filterOptions = options.parse(await repository.read("fn_personal_finance_filter_options"));
  return {
    ...result,
    next_cursor: result.next_cursor
      ? Buffer.from(JSON.stringify(result.next_cursor)).toString("base64url")
      : null,
    options: filterOptions,
  };
}

export async function getPersonalFinanceDetail(kind: "expense" | "income", id: string) {
  const repository = await personalFinanceRepository();
  const result = await repository.read("fn_personal_finance_detail", { p_kind: kind, p_id: id });
  if (result === null) throw new PersonalFinanceError(404);
  return detail.parse(result);
}


export async function deletePersonalFinanceHistory(kind: "expense" | "income", id: string) {
  const repository = await personalFinanceRepository();
  const result = await repository.read("fn_delete_personal_finance_history", { p_kind: kind, p_id: id });
  if (result === false) throw new PersonalFinanceError(404);
  if (result !== true) throw new PersonalFinanceError(500);
  return { deleted: true };
}
