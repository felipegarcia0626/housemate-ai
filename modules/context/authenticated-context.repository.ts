import { getSupabaseAdminClient } from "@/infrastructure/database/client";

export interface ApplicationUserRecord {
  id: string;
  authUserId: string;
}

export interface ActiveMembershipRecord {
  householdId: string;
  memberId: string;
}

export interface SelectableHouseholdRecord {
  householdId: string;
  householdName: string;
  individual: boolean;
  memberId: string;
}

export class AuthenticatedContextRepositoryError extends Error {
  constructor(cause: unknown) {
    super("Unable to resolve the authenticated application context.", {
      cause,
    });
    this.name = "AuthenticatedContextRepositoryError";
  }
}

export async function findApplicationUserByAuthUserId(
  authUserId: string,
): Promise<ApplicationUserRecord | null> {
  const { data, error } = await getSupabaseAdminClient()
    .from("tb_users")
    .select("id, auth_user_id")
    .eq("auth_user_id", authUserId)
    .maybeSingle();

  if (error) {
    throw new AuthenticatedContextRepositoryError(error);
  }

  if (!data) {
    return null;
  }

  return {
    id: data.id,
    authUserId: data.auth_user_id,
  };
}

export async function findActiveMembershipsByUserId(
  userId: string,
): Promise<ActiveMembershipRecord[]> {
  const { data, error } = await getSupabaseAdminClient()
    .from("tb_household_members")
    .select("household_id, id")
    .eq("user_id", userId)
    .eq("status", "ACTIVE");

  if (error) {
    throw new AuthenticatedContextRepositoryError(error);
  }

  return (data ?? []).map((membership) => ({
    householdId: membership.household_id,
    memberId: membership.id,
  }));
}

export async function findSelectableHouseholdsByUserId(
  userId: string,
): Promise<SelectableHouseholdRecord[]> {
  const memberships = await findActiveMembershipsByUserId(userId);
  if (memberships.length === 0) return [];
  const { data, error } = await getSupabaseAdminClient()
    .from("tb_households")
    .select("id, name, individual_owner_user_id")
    .in("id", memberships.map((membership) => membership.householdId));
  if (error) throw new AuthenticatedContextRepositoryError(error);
  const names = new Map((data ?? []).map((household) => [household.id, household]));
  return memberships
    .filter((membership) => names.has(membership.householdId))
    .map((membership) => ({
      householdId: membership.householdId,
      householdName: names.get(membership.householdId)!.name,
      individual: names.get(membership.householdId)?.individual_owner_user_id === userId,
      memberId: membership.memberId,
    }));
}
