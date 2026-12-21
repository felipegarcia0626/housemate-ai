import { z } from "zod";
import { dashboardDay } from "../dashboard/dashboard-aggregate.contract";

const uuid = z.string().regex(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i);
const date = z.iso.date().refine((value) => !value.startsWith("0000"));
const kind = z.enum(["expense", "income"]);
const decimal = z.string().regex(/^-?\d+(?:\.\d{1,2})?$/);
const description = z.string().nullable();
const category = {
  category_id: uuid.nullable(),
  category_name: description,
  parent_id: uuid.nullable(),
  parent_name: description,
  category_level: description,
};

const item = z.object({
  ...category,
  kind,
  id: uuid,
  household_id: uuid,
  household_name: z.string(),
  movement_date: date,
  description,
  amount: decimal,
  historical: z.boolean().optional(),
});

export const detail = item.extend({
  original_amount: decimal.nullable(),
  preserved_at: z.string().nullable().optional(),
  participation: decimal.nullable(),
  attributed_to: z.string(),
  payer: description,
});

export const cursor = z.object({
  scope: z.tuple([
    uuid, date, date, uuid.nullable(), uuid.nullable(), z.boolean(),
    z.string().max(120).nullable(), kind, z.enum(["asc", "desc"]),
  ]),
  date,
  id: uuid,
}).strict();

export const summary = z.object({
  count: z.number().int().nonnegative().optional(),
  previous: z.object({ from: date, to: date, income: decimal, expense: decimal }).optional(),
  by_day: z.array(dashboardDay).optional(),
  by_week: z.array(z.object({ week: date, kind, amount: decimal, count: z.number().int().nonnegative() })).optional(),
  income: decimal,
  expense: decimal,
  result: decimal,
  by_household: z.array(item.pick({ household_id: true, household_name: true, kind: true, amount: true })),
  by_category: z.array(z.object({ ...category, kind, amount: decimal })),
  items: z.array(item),
  next_cursor: cursor.nullable(),
});

export const options = z.object({
  households: z.array(z.object({ id: uuid, name: z.string() })),
  categories: z.array(z.object({
    id: uuid, name: z.string(), parent_id: uuid.nullable(),
    movement_type: z.enum(["EXPENSE", "INCOME"]),
    level: z.enum(["MACRO", "MICRO"]), is_active: z.boolean(),
  })),
  uncategorized: z.boolean(),
});

export const query = z.object({
  from: date,
  to: date,
  household: uuid.optional(),
  category: z.union([uuid, z.literal("uncategorized")]).optional(),
  search: z.string().trim().max(120).optional(),
  kind: kind.default("expense"),
  order: z.enum(["asc", "desc"]).default("desc"),
  limit: z.string().regex(/^\d{1,3}$/).transform(Number).pipe(z.number().int().min(1).max(100)).optional(),
  cursor: z.string().max(2048).regex(/^[A-Za-z0-9_-]+$/).optional(),
}).strict().refine(({ from, to }) => {
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  return days >= 0 && days <= 365;
});

export const movement = z.object({ kind, id: uuid });
export type PersonalFinanceQuery = z.infer<typeof query>;
export type PersonalFinanceDetail = z.infer<typeof detail>;
export class PersonalFinanceError extends Error {
  constructor(readonly status: 400 | 401 | 403 | 404 | 500) {
    super("Personal finance request failed.");
  }
}
