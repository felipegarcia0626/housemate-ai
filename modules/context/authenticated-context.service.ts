import {
  getAuthenticatedAuthUser,
  SupabaseAuthError,
} from "@/infrastructure/auth/supabase-server.client";
import {
  AuthenticatedContextRepositoryError,
  findActiveMembershipsByUserId,
  findSelectableHouseholdsByUserId,
  findApplicationUserByAuthUserId,
  type ActiveMembershipRecord,
  type ApplicationUserRecord,
} from "./authenticated-context.repository";
import {
  AuthenticatedContextError,
  type AuthenticatedContext,
} from "./authenticated-context.types";
import { getSelectedWebHouseholdId } from "@/infrastructure/auth/web-household-selection";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AuthenticatedContextDependencies {
  getAuthenticatedAuthUser: () => Promise<{ id: string; email?: string | null; emailConfirmedAt?: string | null } | null>;
  findApplicationUserByAuthUserId: (
    authUserId: string,
  ) => Promise<ApplicationUserRecord | null>;
  findActiveMembershipsByUserId: (
    userId: string,
  ) => Promise<ActiveMembershipRecord[]>;
  getSelectedHouseholdId?: () => Promise<string | null>;
}

const defaultDependencies: AuthenticatedContextDependencies = {
  getAuthenticatedAuthUser,
  findApplicationUserByAuthUserId,
  findActiveMembershipsByUserId,
  getSelectedHouseholdId: getSelectedWebHouseholdId,
};

export async function resolveAgentWebPerspective(context: Readonly<AuthenticatedContext>): Promise<{ personal: boolean; householdName: string }> {
  const memberships = await findSelectableHouseholdsByUserId(context.userId);
  const selected = memberships.find((membership) =>
    membership.householdId === context.householdId && membership.memberId === context.memberId);
  if (!selected) throw contextError("NO_ACTIVE_MEMBERSHIP");
  return { personal: selected.individual, householdName: selected.householdName };
}

function contextError(
  code: AuthenticatedContextError["code"],
): AuthenticatedContextError {
  const messages: Record<AuthenticatedContextError["code"], string> = {
    UNAUTHENTICATED: "An authenticated user is required.",
    ACCOUNT_NOT_ELIGIBLE: "A confirmed email is required for financial access.",
    AUTH_PROVIDER_ERROR: "Authentication could not be verified.",
    APPLICATION_USER_NOT_FOUND:
      "The authenticated user is not linked to an application user.",
    NO_ACTIVE_MEMBERSHIP:
      "The authenticated user has no active household membership.",
    HOUSEHOLD_SELECTION_REQUIRED:
      "The authenticated user must select a household.",
    PERSISTENCE_ERROR: "The authenticated application context is unavailable.",
  };

  return new AuthenticatedContextError(code, messages[code]);
}

export async function resolveAuthenticatedContext(
  dependencies: AuthenticatedContextDependencies = defaultDependencies,
): Promise<Readonly<AuthenticatedContext>> {
  let authUser: { id: string; email?: string | null; emailConfirmedAt?: string | null } | null;

  try {
    authUser = await dependencies.getAuthenticatedAuthUser();
  } catch (error) {
    if (error instanceof SupabaseAuthError) {
      throw contextError(error.code);
    }
    throw contextError("AUTH_PROVIDER_ERROR");
  }

  if (!authUser || !UUID_PATTERN.test(authUser.id)) {
    throw contextError("UNAUTHENTICATED");
  }

  if (!authUser.email?.trim() || !authUser.emailConfirmedAt) {
    throw contextError("ACCOUNT_NOT_ELIGIBLE");
  }

  let applicationUser: ApplicationUserRecord | null;
  try {
    applicationUser = await dependencies.findApplicationUserByAuthUserId(
      authUser.id,
    );
  } catch (error) {
    if (error instanceof AuthenticatedContextRepositoryError) {
      throw contextError("PERSISTENCE_ERROR");
    }
    throw contextError("PERSISTENCE_ERROR");
  }

  if (!applicationUser) {
    throw contextError("APPLICATION_USER_NOT_FOUND");
  }

  let memberships: ActiveMembershipRecord[];
  try {
    memberships = await dependencies.findActiveMembershipsByUserId(
      applicationUser.id,
    );
  } catch (error) {
    if (error instanceof AuthenticatedContextRepositoryError) {
      throw contextError("PERSISTENCE_ERROR");
    }
    throw contextError("PERSISTENCE_ERROR");
  }

  if (memberships.length === 0) {
    throw contextError("NO_ACTIVE_MEMBERSHIP");
  }

  if (memberships.length > 1) {
    const selectedHouseholdId = await (dependencies.getSelectedHouseholdId ?? (() => Promise.resolve(null)))();
    const selectedMembership = selectedHouseholdId
      ? memberships.find((membership) => membership.householdId === selectedHouseholdId)
      : undefined;
    if (selectedMembership) {
      return Object.freeze({
        authUserId: authUser.id,
        userId: applicationUser.id,
        householdId: selectedMembership.householdId,
        memberId: selectedMembership.memberId,
        source: "web" as const,
      });
    }
    throw new AuthenticatedContextError(
      "HOUSEHOLD_SELECTION_REQUIRED",
      "The authenticated user must select a household.",
      memberships.length,
    );
  }

  const [membership] = memberships;

  return Object.freeze({
    authUserId: authUser.id,
    userId: applicationUser.id,
    householdId: membership.householdId,
    memberId: membership.memberId,
    source: "web" as const,
  });
}
