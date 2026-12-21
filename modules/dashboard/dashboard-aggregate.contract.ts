import { z } from "zod";

const amount = z.string().regex(/^-?\d+(?:\.\d{1,2})?$/);
const count = z.number().int().nonnegative();
export const dashboardDay = z.object({
  day: z.iso.date(),
  kind: z.enum(["expense", "income"]),
  amount,
  count: count.positive(),
});
export const householdDashboardAggregate = z.object({
  income: amount,
  expense: amount,
  result: amount,
  expense_count: count,
  by_day: z.array(dashboardDay),
  by_category: z.array(z.object({ category_id: z.string().uuid().nullable(), category_name: z.string().nullable(), amount })),
  member_income: z.array(z.object({ member_id: z.string().uuid(), amount })),
  members: z.array(z.object({
    member_id: z.string().uuid().nullable(), member_name: z.string().nullable(),
    paid: amount, assigned: amount, paid_count: count, assigned_count: count,
  })),
  total_assigned: amount,
  expenses_without_distribution: count,
});
export type DashboardDay = z.infer<typeof dashboardDay>;
export type HouseholdDashboardAggregate = z.infer<typeof householdDashboardAggregate>;
