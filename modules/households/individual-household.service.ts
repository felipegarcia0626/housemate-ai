import { cookies } from "next/headers";
import { createSupabaseAuthServerClient, SupabaseAuthError } from "@/infrastructure/auth/supabase-server.client";
import { setSelectedWebHouseholdId } from "@/infrastructure/auth/web-household-selection";

export async function initializeIndividualHousehold(authUserId: string, selected: string | null) {
  const client = await createSupabaseAuthServerClient();
  const { data, error } = await client.auth.getClaims();
  const sessionId = data?.claims.session_id;
  if (error || data?.claims.sub !== authUserId || typeof sessionId !== "string") {
    throw new SupabaseAuthError("UNAUTHENTICATED");
  }
  const jar = await cookies();
  const marker = "housemate_individual_session";
  if (jar.get(marker)?.value === sessionId && selected) return selected;

  const result = await client.rpc("fn_ensure_individual_household");
  if (result.error || typeof result.data !== "string") throw new Error("Household initialization failed.");
  await setSelectedWebHouseholdId(result.data);
  jar.set(marker, sessionId, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/",
  });
  return result.data;
}
