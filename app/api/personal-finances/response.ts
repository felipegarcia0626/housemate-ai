import { PersonalFinanceError } from "@/modules/personal-finances/personal-finances.contract";

const errors = {
  400: "INVALID_INPUT",
  401: "UNAUTHENTICATED",
  403: "FORBIDDEN",
  404: "NOT_FOUND",
  500: "PERSISTENCE_ERROR",
} as const;

export function personalFinanceResponse(action: () => Promise<unknown>) {
  const headers = { "Cache-Control": "private, no-store" };
  return action().then(
    (result) => Response.json(result, { headers }),
    (error: unknown) => {
      const status = error instanceof PersonalFinanceError ? error.status : 500;
      return Response.json({ error: { code: errors[status] } }, { status, headers });
    },
  );
}
