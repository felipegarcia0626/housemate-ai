import { query } from "@/modules/personal-finances/personal-finances.contract";
import { PersonalFinanceError } from "@/modules/personal-finances/personal-finances.contract";
import { getPersonalFinances } from "@/modules/personal-finances/personal-finances.service";
import { personalFinanceResponse } from "./response";

export function GET(request: Request) {
  return personalFinanceResponse(async () => {
    const params = [...new URL(request.url).searchParams];
    if (new Set(params.map(([key]) => key)).size !== params.length) throw new PersonalFinanceError(400);
    const result = query.safeParse(Object.fromEntries(params));
    if (!result.success) throw new PersonalFinanceError(400);
    return getPersonalFinances(result.data);
  });
}
