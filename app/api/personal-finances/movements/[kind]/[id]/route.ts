import { movement } from "@/modules/personal-finances/personal-finances.contract";
import { PersonalFinanceError } from "@/modules/personal-finances/personal-finances.contract";
import { deletePersonalFinanceHistory, getPersonalFinanceDetail } from "@/modules/personal-finances/personal-finances.service";
import { personalFinanceResponse } from "../../../response";

export function GET(request: Request, context: { params: Promise<{ kind: string; id: string }> }) {
  return personalFinanceResponse(async () => {
    if (new URL(request.url).search) throw new PersonalFinanceError(400);
    const result = movement.safeParse(await context.params);
    if (!result.success) throw new PersonalFinanceError(400);
    return getPersonalFinanceDetail(result.data.kind, result.data.id);
  });
}



export function DELETE(request: Request, context: { params: Promise<{ kind: string; id: string }> }) {
  return personalFinanceResponse(async () => {
    if (new URL(request.url).search) throw new PersonalFinanceError(400);
    const result = movement.safeParse(await context.params);
    if (!result.success) throw new PersonalFinanceError(400);
    return deletePersonalFinanceHistory(result.data.kind, result.data.id);
  });
}
