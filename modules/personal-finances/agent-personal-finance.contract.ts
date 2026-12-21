import { z } from "zod";

const amount = z.string().regex(/^-?\d+(?:\.\d{1,2})?$/);
const kind = z.enum(["expense", "income"]);
const count = z.number().int().nonnegative();
export const agentPersonalReport = z.object({
  income: amount,
  expense: amount,
  result: amount,
  income_count: count,
  expense_count: count,
  by_category: z.array(
    z.object({
      kind,
      category_id: z.string().uuid().nullable(),
      category_name: z.string().nullable(),
      amount,
    }),
  ),
  by_household: z.array(
    z.object({
      kind,
      household_id: z.string().uuid(),
      household_name: z.string(),
      amount,
    }),
  ),
  items: z
    .array(
      z.object({
        kind,
        id: z.string().uuid(),
        household_name: z.string(),
        movement_date: z.iso.date(),
        description: z.string().nullable(),
        category_name: z.string().nullable(),
        parent_name: z.string().nullable(),
        amount,
        historical: z.boolean(),
      }),
    )
    .max(6),
});
export type AgentPersonalReport = z.infer<typeof agentPersonalReport>;
export const agentPersonalQuery = z
  .object({
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    kind: kind.optional(),
    originName: z.string().trim().min(1).max(120).optional(),
    categoryId: z.string().uuid().optional(),
    categoryName: z.string().trim().min(1).max(120).optional(),
    level: z.enum(["MACRO", "MICRO"]).optional(),
    search: z.string().trim().min(1).max(120).optional(),
    minAmount: z.number().finite().nonnegative().optional(),
    maxAmount: z.number().finite().nonnegative().optional(),
  })
  .strict()
  .refine((value) => !value.from || !value.to || value.from <= value.to)
  .refine(
    (value) =>
      value.minAmount === undefined ||
      value.maxAmount === undefined ||
      value.minAmount <= value.maxAmount,
  );
export type AgentPersonalQuery = z.infer<typeof agentPersonalQuery>;
