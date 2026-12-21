import { createSupabaseAuthServerClient } from "@/infrastructure/auth/supabase-server.client";

import { PersonalFinanceError } from "./personal-finances.contract";

export async function personalFinanceRepository() {
  const client = await createSupabaseAuthServerClient();
  const { data, error } = await client.auth.getUser();

  if (error && error.status !== 401 && error.name !== "AuthSessionMissingError") {
    throw new PersonalFinanceError(500);
  }
  if (!data.user || error) throw new PersonalFinanceError(401);

  return {
    authId: data.user.id,
    async read(name: string, args?: Record<string, unknown>): Promise<unknown> {
      const response = await client.rpc(name, args);
      if (response.error) {
        if (response.error.code === "42501") throw new PersonalFinanceError(403);
        if (["22023", "22P02", "22007", "22008"].includes(response.error.code)) {
          throw new PersonalFinanceError(400);
        }
        throw new PersonalFinanceError(500);
      }
      return response.data;
    },
  };
}
